import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Mic, Plus, Sparkles, Trash2 } from "lucide-react";
import Card from "./ui/Card";
import Alert from "./ui/Alert";
import Badge from "./ui/Badge";
import Button from "./ui/Button";
import { Field, Input, Select, Textarea } from "./ui/Field";
import { EmptyState } from "./ui/States";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition";
import {
  createStagedWord,
  defineStagedWords,
  deleteStagedWord,
  getStagedWordsByDeck,
  promoteStagedWords,
  updateStagedWord,
} from "../api/stagedWords";
import type { Flashcard } from "../types/flashcard";
import type { StagedWord } from "../types/stagedWord";
import StagedWordsReviewModal from "./StagedWordsReviewModal";
import type { ReviewDraft } from "./StagedWordsReviewModal";

const LANGUAGE_STORAGE_KEY = "stagedWordLanguage";

const LANGUAGES = [
  { value: "english", label: "English" },
  { value: "vietnamese", label: "Tiếng Việt" },
  { value: "japanese", label: "日本語" },
  { value: "korean", label: "한국어" },
  { value: "chinese", label: "中文" },
  { value: "french", label: "Français" },
  { value: "spanish", label: "Español" },
];

/** Read the remembered definition language, guarded like the other storage keys. */
function readStoredLanguage(): string {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY) || "english";
  } catch {
    return "english";
  }
}

function extractErrorMessage(e: unknown, fallback: string): string {
  if (
    typeof e === "object" &&
    e &&
    "response" in e &&
    typeof (e as { response?: { data?: { message?: string } } }).response?.data?.message === "string"
  ) {
    return (e as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;
  }
  return fallback;
}

type Props = {
  deckId: string;
  /** The deck's existing cards, used for the duplicate hint and to grow the deck in place. */
  cards: Flashcard[];
  onCardsCreated: (cards: Flashcard[]) => void;
};

/**
 * Word Inbox: capture words into a deck during a session, then define and
 * promote them in a batch once the session is over.
 *
 * Kept out of FlashcardStudyPage so that page stays readable, and because this
 * panel owns a fair amount of state of its own.
 */
export default function StagedWordsPanel({ deckId, cards, onCardsCreated }: Props) {
  const [words, setWords] = useState<StagedWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [word, setWord] = useState("");
  const [context, setContext] = useState("");
  const [saving, setSaving] = useState(false);
  const wordRef = useRef<HTMLInputElement>(null);

  // Speech-to-text. Runs entirely in the browser; nothing is uploaded. The
  // transcript lands in the word input as editable text — recognition is
  // approximate, so the user always confirms before saving.
  const speech = useSpeechRecognition({ lang: "en-US" });

  const [language, setLanguage] = useState(readStoredLanguage);
  const [defining, setDefining] = useState(false);
  const [promoting, setPromoting] = useState(false);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [drafts, setDrafts] = useState<ReviewDraft[]>([]);
  const [skipped, setSkipped] = useState<Array<{ id: string; error: string }> | undefined>();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContext, setEditingContext] = useState("");

  async function loadWords() {
    if (!deckId) return;
    setLoading(true);
    try {
      setWords(await getStagedWordsByDeck(deckId));
      setError(null);
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not load staged words."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId]);

  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      /* storage unavailable — the choice still applies for this session */
    }
  }, [language]);

  const pendingWords = useMemo(() => words.filter((w) => w.status === "pending"), [words]);

  // Copy each finished transcript into the word input. Done in an effect rather
  // than writing state during recognition so the user can freely edit the text
  // afterwards without it being overwritten mid-typing.
  useEffect(() => {
    if (speech.transcript) {
      setWord(speech.transcript);
    }
  }, [speech.transcript]);

  /**
   * Duplicate hint. Not a block: the user may genuinely want a second card with
   * different context. Both lists are already loaded, so this costs no request.
   */
  const duplicateHint = useMemo(() => {
    const typed = word.trim().toLowerCase();
    if (!typed) return null;

    const inStaging = words.some(
      (w) => w.word.toLowerCase() === typed || w.correctedWord?.toLowerCase() === typed
    );
    if (inStaging) return "Already staged in this deck.";

    const onCard = cards.some((c) => c.frontText.trim().toLowerCase() === typed);
    if (onCard) return "Already a card in this deck.";

    return null;
  }, [word, words, cards]);

  /** Append the new row without refetching — same reasoning as the deck page. */
  async function handleCapture(e: React.FormEvent) {
    e.preventDefault();
    if (!word.trim() || !deckId) return;

    try {
      setSaving(true);
      setError(null);
      setNotice(null);

      const created = await createStagedWord({
        deckId,
        word: word.trim(),
        context: context.trim() || null,
      });

      setWords((prev) => [created, ...prev]);
      setWord("");
      setContext("");
      speech.reset();
      wordRef.current?.focus();
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not save the word."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      setError(null);
      await deleteStagedWord(id);
      setWords((prev) => prev.filter((w) => w.id !== id));
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not delete the word."));
    }
  }

  async function saveContext(id: string) {
    try {
      setError(null);
      const updated = await updateStagedWord(id, { context: editingContext.trim() || null });
      setWords((prev) => prev.map((w) => (w.id === id ? updated : w)));
      setEditingId(null);
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not update the word."));
    }
  }

  async function handleDefine() {
    if (pendingWords.length === 0) return;

    try {
      setDefining(true);
      setError(null);
      setNotice(null);

      const res = await defineStagedWords(
        pendingWords.map((w) => w.id),
        language
      );

      const nextDrafts: ReviewDraft[] = res.results.map((r) => ({
        ...r,
        accepted: true,
        useCorrection: Boolean(
          r.correctedWord && r.correctedWord.toLowerCase() !== r.word.toLowerCase()
        ),
      }));

      if (nextDrafts.length === 0) {
        setSkipped(res.skipped);
        setError("The AI returned no definitions. Try again, or define fewer words at once.");
        return;
      }

      setDrafts(nextDrafts);
      setSkipped(res.skipped);
      setReviewOpen(true);
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not define the words."));
    } finally {
      setDefining(false);
    }
  }

  function updateDraft(id: string, patch: Partial<ReviewDraft>) {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  /**
   * Persist the accepted definitions, then promote them.
   *
   * Two steps on purpose: `define` never writes, so the reviewed definitions
   * have to be saved back before a word becomes promotable. Words the user
   * excluded are returned to `pending` rather than deleted.
   */
  async function handleConfirmReview() {
    const accepted = drafts.filter((d) => d.accepted);
    const rejected = drafts.filter((d) => !d.accepted);

    try {
      setPromoting(true);
      setError(null);

      for (const draft of accepted) {
        const updated = await updateStagedWord(draft.id, {
          definition: draft.definition,
          partOfSpeech: draft.partOfSpeech,
          exampleSentence: draft.exampleSentence,
          correctedWord: draft.useCorrection ? draft.correctedWord : draft.word,
        });
        setWords((prev) => prev.map((w) => (w.id === draft.id ? updated : w)));
      }

      // Excluding a proposal must not lose the capture.
      await Promise.all(
        rejected.map((draft) => updateStagedWord(draft.id, { definition: "" }))
      );

      const res = await promoteStagedWords(accepted.map((d) => d.id));

      // Only the rows the backend actually promoted are gone; anything it
      // skipped (a word whose definition turned out empty) must stay in the
      // list, otherwise the UI and the database disagree.
      const skippedIds = new Set((res.skipped ?? []).map((s) => s.id));
      const promotedIds = new Set(accepted.map((d) => d.id).filter((id) => !skippedIds.has(id)));

      if (res.cards.length > 0) {
        onCardsCreated(res.cards as unknown as Flashcard[]);
      }
      setWords((prev) => prev.filter((w) => !promotedIds.has(w.id)));

      setReviewOpen(false);
      setDrafts([]);
      setSkipped(undefined);

      const skippedNote =
        skippedIds.size > 0 ? ` ${skippedIds.size} could not be added.` : "";
      const rejectedNote = rejected.length > 0 ? ` ${rejected.length} kept as pending.` : "";

      setNotice(
        `Added ${res.promoted} card${res.promoted === 1 ? "" : "s"} to this deck.` +
          skippedNote +
          rejectedNote
      );
    } catch (e: unknown) {
      setError(extractErrorMessage(e, "Could not save the definitions."));
    } finally {
      setPromoting(false);
    }
  }

  return (
    // Wrapped in a single element so the whole panel occupies one grid cell
    // when it is placed side by side with another panel.
    <div className="grid gap-4">
      <Card>
        <h2 className="mb-1.5 flex items-center gap-2 font-semibold text-foreground">
          <Sparkles size={17} className="text-primary" />
          New words
          {pendingWords.length > 0 && <Badge tone="primary">{pendingWords.length}</Badge>}
        </h2>

        {/* This panel and "Add a card" both put words into the deck, so the
            difference needs stating: one is a one-second capture, the other a
            finished card. Without this the two read as two steps of one flow. */}
        <p className="mb-3 text-xs text-muted">
          Save a word now, define it later — the AI fills in meaning, then you review
          and add it as a card. Use <span className="font-medium text-foreground">Add a card</span>{" "}
          below when you already know both sides.
        </p>

        <form onSubmit={handleCapture} className="grid gap-3">
          <Field
            label="Word"
            hint={
              speech.listening
                ? "Listening — say the word, then press stop."
                : duplicateHint ?? "Misspellings are fine — AI corrects them later."
            }
            error={speech.error}
          >
            {({ id, describedBy }) => (
              <div className="flex gap-2">
                <Input
                  id={id}
                  ref={wordRef}
                  aria-describedby={describedBy}
                  value={word}
                  onChange={(e) => setWord(e.target.value)}
                  placeholder="e.g. ornery"
                  autoComplete="off"
                  className="flex-1"
                />

                {/* Hidden entirely where the browser has no Web Speech API
                    (Firefox, some iOS browsers) rather than shown disabled —
                    a dead button invites repeated clicking. The OS keyboard's
                    own dictation still works there. */}
                {speech.supported && (
                  <Button
                    type="button"
                    variant={speech.listening ? "danger" : "secondary"}
                    onClick={() => (speech.listening ? speech.stop() : speech.start())}
                    disabled={saving}
                    aria-label={speech.listening ? "Stop listening" : "Dictate the word"}
                    title={speech.listening ? "Stop listening" : "Dictate the word"}
                    className="!px-3"
                  >
                    <Mic size={16} className={speech.listening ? "animate-pulse" : ""} />
                  </Button>
                )}
              </div>
            )}
          </Field>

          <Field label="Context" hint="Optional. Helps the AI pick the right sense.">
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                className="min-h-[52px]"
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="The sentence it appeared in"
              />
            )}
          </Field>

          <Button type="submit" icon={<Plus size={15} />} loading={saving} fullWidth>
            {saving ? "Saving..." : "Add word"}
          </Button>
        </form>
      </Card>

      {(error || notice) && (
        <div className="grid gap-2">
          {error && <Alert tone="danger">{error}</Alert>}
          {notice && <Alert tone="success">{notice}</Alert>}
        </div>
      )}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-foreground">
            Staged {words.length > 0 && <span className="text-muted">({words.length})</span>}
          </h3>
          {pendingWords.length > 0 && (
            <Button
              size="sm"
              icon={defining ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              disabled={defining || promoting}
              onClick={() => void handleDefine()}
            >
              {defining ? "Defining..." : `Define ${pendingWords.length}`}
            </Button>
          )}
        </div>

        {pendingWords.length > 0 && (
          <div className="mb-3">
            <Field label="Define in">
              {({ id }) => (
                <Select
                  id={id}
                  value={language}
                  disabled={defining}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted">Loading...</p>
        ) : words.length === 0 ? (
          <EmptyState
            icon={<Sparkles size={22} />}
            title="No words yet"
            description="Add one above when you hit an unfamiliar word."
          />
        ) : (
          <ul className="scrollbar-slim grid max-h-[340px] gap-2 overflow-y-auto pr-1">
            {words.map((w) => (
              <li
                key={w.id}
                className="rounded-control border border-border bg-surface-sunken px-3 py-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">
                        {w.correctedWord || w.word}
                      </span>
                      {w.status === "defined" ? (
                        <Badge tone="success" icon={<Check size={10} />}>
                          defined
                        </Badge>
                      ) : (
                        <Badge tone="neutral">pending</Badge>
                      )}
                    </div>

                    {editingId === w.id ? (
                      <div className="mt-1.5 grid gap-1.5">
                        <Textarea
                          className="min-h-[48px] text-xs"
                          value={editingContext}
                          onChange={(e) => setEditingContext(e.target.value)}
                          aria-label="Context"
                        />
                        <div className="flex gap-1.5">
                          <Button size="sm" onClick={() => void saveContext(w.id)}>
                            Save
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => setEditingId(null)}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(w.id);
                          setEditingContext(w.context ?? "");
                        }}
                        className="mt-0.5 block w-full truncate text-left text-xs text-muted hover:text-foreground"
                      >
                        {w.context ? `“${w.context}”` : "Add context"}
                      </button>
                    )}

                    {w.status === "defined" && w.definition && (
                      <p className="mt-1 line-clamp-2 text-xs text-foreground">{w.definition}</p>
                    )}
                  </div>

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDelete(w.id)}
                    aria-label={`Delete ${w.word}`}
                    className="!px-1.5"
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {words.some((w) => w.status === "defined") && (
          <div className="mt-3 border-t border-border pt-3">
            <Button
              size="sm"
              variant="secondary"
              fullWidth
              icon={<Check size={14} />}
              loading={promoting}
              disabled={defining}
              onClick={() => {
                const defined = words.filter((w) => w.status === "defined");
                setDrafts(
                  defined.map((w) => ({
                    id: w.id,
                    word: w.word,
                    context: w.context ?? null,
                    correctedWord: w.correctedWord ?? w.word,
                    definition: w.definition ?? "",
                    partOfSpeech: w.partOfSpeech ?? "",
                    exampleSentence: w.exampleSentence ?? "",
                    language: w.definitionLanguage ?? language,
                    accepted: true,
                    useCorrection: Boolean(w.correctedWord),
                  }))
                );
                setSkipped(undefined);
                setReviewOpen(true);
              }}
            >
              Review &amp; add {words.filter((w) => w.status === "defined").length} to deck
            </Button>
          </div>
        )}
      </Card>

      <StagedWordsReviewModal
        open={reviewOpen}
        drafts={drafts}
        saving={promoting}
        skipped={skipped}
        onChange={updateDraft}
        onConfirm={() => void handleConfirmReview()}
        onClose={() => {
          if (!promoting) {
            setReviewOpen(false);
            setDrafts([]);
          }
        }}
      />
    </div>
  );
}
