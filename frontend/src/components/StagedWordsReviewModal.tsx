import { useEffect, useState } from "react";
import { Check, Sparkles, Wand2 } from "lucide-react";
import Modal from "./ui/Modal";
import Alert from "./ui/Alert";
import Badge from "./ui/Badge";
import Button from "./ui/Button";
import { Field, Input, Textarea } from "./ui/Field";
import type { DefinedWordResult } from "../types/stagedWord";

/** A proposal plus the local edits and the include/exclude choice. */
export type ReviewDraft = DefinedWordResult & {
  accepted: boolean;
  /** Whether the user took the AI's spelling correction. */
  useCorrection: boolean;
};

type Props = {
  open: boolean;
  drafts: ReviewDraft[];
  saving: boolean;
  skipped?: Array<{ id: string; error: string }>;
  onChange: (id: string, patch: Partial<ReviewDraft>) => void;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * Review step for AI definitions.
 *
 * Nothing reaches the database until Confirm: the modal edits the drafts in
 * place and the parent writes them back. Discarding a word returns it to
 * `pending` rather than deleting the capture, so losing a definition never
 * means losing the word.
 */
export default function StagedWordsReviewModal({
  open,
  drafts,
  saving,
  skipped,
  onChange,
  onConfirm,
  onClose,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Start with everything accepted — the common case is that the AI got it
  // right, and excluding is the exception.
  useEffect(() => {
    if (open) setExpandedId(null);
  }, [open]);

  const acceptedCount = drafts.filter((d) => d.accepted).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Review definitions"
      description="Edit anything that needs it, then save. Nothing is stored until you do."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            icon={<Check size={15} />}
            loading={saving}
            disabled={acceptedCount === 0}
            onClick={onConfirm}
          >
            {saving ? "Saving..." : `Save ${acceptedCount} word${acceptedCount === 1 ? "" : "s"}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {skipped && skipped.length > 0 && (
          <Alert tone="warning" title={`${skipped.length} word(s) could not be defined`}>
            <ul className="mt-1 list-disc pl-4">
              {skipped.map((s) => (
                <li key={s.id}>{s.error}</li>
              ))}
            </ul>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted">
            {acceptedCount} of {drafts.length} selected
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => drafts.forEach((d) => onChange(d.id, { accepted: true }))}>
              Select all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => drafts.forEach((d) => onChange(d.id, { accepted: false }))}>
              Select none
            </Button>
          </div>
        </div>

        <div className="grid gap-3">
          {drafts.map((draft) => {
            const expanded = expandedId === draft.id;
            const spellingChanged =
              draft.correctedWord && draft.correctedWord.toLowerCase() !== draft.word.toLowerCase();

            return (
              <div
                key={draft.id}
                className={`rounded-card border border-border p-4 transition-opacity ${
                  draft.accepted ? "bg-surface-raised" : "bg-surface-sunken opacity-60"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-primary"
                    checked={draft.accepted}
                    onChange={(e) => onChange(draft.id, { accepted: e.target.checked })}
                    aria-label={`Include ${draft.word}`}
                  />

                  <div className="min-w-0 flex-1">
                    {/* Captured word, and the correction when there is one. */}
                    <div className="flex flex-wrap items-center gap-2">
                      {spellingChanged ? (
                        <>
                          <span className="text-muted line-through">{draft.word}</span>
                          <span className="font-semibold text-foreground">{draft.correctedWord}</span>
                        </>
                      ) : (
                        <span className="font-semibold text-foreground">{draft.word}</span>
                      )}
                      {draft.partOfSpeech && <Badge tone="neutral">{draft.partOfSpeech}</Badge>}
                    </div>

                    {draft.context && (
                      <p className="mt-1 text-xs italic text-muted">“{draft.context}”</p>
                    )}

                    {/* Spelling correction needs an explicit opt-in: it is the
                        one change that alters what the user actually typed. */}
                    {spellingChanged && (
                      <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 cursor-pointer rounded border-border accent-primary"
                          checked={draft.useCorrection}
                          onChange={(e) => onChange(draft.id, { useCorrection: e.target.checked })}
                        />
                        Use the corrected spelling
                      </label>
                    )}

                    <Textarea
                      className="mt-2 min-h-[64px]"
                      value={draft.definition}
                      onChange={(e) => onChange(draft.id, { definition: e.target.value })}
                      aria-label={`Definition for ${draft.word}`}
                    />

                    {expanded ? (
                      <div className="mt-3 grid gap-3 border-t border-border pt-3">
                        <Field label="Part of speech">
                          {({ id }) => (
                            <Input
                              id={id}
                              value={draft.partOfSpeech}
                              onChange={(e) => onChange(draft.id, { partOfSpeech: e.target.value })}
                            />
                          )}
                        </Field>
                        <Field label="Example sentence">
                          {({ id }) => (
                            <Textarea
                              id={id}
                              className="min-h-[56px]"
                              value={draft.exampleSentence}
                              onChange={(e) => onChange(draft.id, { exampleSentence: e.target.value })}
                            />
                          )}
                        </Field>
                      </div>
                    ) : (
                      draft.exampleSentence && (
                        <p className="mt-1.5 text-xs text-muted">e.g. {draft.exampleSentence}</p>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : draft.id)}
                      className="mt-2 text-xs font-semibold text-primary hover:underline"
                    >
                      {expanded ? "Hide extras" : "Edit extras"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/** Icon re-exported so the panel can render its Define button consistently. */
export const DefineIcon = Wand2;
export const SparkleIcon = Sparkles;
