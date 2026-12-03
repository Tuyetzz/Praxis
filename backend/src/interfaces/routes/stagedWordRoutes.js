const express = require('express');
const router = express.Router();
const container = require('../../container');
const stagedWordController = container.resolve('stagedWordController');
const authMiddleware = container.resolve('authMiddleware');
const aiRateLimiter = require('../middlewares/aiRateLimiter');
const { PERMISSIONS } = require('../../domain/constants/permissions');

const { requiredPermission } = authMiddleware;

// Static paths BEFORE /:id, otherwise "/define" and "/promote" would be read as
// an id. Same rule as flashcardRoutes.

// AI batch define — shares the AI rate limiter with /api/ai so the budget is
// global across AI features rather than per-endpoint.
router.post(
  '/define',
  aiRateLimiter,
  requiredPermission(PERMISSIONS.STAGED_WORD_DEFINE),
  (req, res) => stagedWordController.define(req, res)
);

// Promoting creates flashcards, so it needs the flashcard permission, not a
// staged_word one.
router.post(
  '/promote',
  requiredPermission(PERMISSIONS.FLASHCARD_CREATE),
  (req, res) => stagedWordController.promote(req, res)
);

router.get(
  '/deck/:deckId',
  requiredPermission(PERMISSIONS.STAGED_WORD_VIEW),
  (req, res) => stagedWordController.getByDeck(req, res)
);

router.post('/', requiredPermission(PERMISSIONS.STAGED_WORD_CREATE), (req, res) =>
  stagedWordController.create(req, res)
);

router.put('/:id', requiredPermission(PERMISSIONS.STAGED_WORD_UPDATE), (req, res) =>
  stagedWordController.update(req, res)
);

router.delete('/:id', requiredPermission(PERMISSIONS.STAGED_WORD_DELETE), (req, res) =>
  stagedWordController.delete(req, res)
);

module.exports = router;
