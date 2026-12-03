// /api/stagedWords.ts
import { http } from "./http";
import type {
  CreateStagedWordPayload,
  DefineStagedWordsResponse,
  PromoteStagedWordsResponse,
  StagedWord,
  UpdateStagedWordPayload,
} from "../types/stagedWord";

export async function getStagedWordsByDeck(
  deckId: string,
  params?: { status?: string }
): Promise<StagedWord[]> {
  const res = await http.get<StagedWord[]>(`/staged-words/deck/${deckId}`, { params });
  return res.data;
}

export async function createStagedWord(payload: CreateStagedWordPayload): Promise<StagedWord> {
  const res = await http.post<StagedWord>("/staged-words", payload);
  return res.data;
}

export async function updateStagedWord(
  id: string,
  payload: UpdateStagedWordPayload
): Promise<StagedWord> {
  const res = await http.put<StagedWord>(`/staged-words/${id}`, payload);
  return res.data;
}

export async function deleteStagedWord(id: string): Promise<void> {
  await http.delete(`/staged-words/${id}`);
}

/**
 * AI batch define. Does not persist — the response is proposals for review,
 * which are written back through `updateStagedWord` once accepted.
 *
 * The long timeout matches `api/ai.ts`: the model can spend 20s+ before
 * answering, and the backend itself allows up to 60s. Keeping the client above
 * that means a backend-side timeout surfaces as a proper error instead of a
 * client-side abort.
 */
const AI_REQUEST_TIMEOUT_MS = 120000;

export async function defineStagedWords(
  ids: string[],
  language: string
): Promise<DefineStagedWordsResponse> {
  const res = await http.post<DefineStagedWordsResponse>(
    "/staged-words/define",
    { ids, language },
    { timeout: AI_REQUEST_TIMEOUT_MS }
  );
  return res.data;
}

/** Turn staged words into flashcards and remove the staged rows. */
export async function promoteStagedWords(ids: string[]): Promise<PromoteStagedWordsResponse> {
  const res = await http.post<PromoteStagedWordsResponse>("/staged-words/promote", { ids });
  return res.data;
}
