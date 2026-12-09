export type MessageRole = 'user' | 'assistant' | 'error';

export interface ChatUsage {
  prompt: number;
  completion: number;
  total: number;
}

export interface ChatRequestPayload {
  adapter: string;
  settings: {
    max_tokens: number;
  };
  message: string;
  regenerate: boolean;
  enable_history: boolean;
}

export interface ChatResponsePayload {
  status: string;
  message: string;
  usage?: ChatUsage;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  usage?: ChatUsage;
  // role 'error': the troubleshooting console's text (status, request, body)
  detail?: string;
  // role 'error': the "Request to reproduce" console's text (curl + raw), when
  // the agent gave the provider request that failed
  reproduce?: string;
}
