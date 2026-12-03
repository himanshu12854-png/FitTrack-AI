'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  MicOff,
  Square,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Send,
  X,
} from 'lucide-react';
import { VoiceState } from '@/hooks/useVoiceAssistant';
import VoiceAssistantOrb from '@/components/ui/VoiceAssistantOrb';

interface VoiceAssistantControlsProps {
  voiceState: VoiceState;
  interimTranscript: string;
  errorMessage: string | null;
  sttSupported: boolean;
  ttsSupported: boolean;
  voices: SpeechSynthesisVoice[];
  selectedVoiceURI: string;
  speechRate: number;
  isMuted: boolean;
  onToggleListening: () => void;
  onSubmitNow: () => void;
  onCancelListening: () => void;
  onStopSpeaking: () => void;
  onToggleMute: () => void;
  onVoiceChange: (uri: string) => void;
  onRateChange: (rate: number) => void;
}

const STATE_LABELS: Record<VoiceState, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

/**
 * Crisp floating speaker pop-up with a 3D wireframe orb on a pure white stage.
 * Renders without backdrop blur or text-layer bobbing so typography stays sharp.
 */
export function FloatingSpeakerPopup({
  voiceState,
  interimTranscript,
  errorMessage,
  onSubmitNow,
  onCancelListening,
  onStopSpeaking,
}: Pick<
  VoiceAssistantControlsProps,
  | 'voiceState'
  | 'interimTranscript'
  | 'errorMessage'
  | 'onSubmitNow'
  | 'onCancelListening'
  | 'onStopSpeaking'
>) {
  const isVisible = voiceState !== 'idle' || Boolean(errorMessage);
  const isListening = voiceState === 'listening';
  const isThinking = voiceState === 'thinking';
  const isSpeaking = voiceState === 'speaking';

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="floating-speaker-popup"
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="pointer-events-none absolute bottom-[126px] sm:bottom-[132px] left-1/2 -translate-x-1/2 z-20 w-[calc(100%-1.5rem)] max-w-lg"
        >
          <div
            className={`pointer-events-auto rounded-2xl bg-white border p-3.5 sm:p-4 shadow-[0_14px_38px_-10px_rgba(15,23,42,0.18)] ${
              isListening
                ? 'border-indigo-200'
                : isSpeaking
                  ? 'border-violet-200'
                  : isThinking
                    ? 'border-slate-200'
                    : 'border-rose-200'
            }`}
          >
            <div className="flex items-center gap-3.5">
              {/* Crisp 3D Voice Assistant Orb on Pure White Background */}
              <VoiceAssistantOrb voiceState={voiceState} size={68} />

              {/* Status & Live Transcript */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      isListening
                        ? 'bg-blue-600'
                        : isSpeaking
                          ? 'bg-fuchsia-600'
                          : isThinking
                            ? 'bg-amber-500'
                            : 'bg-rose-600'
                    }`}
                  />
                  <span className="text-xs font-semibold text-slate-900">
                    {isListening
                      ? 'Listening'
                      : isThinking
                        ? 'Preparing response'
                        : isSpeaking
                          ? 'Speaking'
                          : 'Voice notice'}
                  </span>
                </div>

                {interimTranscript ? (
                  <p className="mt-1 text-xs sm:text-sm text-slate-800 font-medium line-clamp-2 leading-snug">
                    &ldquo;{interimTranscript}&rdquo;
                  </p>
                ) : errorMessage ? (
                  <p className="mt-1 text-xs text-rose-600 font-medium leading-snug">
                    {errorMessage}
                  </p>
                ) : isListening ? (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Speak naturally. Sends automatically after a short pause, or tap Send.
                  </p>
                ) : isSpeaking ? (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Tap the mic anytime to interrupt and ask a follow-up.
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Working on your fitness answer...
                  </p>
                )}

                {isListening && interimTranscript && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Pausing ~1.5s sends automatically, or tap Send now.
                  </p>
                )}
              </div>

              {/* Action Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {isListening && interimTranscript.trim() && (
                  <button
                    type="button"
                    onClick={onSubmitNow}
                    aria-label="Send voice message now"
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                )}
                {isListening && (
                  <button
                    type="button"
                    onClick={onCancelListening}
                    aria-label="Cancel listening"
                    className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                {isSpeaking && (
                  <button
                    type="button"
                    onClick={onStopSpeaking}
                    aria-label="Stop speaking"
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Compact toolbar and voice settings bar for the AI chat composer.
 */
export default function VoiceAssistantControls({
  voiceState,
  sttSupported,
  ttsSupported,
  voices,
  selectedVoiceURI,
  speechRate,
  isMuted,
  onToggleListening,
  onStopSpeaking,
  onToggleMute,
  onVoiceChange,
  onRateChange,
}: Omit<
  VoiceAssistantControlsProps,
  'interimTranscript' | 'errorMessage' | 'onSubmitNow' | 'onCancelListening'
>) {
  const [showSettings, setShowSettings] = useState(false);
  const isListening = voiceState === 'listening';
  const isSpeaking = voiceState === 'speaking';
  const isThinking = voiceState === 'thinking';

  return (
    <div className="space-y-2.5">
      {!sttSupported && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
          Voice input is unavailable in this browser. You can continue using text chat below.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleListening}
            disabled={!sttSupported || isThinking}
            aria-label={isListening ? 'Stop listening' : 'Tap to talk'}
            className={`min-h-[44px] min-w-[44px] pl-2 pr-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 border transition disabled:opacity-50 ${
              isListening
                ? 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900 shadow-xs'
                : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200 shadow-2xs'
            }`}
          >
            {isListening ? (
              <span className="w-7 h-7 rounded-full bg-white text-slate-900 flex items-center justify-center">
                <MicOff className="w-3.5 h-3.5" />
              </span>
            ) : (
              <VoiceAssistantOrb voiceState={voiceState} size={28} />
            )}
            <span>{isListening ? 'Stop Mic' : 'Voice Chat'}</span>
          </button>

          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Speaking</span>
            </button>
          )}

          {ttsSupported && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute voice replies' : 'Mute voice replies'}
              className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                isMuted
                  ? 'bg-slate-100 border-slate-300 text-slate-600'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4 text-slate-700" />
              )}
              <span className="hidden sm:inline" suppressHydrationWarning>
                {isMuted ? 'Muted' : 'Audio On'}
              </span>
            </button>
          )}

          {ttsSupported && (
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Voice settings"
              className={`min-h-[44px] min-w-[44px] p-2.5 rounded-xl border text-xs font-medium flex items-center justify-center transition ${
                showSettings
                  ? 'bg-slate-100 border-slate-300 text-slate-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium bg-white text-slate-600 border border-slate-200">
          <span
            className={`w-2 h-2 rounded-full ${
              isListening
                ? 'bg-blue-600'
                : isThinking
                  ? 'bg-amber-500'
                  : isSpeaking
                    ? 'bg-fuchsia-600'
                    : 'bg-emerald-500'
            }`}
          />
          {STATE_LABELS[voiceState]}
        </span>
      </div>

      <AnimatePresence>
        {showSettings && ttsSupported && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-white border border-slate-200 text-xs">
              <label className="flex flex-col gap-1 font-medium text-slate-700">
                <span>Voice</span>
                <select
                  value={selectedVoiceURI}
                  onChange={(e) => onVoiceChange(e.target.value)}
                  className="min-h-[44px] px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-800"
                >
                  {voices.map((v) => {
                    const norm = v.lang.replace('_', '-').toLowerCase();
                    const tag = norm === 'hi-in' ? 'Hindi (India)' : norm === 'en-in' ? 'English (India)' : v.lang;
                    return (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {tag} — {v.name}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="flex flex-col gap-1 font-medium text-slate-700">
                <span>Speed: {speechRate.toFixed(2)}x</span>
                <input
                  type="range"
                  min="0.6"
                  max="1.75"
                  step="0.05"
                  value={speechRate}
                  onChange={(e) => onRateChange(Number.parseFloat(e.target.value))}
                  className="min-h-[44px] accent-slate-900 cursor-pointer"
                />
              </label>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
