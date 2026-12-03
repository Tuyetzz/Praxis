// src/usecases/stagedWord/DeleteStagedWord.js
class DeleteStagedWord {
  constructor({ stagedWordRepository, flashcardDeckRepository }) {
    this.stagedWordRepository = stagedWordRepository;
    this.flashcardDeckRepository = flashcardDeckRepository;
  }

  async execute(payload = {}) {
    const { stagedWordId, userId } = payload;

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
      throw new Error("Forbidden: You cannot delete this staged word.");
    }

    // Hard delete, not soft: a discarded capture has no history worth keeping,
    // and soft-deleted rows would still be counted by the highest-order
    // calculation in PromoteStagedWords.
    await this.stagedWordRepository.hardDelete(stagedWordId);

    return { success: true };
  }
}

module.exports = DeleteStagedWord;
