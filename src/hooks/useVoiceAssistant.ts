'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { prepareTextForSpeech, splitIntoSpeechChunks } from '@/lib/voiceUtils';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const STORAGE_KEYS = {
  voiceURI: 'fittrack_voice_uri',
  rate: 'fittrack_voice_rate',
  muted: 'fittrack_voice_muted',
} as const;

const UNCLEAR_SPEECH_MESSAGE = "Sorry, I didn't catch that. Could you repeat?";

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export interface UseVoiceAssistantOptions {
  /** Calls the existing text agent and returns its reply text. */
  onSendToAgent: (userText: string) => Promise<string>;
  /** Optional callback to mirror live spoken text into a controlled text input. */
  onTranscriptUpdate?: (transcript: string) => void;
  /** Milliseconds of silence after speech before auto-sending (default: 1500ms). */
  pauseDelayMs?: number;
  lang?: string;
}

/**
 * Manages browser Web Speech API (SpeechRecognition + SpeechSynthesis)
 * with pause-to-autosend, manual send support, and anti-echo protection.
 */
export function useVoiceAssistant({
  onSendToAgent,
  onTranscriptUpdate,
  pauseDelayMs = 1500,
  lang = 'en-IN',
}: UseVoiceAssistantOptions) {
  const isClient = useIsClient();
  const sttSupported = isClient ? Boolean(getSpeechRecognitionCtor()) : true;
  const ttsSupported = isClient ? 'speechSynthesis' in window : true;

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(STORAGE_KEYS.voiceURI) ?? '';
    } catch {
      return '';
    }
  });

  const [speechRate, setSpeechRate] = useState<number>(() => {
    if (typeof window === 'undefined') return 1.1;
    try {
      const saved = Number.parseFloat(localStorage.getItem(STORAGE_KEYS.rate) ?? '');
      return !Number.isNaN(saved) && saved >= 0.6 && saved <= 1.75 ? saved : 1.1;
    } catch {
      return 1.1;
    }
  });

  const [isMuted, setIsMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(STORAGE_KEYS.muted) === 'true';
    } catch {
      return false;
    }
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalTranscriptRef = useRef('');
  const latestTranscriptRef = useRef('');
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressOnEndRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const speakSessionIdRef = useRef(0);
  const resumeListeningAfterSpeakRef = useRef(false);
  const startListeningRef = useRef<() => void>(() => {});

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }, []);

  // Load system voices (Chrome populates them asynchronously via voiceschanged)
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const allVoices = window.speechSynthesis.getVoices();
      if (allVoices.length === 0) return;

      const normalizeLang = (l: string) => l.replace('_', '-').toLowerCase();
      const indianVoices = allVoices.filter((v) => {
        const l = normalizeLang(v.lang);
        return l === 'en-in' || l === 'hi-in';
      });

      const list =
        indianVoices.length > 0
          ? indianVoices
          : allVoices.filter((v) => {
              const l = normalizeLang(v.lang);
              return l.startsWith('en') || l.startsWith('hi');
            });

      setVoices(list.length > 0 ? list : allVoices);
      setSelectedVoiceURI((prev) => {
        if (prev && list.some((v) => v.voiceURI === prev)) return prev;
        const defaultVoice =
          list.find((v) => normalizeLang(v.lang) === 'en-in') ??
          list.find((v) => normalizeLang(v.lang) === 'hi-in') ??
          list[0] ??
          allVoices[0];
        return defaultVoice?.voiceURI ?? '';
      });
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  const updateVoiceURI = useCallback((uri: string) => {
    setSelectedVoiceURI(uri);
    try {
      localStorage.setItem(STORAGE_KEYS.voiceURI, uri);
    } catch {}
  }, []);

  const updateSpeechRate = useCallback((rate: number) => {
    const clamped = Math.min(1.75, Math.max(0.6, rate));
    setSpeechRate(clamped);
    try {
      localStorage.setItem(STORAGE_KEYS.rate, String(clamped));
    } catch {}
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEYS.muted, String(next));
      } catch {}
      if (next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        speakSessionIdRef.current += 1;
        isSpeakingRef.current = false;
        window.speechSynthesis.cancel();
        setVoiceState((state) => (state === 'speaking' ? 'idle' : state));
      }
      return next;
    });
  }, []);

  const stopRecognitionSilently = useCallback(() => {
    clearPauseTimer();
    if (!recognitionRef.current) return;
    suppressOnEndRef.current = true;
    try {
      recognitionRef.current.abort();
    } catch {
      // Ignore if recognition already ended
    }
    recognitionRef.current = null;
  }, [clearPauseTimer]);

  const stopSpeaking = useCallback(() => {
    speakSessionIdRef.current += 1;
    isSpeakingRef.current = false;
    resumeListeningAfterSpeakRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, []);

  const speak = useCallback(
    (rawText: string, options?: { bypassClean?: boolean }) => {
      if (isMuted || !ttsSupported || typeof window === 'undefined') {
        setVoiceState('idle');
        return;
      }

      const textToSpeak = options?.bypassClean
        ? rawText
        : prepareTextForSpeech(rawText);
      const chunks = splitIntoSpeechChunks(textToSpeak);

      if (chunks.length === 0) {
        setVoiceState('idle');
        return;
      }

      // Prevent the assistant from listening to its own voice
      if (recognitionRef.current) {
        resumeListeningAfterSpeakRef.current = true;
        stopRecognitionSilently();
      }

      window.speechSynthesis.cancel();
      const sessionId = ++speakSessionIdRef.current;
      isSpeakingRef.current = true;
      setVoiceState('speaking');

      const chosenVoice = voices.find((v) => v.voiceURI === selectedVoiceURI) ?? null;

      const speakChunkAt = (index: number) => {
        if (sessionId !== speakSessionIdRef.current) return;

        if (index >= chunks.length) {
          isSpeakingRef.current = false;
          setVoiceState('idle');
          if (resumeListeningAfterSpeakRef.current) {
            resumeListeningAfterSpeakRef.current = false;
            startListeningRef.current();
          }
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        if (chosenVoice) utterance.voice = chosenVoice;
        utterance.lang = chosenVoice?.lang ?? lang;
        utterance.rate = speechRate;

        utterance.onend = () => speakChunkAt(index + 1);
        utterance.onerror = () => {
          if (sessionId !== speakSessionIdRef.current) return;
          isSpeakingRef.current = false;
          setVoiceState('idle');
        };

        window.speechSynthesis.speak(utterance);
      };

      speakChunkAt(0);
    },
    [isMuted, ttsSupported, voices, selectedVoiceURI, lang, speechRate, stopRecognitionSilently]
  );

  const handleFinalSpeech = useCallback(
    async (transcript: string) => {
      const trimmed = transcript.trim();
      setInterimTranscript('');

      if (!trimmed) {
        setErrorMessage(UNCLEAR_SPEECH_MESSAGE);
        speak(UNCLEAR_SPEECH_MESSAGE, { bypassClean: true });
        return;
      }

      setVoiceState('thinking');
      setErrorMessage(null);

      try {
        const reply = await onSendToAgent(trimmed);
        if (reply && !isMuted) {
          speak(reply);
        } else {
          setVoiceState('idle');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach the fitness coach.';
        setErrorMessage(msg);
        setVoiceState('idle');
      }
    },
    [onSendToAgent, isMuted, speak]
  );

  /** Stops listening and immediately submits either the spoken transcript or an edited text override. */
  const submitCurrentTranscript = useCallback(
    (overrideText?: string) => {
      const textToSend = (overrideText ?? latestTranscriptRef.current).trim();
      stopRecognitionSilently();
      finalTranscriptRef.current = '';
      latestTranscriptRef.current = '';
      setInterimTranscript('');
      onTranscriptUpdate?.('');
      void handleFinalSpeech(textToSend);
    },
    [stopRecognitionSilently, onTranscriptUpdate, handleFinalSpeech]
  );

  /** Cancels active listening without sending anything to the agent. */
  const cancelListening = useCallback(() => {
    stopRecognitionSilently();
    finalTranscriptRef.current = '';
    latestTranscriptRef.current = '';
    setInterimTranscript('');
    setErrorMessage(null);
    onTranscriptUpdate?.('');
    setVoiceState('idle');
  }, [stopRecognitionSilently, onTranscriptUpdate]);

  const schedulePauseAutoSend = useCallback(
    (delayMs: number) => {
      clearPauseTimer();
      pauseTimerRef.current = setTimeout(() => {
        pauseTimerRef.current = null;
        if (latestTranscriptRef.current.trim()) {
          submitCurrentTranscript();
        } else {
          stopRecognitionSilently();
          void handleFinalSpeech('');
        }
      }, delayMs);
    },
    [clearPauseTimer, submitCurrentTranscript, stopRecognitionSilently, handleFinalSpeech]
  );

  const startListening = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      setErrorMessage('Voice input is not supported in this browser. You can still use text chat.');
      return;
    }

    // Automatically stop speaking if the user starts talking again
    if (isSpeakingRef.current) {
      stopSpeaking();
    }

    clearPauseTimer();
    setErrorMessage(null);
    setInterimTranscript('');
    finalTranscriptRef.current = '';
    latestTranscriptRef.current = '';
    suppressOnEndRef.current = false;

    const recognition = new RecognitionCtor();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalPart = '';
      let interimPart = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const phrase = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalPart += `${phrase} `;
        } else {
          interimPart += phrase;
        }
      }

      if (finalPart) {
        finalTranscriptRef.current += finalPart;
      }

      const liveText = (finalTranscriptRef.current + interimPart).trim();
      latestTranscriptRef.current = liveText;
      setInterimTranscript(liveText);
      onTranscriptUpdate?.(liveText);

      // Reset pause timer on every spoken phrase; auto-send after pauseDelayMs of silence
      if (liveText) {
        schedulePauseAutoSend(pauseDelayMs);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === 'aborted') {
        return;
      }

      clearPauseTimer();
      suppressOnEndRef.current = true;

      switch (event.error) {
        case 'not-allowed':
        case 'service-not-allowed':
          setErrorMessage('Microphone access was denied. Please allow mic permissions in your browser.');
          break;
        case 'no-speech':
          setErrorMessage(UNCLEAR_SPEECH_MESSAGE);
          speak(UNCLEAR_SPEECH_MESSAGE, { bypassClean: true });
          return;
        case 'network':
          setErrorMessage('Network error during speech recognition. Check your connection and try again.');
          break;
        default:
          setErrorMessage(`Voice input error (${event.error}). Please try again.`);
      }

      setInterimTranscript('');
      setVoiceState('idle');
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      if (suppressOnEndRef.current) {
        suppressOnEndRef.current = false;
        return;
      }

      // If browser ended recognition early after speech, still give ~1.2s before auto-sending
      if (latestTranscriptRef.current.trim()) {
        if (!pauseTimerRef.current) {
          schedulePauseAutoSend(Math.min(pauseDelayMs, 1200));
        }
      } else {
        setErrorMessage(UNCLEAR_SPEECH_MESSAGE);
        speak(UNCLEAR_SPEECH_MESSAGE, { bypassClean: true });
      }
    };

    recognitionRef.current = recognition;
    setVoiceState('listening');

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setVoiceState('idle');
      setErrorMessage('Could not start the microphone. Please try again.');
    }
  }, [
    lang,
    pauseDelayMs,
    stopSpeaking,
    clearPauseTimer,
    onTranscriptUpdate,
    schedulePauseAutoSend,
    speak,
  ]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const toggleListening = useCallback(() => {
    if (voiceState === 'listening') {
      if (latestTranscriptRef.current.trim()) {
        submitCurrentTranscript();
      } else {
        cancelListening();
      }
      return;
    }

    if (voiceState === 'thinking') return;
    startListening();
  }, [voiceState, submitCurrentTranscript, cancelListening, startListening]);

  useEffect(() => {
    return () => {
      stopRecognitionSilently();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopRecognitionSilently]);

  return {
    voiceState,
    interimTranscript,
    errorMessage,
    sttSupported,
    ttsSupported,
    voices,
    selectedVoiceURI,
    speechRate,
    isMuted,
    toggleListening,
    submitCurrentTranscript,
    cancelListening,
    stopSpeaking,
    speak,
    toggleMute,
    updateVoiceURI,
    updateSpeechRate,
  };
}
