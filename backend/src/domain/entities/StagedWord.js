// src/domain/entities/StagedWord.js
const BaseEntity = require("./BaseEntity");
const STAGED_WORD_STATUS_ENUM = require("../constants/staged_word_status_enum");

/**
 * A vocabulary word captured during a game or film, held in a deck until it is
 * promoted into a real flashcard.
 *
 * Only `deckId` and `word` are required at capture time: the whole point is that
 * saving takes a second, so nothing is asked of the user that the AI can fill in
 * later. Consequently `word` may well be misspelled — the AI step corrects it
 * into `correctedWord`, which is kept beside the original rather than replacing
 * it, so nothing the user typed is lost.
 */
class StagedWord extends BaseEntity {
  constructor(data) {
    super(data);

    this.deckId = data.deckId;
    this.word = data.word;
    this.context = data.context || null;

    this.status = data.status || STAGED_WORD_STATUS_ENUM.PENDING;

    // AI-filled fields. `correctedWord` sits beside `word` on purpose.
    this.correctedWord = data.correctedWord || null;
    this.definition = data.definition || null;
    this.partOfSpeech = data.partOfSpeech || null;
    this.exampleSentence = data.exampleSentence || null;
    this.definitionLanguage = data.definitionLanguage || null;

    this.capturedAt = data.capturedAt || new Date();
    this.definedAt = data.definedAt || null;

    this.validate();
  }

  validate() {
    if (!this.word || this.word.trim() === "") {
      throw new Error("Word cannot be empty.");
    }
    if (!this.deckId) {
      throw new Error("Deck is required.");
    }
  }

  isPending() {
    return this.status === STAGED_WORD_STATUS_ENUM.PENDING;
  }

  /** A word can only become a card once the AI has produced a definition. */
  isReadyToPromote() {
    return this.status === STAGED_WORD_STATUS_ENUM.DEFINED && Boolean(this.definition?.trim());
  }

  /** The word to put on the front of the card, preferring the AI's correction. */
  getDisplayWord() {
    return this.correctedWord?.trim() || this.word.trim();
  }

  /**
   * The back of the resulting card: the definition, then the optional extras.
   *
   * Fixed order so every card looks the same regardless of which extras the AI
   * happened to return, and empty parts are omitted rather than leaving gaps.
   */
  buildCardBack() {
    const parts = [this.definition?.trim()].filter(Boolean);

    const extras = [];
    if (this.exampleSentence?.trim()) extras.push(`e.g. ${this.exampleSentence.trim()}`);
    if (this.partOfSpeech?.trim()) extras.push(this.partOfSpeech.trim());

    if (extras.length > 0) {
      parts.push(extras.join("\n"));
    }

    return parts.join("\n\n");
  }

  /** Record an AI definition. Does not persist — the repository does that. */
  applyDefinition({ correctedWord, definition, partOfSpeech, exampleSentence, language }) {
    this.correctedWord = correctedWord?.trim() || null;
    this.definition = definition?.trim() || null;
    this.partOfSpeech = partOfSpeech?.trim() || null;
    this.exampleSentence = exampleSentence?.trim() || null;
    this.definitionLanguage = language || this.definitionLanguage;
    this.status = this.definition ? STAGED_WORD_STATUS_ENUM.DEFINED : STAGED_WORD_STATUS_ENUM.PENDING;
    this.definedAt = this.definition ? new Date() : null;
  }

  /** Drop a rejected proposal, keeping the capture. */
  resetToPending() {
    this.status = STAGED_WORD_STATUS_ENUM.PENDING;
  }
}

module.exports = StagedWord;
