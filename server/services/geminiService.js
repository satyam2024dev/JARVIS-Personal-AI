import {
  buildJarvisSystemInstruction,
  GeminiServiceError,
  getGeminiClient,
  getGeminiModel,
} from '../config/gemini.js';
import { executeApprovedTool } from './toolExecutionService.js';
import { retrieveRelevantMemories } from './memoryRetrievalService.js';
import { getApprovedTool, getGeminiFunctionDeclarations } from '../tools/toolRegistry.js';

const DEFAULT_TIMEOUT_MS = 60000;
const TITLE_TIMEOUT_MS = 8000;
const MAX_CONTEXT_MESSAGES = 40;
const MAX_TOOL_ROUNDS = 5;

/**
 * Converts persisted MongoDB conversation messages + new prompt into
 * Interactions API Step objects (`user_input` / `model_output`).
 */
export function buildInteractionSteps(historyMessages = [], newUserMessage, multimodal = null) {
  const recent = historyMessages.slice(-MAX_CONTEXT_MESSAGES);
  const steps = [];

  for (const msg of recent) {
    if (!msg || typeof msg.content !== 'string' || !msg.content.trim()) continue;
    let textContent = msg.content;
    if (msg.role === 'user' && Array.isArray(msg.attachments) && msg.attachments.length > 0) {
      const attNotes = msg.attachments
        .slice(0, 5)
        .map((att) => {
          const pagesNote =
            Array.isArray(att.retrievedPages) && att.retrievedPages.length > 0
              ? ` pages ${att.retrievedPages.join(', ')}`
              : '';
          const freshnessNote = att.freshness?.status ? ` (${att.freshness.status})` : '';
          return `${att.kind}: ${att.label || 'context'}${pagesNote}${freshnessNote}`;
        })
        .join('; ');
      textContent = `${textContent}\n[Attached context in that turn: ${attNotes}]`;
    }
    steps.push({
      type: msg.role === 'assistant' ? 'model_output' : 'user_input',
      content: [{ type: 'text', text: textContent }],
    });
  }

  const contextSections = Array.isArray(multimodal?.contextSections)
    ? multimodal.contextSections.filter((s) => typeof s === 'string' && s.trim())
    : [];
  const inlineImages = Array.isArray(multimodal?.inlineImages) ? multimodal.inlineImages : [];

  const finalUserText =
    contextSections.length > 0
      ? `${contextSections.join('\n\n')}\n\nUser message: ${newUserMessage}`
      : newUserMessage;

  const userContentParts = [];
  for (const img of inlineImages) {
    if (img?.base64Data && img?.mimeType) {
      userContentParts.push({
        type: 'image',
        data: img.base64Data,
        mime_type: img.mimeType,
      });
    }
  }
  userContentParts.push({ type: 'text', text: finalUserText });

  steps.push({
    type: 'user_input',
    content: userContentParts,
  });

  return steps;
}

/**
 * Maps SDK / network / timeout errors to safe, clear HTTP error responses.
 */
export function classifyGeminiError(err) {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  if (err?.name === 'AbortError') {
    return new GeminiServiceError('Generation cancelled by user.', 499, 'REQUEST_ABORTED');
  }

  if (err?.name === 'RequestTimeoutError' || err?.code === 'ETIMEDOUT') {
    return new GeminiServiceError(
      'Gemini AI request timed out. Please try again.',
      504,
      'GEMINI_TIMEOUT'
    );
  }

  const status = Number(err?.status || err?.statusCode || 0);
  const rawMessage = String(err?.message || '');

  if (status === 429 || /rate limit|quota|resource_exhausted/i.test(rawMessage)) {
    return new GeminiServiceError(
      'Gemini AI rate limit reached. Please wait a moment and try again.',
      429,
      'GEMINI_RATE_LIMIT'
    );
  }

  if (status === 401 || status === 403 || /api key|permission|unauthenticated/i.test(rawMessage)) {
    return new GeminiServiceError(
      'Gemini AI authentication failed. Verify the server GEMINI_API_KEY configuration.',
      502,
      'GEMINI_AUTH_FAILED'
    );
  }

  if (status === 400 || status === 404) {
    return new GeminiServiceError(
      `Gemini AI request failed (${err?.message || 'invalid model or request'}).`,
      502,
      'GEMINI_BAD_REQUEST'
    );
  }

  return new GeminiServiceError(
    'Unable to reach Gemini AI service right now. Please try again shortly.',
    502,
    'GEMINI_UPSTREAM_ERROR'
  );
}

function createLinkedSignal(externalSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const cleanup = () => {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup,
  };
}

function summarizeToolResult(name, result) {
  if (!result || result.success === false) {
    return result?.error || 'Tool returned an error.';
  }
  switch (name) {
    case 'get_current_datetime':
      return `${result.formatted || result.time} (${result.timezone})`;
    case 'calculate_expression':
      return `${result.expression} = ${result.formattedResult}`;
    case 'get_weather':
      return `${result.location?.name}: ${result.current?.temperatureC}°C, ${result.current?.condition}`;
    case 'web_search':
      return `Found ${result.resultCount ?? 0} result(s) for "${result.query}"`;
    case 'create_task':
      return `Created task "${result.task?.title}"`;
    case 'list_tasks':
      return `Retrieved ${result.count ?? 0} task(s)`;
    case 'update_task':
      return `Updated task "${result.task?.title}" (${result.task?.status})`;
    case 'delete_task':
      return `Awaiting confirmation to delete "${result.task?.title}"`;
    case 'open_application':
      return result.message || `Launched ${result.displayName || result.appId}`;
    case 'list_directory':
      return `Listed ${result.count ?? 0} item(s) in ${result.relativePath || result.directory}`;
    case 'read_workspace_file':
      return `Read ${result.relativePath || result.filePath} (${result.sizeBytes ?? 0} bytes)`;
    case 'search_files':
      return `Found ${result.count ?? 0} matching item(s)`;
    case 'create_folder':
      return result.message || `Folder ready: ${result.relativePath}`;
    case 'create_text_file':
      return `Wrote ${result.relativePath || result.filePath} (${result.bytesWritten ?? 0} bytes)`;
    case 'run_allowed_command':
      return `${result.command || result.commandId} exited with code ${result.exitCode ?? 0}`;
    case 'browser_open_and_extract':
    case 'browser_search_site':
      return `Loaded "${result.title || result.url}"`;
    case 'create_reminder':
      return `Scheduled reminder "${result.reminder?.title}"`;
    case 'list_reminders':
      return `Retrieved ${result.count ?? 0} ${result.scope || ''} reminder(s)`.trim();
    case 'generate_daily_plan':
      return `Generated ${result.suggestedSchedule?.length ?? 0} schedule suggestion(s) for ${result.dateKey}`;
    case 'get_proactive_briefing':
      return `Compiled briefing (${result.overdueTasks?.length ?? 0} overdue, ${result.approachingDeadlines?.length ?? 0} upcoming)`;
    case 'get_productivity_insights':
      return `Completion rate ${result.overview?.completionPercentage ?? 0}% (${result.overview?.completedTasks ?? 0}/${result.overview?.totalTasks ?? 0} tasks)`;
    case 'list_multimodal_context':
      return `Found ${result.documents?.length ?? 0} document(s) and ${result.visionAnalyses?.length ?? 0} vision record(s)`;
    case 'search_uploaded_document':
      return `Retrieved ${result.retrievedPageNumbers?.length ? `page(s) ${result.retrievedPageNumbers.join(', ')}` : 'passages'} from "${result.fileName}"`;
    default:
      return 'Completed';
  }
}

/**
 * Streams a single Interactions API round and collects any requested function_call steps.
 */
async function runSingleStreamRound({ ai, params, signal, timeoutMs, onChunk }) {
  const stream = await ai.interactions.create(params, {
    signal,
    timeout_ms: timeoutMs,
  });

  let roundText = '';
  let interactionId = null;
  let usage = null;
  let completedSteps = null;
  const trackedCallsByIndex = new Map();

  for await (const event of stream) {
    if (signal.aborted) {
      const abortErr = new Error('Request aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    if (event.event_type === 'interaction.start' && event.interaction?.id) {
      interactionId = event.interaction.id;
    } else if (event.event_type === 'step.start' && event.step?.type === 'function_call') {
      trackedCallsByIndex.set(event.index, {
        id: event.step.id,
        name: event.step.name,
        argumentsObj: event.step.arguments || null,
        rawArgs: '',
      });
    } else if (event.event_type === 'step.delta' && event.delta) {
      if (event.delta.type === 'text' && event.delta.text) {
        roundText += event.delta.text;
        if (typeof onChunk === 'function') {
          onChunk(event.delta.text);
        }
      } else if (event.delta.type === 'arguments_delta') {
        const entry = trackedCallsByIndex.get(event.index);
        if (entry && typeof event.delta.arguments === 'string') {
          entry.rawArgs += event.delta.arguments;
        }
      }
    } else if (event.event_type === 'error') {
      const apiErr = new Error(event.error?.message || 'Gemini stream error');
      apiErr.status = 502;
      throw apiErr;
    } else if (event.event_type === 'interaction.completed' && event.interaction) {
      interactionId = event.interaction.id || interactionId;
      usage = event.interaction.usage || usage;
      if (Array.isArray(event.interaction.steps)) {
        completedSteps = event.interaction.steps;
      }
      if (event.interaction.status === 'failed') {
        throw new Error('Gemini interaction failed before completion');
      }
    }
  }

  const functionCalls = [];
  const seenCallIds = new Set();

  if (Array.isArray(completedSteps)) {
    for (const step of completedSteps) {
      if (step?.type === 'function_call' && step.id && !seenCallIds.has(step.id)) {
        seenCallIds.add(step.id);
        functionCalls.push({
          id: step.id,
          name: step.name,
          arguments: step.arguments || {},
        });
      }
    }
  }

  // Fallback if function calls arrived via step.start / step.delta without interaction.steps
  if (functionCalls.length === 0 && trackedCallsByIndex.size > 0) {
    for (const entry of trackedCallsByIndex.values()) {
      if (!entry.id || seenCallIds.has(entry.id)) continue;
      seenCallIds.add(entry.id);
      let parsedArgs = entry.argumentsObj;
      if ((!parsedArgs || Object.keys(parsedArgs).length === 0) && entry.rawArgs) {
        try {
          parsedArgs = JSON.parse(entry.rawArgs);
        } catch {
          parsedArgs = {};
        }
      }
      functionCalls.push({
        id: entry.id,
        name: entry.name,
        arguments: parsedArgs || {},
      });
    }
  }

  return {
    text: roundText,
    interactionId,
    usage,
    functionCalls,
  };
}

/**
 * Streams a multi-turn JARVIS response via the official @google/genai Interactions API,
 * executing approved Gemini function calls in a loop and streaming final text progressively.
 */
export async function streamJarvisResponse({
  historyMessages = [],
  userMessage,
  multimodal = null,
  assistantName,
  userId,
  userName,
  memoryOptions = {},
  signal,
  onChunk,
  onToolStart,
  onToolResult,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const ai = getGeminiClient();
  const model = getGeminiModel();

  let retrievedMemories = [];
  if (userId && memoryOptions?.enabled !== false) {
    try {
      retrievedMemories = await retrieveRelevantMemories({
        userId,
        query: userMessage,
        limit: 6,
      });
    } catch (memErr) {
      console.warn('[GeminiService] Memory retrieval skipped due to error:', memErr?.message || memErr);
    }
  }

  const systemInstruction = buildJarvisSystemInstruction({
    assistantName,
    userName,
    memories: retrievedMemories,
  });
  const tools = getGeminiFunctionDeclarations();
  const initialSteps = buildInteractionSteps(historyMessages, userMessage, multimodal);

  const linked = createLinkedSignal(signal, timeoutMs);

  let fullText = '';
  let lastInteractionId = null;
  let lastUsage = null;
  const toolExecutions = [];
  const pendingActions = [];
  const executedCallIds = new Set();

  try {
    let nextParams = {
      model,
      system_instruction: systemInstruction,
      input: initialSteps,
      tools,
      stream: true,
    };

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const roundResult = await runSingleStreamRound({
        ai,
        params: nextParams,
        signal: linked.signal,
        timeoutMs,
        onChunk,
      });

      if (roundResult.text) {
        fullText += roundResult.text;
      }
      if (roundResult.interactionId) {
        lastInteractionId = roundResult.interactionId;
      }
      if (roundResult.usage) {
        lastUsage = roundResult.usage;
      }

      const pendingCalls = roundResult.functionCalls.filter((c) => !executedCallIds.has(c.id));
      if (pendingCalls.length === 0) {
        break;
      }

      if (!lastInteractionId) {
        throw new GeminiServiceError(
          'Gemini interaction ID missing for tool continuation.',
          502,
          'GEMINI_TOOL_CONTINUATION_ERROR'
        );
      }

      const functionResultInputs = [];

      for (const call of pendingCalls) {
        if (linked.signal.aborted) {
          const abortErr = new Error('Request aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        executedCallIds.add(call.id);
        const toolDef = getApprovedTool(call.name);
        const statusText = toolDef?.getStatusText
          ? toolDef.getStatusText(call.arguments)
          : `Running ${call.name}...`;

        onToolStart?.({
          callId: call.id,
          name: call.name,
          statusText,
        });

        const toolOutput = await executeApprovedTool({
          name: call.name,
          arguments: call.arguments,
          context: {
            userId,
            userName,
            signal: linked.signal,
          },
        });

        const isSuccess = toolOutput?.success !== false;
        const summary = summarizeToolResult(call.name, toolOutput);

        if (toolOutput?.pendingAction) {
          pendingActions.push(toolOutput.pendingAction);
        }

        const executionRecord = {
          callId: call.id,
          name: call.name,
          statusText,
          success: isSuccess,
          summary,
          error: isSuccess ? null : toolOutput?.error || 'Tool execution failed',
        };
        toolExecutions.push(executionRecord);

        onToolResult?.({
          ...executionRecord,
          pendingAction: toolOutput?.pendingAction || null,
        });

        functionResultInputs.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: [{ type: 'text', text: JSON.stringify(toolOutput) }],
        });
      }

      nextParams = {
        model,
        system_instruction: systemInstruction,
        previous_interaction_id: lastInteractionId,
        tools,
        input: functionResultInputs,
        stream: true,
      };
    }

    if (!fullText.trim()) {
      throw new GeminiServiceError(
        'Gemini AI returned an empty response. Please try rephrasing your prompt.',
        502,
        'GEMINI_EMPTY_RESPONSE'
      );
    }

    return {
      text: fullText,
      model,
      interactionId: lastInteractionId,
      usage: lastUsage,
      toolExecutions,
      pendingActions,
      retrievedMemoriesCount: retrievedMemories.length,
    };
  } catch (err) {
    if (linked.didTimeout()) {
      throw new GeminiServiceError(
        'Gemini AI request timed out. Please try again.',
        504,
        'GEMINI_TIMEOUT'
      );
    }
    if (signal?.aborted || err?.name === 'AbortError') {
      const abortErr = new Error('Generation cancelled by user.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    throw classifyGeminiError(err);
  } finally {
    linked.cleanup();
  }
}

export function makeFallbackTitle(prompt) {
  const cleaned = String(prompt || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return 'New Conversation';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}...` : cleaned;
}

/**
 * Generates a concise 3-6 word conversation title using Gemini Interactions API,
 * falling back cleanly if the auxiliary call fails.
 */
export async function generateConversationTitle({ prompt, assistantReply }) {
  const fallback = makeFallbackTitle(prompt);

  try {
    const ai = getGeminiClient();
    const model = getGeminiModel();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TITLE_TIMEOUT_MS);

    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction:
            'Generate a concise, meaningful 3 to 6 word title for this conversation. Return only the plain title text without quotes, markdown, or trailing punctuation.',
          input: `User: ${String(prompt).slice(0, 300)}\nAssistant: ${String(assistantReply).slice(0, 300)}`,
          stream: false,
        },
        {
          signal: controller.signal,
          timeout_ms: TITLE_TIMEOUT_MS,
        }
      );

      let generated = typeof interaction?.output_text === 'string' ? interaction.output_text : '';
      if (!generated && Array.isArray(interaction?.steps)) {
        for (const step of interaction.steps) {
          if (step?.type === 'model_output' && Array.isArray(step.content)) {
            for (const item of step.content) {
              if (item?.type === 'text' && item.text) {
                generated += item.text;
              }
            }
          }
        }
      }

      const cleanTitle = generated
        .replace(/["'`*_#]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);

      return cleanTitle.length >= 2 ? cleanTitle : fallback;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return fallback;
  }
}
