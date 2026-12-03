// src/infrastructure/repositories/StagedWordRepository.js
const BaseRepository = require("./BaseRepository");
const StagedWordModel = require("../database/models/StagedWordModel");
const stagedWordMapper = require("../mappers/StagedWordMapper");

class StagedWordRepository extends BaseRepository {
  constructor() {
    super(StagedWordModel, stagedWordMapper);
  }

  /** Newest first — the word just captured should be at the top of the panel. */
  async findByDeck(deckId, options = {}) {
    const records = await this.model.findAll({
      where: this._applyDeletedFilter({ deckId }, options),
      order: [["capturedAt", "DESC"]]
    });
    return records.map(record => this.mapper.toDomain(record));
  }

  async findByIds(ids, options = {}) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return [];
    }
    const { Op } = require("sequelize");
    const records = await this.model.findAll({
      where: this._applyDeletedFilter({ id: { [Op.in]: ids } }, options)
    });
    return records.map(record => this.mapper.toDomain(record));
  }

  /** Hard delete: promoted words leave no trace, so the row is not kept. */
  async hardDeleteByIds(ids, options = {}) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return 0;
    }
    const { Op } = require("sequelize");
    return this.model.destroy({ where: { id: { [Op.in]: ids } }, ...options });
  }
}

module.exports = StagedWordRepository;   // export the class (the container instantiates it)
