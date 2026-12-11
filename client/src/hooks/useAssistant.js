import { createContext, useContext } from 'react';

export const AssistantContext = createContext(null);

export function useAssistant() {
  const ctx = useContext(AssistantContext);
  if (!ctx) {
    throw new Error('useAssistant must be used inside an AssistantProvider');
  }
  return ctx;
}
