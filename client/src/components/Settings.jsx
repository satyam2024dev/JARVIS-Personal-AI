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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#303030] pb-5">
          <div>
            <div className="text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
              System Preferences
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
              Assistant Configuration
            </h1>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Customize identity, vocal profile, assistant orb, and workspace preferences locally.
            </p>
          </div>

          <button
            type="button"
            onClick={resetSettings}
            className="inline-flex items-center gap-2 rounded-xl border border-[#303030] bg-[#1E1E1E] px-3.5 py-2 text-xs font-medium text-[#A3A3A3] transition hover:border-[#404040] hover:bg-[#262626] hover:text-[#F5F5F5]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        </div>

        {/* Identity Section */}
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Cpu className="h-4 w-4 text-[#10A37F]" />
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              Core Identity
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="assistant-name"
                className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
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
                className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#737373]">
                Updates the workspace header, sidebar branding, and assistant responses.
              </p>
            </div>

            <div>
              <label
                htmlFor="operator-name"
                className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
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
                className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-[#737373]">
                Displayed in welcome greetings and the sidebar profile badge.
              </p>
            </div>
          </div>
        </section>

        {/* Voice Selection & Speech Controls */}
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-[#10A37F]" />
              <h2 className="text-base font-semibold text-[#F5F5F5]">
                Voice Assistant Controls
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={restoreVoiceDefaults}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs font-medium text-[#A3A3A3] transition hover:border-[#404040] hover:text-[#F5F5F5]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore Voice Defaults
              </button>

              <button
                type="button"
                onClick={triggerVoicePreview}
                className="inline-flex items-center gap-2 rounded-xl border border-[#10A37F]/40 bg-[#10A37F]/15 px-3 py-1.5 text-xs font-medium text-[#10A37F] transition hover:bg-[#10A37F]/25"
              >
                {isSpeakingAudio ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {isSpeakingAudio ? 'Stop Voice Test' : 'Test Voice Output'}
              </button>
            </div>
          </div>

          {/* Active Resolved Browser Voice Banner */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#10A37F]/30 bg-[#10A37F]/10 px-4 py-2.5">
            <div className="min-w-0">
              <div className="font-mono text-[10px] tracking-wider text-[#10A37F] uppercase">
                Active Speech Voice
              </div>
              <div className="truncate text-sm font-medium text-[#F5F5F5]">
                {selectedVoiceInfo?.voice
                  ? `${selectedVoiceInfo.voice.name} (${selectedVoiceInfo.voice.lang})`
                  : 'OS / Browser Default Synthesizer'}
              </div>
              <div className="text-[11px] text-[#A3A3A3]">
                {selectedVoiceInfo?.reason || 'Using browser default voice settings.'}
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-[#303030] bg-[#171717] px-2.5 py-1 font-mono text-[10px] text-[#10A37F] uppercase">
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
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">
                  Enable Voice Responses (Text-to-Speech)
                </div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.voiceResponsesEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">
                  Auto-Submit Recognized Speech
                </div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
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
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#A3A3A3]"
              >
                <Mic className="h-3.5 w-3.5 text-[#10A37F]" />
                Recognition Language
              </label>
              <select
                id="recognition-lang"
                value={settings.recognitionLang || 'en-IN'}
                onChange={(e) => updateSettings({ recognitionLang: e.target.value })}
                className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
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
                className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
              >
                Browser Speech Voice
              </label>
              <select
                id="speech-voice"
                value={settings.speechVoiceURI || ''}
                onChange={(e) => updateSettings({ speechVoiceURI: e.target.value })}
                disabled={!speechSynthesisSupported}
                className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none disabled:opacity-50"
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
          <div className="mt-5 grid gap-5 border-t border-[#303030] pt-4 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex justify-between font-mono text-xs text-[#A3A3A3]">
                <span>SPEECH RATE</span>
                <span className="text-[#10A37F]">{settings.voiceRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.05"
                value={settings.voiceRate}
                onChange={(e) => updateSettings({ voiceRate: parseFloat(e.target.value) })}
                className="w-full accent-[#10A37F]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between font-mono text-xs text-[#A3A3A3]">
                <span>VOCAL PITCH</span>
                <span className="text-[#10A37F]">{settings.voicePitch.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.3"
                step="0.05"
                value={settings.voicePitch}
                onChange={(e) => updateSettings({ voicePitch: parseFloat(e.target.value) })}
                className="w-full accent-[#10A37F]"
              />
            </div>
          </div>

          {voiceError && (
            <div
              role="alert"
              className="mt-4 flex items-start justify-between gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-red-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                <span>{voiceError}</span>
              </div>
              <button
                type="button"
                onClick={clearVoiceError}
                className="rounded p-0.5 text-red-300 hover:bg-[#EF4444]/20 hover:text-white"
                aria-label="Dismiss voice error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#303030] bg-[#171717] px-4 py-2.5">
            <span className="font-mono text-[11px] text-[#A3A3A3]">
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
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Sliders className="h-4 w-4 text-[#10A37F]" />
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              Avatar Core Customization
            </h2>
          </div>

          <div className="grid items-center gap-6 md:grid-cols-[180px_1fr]">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#303030] bg-[#171717] p-4">
              <AssistantOrb
                status={isSpeakingAudio ? ASSISTANT_STATES.SPEAKING : ASSISTANT_STATES.ONLINE}
                avatarStyle={settings.avatarStyle}
                size="md"
                assistantName={settings.assistantName}
              />
              <span className="mt-3 font-mono text-[10px] tracking-widest text-[#737373] uppercase">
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
                        ? 'border-[#10A37F]/70 bg-[#10A37F]/12'
                        : 'border-[#303030] bg-[#171717] hover:border-[#404040] hover:bg-[#262626]/50'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium text-[#F5F5F5]">{style.name}</div>
                      <div className="text-xs text-[#A3A3A3]">{style.description}</div>
                    </div>
                    {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#10A37F] text-white">
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
              <p className="pt-1 text-[11px] text-[#737373]">
                Select the visual presence rendered in the chat greeting and loading indicator.
              </p>
            </div>
          </div>
        </section>

        {/* AI Memory & Personalization */}
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Brain className="h-4 w-4 text-[#10A37F]" />
              <h2 className="text-base font-semibold text-[#F5F5F5]">
                AI Memory & Personalization
              </h2>
            </div>

            <button
              type="button"
              onClick={() => navigate('/memory')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#10A37F]/40 bg-[#10A37F]/15 px-3 py-1.5 text-xs font-medium text-[#10A37F] transition hover:bg-[#10A37F]/25"
            >
              <span>Manage Individual Memories</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Enable AI Memory</div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.memoryEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Automatic Memory Detection</div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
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

            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Review Memories Before Saving</div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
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

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/8 px-4 py-3">
              <div>
                <div className="text-sm font-medium text-red-100">Clear All Memories</div>
                <div className="text-xs text-[#A3A3A3]">
                  Permanently wipe every stored long-term memory associated with your account.
                </div>
              </div>

              {!confirmClearMemories ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearMemories(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/15 px-3.5 py-2 text-xs font-medium text-red-200 transition hover:bg-[#EF4444]/25"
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
                    className="rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3] hover:text-[#F5F5F5]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllMemories}
                    disabled={isClearingMemories}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-50"
                  >
                    {isClearingMemories && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Confirm Erase</span>
                  </button>
                </div>
              )}
            </div>

            {memoryActionMessage && (
              <div className="rounded-xl border border-[#10A37F]/35 bg-[#10A37F]/10 px-3.5 py-2.5 text-xs text-[#F5F5F5]">
                {memoryActionMessage}
              </div>
            )}
          </div>
        </section>

        {/* Notifications & Proactive Preferences */}
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-[#10A37F]" />
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              Notifications & Proactive Alerts
            </h2>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">In-App Notification Center</div>
                <div className="text-xs text-[#A3A3A3]">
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.notificationsEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Toast Popups</div>
                <div className="text-xs text-[#A3A3A3]">
                  Display temporary floating alerts when reminders or plans update.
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
                    ? 'border-[#10A37F] bg-[#10A37F]'
                    : 'border-[#303030] bg-[#262626]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    settings.toastNotificationsEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Browser Desktop Notifications</div>
                <div className="text-xs text-[#A3A3A3]">
                  Permission status: <span className="font-mono text-[#10A37F]">{browserNotifPermission}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {browserNotifPermission !== 'granted' && browserNotifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={requestBrowserNotifications}
                    className="rounded-lg border border-[#10A37F]/40 bg-[#10A37F]/15 px-3 py-1.5 text-xs font-medium text-[#10A37F] hover:bg-[#10A37F]/25"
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
                      ? 'border-[#10A37F] bg-[#10A37F]'
                      : 'border-[#303030] bg-[#262626]'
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

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
              <div>
                <div className="text-sm font-medium text-[#F5F5F5]">Default Scheduling Timezone</div>
                <div className="text-xs text-[#A3A3A3]">
                  Used for reminders, daily planner schedules, and analytics grouping.
                </div>
              </div>
              <select
                value={settings.defaultTimezone || 'Asia/Kolkata'}
                onChange={(e) => updateSettings({ defaultTimezone: e.target.value })}
                className="rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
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
        <section className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-[#10A37F]" />
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              Workspace Theme Preferences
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
                      ? 'border-[#10A37F]/70 bg-[#10A37F]/12'
                      : 'border-[#303030] bg-[#171717] hover:border-[#404040]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-5 w-5 rounded-full border border-white/20"
                      style={{
                        background: `linear-gradient(135deg, ${accent.primary}, ${accent.secondary})`,
                      }}
                    />
                    <span className="text-sm font-medium text-[#F5F5F5]">{accent.name}</span>
                  </div>
                  {selected && <Check className="h-4 w-4 text-[#10A37F]" />}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-[#303030] bg-[#171717] px-4 py-3">
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">Subtle Surface Dot Grid</div>
              <div className="text-xs text-[#A3A3A3]">
                Toggle subtle background dot matrix texture across workspace panels.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showHudGrid}
              onClick={() => updateSettings({ showHudGrid: !settings.showHudGrid })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                settings.showHudGrid
                  ? 'border-[#10A37F] bg-[#10A37F]'
                  : 'border-[#303030] bg-[#262626]'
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
