// src/usecases/stagedWord/StageWord.js
const StagedWord = require("../../domain/entities/StagedWord");

class StageWord {
  constructor({ stagedWordRepository, flashcardDeckRepository }) {
    this.stagedWordRepository = stagedWordRepository;
    this.flashcardDeckRepository = flashcardDeckRepository;
  }

  async execute(payload = {}) {
    const { userId, deckId, word, context = null } = payload;

    if (!userId) {
      throw new Error("User is required.");
    }
    if (!deckId) {
      throw new Error("Deck ID is required.");
    }

    const deck = await this.flashcardDeckRepository.findById(deckId);
    if (!deck) {
      throw new Error("Flashcard deck not found.");
    }

    // Staging writes to the deck, so it needs the same ownership rule as
    // CreateFlashcard — being able to *view* a public deck is not enough.
    if (deck.userId !== userId) {
      throw new Error("Forbidden: You cannot add words to this deck.");
    }

    const trimmed = typeof word === "string" ? word.trim() : "";
    if (!trimmed) {
      throw new Error("Word is required.");
    }

    const stagedWord = new StagedWord({
      deckId,
      word: trimmed,
      context: context?.trim() || null,
      capturedAt: new Date(),
    });

    return this.stagedWordRepository.create(stagedWord, userId);
  }
}

module.exports = StageWord;
