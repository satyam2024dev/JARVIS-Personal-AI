import apiClient, { API_BASE_URL } from './apiClient';

export async function fetchConversations() {
  const { data } = await apiClient.get('/chat/conversations');
  return data?.conversations || [];
}

export async function fetchConversationById(conversationId) {
  const { data } = await apiClient.get(`/chat/conversations/${conversationId}`);
  return data?.conversation;
}

export async function renameConversationById(conversationId, title) {
  const { data } = await apiClient.patch(`/chat/conversations/${conversationId}`, { title });
  return data?.conversation;
}

export async function deleteConversationById(conversationId) {
  const { data } = await apiClient.delete(`/chat/conversations/${conversationId}`);
  return data;
}

/**
 * Sends a prompt to POST /api/chat/message over Server-Sent Events (fetch stream)
 * and delivers tool lifecycle events + progressive text chunks.
 */
export async function streamChatMessage({
  message,
  conversationId,
  assistantName,
  memoryOptions,
  signal,
  onStatus,
  onToolStart,
  onToolResult,
  onChunk,
  onMemorySuggestions,
}) {
  const response = await fetch(`${API_BASE_URL}/chat/message`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      message,
      conversationId: conversationId || undefined,
      assistantName,
      memoryOptions,
      stream: true,
    }),
    signal,
  });

  if (!response.ok) {
    let errMessage = `Request failed with status ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson?.message) errMessage = errJson.message;
    } catch {
      // Fallback to HTTP status message
    }
    throw new Error(errMessage);
  }

  if (!response.body) {
    throw new Error('Streaming response is not supported by this browser.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let completedConversation = null;

  const processFrame = (frameText) => {
    const lines = frameText.split(/\r?\n/);
    let eventName = 'message';
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;

    const rawData = dataLines.join('\n');
    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }

    if (eventName === 'status') {
      onStatus?.(parsed);
    } else if (eventName === 'tool_start') {
      onToolStart?.(parsed);
    } else if (eventName === 'tool_result') {
      onToolResult?.(parsed);
    } else if (eventName === 'chunk') {
      if (typeof parsed?.text === 'string' && parsed.text.length > 0) {
        onChunk?.(parsed.text);
      }
    } else if (eventName === 'memory_suggestions') {
      if (Array.isArray(parsed?.suggestions) && parsed.suggestions.length > 0) {
        onMemorySuggestions?.(parsed);
      }
    } else if (eventName === 'done') {
      completedConversation = parsed?.conversation || null;
    } else if (eventName === 'error') {
      throw new Error(parsed?.message || 'AI response generation failed.');
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || '';

      for (const frame of frames) {
        if (frame.trim()) {
          processFrame(frame);
        }
      }
    }

    if (buffer.trim()) {
      processFrame(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  if (!completedConversation) {
    throw new Error('Connection interrupted before AI response completed.');
  }

  return completedConversation;
}
