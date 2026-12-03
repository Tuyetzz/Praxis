// src/infrastructure/database/models/StagedWordModel.js
const { DataTypes } = require("sequelize");
const sequelize = require("../config/db");
const BaseModel = require("./BaseModel");
const STAGED_WORD_STATUS_ENUM = require("../../../domain/constants/staged_word_status_enum");

class StagedWordModel extends BaseModel {}

StagedWordModel.init({
  deckId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  word: {
    type: DataTypes.STRING(255),
    allowNull: false,
  },
  context: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: "Câu/văn cảnh từ xuất hiện, giúp AI chọn đúng nghĩa"
  },
  status: {
    type: DataTypes.ENUM(...Object.values(STAGED_WORD_STATUS_ENUM)),
    allowNull: false,
    defaultValue: STAGED_WORD_STATUS_ENUM.PENDING,
  },
  correctedWord: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: "AI sửa chính tả; giữ riêng để không mất từ gốc người dùng gõ"
  },
  definition: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  partOfSpeech: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  exampleSentence: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  definitionLanguage: {
    type: DataTypes.STRING(50),
    allowNull: true,
    comment: "Ngôn ngữ của definition, ghi theo từng từ để list trộn vẫn đọc được"
  },
  capturedAt: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  definedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  }
}, {
  sequelize,
  tableName: "staged_words",
  timestamps: true,
  indexes: [
    { fields: ["deckId"] },
    { fields: ["deckId", "status"] },
    { fields: ["deckId", "capturedAt"] },
  ]
});

module.exports = StagedWordModel;
