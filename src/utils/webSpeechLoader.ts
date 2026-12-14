import { VoiceLanguageMode } from '../types/voice';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface WebSpeechController {
  stop: () => void;
  abort: () => void;
}

export interface StartWebSpeechOptions {
  lang: VoiceLanguageMode;
  onStart?: () => void;
  onResult: (transcript: string) => void;
  onPermissionDenied?: (message: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isWebSpeechSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

/**
 * Dynamically loaded optional Web Speech API wrapper.
 * Kept strictly in its own module so initial app bundles pay zero bytes when
 * `webSpeechMicEnabled` is OFF (the default).
 */
export function startWebSpeechCapture(options: StartWebSpeechOptions): WebSpeechController | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    options.onError?.(
      'This browser does not support Web Speech API voice capture. Use your keyboard mic to dictate directly into the text box.',
    );
    return null;
  }

  try {
    const rec = new Ctor();
    rec.lang = options.lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      options.onStart?.();
    };

    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript || '';
      if (text.trim()) {
        options.onResult(text.trim());
      } else {
        options.onError?.(
          'Speech was unclear. Please try again or dictate using your keyboard mic.',
        );
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        options.onPermissionDenied?.(
          'Microphone access was denied by the browser. Allow microphone permission in browser settings or use your keyboard mic in the text box.',
        );
      } else if (event.error === 'network') {
        options.onError?.(
          'Browser speech recognition service is unavailable offline. Dictate with your keyboard mic or type directly in the text box.',
        );
      } else {
        options.onError?.(
          `Speech recognition stopped (${event.error}). Cart was not modified.`,
        );
      }
    };

    rec.onend = () => {
      options.onEnd?.();
    };

    rec.start();
    return {
      stop: () => rec.stop(),
      abort: () => rec.abort(),
    };
  } catch {
    options.onError?.('Unable to start browser microphone capture. Cart was not modified.');
    return null;
  }
}
