import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionCtor = new () => SpeechRecognition;

export type UseSpeechRecognitionOptions = {
  /** Language to recognise. BCP-47, e.g. "en-US". */
  lang?: string;
  /**
   * Keep listening after a pause. Left off by default: the use case is saying a
   * single word, and continuous listening burns battery for nothing.
   */
  continuous?: boolean;
  /** Emit partial results while the user is still speaking. */
  interimResults?: boolean;
};

export type UseSpeechRecognitionResult = {
  supported: boolean;
  listening: boolean;
  /** The best transcript so far, final results only. */
  transcript: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
};

/**
 * Speech-to-text via the browser's built-in Web Speech API.
 *
 * Everything runs in the browser — no audio is sent to our backend, and no
 * server-side speech processing is involved. That keeps the Raspberry Pi out of
 * the loop entirely and costs nothing to run.
 *
 * Support check happens at call time rather than module load so server-side
 * rendering (or a test environment) does not explode on `window`.
 */
export function useSpeechRecognition(
  options: UseSpeechRecognitionOptions = {}
): UseSpeechRecognitionResult {
  const { lang = "en-US", continuous = false, interimResults = false } = options;

  const [transcript, setTranscript] = useState("");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  // Resolved once per render; cheap, and avoids touching `window` in an effect.
  const RecognitionCtor: SpeechRecognitionCtor | undefined =
    typeof window !== "undefined"
      ? window.SpeechRecognition ?? window.webkitSpeechRecognition
      : undefined;

  const supported = Boolean(RecognitionCtor);

  // Tear down on unmount so the mic is released if the user navigates away
  // mid-listen. Without this the browser keeps the recording indicator on.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const start = useCallback(() => {
    if (!RecognitionCtor) {
      setError("This browser does not support speech recognition.");
      return;
    }
    if (recognitionRef.current) {
      // Already listening — ignore rather than throwing InvalidStateError.
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = lang;
    recognition.continuous = continuous;
    recognition.interimResults = interimResults;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      // Take only final results: interim text changes as the user speaks and
      // would fight the user's own edits to the input.
      const finalText = Array.from({ length: event.results.length }, (_, i) => event.results[i])
        .filter((result) => result.isFinal)
        .map((result) => result[0].transcript)
        .join(" ")
        .trim();

      if (finalText) {
        setTranscript(finalText);
        setError(null);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      // "aborted" is what we get when we stop it ourselves; "no-speech" just
      // means the user stayed silent. Neither is worth surfacing.
      if (event.error === "aborted" || event.error === "no-speech") return;

      const messages: Record<string, string> = {
        "not-allowed": "Microphone access was denied.",
        "service-not-allowed": "Microphone access was denied.",
        "audio-capture": "No microphone was found.",
        network: "Speech recognition needs a network connection.",
      };
      setError(messages[event.error] ?? `Speech recognition failed (${event.error}).`);
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setError(null);
    setListening(true);

    try {
      recognition.start();
    } catch {
      // start() throws if it is already running; treat as a no-op.
      setListening(false);
      recognitionRef.current = null;
    }
  }, [RecognitionCtor, lang, continuous, interimResults]);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  const reset = useCallback(() => {
    setTranscript("");
    setError(null);
  }, []);

  return { supported, listening, transcript, error, start, stop, reset };
}
