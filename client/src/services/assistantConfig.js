export const ASSISTANT_STATES = {
  ONLINE: 'ONLINE',
  LISTENING: 'LISTENING',
  THINKING: 'THINKING',
  SPEAKING: 'SPEAKING',
  ERROR: 'ERROR',
};

export const RECOGNITION_LANGUAGES = [
  { code: 'en-IN', label: 'English (India) · en-IN' },
  { code: 'en-US', label: 'English (US) · en-US' },
  { code: 'en-GB', label: 'English (UK) · en-GB' },
  { code: 'hi-IN', label: 'Hindi (India) · hi-IN' },
];

export const VOICE_PROFILES = [
  {
    id: 'jarvis-classic',
    name: 'JARVIS Classic',
    tag: 'en-IN / British · Composed',
    description: 'Calm, articulate tactical assistant cadence.',
  },
  {
    id: 'aria-neural',
    name: 'ARIA Neural',
    tag: 'Neutral · Crisp',
    description: 'High-clarity analytical delivery for technical queries.',
  },
  {
    id: 'friday-tactical',
    name: 'FRIDAY Tactical',
    tag: 'Warm · Direct',
    description: 'Responsive conversational tone optimized for rapid commands.',
  },
  {
    id: 'echo-minimal',
    name: 'ECHO Minimal',
    tag: 'Synthetic · Low Latency',
    description: 'Compact telemetry-style vocal profile.',
  },
];

export const AVATAR_STYLES = [
  {
    id: 'arc-reactor',
    name: 'Arc Reactor MK-I',
    description: 'Concentric holographic rings with segmented core.',
  },
  {
    id: 'neural-sphere',
    name: 'Neural Sphere',
    description: 'Pulsing dual-orbit core with telemetry arcs.',
  },
  {
    id: 'quantum-halo',
    name: 'Quantum Halo',
    description: 'Minimal precision ring array with high-contrast core.',
  },
];

export const THEME_ACCENTS = [
  { id: 'cyan', name: 'Arc Cyan', primary: '#00e5ff', secondary: '#2563eb' },
  { id: 'cobalt', name: 'Stark Cobalt', primary: '#38bdf8', secondary: '#3b82f6' },
  { id: 'nebula', name: 'Deep Nebula', primary: '#22d3ee', secondary: '#6366f1' },
];

export const MEMORY_CATEGORIES = [
  'PERSONAL',
  'PREFERENCES',
  'WORK',
  'EDUCATION',
  'PROJECTS',
  'GOALS',
  'GENERAL',
];

export const DEFAULT_VOICE_CONFIG = {
  lang: 'en-IN',
  rate: 0.95,
  pitch: 1.05,
};

export const DEFAULT_SETTINGS = {
  assistantName: 'J.A.R.V.I.S.',
  operatorName: 'Local Operator',
  voiceId: 'aria-neural',
  voiceRate: DEFAULT_VOICE_CONFIG.rate,
  voicePitch: DEFAULT_VOICE_CONFIG.pitch,
  voiceResponsesEnabled: true,
  speechVoiceURI: '',
  recognitionLang: DEFAULT_VOICE_CONFIG.lang,
  autoSubmitVoice: true,
  memoryEnabled: true,
  autoExtractMemory: true,
  reviewMemoriesBeforeSaving: false,
  notificationsEnabled: true,
  browserNotificationsEnabled: false,
  toastNotificationsEnabled: true,
  notifyReminderAlerts: true,
  notifyTaskAlerts: true,
  defaultTimezone:
    (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) ||
    'Asia/Kolkata',
  avatarStyle: 'arc-reactor',
  themeAccent: 'cyan',
  showHudGrid: true,
  compactMode: false,
};
