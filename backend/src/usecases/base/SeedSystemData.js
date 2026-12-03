// src/usecases/base/SeedSystemData.js
const { sequelize, PermissionModel, RoleModel, RolePermissionModel, UserModel, UserRoleModel } = require("../../infrastructure/database/models");
const {
  PERMISSIONS,
  SUPERADMIN_ROLE_NAME
} = require("../../domain/constants/permissions");
const { hashPassword } = require("../../infrastructure/utils/auth_helper");
const logger = require("../../infrastructure/utils/logger");

/**
 * Which permissions each base role receives.
 *
 * `superadmin` is handled separately below: it gets *every* permission.
 *
 * These lists are the product decision about what each role can do, kept here
 * rather than scattered through the app so the whole model is readable in one
 * place. Editing a list and re-running `npm run seed:system` applies it —
 * the seed is idempotent and only ever adds grants, never removes them.
 *
 * Reading of the lists:
 *   OWN CONTENT   a teacher/student manages their own subjects, decks, notes.
 *                 Ownership is enforced in the usecases, not by the slug.
 *   role:manage   is deliberately superadmin-only. Admin can manage users but
 *                 not the permission model itself.
 */
const ROLE_PERMISSIONS = {
  admin: [
    // Users: can see and edit, but not delete (that stays with superadmin).
    PERMISSIONS.USER_VIEW,
    PERMISSIONS.USER_CREATE,
    PERMISSIONS.USER_UPDATE,

    // Full content management.
    PERMISSIONS.SUBJECT_VIEW, PERMISSIONS.SUBJECT_CREATE, PERMISSIONS.SUBJECT_UPDATE, PERMISSIONS.SUBJECT_DELETE,
    PERMISSIONS.CHAPTER_VIEW, PERMISSIONS.CHAPTER_CREATE, PERMISSIONS.CHAPTER_UPDATE, PERMISSIONS.CHAPTER_DELETE,
    PERMISSIONS.QUESTION_VIEW, PERMISSIONS.QUESTION_CREATE, PERMISSIONS.QUESTION_UPDATE, PERMISSIONS.QUESTION_DELETE,

    // Can review and clean up attempts (GetAttempts also checks the role).
    PERMISSIONS.ATTEMPT_VIEW, PERMISSIONS.ATTEMPT_DELETE,

    PERMISSIONS.FLASHCARD_DECK_VIEW, PERMISSIONS.FLASHCARD_DECK_CREATE, PERMISSIONS.FLASHCARD_DECK_UPDATE, PERMISSIONS.FLASHCARD_DECK_DELETE,
    PERMISSIONS.FLASHCARD_VIEW, PERMISSIONS.FLASHCARD_CREATE, PERMISSIONS.FLASHCARD_UPDATE, PERMISSIONS.FLASHCARD_DELETE,

    PERMISSIONS.STAGED_WORD_VIEW, PERMISSIONS.STAGED_WORD_CREATE, PERMISSIONS.STAGED_WORD_UPDATE, PERMISSIONS.STAGED_WORD_DELETE, PERMISSIONS.STAGED_WORD_DEFINE,

    PERMISSIONS.TYPING_TEXT_VIEW, PERMISSIONS.TYPING_TEXT_CREATE, PERMISSIONS.TYPING_TEXT_UPDATE, PERMISSIONS.TYPING_TEXT_DELETE,
    PERMISSIONS.TYPING_RESULT_VIEW, PERMISSIONS.TYPING_RESULT_CREATE, PERMISSIONS.TYPING_RESULT_DELETE,

    PERMISSIONS.AI_GENERATE_QUIZ,

    // Not granted: role:manage, permission:manage, user:delete.
  ],

  teacher: [
    // Creates and owns learning content; cannot delete other people's.
    PERMISSIONS.SUBJECT_VIEW, PERMISSIONS.SUBJECT_CREATE, PERMISSIONS.SUBJECT_UPDATE,
    PERMISSIONS.CHAPTER_VIEW, PERMISSIONS.CHAPTER_CREATE, PERMISSIONS.CHAPTER_UPDATE,
    PERMISSIONS.QUESTION_VIEW, PERMISSIONS.QUESTION_CREATE, PERMISSIONS.QUESTION_UPDATE,

    PERMISSIONS.ATTEMPT_VIEW,

    PERMISSIONS.FLASHCARD_DECK_VIEW, PERMISSIONS.FLASHCARD_DECK_CREATE, PERMISSIONS.FLASHCARD_DECK_UPDATE, PERMISSIONS.FLASHCARD_DECK_DELETE,
    PERMISSIONS.FLASHCARD_VIEW, PERMISSIONS.FLASHCARD_CREATE, PERMISSIONS.FLASHCARD_UPDATE, PERMISSIONS.FLASHCARD_DELETE,

    PERMISSIONS.STAGED_WORD_VIEW, PERMISSIONS.STAGED_WORD_CREATE, PERMISSIONS.STAGED_WORD_UPDATE, PERMISSIONS.STAGED_WORD_DELETE, PERMISSIONS.STAGED_WORD_DEFINE,

    PERMISSIONS.TYPING_TEXT_VIEW, PERMISSIONS.TYPING_TEXT_CREATE, PERMISSIONS.TYPING_TEXT_UPDATE, PERMISSIONS.TYPING_TEXT_DELETE,
    PERMISSIONS.TYPING_RESULT_VIEW, PERMISSIONS.TYPING_RESULT_CREATE, PERMISSIONS.TYPING_RESULT_DELETE,

    PERMISSIONS.AI_GENERATE_QUIZ,
  ],

  student: [
    // Consumes published content: reads it, sits exams, keeps own notes.
    PERMISSIONS.SUBJECT_VIEW,
    PERMISSIONS.CHAPTER_VIEW,
    PERMISSIONS.QUESTION_VIEW,

    PERMISSIONS.ATTEMPT_VIEW, PERMISSIONS.ATTEMPT_CREATE, PERMISSIONS.ATTEMPT_SUBMIT,

    PERMISSIONS.FLASHCARD_DECK_VIEW, PERMISSIONS.FLASHCARD_DECK_CREATE, PERMISSIONS.FLASHCARD_DECK_UPDATE, PERMISSIONS.FLASHCARD_DECK_DELETE,
    PERMISSIONS.FLASHCARD_VIEW, PERMISSIONS.FLASHCARD_CREATE, PERMISSIONS.FLASHCARD_UPDATE, PERMISSIONS.FLASHCARD_DELETE,

    // The Word Inbox is a personal vocabulary list, so every role has it.
    PERMISSIONS.STAGED_WORD_VIEW, PERMISSIONS.STAGED_WORD_CREATE, PERMISSIONS.STAGED_WORD_UPDATE, PERMISSIONS.STAGED_WORD_DELETE, PERMISSIONS.STAGED_WORD_DEFINE,

    PERMISSIONS.TYPING_TEXT_VIEW, PERMISSIONS.TYPING_TEXT_CREATE,
    PERMISSIONS.TYPING_RESULT_VIEW, PERMISSIONS.TYPING_RESULT_CREATE, PERMISSIONS.TYPING_RESULT_DELETE,

    PERMISSIONS.AI_GENERATE_QUIZ,
  ],
};

class SeedSystemData {
  async execute() {
    await sequelize.sync({ alter: true });
    const transaction = await sequelize.transaction();

    try {
      const permissionSlugs = Object.values(PERMISSIONS);

      // Step 1: Upsert all permissions from enum into permissions table.
      for (const slug of permissionSlugs) {
        const [resource, action] = slug.split(":");
        const resourceName = this.toTitleCase(resource);
        const actionName = this.toTitleCase(action);

        await PermissionModel.upsert(
          {
            slug,
            name: `${resourceName} ${actionName}`,
            description: `Allow ${action} on ${resource}`
          },
          { transaction }
        );
      }

      const allPermissions = await PermissionModel.findAll({
        attributes: ["id", "slug"],
        transaction
      });

      // Step 2: Ensure superadmin role exists (or restore if soft-deleted).
      let superadminRole = await RoleModel.findOne({
        where: { name: SUPERADMIN_ROLE_NAME },
        transaction
      });

      if (!superadminRole) {
        superadminRole = await RoleModel.create(
          {
            name: SUPERADMIN_ROLE_NAME,
            description: "System super administrator",
            isDeleted: false
          },
          { transaction }
        );
      } else if (superadminRole.isDeleted) {
        await superadminRole.update({ isDeleted: false }, { transaction });
      }

      // Step 2b: Ensure base roles exist (or restore if soft-deleted).
      const baseRoles = Object.keys(ROLE_PERMISSIONS);
      const roleRecords = {};

      for (const roleName of baseRoles) {
        let role = await RoleModel.findOne({
          where: { name: roleName },
          transaction
        });

        if (!role) {
          role = await RoleModel.create(
            {
              name: roleName,
              description: `System ${roleName} role`,
              isDeleted: false
            },
            { transaction }
          );
        } else if (role.isDeleted) {
          await role.update({ isDeleted: false }, { transaction });
        }

        roleRecords[roleName] = role;
      }

      // Step 3: Bind all permissions to superadmin in role_permissions table.
      const rolePermissions = allPermissions.map((permission) => ({
        roleId: superadminRole.id,
        permissionId: permission.id
      }));

      if (rolePermissions.length > 0) {
        await RolePermissionModel.bulkCreate(rolePermissions, {
          ignoreDuplicates: true,
          transaction
        });
      }

      // Step 3b: Grant the per-role permission lists from ROLE_PERMISSIONS.
      //
      // Without this the base roles would exist but hold nothing, so any
      // endpoint behind requiredPermission() would 403 for every non-superadmin
      // user — the trap that made ai:generate_quiz unreachable.
      const permissionsBySlug = new Map(allPermissions.map((p) => [p.slug, p]));

      for (const [roleName, slugs] of Object.entries(ROLE_PERMISSIONS)) {
        const role = roleRecords[roleName];
        if (!role) continue;

        const grants = [];
        for (const slug of slugs) {
          const permission = permissionsBySlug.get(slug);
          if (!permission) {
            // Means ROLE_PERMISSIONS names a slug that is not in PERMISSIONS.
            throw new Error(
              `ROLE_PERMISSIONS lists unknown permission "${slug}" for role "${roleName}".`
            );
          }
          grants.push({ roleId: role.id, permissionId: permission.id });
        }

        if (grants.length > 0) {
          await RolePermissionModel.bulkCreate(grants, {
            ignoreDuplicates: true,
            transaction
          });
        }

        logger.info(`Granted ${grants.length} permission(s) to role "${roleName}"`);
      }

      // Step 4: Seed superadmin user if not exists
      const superAdminEmail = process.env.SUPERADMIN_EMAIL;
      const superAdminPassword = process.env.SUPERADMIN_PASSWORD;

      let superAdminUser = await UserModel.findOne({
        where: { email: superAdminEmail },
        transaction
      });
      if (!superAdminUser) {
        const passwordHash = await hashPassword(superAdminPassword);
        superAdminUser = await UserModel.create({
          name: "Super Admin",
          email: superAdminEmail,
          passwordHash,
          status: "active",
          isDeleted: false
        }, { transaction });
      } else if (superAdminUser.isDeleted) {
        await superAdminUser.update({ isDeleted: false }, { transaction });
      }

      // Step 5: Ensure user_roles has mapping
      const userRole = await UserRoleModel.findOne({
        where: { userId: superAdminUser.id, roleId: superadminRole.id },
        transaction
      });
      if (!userRole) {
        await UserRoleModel.create({
          userId: superAdminUser.id,
          roleId: superadminRole.id
        }, { transaction });
      }

      await transaction.commit();

      return {
        permissionsUpserted: permissionSlugs.length,
        superadminRoleId: superadminRole.id,
        rolePermissionsAssigned: rolePermissions.length,
        superadminUserId: superAdminUser.id,
        superadminUserEmail: superAdminUser.email
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  toTitleCase(value) {
    return String(value || "")
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }
}

module.exports = new SeedSystemData();

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      const result = await module.exports.execute();
      console.log("System data seeded successfully", result);
      process.exit(0);
    } catch (error) {
      console.error("Failed to seed system data", error);
      process.exit(1);
    }
  })();
}
