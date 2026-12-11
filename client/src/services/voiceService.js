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

/**
 * Selects a reliable browser SpeechSynthesisVoice matching user preference.
 *
 * When preferredVoiceURI is empty ("Auto"), prefers local OS voices (`localService: true`)
 * so offline/cloud-blocked Microsoft Edge `Online (Natural)` voices do not hang silently.
 * If only remote voices exist in Auto mode, returns null so the browser uses its native
 * OS default speech synthesizer cleanly with `utterance.lang`.
 */
export function selectPreferredVoice(voices = [], preferredVoiceURI = '', preferredLang = 'en-IN') {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  if (preferredVoiceURI) {
    const exactMatch = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exactMatch) return exactMatch;
  }

  const normalizedPref = String(preferredLang || 'en-IN').toLowerCase();
  const baseLang = normalizedPref.split('-')[0];
  const localVoices = voices.filter((v) => v.localService === true);

  if (localVoices.length > 0) {
    const exactLocal = localVoices.find(
      (v) => typeof v.lang === 'string' && v.lang.toLowerCase() === normalizedPref
    );
    if (exactLocal) return exactLocal;

    const enInLocal = localVoices.find(
      (v) => typeof v.lang === 'string' && v.lang.toLowerCase() === 'en-in'
    );
    if (enInLocal && baseLang === 'en') return enInLocal;

    const sameBaseLocal = localVoices.find(
      (v) => typeof v.lang === 'string' && v.lang.toLowerCase().startsWith(`${baseLang}-`)
    );
    if (sameBaseLocal) return sameBaseLocal;

    const anyEnglishLocal = localVoices.find(
      (v) => typeof v.lang === 'string' && v.lang.toLowerCase().startsWith('en')
    );
    if (anyEnglishLocal) return anyEnglishLocal;

    return localVoices.find((v) => v.default) || localVoices[0];
  }

  // No localService voices reported (common in Edge where 300+ cloud voices are listed):
  // Return null in Auto mode so Edge uses its fast built-in OS synthesizer rather than stalling on cloud TTS.
  return null;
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
