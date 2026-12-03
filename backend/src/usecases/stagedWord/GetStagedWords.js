// src/usecases/stagedWord/GetStagedWords.js
const STAGED_WORD_STATUS_ENUM = require("../../domain/constants/staged_word_status_enum");

class GetStagedWords {
  constructor({ stagedWordRepository, flashcardDeckRepository }) {
    this.stagedWordRepository = stagedWordRepository;
    this.flashcardDeckRepository = flashcardDeckRepository;
  }

  async execute(payload = {}) {
    const { deckId, requestUserId, status = null } = payload;

    if (!deckId) {
      throw new Error("Deck ID is required.");
    }

    const deck = await this.flashcardDeckRepository.findById(deckId);
    if (!deck) {
      throw new Error("Flashcard deck not found.");
    }

    // Staged words are unreviewed drafts, so only the deck owner sees them.
    // This is deliberately stricter than the deck's own `canBeViewedBy` rule,
    // which lets anyone read a public deck's finished cards.
    if (deck.userId !== requestUserId) {
      throw new Error("Forbidden: You cannot view staged words in this deck.");
    }

    const words = await this.stagedWordRepository.findByDeck(deckId);

    if (!status) {
      return words;
    }

    if (!Object.values(STAGED_WORD_STATUS_ENUM).includes(status)) {
      throw new Error(`Invalid status: ${status}.`);
    }

    return words.filter((word) => word.status === status);
  }
}

module.exports = GetStagedWords;
