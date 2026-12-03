export type StagedWordStatus = "pending" | "defined";

/**
 * A vocabulary word captured into a deck but not yet a flashcard.
 *
 * `word` is what the user typed and may be misspelled; `correctedWord` is the
 * AI's fix and is kept beside it rather than replacing it, so nothing the user
 * typed is lost.
 */
export interface StagedWord {
  id: string;
  deckId: string;
  word: string;
  context?: string | null;
  status: StagedWordStatus;
  correctedWord?: string | null;
  definition?: string | null;
  partOfSpeech?: string | null;
  exampleSentence?: string | null;
  definitionLanguage?: string | null;
  capturedAt: string;
  definedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateStagedWordPayload {
  deckId: string;
  word: string;
  context?: string | null;
}

export interface UpdateStagedWordPayload {
  word?: string;
  context?: string | null;
  correctedWord?: string | null;
  definition?: string | null;
  partOfSpeech?: string | null;
  exampleSentence?: string | null;
}

/** One AI proposal, as returned by `define`. Nothing is saved until it is sent back. */
export interface DefinedWordResult {
  id: string;
  word: string;
  context?: string | null;
  correctedWord: string;
  definition: string;
  partOfSpeech: string;
  exampleSentence: string;
  language: string;
}

export interface DefineStagedWordsResponse {
  results: DefinedWordResult[];
  requested: number;
  defined: number;
  skipped?: Array<{ id: string; error: string }>;
  model?: string;
  usage?: Record<string, unknown>;
}

export interface PromoteStagedWordsResponse {
  promoted: number;
  cards: Array<{ id: string; frontText: string; backText: string; order: number }>;
  skipped?: Array<{ id: string; error: string }>;
}
