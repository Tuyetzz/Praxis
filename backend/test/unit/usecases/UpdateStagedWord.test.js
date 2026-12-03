// test/unit/usecases/UpdateStagedWord.test.js
//
// The status transition is the subtle part of this usecase and the reason this
// file exists: writing a definition must also flip `status` to `defined`,
// otherwise the word is never promotable and PromoteStagedWords silently skips
// it. That bug shipped once; these tests are what stop it coming back.
//
// Run: node --test test/unit/usecases/UpdateStagedWord.test.js

const { describe, it, beforeEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const UpdateStagedWord = require("../../../src/usecases/stagedWord/UpdateStagedWord");

function makeFakes({ wordExists = true, deckOwner = "user-1", existing = {} } = {}) {
  const row = {
    id: "w1",
    deckId: "deck-1",
    word: "hornswagle",
    context: null,
    status: "pending",
    definition: null,
    correctedWord: null,
    partOfSpeech: null,
    exampleSentence: null,
    ...existing,
  };

  return {
    stagedWordRepository: {
      findById: mock.fn(async () => (wordExists ? { ...row } : null)),
      update: mock.fn(async (id, patch) => ({ ...row, ...patch, id })),
    },
    flashcardDeckRepository: {
      findById: mock.fn(async (id) => ({ id, userId: deckOwner })),
    },
  };
}

/** The patch handed to the repository on the first update call. */
function patchOf(fakes) {
  return fakes.stagedWordRepository.update.mock.calls[0].arguments[1];
}

describe("UpdateStagedWord usecase", () => {
  let fakes;
  let usecase;

  beforeEach(() => {
    fakes = makeFakes();
    usecase = new UpdateStagedWord(fakes);
  });

  describe("editing text fields", () => {
    it("updates the word", async () => {
      const result = await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { word: "hornswoggle" },
      });

      assert.equal(result.word, "hornswoggle");
    });

    it("trims the word", async () => {
      await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { word: "  hornswoggle  " },
      });

      assert.equal(patchOf(fakes).word, "hornswoggle");
    });

    it("rejects an empty word", async () => {
      await assert.rejects(
        () => usecase.execute({ stagedWordId: "w1", userId: "user-1", updateData: { word: "   " } }),
        /Word cannot be empty/
      );
    });

    it("updates the context", async () => {
      await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { context: "That snake!" },
      });

      assert.equal(patchOf(fakes).context, "That snake!");
    });

    it("clears the context when given an empty string", async () => {
      await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { context: "" },
      });

      assert.equal(patchOf(fakes).context, null);
    });

    it("ignores fields that are not editable", async () => {
      // deckId must not be movable between decks this way; status and the
      // timestamps are owned by the usecases that manage those transitions.
      await usecase.execute({
        stagedWordId: "w1",
        userId: "user-1",
        updateData: { definition: "x", deckId: "deck-999", status: "defined", capturedAt: "hacked" },
      });

      const patch = patchOf(fakes);
      assert.equal(patch.deckId, undefined);
      assert.equal(patch.capturedAt, undefined);
      // status IS set, but derived from the definition — not from the input.
      assert.equal(patch.status, "defined");
    });

    it("rejects an update with no editable fields", async () => {
      await assert.rejects(
        () => usecase.execute({ stagedWordId: "w1", userId: "user-1", updateData: { deckId: "x" } }),
        /Nothing to update/
      );
    });
  });

  describe("status follows the definition", () => {
    it("sets status to defined when a definition is written", async () => {
      const result = await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { definition: "To swindle." },
      });

      assert.equal(patchOf(fakes).status, "defined");
      assert.equal(result.status, "defined");
    });

    it("sets definedAt when a definition is written", async () => {
      await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { definition: "To swindle." },
      });

      assert.ok(patchOf(fakes).definedAt instanceof Date);
    });

    it("returns to pending when the definition is cleared", async () => {
      // Discarding a proposal must keep the capture, not delete it.
      fakes = makeFakes({ existing: { status: "defined", definition: "To swindle." } });
      usecase = new UpdateStagedWord(fakes);

      const result = await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { definition: "" },
      });

      assert.equal(patchOf(fakes).status, "pending");
      assert.equal(patchOf(fakes).definedAt, null);
      assert.equal(result.status, "pending");
    });

    it("does not touch status when only the word is edited", async () => {
      fakes = makeFakes({ existing: { status: "defined", definition: "To swindle." } });
      usecase = new UpdateStagedWord(fakes);

      await usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { word: "hornswoggle" },
      });

      assert.equal(patchOf(fakes).status, undefined);
    });

    it("does not touch status when only the AI extras are edited", async () => {
      fakes = makeFakes({ existing: { status: "defined", definition: "To swindle." } });
      usecase = new UpdateStagedWord(fakes);

      await usecase.execute({
        stagedWordId: "w1", userId: "user-1",
        updateData: { partOfSpeech: "verb", exampleSentence: "He swindled me." },
      });

      assert.equal(patchOf(fakes).status, undefined);
    });

    it("sets status once when definition and extras arrive together", async () => {
      // This is the shape the review modal sends: everything the user accepted.
      await usecase.execute({
        stagedWordId: "w1",
        userId: "user-1",
        updateData: {
          correctedWord: "hornswoggle",
          definition: "To swindle.",
          partOfSpeech: "verb",
          exampleSentence: "He hornswoggled me.",
        },
      });

      const patch = patchOf(fakes);
      assert.equal(patch.status, "defined");
      assert.equal(patch.correctedWord, "hornswoggle");
      assert.equal(patch.partOfSpeech, "verb");
      assert.equal(patch.exampleSentence, "He hornswoggled me.");
    });
  });

  describe("validation", () => {
    it("rejects a missing id", async () => {
      await assert.rejects(
        () => usecase.execute({ userId: "user-1", updateData: { word: "x" } }),
        /Staged word ID is required/
      );
    });

    it("rejects a missing user", async () => {
      await assert.rejects(
        () => usecase.execute({ stagedWordId: "w1", updateData: { word: "x" } }),
        /User is required/
      );
    });

    it("rejects an unknown word", async () => {
      fakes = makeFakes({ wordExists: false });
      usecase = new UpdateStagedWord(fakes);

      await assert.rejects(
        () => usecase.execute({ stagedWordId: "nope", userId: "user-1", updateData: { word: "x" } }),
        /Staged word not found/
      );
    });
  });

  describe("ownership", () => {
    it("refuses a word in someone else's deck", async () => {
      fakes = makeFakes({ deckOwner: "someone-else" });
      usecase = new UpdateStagedWord(fakes);

      await assert.rejects(
        () => usecase.execute({ stagedWordId: "w1", userId: "user-1", updateData: { word: "x" } }),
        /Forbidden: You cannot update this staged word/
      );
    });

    it("does not write when the deck is not the caller's", async () => {
      fakes = makeFakes({ deckOwner: "someone-else" });
      usecase = new UpdateStagedWord(fakes);

      await assert.rejects(() => usecase.execute({
        stagedWordId: "w1", userId: "user-1", updateData: { definition: "x" },
      }));

      assert.equal(fakes.stagedWordRepository.update.mock.callCount(), 0);
    });
  });
});
