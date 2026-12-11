import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertCircle, Bell, Brain, Check, Cpu, ExternalLink, Loader2, Mic, Palette, RotateCcw, Sliders, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useAssistant } from '../hooks/useAssistant';
import {
  ASSISTANT_STATES,
  AVATAR_STYLES,
  RECOGNITION_LANGUAGES,
  THEME_ACCENTS,
} from '../services/assistantConfig';
import { logVoiceDebug } from '../services/voiceService';
import AssistantOrb from './AssistantOrb';
import VoiceVisualizer from './VoiceVisualizer';

export default function Settings() {
  const navigate = useNavigate();
  const {
    settings,
    updateSettings,
    resetSettings,
    restoreVoiceDefaults,
    availableVoices,
    selectedVoiceInfo,
    speechRecognitionSupported,
    speechSynthesisSupported,
    isSpeakingAudio,
    voiceError,
    clearVoiceError,
    speakText,
    stopSpeaking,
    clearAllMemories,
  } = useAssistant();

  const [confirmClearMemories, setConfirmClearMemories] = useState(false);
  const [isClearingMemories, setIsClearingMemories] = useState(false);
  const [memoryActionMessage, setMemoryActionMessage] = useState('');
  const [browserNotifPermission, setBrowserNotifPermission] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  );

  const requestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserNotifPermission('unsupported');
      return;
    }
    try {
      const permission = await window.Notification.requestPermission();
      setBrowserNotifPermission(permission);
      if (permission === 'granted') {
        updateSettings({ browserNotificationsEnabled: true });
      }
    } catch {
      // Ignore permission rejection
    }
  };

  const handleClearAllMemories = async () => {
    setIsClearingMemories(true);
    setMemoryActionMessage('');
    try {
      const res = await clearAllMemories();
      setConfirmClearMemories(false);
      setMemoryActionMessage(`Cleared ${res?.deletedCount ?? 0} saved memories from your vault.`);
    } catch (err) {
      setMemoryActionMessage(err?.response?.data?.message || 'Unable to clear memories right now.');
    } finally {
      setIsClearingMemories(false);
    }
  };

  const triggerVoicePreview = () => {
    logVoiceDebug('Settings Test Voice Output button clicked', {
      isSpeakingAudio,
      speechSynthesisSupported,
      availableVoicesCount: availableVoices.length,
    });
    if (isSpeakingAudio) {
      stopSpeaking();
      return;
    }
    speakText(`Hello, I am ${settings.assistantName}. Voice systems are online and ready to assist you.`, settings, {
      force: true,
    });
  };

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mx-auto max-w-4xl space-y-6 pb-8"
      >
        {/* Page Heading */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              System Preferences
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              Assistant Configuration
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Customize identity, vocal profile, holographic avatar, and HUD theme locally.
            </p>
          </div>

          <button
            type="button"
            onClick={resetSettings}
            className="inline-flex items-center gap-2 rounded-xl border border-white/12 bg-slate-900/70 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>

        {/* Identity Section */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
              Core Identity
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="assistant-name"
                className="mb-1.5 block font-mono text-xs tracking-wider text-slate-300 uppercase"
              >
                Assistant Name
              </label>
              <input
                id="assistant-name"
                type="text"
                maxLength={24}
                value={settings.assistantName}
                onChange={(e) => updateSettings({ assistantName: e.target.value })}
                onBlur={(e) => {
                  if (!e.target.value.trim()) {
                    updateSettings({ assistantName: 'J.A.R.V.I.S.' });
                  }
                }}
                placeholder="J.A.R.V.I.S."
                className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/60 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Updates the HUD header, sidebar branding, and assistant responses.
              </p>
            </div>

            <div>
              <label
                htmlFor="operator-name"
                className="mb-1.5 block font-mono text-xs tracking-wider text-slate-300 uppercase"
              >
                Operator Display Name
              </label>
              <input
                id="operator-name"
                type="text"
                maxLength={28}
                value={settings.operatorName}
                onChange={(e) => updateSettings({ operatorName: e.target.value })}
                onBlur={(e) => {
                  if (!e.target.value.trim()) {
                    updateSettings({ operatorName: 'Local Operator' });
                  }
                }}
                placeholder="Local Operator"
                className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/60 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Displayed in welcome greetings and the sidebar profile badge.
              </p>
            </div>
          </div>
        </section>

        {/* Voice Selection & Speech Controls */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-cyan-400" />
              <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
                Voice Assistant Controls
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={restoreVoiceDefaults}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore Voice Defaults
              </button>

              <button
                type="button"
                onClick={triggerVoicePreview}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-300/60 hover:bg-cyan-500/20"
              >
                {isSpeakingAudio ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {isSpeakingAudio ? 'Stop Voice Test' : 'Test Voice Output'}
              </button>
            </div>
          </div>

          {/* Active Resolved Browser Voice Banner */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/20 bg-cyan-500/8 px-4 py-2.5">
            <div className="min-w-0">
              <div className="font-mono text-[10px] tracking-wider text-cyan-300 uppercase">
                Active Speech Voice
              </div>
              <div className="truncate text-sm font-medium text-slate-100">
                {selectedVoiceInfo?.voice
                  ? `${selectedVoiceInfo.voice.name} (${selectedVoiceInfo.voice.lang})`
                  : 'OS / Browser Default Synthesizer'}
              </div>
              <div className="text-[11px] text-slate-400">
                {selectedVoiceInfo?.reason || 'Using browser default voice settings.'}
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-cyan-400/35 bg-slate-950/75 px-2.5 py-1 font-mono text-[10px] text-cyan-200 uppercase">
              {selectedVoiceInfo?.mode === 'CUSTOM'
                ? 'Custom Voice'
                : selectedVoiceInfo?.mode === 'AUTO_FEMALE_EN_IN'
                  ? 'en-IN Female'
                  : selectedVoiceInfo?.mode === 'AUTO_FEMALE_EN'
                    ? 'Female Fallback'
                    : 'Auto Fallback'}
            </span>
          </div>

          {/* Toggle Switches */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">
                  Enable Voice Responses (Text-to-Speech)
                </div>
                <div className="text-xs text-slate-400">
                  Speak completed J.A.R.V.I.S. replies aloud using browser speech synthesis.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.voiceResponsesEnabled}
                onClick={() =>
                  updateSettings({ voiceResponsesEnabled: !settings.voiceResponsesEnabled })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  settings.voiceResponsesEnabled
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.voiceResponsesEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">
                  Auto-Submit Recognized Speech
                </div>
                <div className="text-xs text-slate-400">
                  When off, spoken text fills the chat box so you can review it before pressing Send.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoSubmitVoice}
                onClick={() => updateSettings({ autoSubmitVoice: !settings.autoSubmitVoice })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  settings.autoSubmitVoice
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.autoSubmitVoice ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Language & Voice Selectors */}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="recognition-lang"
                className="mb-1.5 flex items-center gap-1.5 font-mono text-xs tracking-wider text-slate-300 uppercase"
              >
                <Mic className="h-3.5 w-3.5 text-cyan-400" />
                Recognition Language
              </label>
              <select
                id="recognition-lang"
                value={settings.recognitionLang || 'en-IN'}
                onChange={(e) => updateSettings({ recognitionLang: e.target.value })}
                className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/75 px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400/60 focus:outline-none"
              >
                {RECOGNITION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="speech-voice"
                className="mb-1.5 block font-mono text-xs tracking-wider text-slate-300 uppercase"
              >
                Browser Speech Voice
              </label>
              <select
                id="speech-voice"
                value={settings.speechVoiceURI || ''}
                onChange={(e) => updateSettings({ speechVoiceURI: e.target.value })}
                disabled={!speechSynthesisSupported}
                className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/75 px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400/60 focus:outline-none disabled:opacity-50"
              >
                <option value="">Auto (Warm Female · en-IN / Best Available)</option>
                {availableVoices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.voiceURI}>
                    {voice.name} ({voice.lang}){voice.localService ? ' · Local' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Speech Rate & Pitch Sliders */}
          <div className="mt-5 grid gap-5 border-t border-white/8 pt-4 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex justify-between font-mono text-xs text-slate-300">
                <span>SPEECH RATE</span>
                <span className="text-cyan-300">{settings.voiceRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.05"
                value={settings.voiceRate}
                onChange={(e) => updateSettings({ voiceRate: parseFloat(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between font-mono text-xs text-slate-300">
                <span>VOCAL PITCH</span>
                <span className="text-cyan-300">{settings.voicePitch.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.3"
                step="0.05"
                value={settings.voicePitch}
                onChange={(e) => updateSettings({ voicePitch: parseFloat(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          {voiceError && (
            <div
              role="alert"
              className="mt-4 flex items-start justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>{voiceError}</span>
              </div>
              <button
                type="button"
                onClick={clearVoiceError}
                className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20 hover:text-white"
                aria-label="Dismiss voice error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-slate-950/50 px-4 py-2.5">
            <span className="font-mono text-[11px] text-slate-400">
              {isSpeakingAudio
                ? 'Speaking test sample aloud...'
                : `STT: ${speechRecognitionSupported ? 'Browser Ready' : 'Unsupported'} · TTS: ${
                    speechSynthesisSupported
                      ? `${availableVoices.length} voice(s) loaded`
                      : 'Unsupported'
                  }`}
            </span>
            <VoiceVisualizer
              status={isSpeakingAudio ? ASSISTANT_STATES.SPEAKING : ASSISTANT_STATES.ONLINE}
              compact
            />
          </div>
        </section>

        {/* Avatar Customization Placeholder & Live Preview */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Sliders className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
              Avatar Core Customization
            </h2>
          </div>

          <div className="grid items-center gap-6 md:grid-cols-[180px_1fr]">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-cyan-400/15 bg-slate-950/60 p-4">
              <AssistantOrb
                status={isSpeakingAudio ? ASSISTANT_STATES.SPEAKING : ASSISTANT_STATES.ONLINE}
                avatarStyle={settings.avatarStyle}
                size="md"
                assistantName={settings.assistantName}
              />
              <span className="mt-3 font-mono text-[10px] tracking-widest text-slate-400 uppercase">
                Live Core Preview
              </span>
            </div>

            <div className="space-y-2.5">
              {AVATAR_STYLES.map((style) => {
                const selected = settings.avatarStyle === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => updateSettings({ avatarStyle: style.id })}
                    className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                      selected
                        ? 'border-cyan-400/60 bg-cyan-500/12'
                        : 'border-white/10 bg-slate-950/50 hover:border-cyan-400/30'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">{style.name}</div>
                      <div className="text-xs text-slate-400">{style.description}</div>
                    </div>
                    {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-400 text-slate-950">
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
              <p className="pt-1 font-mono text-[11px] text-slate-500">
                Custom 3D/WebGL avatar uploads reserved for future phase expansion.
              </p>
            </div>
          </div>
        </section>

        {/* AI Memory & Personalization */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Brain className="h-4 w-4 text-cyan-400" />
              <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
                AI Memory & Personalization
              </h2>
            </div>

            <button
              type="button"
              onClick={() => navigate('/memory')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-300 hover:bg-cyan-500/20"
            >
              <span>Manage Individual Memories</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Enable AI Memory</div>
                <div className="text-xs text-slate-400">
                  Allow {settings.assistantName} to recall relevant long-term preferences and project facts during chat.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.memoryEnabled !== false}
                onClick={() =>
                  updateSettings({ memoryEnabled: !(settings.memoryEnabled !== false) })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  settings.memoryEnabled !== false
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.memoryEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Automatic Memory Detection</div>
                <div className="text-xs text-slate-400">
                  Automatically detect durable facts and preferences after completed chat exchanges.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={settings.memoryEnabled === false}
                aria-checked={settings.autoExtractMemory !== false}
                onClick={() =>
                  updateSettings({ autoExtractMemory: !(settings.autoExtractMemory !== false) })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  settings.autoExtractMemory !== false && settings.memoryEnabled !== false
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.autoExtractMemory !== false && settings.memoryEnabled !== false
                      ? 'translate-x-5'
                      : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Review Memories Before Saving</div>
                <div className="text-xs text-slate-400">
                  Show suggested memories in chat for manual approval before storing them in MongoDB.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={settings.memoryEnabled === false || settings.autoExtractMemory === false}
                aria-checked={Boolean(settings.reviewMemoriesBeforeSaving)}
                onClick={() =>
                  updateSettings({
                    reviewMemoriesBeforeSaving: !settings.reviewMemoriesBeforeSaving,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  settings.reviewMemoriesBeforeSaving &&
                  settings.memoryEnabled !== false &&
                  settings.autoExtractMemory !== false
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.reviewMemoriesBeforeSaving &&
                    settings.memoryEnabled !== false &&
                    settings.autoExtractMemory !== false
                      ? 'translate-x-5'
                      : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-rose-100">Clear All Memories</div>
                <div className="text-xs text-slate-400">
                  Permanently wipe every stored long-term memory associated with your account.
                </div>
              </div>

              {!confirmClearMemories ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearMemories(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear All Memories</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearMemories(false)}
                    disabled={isClearingMemories}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllMemories}
                    disabled={isClearingMemories}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/60 bg-rose-500/30 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500/45 disabled:opacity-50"
                  >
                    {isClearingMemories && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Confirm Erase</span>
                  </button>
                </div>
              )}
            </div>

            {memoryActionMessage && (
              <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-cyan-100">
                {memoryActionMessage}
              </div>
            )}
          </div>
        </section>

        {/* Notifications & Proactive Preferences */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
              Notifications & Proactive Alerts
            </h2>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">In-App Notification Center</div>
                <div className="text-xs text-slate-400">
                  Receive real-time reminder alerts and proactive updates in your workspace.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.notificationsEnabled !== false}
                onClick={() =>
                  updateSettings({ notificationsEnabled: !(settings.notificationsEnabled !== false) })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  settings.notificationsEnabled !== false
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.notificationsEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Toast Popups</div>
                <div className="text-xs text-slate-400">
                  Display temporary floating HUD alerts when reminders or plans update.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.toastNotificationsEnabled !== false}
                onClick={() =>
                  updateSettings({
                    toastNotificationsEnabled: !(settings.toastNotificationsEnabled !== false),
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  settings.toastNotificationsEnabled !== false
                    ? 'border-cyan-300/60 bg-cyan-500/80'
                    : 'border-white/15 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.toastNotificationsEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Browser Desktop Notifications</div>
                <div className="text-xs text-slate-400">
                  Permission status: <span className="font-mono text-cyan-300">{browserNotifPermission}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {browserNotifPermission !== 'granted' && browserNotifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={requestBrowserNotifications}
                    className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    Allow Permission
                  </button>
                )}
                <button
                  type="button"
                  role="switch"
                  disabled={browserNotifPermission !== 'granted'}
                  aria-checked={Boolean(settings.browserNotificationsEnabled)}
                  onClick={() =>
                    updateSettings({
                      browserNotificationsEnabled: !settings.browserNotificationsEnabled,
                    })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    settings.browserNotificationsEnabled && browserNotifPermission === 'granted'
                      ? 'border-cyan-300/60 bg-cyan-500/80'
                      : 'border-white/15 bg-slate-800'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                      settings.browserNotificationsEnabled && browserNotifPermission === 'granted'
                        ? 'translate-x-5'
                        : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-100">Default Scheduling Timezone</div>
                <div className="text-xs text-slate-400">
                  Used for reminders, daily planner schedules, and analytics grouping.
                </div>
              </div>
              <select
                value={settings.defaultTimezone || 'Asia/Kolkata'}
                onChange={(e) => updateSettings({ defaultTimezone: e.target.value })}
                className="rounded-xl border border-cyan-400/25 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York (ET)</option>
                <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
                <option value="Europe/London">Europe/London (UK)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Theme Preferences */}
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-lg font-semibold tracking-wider text-white uppercase">
              HUD Theme Preferences
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {THEME_ACCENTS.map((accent) => {
              const selected = settings.themeAccent === accent.id;
              return (
                <button
                  key={accent.id}
                  type="button"
                  onClick={() => updateSettings({ themeAccent: accent.id })}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                    selected
                      ? 'border-cyan-400/60 bg-cyan-500/12'
                      : 'border-white/10 bg-slate-950/50 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-5 w-5 rounded-full border border-white/25 shadow-md"
                      style={{
                        background: `linear-gradient(135deg, ${accent.primary}, ${accent.secondary})`,
                      }}
                    />
                    <span className="text-sm font-medium text-slate-100">{accent.name}</span>
                  </div>
                  {selected && <Check className="h-4 w-4 text-cyan-300" />}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/50 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-slate-100">Holographic HUD Grid</div>
              <div className="text-xs text-slate-400">
                Toggle subtle tactical coordinate grid lines in the workspace background.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showHudGrid}
              onClick={() => updateSettings({ showHudGrid: !settings.showHudGrid })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                settings.showHudGrid
                  ? 'border-cyan-300/60 bg-cyan-500/80'
                  : 'border-white/15 bg-slate-800'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  settings.showHudGrid ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>
      </motion.div>
    </div>
  );
}
