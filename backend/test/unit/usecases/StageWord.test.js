// test/unit/usecases/StageWord.test.js
//
// Staging is the hot path — it runs every time the user hears a word — so the
// tests focus on what it must never do: accept an empty word, or write to a deck
// the caller does not own.
//
// Run: node --test test/unit/usecases/StageWord.test.js

const { describe, it, beforeEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const StageWord = require("../../../src/usecases/stagedWord/StageWord");

function makeFakes({ deckExists = true, deckOwner = "user-1" } = {}) {
  return {
    flashcardDeckRepository: {
      findById: mock.fn(async (id) => (deckExists ? { id, userId: deckOwner, title: "RDR2 Vocab" } : null)),
    },
    stagedWordRepository: {
      create: mock.fn(async (data) => ({ ...data, id: "staged-uuid" })),
    },
  };
}

describe("StageWord usecase", () => {
  let fakes;
  let usecase;

  beforeEach(() => {
    fakes = makeFakes();
    usecase = new StageWord(fakes);
  });

  describe("happy path", () => {
    it("stages a word and returns the created row", async () => {
      const result = await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "ornery" });

      assert.equal(result.id, "staged-uuid");
      assert.equal(result.word, "ornery");
      assert.equal(result.deckId, "deck-1");
    });

    it("trims the word", async () => {
      const result = await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "  ornery  " });

      assert.equal(result.word, "ornery");
    });

    it("defaults status to pending", async () => {
      const result = await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "ornery" });

      assert.equal(result.status, "pending");
    });

    it("sets capturedAt", async () => {
      const result = await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "ornery" });

      assert.ok(result.capturedAt);
    });

    it("accepts an optional context", async () => {
      const result = await usecase.execute({
        userId: "user-1", deckId: "deck-1", word: "ornery", context: "That snake hornswaggled me!",
      });

      assert.equal(result.context, "That snake hornswaggled me!");
    });

    it("allows a misspelled word — correction happens later", async () => {
      // Capture must never block on spelling, so this is explicitly fine.
      const result = await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "hornswagle" });

      assert.equal(result.word, "hornswagle");
    });

    it("sends deckId and word to the repository", async () => {
      await usecase.execute({ userId: "user-1", deckId: "deck-1", word: "ornery" });

      const payload = fakes.stagedWordRepository.create.mock.calls[0].arguments[0];

      assert.equal(payload.deckId, "deck-1");
      assert.equal(payload.word, "ornery");
    });
  });

  describe("validation", () => {
    it("rejects a missing user", async () => {
      await assert.rejects(() => usecase.execute({ deckId: "deck-1", word: "ornery" }), /User is required/);
    });

    it("rejects a missing deckId", async () => {
      await assert.rejects(() => usecase.execute({ userId: "user-1", word: "ornery" }), /Deck ID is required/);
    });

    it("rejects a missing word", async () => {
      await assert.rejects(() => usecase.execute({ userId: "user-1", deckId: "deck-1" }), /Word is required/);
    });

    it("rejects a whitespace-only word", async () => {
      await assert.rejects(
        () => usecase.execute({ userId: "user-1", deckId: "deck-1", word: "   " }),
        /Word is required/
      );
    });

    it("rejects a non-string word", async () => {
      await assert.rejects(
        () => usecase.execute({ userId: "user-1", deckId: "deck-1", word: 42 }),
        /Word is required/
      );
    });

    it("does not write anything when validation fails", async () => {
      await assert.rejects(() => usecase.execute({ userId: "user-1", deckId: "deck-1", word: "" }));

      assert.equal(fakes.stagedWordRepository.create.mock.callCount(), 0);
    });
  });

  describe("deck checks", () => {
    it("rejects an unknown deck", async () => {
      fakes = makeFakes({ deckExists: false });
      usecase = new StageWord(fakes);

      await assert.rejects(
        () => usecase.execute({ userId: "user-1", deckId: "nope", word: "ornery" }),
        /Flashcard deck not found/
      );
    });

    it("refuses a deck owned by someone else", async () => {
      // Staging writes to the deck, so viewing a public deck is not enough.
      fakes = makeFakes({ deckOwner: "someone-else" });
      usecase = new StageWord(fakes);

      await assert.rejects(
        () => usecase.execute({ userId: "user-1", deckId: "deck-1", word: "ornery" }),
        /Forbidden: You cannot add words to this deck/
      );
    });

    it("does not write when the deck belongs to someone else", async () => {
      fakes = makeFakes({ deckOwner: "someone-else" });
      usecase = new StageWord(fakes);

      await assert.rejects(() => usecase.execute({ userId: "user-1", deckId: "deck-1", word: "x" }));

      assert.equal(fakes.stagedWordRepository.create.mock.callCount(), 0);
    });
  });
});
