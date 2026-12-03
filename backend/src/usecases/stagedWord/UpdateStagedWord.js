// src/usecases/stagedWord/UpdateStagedWord.js
const STAGED_WORD_STATUS_ENUM = require("../../domain/constants/staged_word_status_enum");

class UpdateStagedWord {
  constructor({ stagedWordRepository, flashcardDeckRepository }) {
    this.stagedWordRepository = stagedWordRepository;
    this.flashcardDeckRepository = flashcardDeckRepository;
  }

  async execute(payload = {}) {
    const { stagedWordId, userId, updateData = {} } = payload;

    if (!stagedWordId) {
      throw new Error("Staged word ID is required.");
    }
    if (!userId) {
      throw new Error("User is required.");
    }

    const existing = await this.stagedWordRepository.findById(stagedWordId);
    if (!existing) {
      throw new Error("Staged word not found.");
    }

    const deck = await this.flashcardDeckRepository.findById(existing.deckId);
    if (!deck) {
      throw new Error("Flashcard deck not found.");
    }
    if (deck.userId !== userId) {
      throw new Error("Forbidden: You cannot update this staged word.");
    }

    // Only these fields are editable. Status and timestamps are managed by the
    // usecases that own those transitions, so a client cannot set them directly.
    const patch = {};

    if (Object.prototype.hasOwnProperty.call(updateData, "word")) {
      const word = String(updateData.word ?? "").trim();
      if (!word) {
        throw new Error("Word cannot be empty.");
      }
      patch.word = word;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "context")) {
      patch.context = updateData.context?.trim() || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "correctedWord")) {
      patch.correctedWord = updateData.correctedWord?.trim() || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "definition")) {
      patch.definition = updateData.definition?.trim() || null;
    }

    // Writing a definition is what makes a word promotable, so the status and
    // `definedAt` must follow it. A client cannot set these directly — they are
    // derived from whether a definition exists, which keeps the row consistent
    // no matter which endpoint produced the definition.
    if (Object.prototype.hasOwnProperty.call(patch, "definition")) {
      if (patch.definition) {
        patch.status = STAGED_WORD_STATUS_ENUM.DEFINED;
        patch.definedAt = new Date();
      } else {
        patch.status = STAGED_WORD_STATUS_ENUM.PENDING;
        patch.definedAt = null;
      }
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "partOfSpeech")) {
      patch.partOfSpeech = updateData.partOfSpeech?.trim() || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "exampleSentence")) {
      patch.exampleSentence = updateData.exampleSentence?.trim() || null;
    }

    if (Object.keys(patch).length === 0) {
      throw new Error("Nothing to update.");
    }

    return this.stagedWordRepository.update(stagedWordId, patch, userId);
  }
}

module.exports = UpdateStagedWord;
