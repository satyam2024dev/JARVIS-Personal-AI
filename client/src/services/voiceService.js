/**
 * Browser-native Web Speech API service (SpeechRecognition + SpeechSynthesis).
 * Never transmits microphone audio to the backend or stores voice recordings.
 */

export function logVoiceDebug(event, details = {}) {
  try {
    const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
    if (!isDev) return;
    console.debug(`[J.A.R.V.I.S. Voice] ${event}`, details);
  } catch {
    // Ignore logging errors in non-Vite environments
  }
}

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionConstructor());
}

export function isSpeechSynthesisSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function getAvailableBrowserVoices() {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

/**
 * Resumes a paused browser SpeechSynthesis queue synchronously without queuing
 * an empty utterance (empty utterances can stall Chromium's TTS queue).
 */
export function primeSpeechSynthesis() {
  if (!isSpeechSynthesisSupported()) return;
  try {
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
    }
  } catch {
    // Ignore resume failures
  }
}

const INDIAN_FEMALE_VOICE_HINTS = [
  'neerja',
  'heera',
  'veena',
  'priya',
  'kavya',
  'aditi',
  'raveena',
  'lekha',
  'swara',
  'ananya',
  'isha',
  'nisha',
  'kalpana',
  'kiran',
];

const ENGLISH_FEMALE_VOICE_HINTS = [
  ...INDIAN_FEMALE_VOICE_HINTS,
  'aria',
  'jenny',
  'sonia',
  'libby',
  'maisie',
  'zira',
  'samantha',
  'hazel',
  'susan',
  'karen',
  'moira',
  'tessa',
  'victoria',
  'fiona',
  'serena',
  'kate',
  'emma',
  'ava',
  'allison',
  'michelle',
  'monica',
  'eva',
  'natasha',
  'clara',
  'female',
  'woman',
];

const MALE_VOICE_HINTS = [
  'david',
  'mark',
  'ravi',
  'prabhat',
  'hemant',
  'madhur',
  'george',
  'daniel',
  'ryan',
  'guy',
  'christopher',
  'eric',
  'alex',
  'fred',
  'oliver',
  'arthur',
  'thomas',
  'liam',
  'male',
  'man ',
];

function containsAnyHint(normalizedName, hints) {
  return hints.some((hint) => new RegExp(`(^|[^a-z])${hint.trim()}([^a-z]|$)`, 'i').test(normalizedName));
}

export function isLikelyFemaleVoice(voice) {
  const name = String(voice?.name || '').toLowerCase();
  if (!name) return false;
  if (containsAnyHint(name, ENGLISH_FEMALE_VOICE_HINTS)) return true;
  if (containsAnyHint(name, MALE_VOICE_HINTS)) return false;
  // Microsoft Edge Google-style Hindi/India female voices without explicit gender label
  if (name.includes('google') && name.includes('female')) return true;
  return false;
}

function isLikelyMaleVoice(voice) {
  const name = String(voice?.name || '').toLowerCase();
  if (!name) return false;
  if (containsAnyHint(name, ENGLISH_FEMALE_VOICE_HINTS)) return false;
  return containsAnyHint(name, MALE_VOICE_HINTS);
}

function scoreVoiceCandidate(voice, normalizedPref) {
  const lang = String(voice?.lang || '').toLowerCase();
  const name = String(voice?.name || '').toLowerCase();
  const prefBase = normalizedPref.split('-')[0];
  const isFemale = isLikelyFemaleVoice(voice);
  const isMale = isLikelyMaleVoice(voice);

  let score = 0;

  // Language preference scoring: strongly prefer en-IN, then preferredLang, then English variants
  if (lang === 'en-in') {
    score += 130;
  } else if (lang === normalizedPref) {
    score += 110;
  } else if (lang.startsWith('en-gb') || lang.startsWith('en-au') || lang.startsWith('en-ie')) {
    score += 85;
  } else if (lang.startsWith('en-') || lang === 'en') {
    score += 75;
  } else if (prefBase !== 'en' && lang.startsWith(`${prefBase}-`)) {
    score += 80;
  } else if (lang.startsWith('hi-in') && normalizedPref === 'en-in') {
    score += 20;
  } else {
    score -= 80;
  }

  // Gender & natural voice quality scoring
  if (isFemale) {
    score += 110;
    if (name.includes('neerja')) score += 25;
    else if (containsAnyHint(name, INDIAN_FEMALE_VOICE_HINTS)) score += 16;
    if (name.includes('natural')) score += 14;
    if (name.includes('zira') || name.includes('aria') || name.includes('samantha') || name.includes('hazel')) {
      score += 10;
    }
  } else if (isMale) {
    score -= 75;
  }

  // Local OS synthesis receives a mild reliability bonus over non-female/ambiguous remote voices
  if (voice?.localService === true) {
    score += 10;
  }

  return score;
}

/**
 * Resolves the best available browser SpeechSynthesisVoice along with selection metadata.
 * Priority:
 *  1. Exact user-selected voice (preferredVoiceURI)
 *  2. Indian English (en-IN) female voice (e.g. Neerja, Heera, Veena)
 *  3. Best English female fallback voice (e.g. Zira, Aria, Hazel, Samantha, Google UK Female)
 *  4. Any en-IN or English voice if no female voice is installed
 */
export function resolveVoiceSelection(
  voices = [],
  preferredVoiceURI = '',
  preferredLang = 'en-IN',
  { excludeURIs = [] } = {}
) {
  if (!Array.isArray(voices) || voices.length === 0) {
    return {
      voice: null,
      mode: 'BROWSER_DEFAULT',
      isFemaleLikely: false,
      reason: 'Browser voice list is empty; using OS default speech synthesizer.',
    };
  }

  const excluded = new Set(Array.isArray(excludeURIs) ? excludeURIs : []);
  const candidates = voices.filter((v) => v && !excluded.has(v.voiceURI));
  if (candidates.length === 0) {
    return {
      voice: null,
      mode: 'BROWSER_DEFAULT',
      isFemaleLikely: false,
      reason: 'All candidate voices were excluded; using OS default speech synthesizer.',
    };
  }

  if (preferredVoiceURI) {
    const exactMatch = candidates.find((v) => v.voiceURI === preferredVoiceURI);
    if (exactMatch) {
      return {
        voice: exactMatch,
        mode: 'CUSTOM',
        isFemaleLikely: isLikelyFemaleVoice(exactMatch),
        reason: 'Using your explicitly selected voice.',
      };
    }
  }

  const normalizedPref = String(preferredLang || 'en-IN').toLowerCase();
  let bestVoice = candidates[0];
  let bestScore = -Infinity;

  for (const voice of candidates) {
    const score = scoreVoiceCandidate(voice, normalizedPref);
    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  const bestLang = String(bestVoice?.lang || '').toLowerCase();
  const female = isLikelyFemaleVoice(bestVoice);

  let mode = 'AUTO_FALLBACK';
  let reason = 'Using best available browser voice fallback.';

  if (female && bestLang === 'en-in') {
    mode = 'AUTO_FEMALE_EN_IN';
    reason = 'Selected natural Indian English (en-IN) female voice.';
  } else if (female && bestLang.startsWith('en')) {
    mode = 'AUTO_FEMALE_EN';
    reason = 'No en-IN female voice detected; using English female fallback voice.';
  } else if (bestLang.startsWith('en')) {
    mode = 'AUTO_FALLBACK';
    reason = 'No female English voice detected in this OS/browser; using available English voice.';
  }

  return {
    voice: bestVoice,
    mode,
    isFemaleLikely: female,
    reason,
  };
}

/**
 * Selects a reliable browser SpeechSynthesisVoice matching user preference.
 */
export function selectPreferredVoice(
  voices = [],
  preferredVoiceURI = '',
  preferredLang = 'en-IN',
  options = {}
) {
  return resolveVoiceSelection(voices, preferredVoiceURI, preferredLang, options).voice;
}

/**
 * Maps Web Speech API SpeechRecognitionErrorEvent codes into clear user messages.
 */
export function mapRecognitionError(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        isPermissionError: true,
        message:
          'Microphone permission was denied. Allow microphone access in your browser site settings (lock/mic icon in the address bar) to use voice commands.',
      };
    case 'audio-capture':
      return {
        isPermissionError: false,
        message: 'No microphone was detected. Please connect an audio input device and try again.',
      };
    case 'no-speech':
      return {
        isPermissionError: false,
        message: 'No speech was detected. Please speak clearly into your microphone and try again.',
      };
    case 'network':
      return {
        isPermissionError: false,
        message:
          'Speech recognition network error. Your browser speech service could not be reached.',
      };
    case 'aborted':
      return null;
    default:
      return {
        isPermissionError: false,
        message: 'Voice recognition encountered an unexpected issue. You can continue typing or retry.',
      };
  }
}

function normalizeCameraVoiceText(rawText = '') {
  if (typeof rawText !== 'string') return null;
  let text = rawText
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;

  text = text
    .replace(/^(?:(?:hey|okay)\s+)?(?:jarvis|j\s*\.\s*a\s*\.\s*r\s*\.\s*v\s*\.\s*i\s*\.\s*s\.?)\s*[,;:-]?\s*/i, '')
    .replace(/^please\s+/, '')
    .trim();
  return text || null;
}

const SCENE_QUESTION_PATTERNS = [
  /^what(?:'s| is) happening (?:around|near) me$/,
  /^what(?:'s| is) happening in front of me$/,
  /^what can you see(?: around me| in front of me)?$/,
  /^what objects can you see(?: around me| in front of me)?$/,
  /^what objects are visible(?: around me| in front of me| on (?:the )?camera)?$/,
  /^has anything changed(?: recently| since .+)?$/,
  /^what(?: has)? changed(?: recently)?$/,
  /^describe (?:the )?(?:current )?scene(?: around me)?$/,
  /^what happened recently$/,
];

function isKnownSceneQuestion(text) {
  return SCENE_QUESTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Parses explicit camera-control phrases and supported scene questions.
 * Unmatched speech remains ordinary chat input unless the user explicitly
 * selected the camera-command listening mode.
 */
export function parseCameraVoiceCommand(rawText = '') {
  const text = normalizeCameraVoiceText(rawText);
  if (!text) return null;

  if (/^(?:start|begin|turn on)\s+(?:(?:the|my)\s+)?(?:camera\s+)?(?:monitoring|monitor)(?:\s+mode)?$/.test(text) ||
      /^(?:start|begin|turn on)\s+(?:(?:the|my)\s+)?camera(?:\s+monitoring)?$/.test(text)) {
    return { action: 'START_MONITORING' };
  }
  if (/^(?:stop|end|turn off)\s+(?:(?:the|my)\s+)?(?:camera\s+)?(?:monitoring|monitor)(?:\s+mode)?$/.test(text) ||
      /^(?:stop|end|turn off)\s+(?:(?:the|my)\s+)?camera(?:\s+monitoring)?$/.test(text)) {
    return { action: 'STOP_MONITORING' };
  }
  if (/^(?:pause|hold)\s+(?:(?:the|camera)\s+)?monitoring$/.test(text)) {
    return { action: 'PAUSE_MONITORING' };
  }
  if (/^(?:resume|continue)\s+(?:(?:the|camera)\s+)?monitoring$/.test(text)) {
    return { action: 'RESUME_MONITORING' };
  }
  if (isKnownSceneQuestion(text)) {
    return { action: 'ASK_SCENE', question: text };
  }
  return null;
}

/**
 * Camera-mode follow-ups are explicit because the user clicked Listen for
 * Commands. Route natural interrogative phrases to bounded scene context, while
 * keeping identity-seeking prompts outside this feature.
 */
export function parseCameraSceneFollowUp(rawText = '') {
  const text = normalizeCameraVoiceText(rawText);
  if (!text) return null;
  if (isKnownSceneQuestion(text)) return { action: 'ASK_SCENE', question: text };
  if (/^(?:who|identify|recognize)\b/.test(text)) return null;
  if (/^(?:what|where|when|why|how|which|is|are|was|were|has|have|do|does|did|describe|tell me|explain|compare|summari[sz]e)\b/.test(text)) {
    return { action: 'ASK_SCENE', question: text };
  }
  return null;
}

/**
 * Normalizes acronym/dotted spellings of JARVIS strictly for SpeechSynthesis
 * so browsers pronounce "Jarvis" as one natural word instead of letter by letter.
 */
export function normalizeSpeechPronunciation(text) {
  if (typeof text !== 'string' || !text) return '';
  return text
    .replace(/\bJ\.A\.R\.V\.I\.S\.?(?=$|[\s,!?;:'"’)\].])/gi, 'Jarvis')
    .replace(/\bJ-A-R-V-I-S\b/gi, 'Jarvis')
    .replace(/\bJARVIS\b/g, 'Jarvis');
}

/**
 * Strips Markdown formatting and fenced code blocks so SpeechSynthesis reads
 * natural prose without speaking raw symbols like asterisks or backticks.
 */
export function cleanTextForSpeech(markdownText) {
  if (typeof markdownText !== 'string' || !markdownText.trim()) return '';

  const cleaned = markdownText
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/~~~[\s\S]*?~~~/g, ' Code snippet omitted. ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([*_~#>+\-.`])/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return normalizeSpeechPronunciation(cleaned);
}

/**
 * Splits long text into sentence-aware chunks (<= maxChunkLength) to prevent
 * Chromium's ~15-second SpeechSynthesis utterance cutoff bug.
 */
export function splitTextForSpeech(cleanedText, maxChunkLength = 220) {
  if (typeof cleanedText !== 'string' || !cleanedText.trim()) return [];
  const text = cleanedText.trim();
  if (text.length <= maxChunkLength) return [text];

  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const chunks = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (current && current.length + 1 + sentence.length > maxChunkLength) {
      chunks.push(current.trim());
      current = '';
    }

    if (sentence.length <= maxChunkLength) {
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      const words = sentence.split(/\s+/);
      for (const word of words) {
        if (current && current.length + 1 + word.length > maxChunkLength) {
          chunks.push(current.trim());
          current = word;
        } else {
          current = current ? `${current} ${word}` : word;
        }
      }
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}
