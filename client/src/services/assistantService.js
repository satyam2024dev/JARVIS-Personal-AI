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

export async function clearConversationContextById(conversationId, scope = 'ALL') {
  const { data } = await apiClient.delete(
    `/chat/conversations/${conversationId}/context`,
    { params: { scope } }
  );
  return data?.conversation;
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
  multimodal = null,
  signal,
  onStatus,
  onToolStart,
  onToolResult,
  onChunk,
  onMemorySuggestions,
}) {
  const hasImageFile = Boolean(multimodal?.imageFile);
  let requestBody;
  const headers = {
    Accept: 'text/event-stream',
  };

  if (hasImageFile) {
    const formData = new FormData();
    formData.append('image', multimodal.imageFile);
    formData.append('message', typeof message === 'string' ? message : '');
    if (conversationId) formData.append('conversationId', conversationId);
    if (assistantName) formData.append('assistantName', assistantName);
    if (memoryOptions) formData.append('memoryOptions', JSON.stringify(memoryOptions));
    formData.append('stream', 'true');
    if (multimodal.imageKind) formData.append('imageKind', multimodal.imageKind);
    if (multimodal.documentId) formData.append('documentId', multimodal.documentId);
    if (multimodal.visionHistoryId) formData.append('visionHistoryId', multimodal.visionHistoryId);
    if (multimodal.cameraContext) {
      formData.append('cameraContext', JSON.stringify(multimodal.cameraContext));
    }
    if (multimodal.clearContext) {
      formData.append('clearContext', Array.isArray(multimodal.clearContext) ? multimodal.clearContext.join(',') : String(multimodal.clearContext));
    }
    requestBody = formData;
  } else {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify({
      message,
      conversationId: conversationId || undefined,
      assistantName,
      memoryOptions,
      documentId: multimodal?.documentId || undefined,
      visionHistoryId: multimodal?.visionHistoryId || undefined,
      cameraContext: multimodal?.cameraContext || undefined,
      clearContext: multimodal?.clearContext || undefined,
      stream: true,
    });
  }

  const response = await fetch(`${API_BASE_URL}/chat/message`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: requestBody,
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
