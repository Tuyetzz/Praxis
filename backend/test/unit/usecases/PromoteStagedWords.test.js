// test/unit/usecases/PromoteStagedWords.test.js
//
// Promote is the riskiest usecase in this feature: it writes flashcards and
// deletes staged rows, and the two must happen together. The tests concentrate
// on that pairing and on the ownership check.
//
// Run: node --test test/unit/usecases/PromoteStagedWords.test.js

const { describe, it, beforeEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const PromoteStagedWords = require("../../../src/usecases/stagedWord/PromoteStagedWords");
const StagedWord = require("../../../src/domain/entities/StagedWord");

/** A staged word that the AI has already defined. */
function definedWord(id, overrides = {}) {
  const word = new StagedWord({
    id,
    deckId: "deck-1",
    word: "hornswagle",
    context: "That snake hornswaggled me!",
    ...overrides,
  });
  word.applyDefinition({
    correctedWord: "hornswoggle",
    definition: "To cheat or swindle someone.",
    partOfSpeech: "verb",
    exampleSentence: "He hornswoggled me out of ten dollars.",
    language: "english",
  });
  return word;
}

function pendingWord(id) {
  return new StagedWord({ id, deckId: "deck-1", word: "ornery" });
}

function makeFakes({ words = [], deckOwner = "user-1", existingCards = [] } = {}) {
  return {
    stagedWordRepository: {
      findByIds: mock.fn(async () => words),
      hardDeleteByIds: mock.fn(async () => words.length),
    },
    flashcardRepository: {
      findByDeck: mock.fn(async () => existingCards),
      create: mock.fn(async (card, userId, options) => ({ ...card, id: `card-${card.order}`, _tx: Boolean(options?.transaction) })),
    },
    flashcardDeckRepository: {
      findById: mock.fn(async (id) => ({ id, userId: deckOwner, title: "RDR2 Vocab" })),
    },
    unitOfWork: {
      start: mock.fn(async () => {}),
      commit: mock.fn(async () => {}),
      rollback: mock.fn(async () => {}),
      getTx: mock.fn(() => ({ transaction: "tx-1" })),
    },
  };
}

describe("PromoteStagedWords usecase", () => {
  let fakes;
  let usecase;

  beforeEach(() => {
    fakes = makeFakes({ words: [definedWord("w1")] });
    usecase = new PromoteStagedWords(fakes);
  });

  describe("happy path", () => {
    it("creates a card from the staged word", async () => {
      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(result.promoted, 1);
      assert.equal(result.cards.length, 1);
    });

    it("uses the corrected word as the card front", async () => {
      // The user typed "hornswagle"; the AI corrected it. The card should show
      // the correction, not the typo.
      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(result.cards[0].frontText, "hornswoggle");
    });

    it("builds the back from the definition and extras", async () => {
      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      const back = result.cards[0].backText;
      assert.match(back, /To cheat or swindle someone\./);
      assert.match(back, /e\.g\. He hornswoggled me out of ten dollars\./);
      assert.match(back, /verb/);
    });

    it("falls back to the original word when there is no correction", async () => {
      const word = new StagedWord({ id: "w1", deckId: "deck-1", word: "curate" });
      word.applyDefinition({ definition: "To select carefully." });
      fakes = makeFakes({ words: [word] });
      usecase = new PromoteStagedWords(fakes);

      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(result.cards[0].frontText, "curate");
    });

    it("appends after the highest existing order", async () => {
      fakes = makeFakes({
        words: [definedWord("w1"), definedWord("w2")],
        existingCards: [{ id: "old-1", order: 7 }],
      });
      usecase = new PromoteStagedWords(fakes);

      const result = await usecase.execute({ ids: ["w1", "w2"], userId: "user-1" });

      assert.equal(result.cards[0].order, 8);
      assert.equal(result.cards[1].order, 9);
    });

    it("starts at order 1 for an empty deck", async () => {
      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(result.cards[0].order, 1);
    });
  });

  describe("the staged rows are removed", () => {
    it("hard-deletes the promoted rows", async () => {
      // The core promise of the design: a word is never stored twice.
      await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(fakes.stagedWordRepository.hardDeleteByIds.mock.callCount(), 1);
      assert.deepEqual(
        fakes.stagedWordRepository.hardDeleteByIds.mock.calls[0].arguments[0],
        ["w1"]
      );
    });

    it("does not delete rows that were skipped", async () => {
      fakes = makeFakes({ words: [definedWord("w1"), pendingWord("w2")] });
      usecase = new PromoteStagedWords(fakes);

      await usecase.execute({ ids: ["w1", "w2"], userId: "user-1" });

      // Only w1 had a definition, so only w1 may be removed.
      assert.deepEqual(
        fakes.stagedWordRepository.hardDeleteByIds.mock.calls[0].arguments[0],
        ["w1"]
      );
    });
  });

  describe("transaction", () => {
    it("uses a transaction", async () => {
      await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(fakes.unitOfWork.start.mock.callCount(), 1);
      assert.equal(fakes.unitOfWork.commit.mock.callCount(), 1);
      assert.equal(fakes.unitOfWork.rollback.mock.callCount(), 0);
    });

    it("passes the transaction to every write", async () => {
      // A write outside the transaction would survive a rollback.
      await usecase.execute({ ids: ["w1"], userId: "user-1" });

      const cardOptions = fakes.flashcardRepository.create.mock.calls[0].arguments[2];
      const deleteOptions = fakes.stagedWordRepository.hardDeleteByIds.mock.calls[0].arguments[1];

      assert.ok(cardOptions?.transaction, "card create must run inside the transaction");
      assert.ok(deleteOptions?.transaction, "staged delete must run inside the transaction");
    });

    it("rolls back when creating a card fails", async () => {
      fakes.flashcardRepository.create = mock.fn(async () => {
        throw new Error("DB down");
      });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(() => usecase.execute({ ids: ["w1"], userId: "user-1" }), /DB down/);

      assert.equal(fakes.unitOfWork.commit.mock.callCount(), 0);
      assert.equal(fakes.unitOfWork.rollback.mock.callCount(), 1);
    });

    it("does not delete staged rows when the card insert failed", async () => {
      fakes.flashcardRepository.create = mock.fn(async () => {
        throw new Error("DB down");
      });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(() => usecase.execute({ ids: ["w1"], userId: "user-1" }));

      assert.equal(fakes.stagedWordRepository.hardDeleteByIds.mock.callCount(), 0);
    });
  });

  describe("skipping", () => {
    it("skips a word with no definition", async () => {
      fakes = makeFakes({ words: [pendingWord("w1")] });
      usecase = new PromoteStagedWords(fakes);

      const result = await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(result.promoted, 0);
      assert.equal(result.skipped.length, 1);
      assert.match(result.skipped[0].error, /no definition/);
    });

    it("does not start a transaction when nothing is promotable", async () => {
      fakes = makeFakes({ words: [pendingWord("w1")] });
      usecase = new PromoteStagedWords(fakes);

      await usecase.execute({ ids: ["w1"], userId: "user-1" });

      assert.equal(fakes.unitOfWork.start.mock.callCount(), 0);
    });

    it("still promotes the valid words in a mixed batch", async () => {
      fakes = makeFakes({ words: [definedWord("w1"), pendingWord("w2")] });
      usecase = new PromoteStagedWords(fakes);

      const result = await usecase.execute({ ids: ["w1", "w2"], userId: "user-1" });

      assert.equal(result.promoted, 1);
      assert.equal(result.skipped.length, 1);
    });
  });

  describe("validation", () => {
    it("rejects a missing user", async () => {
      await assert.rejects(() => usecase.execute({ ids: ["w1"] }), /User is required/);
    });

    it("rejects an empty id list", async () => {
      await assert.rejects(() => usecase.execute({ ids: [], userId: "user-1" }), /At least one word/);
    });

    it("rejects a batch over the cap", async () => {
      const ids = Array.from({ length: 26 }, (_, i) => `w${i}`);

      await assert.rejects(() => usecase.execute({ ids, userId: "user-1" }), /Too many words/);
    });

    it("rejects ids that do not exist", async () => {
      fakes = makeFakes({ words: [] });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(() => usecase.execute({ ids: ["nope"], userId: "user-1" }), /None of the given words/);
    });

    it("rejects words spanning more than one deck", async () => {
      const a = definedWord("w1");
      const b = definedWord("w2");
      b.deckId = "deck-2";
      fakes = makeFakes({ words: [a, b] });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(
        () => usecase.execute({ ids: ["w1", "w2"], userId: "user-1" }),
        /must belong to the same deck/
      );
    });
  });

  describe("ownership", () => {
    it("refuses a deck owned by someone else", async () => {
      fakes = makeFakes({ words: [definedWord("w1")], deckOwner: "someone-else" });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(
        () => usecase.execute({ ids: ["w1"], userId: "user-1" }),
        /Forbidden: You cannot add cards to this deck/
      );
    });

    it("writes nothing when the deck is not the caller's", async () => {
      fakes = makeFakes({ words: [definedWord("w1")], deckOwner: "someone-else" });
      usecase = new PromoteStagedWords(fakes);

      await assert.rejects(() => usecase.execute({ ids: ["w1"], userId: "user-1" }));

      assert.equal(fakes.flashcardRepository.create.mock.callCount(), 0);
      assert.equal(fakes.stagedWordRepository.hardDeleteByIds.mock.callCount(), 0);
    });
  });

  describe("duplicate ids", () => {
    it("de-duplicates the id list before checking the cap", async () => {
      const ids = Array.from({ length: 30 }, () => "w1");

      // 30 entries but only one distinct id, so this must not hit the cap.
      const result = await usecase.execute({ ids, userId: "user-1" });

      assert.equal(result.promoted, 1);
    });
  });
});
