import mongoose from 'mongoose';
import { isGeminiConfigured } from '../config/gemini.js';
import Conversation from '../models/Conversation.js';
import {
  classifyGeminiError,
  generateConversationTitle,
  makeFallbackTitle,
  streamJarvisResponse,
} from '../services/geminiService.js';
import { processConversationMemoryExtraction } from '../services/memoryExtractionService.js';
import { cleanupTempFile } from '../services/imageProcessingService.js';
import {
  applyClearContextToState,
  MultimodalContextError,
  resolveChatMultimodalContext,
} from '../services/multimodalContextService.js';

function finalizeActiveContextForTurn(baseNextContext, resultText = '', uploadedNewImage = false) {
  if (!baseNextContext) return undefined;
  const next = { ...baseNextContext };
  if (uploadedNewImage && next.recentImageSummary && !next.recentImageSummary.assistantSummary) {
    next.recentImageSummary = {
      ...next.recentImageSummary,
      assistantSummary: String(resultText || '').trim().slice(0, 650),
    };
  }
  return next;
}

const MAX_USER_MESSAGE_CHARS = 4000;

function parseMemoryOptionsField(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return {};
}

function parseStreamFlag(raw) {
  if (raw === false || raw === 'false' || raw === '0') return false;
  return true;
}

function writeSSE(res, eventName, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
}

/**
 * POST /api/chat/message
 * Sends a user prompt (and optional multimodal image/document/camera context) to Gemini AI
 * and saves the turn in MongoDB only when the assistant response completes successfully.
 */
export async function sendMessage(req, res, next) {
  const tempImagePath = req.file?.path || null;

  try {
    const body = req.body || {};
    const {
      message,
      conversationId,
      assistantName,
      imageKind,
      documentId,
      visionHistoryId,
      cameraContext,
      clearContext,
    } = body;

    const stream = parseStreamFlag(body.stream);
    const parsedMemOpts = parseMemoryOptionsField(body.memoryOptions);

    const memoryOptions = {
      enabled: parsedMemOpts?.enabled !== false,
      autoExtract: parsedMemOpts?.autoExtract !== false,
      reviewBeforeSaving: Boolean(parsedMemOpts?.reviewBeforeSaving),
    };

    const hasMultimodalInputs = Boolean(
      req.file || documentId || visionHistoryId || cameraContext
    );

    const rawText = typeof message === 'string' ? message.trim() : '';
    if (!rawText && !hasMultimodalInputs) {
      return res.status(400).json({
        success: false,
        message: 'Message text is required',
      });
    }

    const trimmedMessage = rawText || 'Please analyze the attached visual or document context.';
    if (trimmedMessage.length > MAX_USER_MESSAGE_CHARS) {
      return res.status(400).json({
        success: false,
        message: `Message must not exceed ${MAX_USER_MESSAGE_CHARS} characters`,
      });
    }

    let existingConversation = null;
    if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
      if (!mongoose.Types.ObjectId.isValid(conversationId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid conversation ID',
        });
      }

      existingConversation = await Conversation.findOne({
        _id: conversationId,
        user: req.user._id,
      });

      if (!existingConversation) {
        return res.status(404).json({
          success: false,
          message: 'Conversation not found',
        });
      }
    }

    let multimodal;
    try {
      multimodal = await resolveChatMultimodalContext({
        userId: req.user._id,
        userQuestion: trimmedMessage,
        imageFile: req.file || null,
        imageKind,
        documentId,
        visionHistoryId,
        cameraContext,
        existingActiveContext: existingConversation?.activeContext || null,
        clearContext,
      });
    } catch (mmErr) {
      if (mmErr instanceof MultimodalContextError || mmErr?.statusCode) {
        return res.status(mmErr.statusCode || 400).json({
          success: false,
          code: mmErr.code || 'INVALID_MULTIMODAL_CONTEXT',
          message: mmErr.message,
        });
      }
      throw mmErr;
    }

    if (!isGeminiConfigured()) {
      return res.status(503).json({
        success: false,
        code: 'GEMINI_NOT_CONFIGURED',
        message: 'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server/.env.',
      });
    }

    const historyMessages = existingConversation ? existingConversation.messages : [];
    const abortController = new AbortController();

    const attachmentsToPersist =
      multimodal.attachments && multimodal.attachments.length > 0
        ? multimodal.attachments
        : undefined;

    if (stream === false) {
      res.on('close', () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      const result = await streamJarvisResponse({
        historyMessages,
        userMessage: trimmedMessage,
        multimodal,
        assistantName,
        userId: req.user._id,
        userName: req.user.name,
        memoryOptions,
        signal: abortController.signal,
      });

      const now = new Date();
      const userMsgDoc = {
        role: 'user',
        content: trimmedMessage,
        timestamp: now,
        attachments: attachmentsToPersist,
      };
      const assistantMsgDoc = {
        role: 'assistant',
        content: result.text,
        timestamp: new Date(),
        metadata: {
          model: result.model,
          interactionId: result.interactionId,
          usage: result.usage,
          toolExecutions: result.toolExecutions?.length ? result.toolExecutions : undefined,
          pendingActions: result.pendingActions?.length ? result.pendingActions : undefined,
          multimodalUsed: multimodal.hasMultimodalContext || undefined,
        },
      };

      const finalActiveContext = finalizeActiveContextForTurn(
        multimodal.nextActiveContext,
        result.text,
        Boolean(req.file)
      );

      let savedConversation;
      if (existingConversation) {
        existingConversation.messages.push(userMsgDoc, assistantMsgDoc);
        if (finalActiveContext) existingConversation.activeContext = finalActiveContext;
        savedConversation = await existingConversation.save();
      } else {
        const title = await generateConversationTitle({
          prompt: trimmedMessage,
          assistantReply: result.text,
        });
        savedConversation = await Conversation.create({
          user: req.user._id,
          title,
          messages: [userMsgDoc, assistantMsgDoc],
          activeContext: finalActiveContext,
        });
      }

      let memoryResult = { saved: [], updated: [], pendingSuggestions: [] };
      if (memoryOptions.enabled && memoryOptions.autoExtract && !abortController.signal.aborted) {
        memoryResult = await processConversationMemoryExtraction({
          userId: req.user._id,
          userMessage: trimmedMessage,
          assistantMessage: result.text,
          conversationId: savedConversation._id,
          autoExtract: memoryOptions.autoExtract,
          reviewBeforeSaving: memoryOptions.reviewBeforeSaving,
          signal: abortController.signal,
        }).catch(() => ({ saved: [], updated: [], pendingSuggestions: [] }));
      }

      return res.status(200).json({
        success: true,
        conversation: savedConversation.toDetail(),
        memoryResult,
      });
    }

    // Server-Sent Events streaming mode
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        abortController.abort();
      }
    });

    writeSSE(res, 'status', {
      status: 'thinking',
      conversationId: existingConversation ? existingConversation._id.toString() : null,
      multimodal: multimodal.hasMultimodalContext,
      activeMode: multimodal.intentMode,
    });

    try {
      const result = await streamJarvisResponse({
        historyMessages,
        userMessage: trimmedMessage,
        multimodal,
        assistantName,
        userId: req.user._id,
        userName: req.user.name,
        memoryOptions,
        signal: abortController.signal,
        onToolStart: (toolInfo) => {
          writeSSE(res, 'tool_start', toolInfo);
        },
        onToolResult: (toolResult) => {
          writeSSE(res, 'tool_result', toolResult);
        },
        onChunk: (chunkText) => {
          writeSSE(res, 'chunk', { text: chunkText });
        },
      });

      if (clientDisconnected || abortController.signal.aborted) {
        if (!res.writableEnded) res.end();
        return;
      }

      const now = new Date();
      const userMsgDoc = {
        role: 'user',
        content: trimmedMessage,
        timestamp: now,
        attachments: attachmentsToPersist,
      };
      const assistantMsgDoc = {
        role: 'assistant',
        content: result.text,
        timestamp: new Date(),
        metadata: {
          model: result.model,
          interactionId: result.interactionId,
          usage: result.usage,
          toolExecutions: result.toolExecutions?.length ? result.toolExecutions : undefined,
          pendingActions: result.pendingActions?.length ? result.pendingActions : undefined,
          multimodalUsed: multimodal.hasMultimodalContext || undefined,
        },
      };

      const finalActiveContext = finalizeActiveContextForTurn(
        multimodal.nextActiveContext,
        result.text,
        Boolean(req.file)
      );

      let savedConversation;
      if (existingConversation) {
        existingConversation.messages.push(userMsgDoc, assistantMsgDoc);
        if (finalActiveContext) existingConversation.activeContext = finalActiveContext;
        savedConversation = await existingConversation.save();
      } else {
        const title = await generateConversationTitle({
          prompt: trimmedMessage,
          assistantReply: result.text,
        }).catch(() => makeFallbackTitle(trimmedMessage));

        savedConversation = await Conversation.create({
          user: req.user._id,
          title,
          messages: [userMsgDoc, assistantMsgDoc],
          activeContext: finalActiveContext,
        });
      }

      let memoryResult = { saved: [], updated: [], pendingSuggestions: [] };
      if (memoryOptions.enabled && memoryOptions.autoExtract && !abortController.signal.aborted) {
        memoryResult = await processConversationMemoryExtraction({
          userId: req.user._id,
          userMessage: trimmedMessage,
          assistantMessage: result.text,
          conversationId: savedConversation._id,
          autoExtract: memoryOptions.autoExtract,
          reviewBeforeSaving: memoryOptions.reviewBeforeSaving,
          signal: abortController.signal,
        }).catch(() => ({ saved: [], updated: [], pendingSuggestions: [] }));
      }

      if (memoryResult.pendingSuggestions.length > 0) {
        writeSSE(res, 'memory_suggestions', {
          conversationId: savedConversation._id.toString(),
          suggestions: memoryResult.pendingSuggestions,
        });
      }

      writeSSE(res, 'done', {
        conversation: savedConversation.toDetail(),
        memoryResult,
      });
      res.end();
    } catch (streamErr) {
      if (clientDisconnected || streamErr?.name === 'AbortError') {
        if (!res.writableEnded) res.end();
        return;
      }

      const classified = classifyGeminiError(streamErr);
      writeSSE(res, 'error', {
        message: classified.message,
        statusCode: classified.statusCode,
        code: classified.code,
      });
      res.end();
    }
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'CHAT_ERROR',
        message: err.message,
      });
    }
    return next(err);
  } finally {
    if (tempImagePath) {
      await cleanupTempFile(tempImagePath);
    }
  }
}

/**
 * GET /api/chat/conversations
 */
export async function getConversations(req, res, next) {
  try {
    const conversations = await Conversation.find({ user: req.user._id })
      .sort({ updatedAt: -1 })
      .limit(100);

    return res.status(200).json({
      success: true,
      conversations: conversations.map((conv) => conv.toSummary()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/chat/conversations/:id
 */
export async function getConversationById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    return res.status(200).json({
      success: true,
      conversation: conversation.toDetail(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/chat/conversations/:id
 */
export async function renameConversation(req, res, next) {
  try {
    const { id } = req.params;
    const { title } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 120) {
      return res.status(400).json({
        success: false,
        message: 'Title must be between 1 and 120 characters',
      });
    }

    const conversation = await Conversation.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: { title: title.trim() } },
      { new: true, runValidators: true }
    );

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    return res.status(200).json({
      success: true,
      conversation: conversation.toSummary(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/chat/conversations/:id
 */
export async function deleteConversation(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const deleted = await Conversation.findOneAndDelete({
      _id: id,
      user: req.user._id,
    });

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Conversation deleted successfully',
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/chat/conversations/:id/context
 * Clears active retained multimodal context (ALL, DOCUMENT, VISION, IMAGE, or CAMERA) on a user-owned conversation.
 */
export async function clearConversationContext(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid conversation ID',
      });
    }

    const conversation = await Conversation.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const scope = req.query?.scope || req.body?.scope || 'ALL';
    conversation.activeContext = applyClearContextToState(conversation.activeContext, scope);
    await conversation.save();

    return res.status(200).json({
      success: true,
      conversation: conversation.toDetail(),
    });
  } catch (err) {
    return next(err);
  }
}
