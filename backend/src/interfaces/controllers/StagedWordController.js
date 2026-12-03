// src/interfaces/controllers/StagedWordController.js
const aiErrorStatus = require("./aiErrorStatus");

class StagedWordController {
  constructor({
    stageWord,
    getStagedWords,
    updateStagedWord,
    deleteStagedWord,
    defineStagedWords,
    promoteStagedWords,
  }) {
    this.stageWord = stageWord;
    this.getStagedWords = getStagedWords;
    this.updateStagedWord = updateStagedWord;
    this.deleteStagedWord = deleteStagedWord;
    this.defineStagedWords = defineStagedWords;
    this.promoteStagedWords = promoteStagedWords;
  }

  async create(req, res) {
    try {
      const result = await this.stageWord.execute({
        ...req.body,
        userId: req.user?.id
      });
      return res.status(201).json(result);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  }

  async getByDeck(req, res) {
    try {
      const result = await this.getStagedWords.execute({
        deckId: req.params.deckId,
        requestUserId: req.user?.id,
        status: req.query.status || null
      });
      return res.status(200).json(result);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  }

  async update(req, res) {
    try {
      const result = await this.updateStagedWord.execute({
        stagedWordId: req.params.id,
        userId: req.user?.id,
        updateData: req.body
      });
      return res.status(200).json(result);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  }

  async delete(req, res) {
    try {
      await this.deleteStagedWord.execute({
        stagedWordId: req.params.id,
        userId: req.user?.id
      });
      return res.status(204).send();
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  }

  async define(req, res) {
    try {
      const result = await this.defineStagedWords.execute({
        ...req.body,
        userId: req.user?.id
      });
      return res.status(200).json(result);
    } catch (error) {
      // AI failures (503/504/502) go through the shared mapping so this endpoint
      // behaves identically to /api/ai/generate-quiz; everything else is a 400.
      return res.status(aiErrorStatus(error)).json({ message: error.message });
    }
  }

  async promote(req, res) {
    try {
      const result = await this.promoteStagedWords.execute({
        ...req.body,
        userId: req.user?.id
      });
      return res.status(200).json(result);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }
  }
}

module.exports = StagedWordController;
