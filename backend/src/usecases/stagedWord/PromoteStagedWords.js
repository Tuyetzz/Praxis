// src/usecases/stagedWord/PromoteStagedWords.js
const Flashcard = require("../../domain/entities/Flashcard");

const MAX_BATCH = 25;

/**
 * Turn staged words into real flashcards in their deck.
 *
 * Creates the cards **and deletes the staged rows in one transaction**, so a
 * word is never stored twice and a partial failure cannot leave some words as
 * cards and others still staged.
 *
 * Takes no `deckId`: each staged word already knows its deck. The usecase
 * derives it, verifies ownership, and refuses ids that span more than one deck —
 * promoting from two decks in one call would need two ownership checks and
 * produce a confusing partial result.
 */
class PromoteStagedWords {
  constructor({
    stagedWordRepository,
    flashcardRepository,
    flashcardDeckRepository,
    unitOfWork,
  }) {
    this.stagedWordRepository = stagedWordRepository;
    this.flashcardRepository = flashcardRepository;
    this.flashcardDeckRepository = flashcardDeckRepository;
    this.unitOfWork = unitOfWork;
  }

  async execute(payload = {}) {
    const { ids, userId } = payload;

    if (!userId) {
      throw new Error("User is required.");
    }
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new Error("At least one word is required.");
    }

    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length > MAX_BATCH) {
      throw new Error(
        `Too many words (${uniqueIds.length}). The limit is ${MAX_BATCH} per request.`
      );
    }

    const words = await this.stagedWordRepository.findByIds(uniqueIds);
    if (words.length === 0) {
      throw new Error("None of the given words were found.");
    }

    const deckIds = [...new Set(words.map((word) => word.deckId))];
    if (deckIds.length > 1) {
      throw new Error("All words must belong to the same deck.");
    }

    const deckId = deckIds[0];
    const deck = await this.flashcardDeckRepository.findById(deckId);
    if (!deck) {
      throw new Error("Flashcard deck not found.");
    }
    if (deck.userId !== userId) {
      throw new Error("Forbidden: You cannot add cards to this deck.");
    }

    // Only words with a definition can become cards; an empty back would fail
    // Flashcard.validate() anyway, so they are reported rather than thrown.
    const promotable = [];
    const skipped = [];

    for (const word of words) {
      if (!word.isReadyToPromote()) {
        skipped.push({ id: word.id, error: "Word has no definition yet." });
        continue;
      }
      promotable.push(word);
    }

    if (promotable.length === 0) {
      return { promoted: 0, cards: [], skipped };
    }

    // Append after the highest order already in the deck, matching
    // ImportFlashcardsFromFile, so promoted cards land at the end.
    const existing = await this.flashcardRepository.findByDeck(deckId);
    const startOrder = existing.reduce((max, card) => Math.max(max, card.order ?? 0), 0);

    const createdCards = [];

    await this.unitOfWork.start();
    try {
      for (let i = 0; i < promotable.length; i += 1) {
        const staged = promotable[i];

        const flashcard = new Flashcard({
          deckId,
          frontText: staged.getDisplayWord(),
          backText: staged.buildCardBack(),
          order: startOrder + i + 1,
        });

        const created = await this.flashcardRepository.create(
          flashcard,
          userId,
          this.unitOfWork.getTx()
        );
        createdCards.push(created);
      }

      // Delete the staged rows here because the words now exist as cards.
      // Keeping them would store the same word twice.
      await this.stagedWordRepository.hardDeleteByIds(
        promotable.map((word) => word.id),
        this.unitOfWork.getTx()
      );

      await this.unitOfWork.commit();
    } catch (err) {
      await this.unitOfWork.rollback();
      throw err;
    }

    return {
      promoted: createdCards.length,
      cards: createdCards,
      skipped: skipped.length > 0 ? skipped : undefined,
    };
  }
}

module.exports = PromoteStagedWords;
