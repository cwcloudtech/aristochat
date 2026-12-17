export interface AgentCredentials {
  username: string;
  password?: string;
}

export interface Agent {
  name: string;
  url: string;
  headers?: Record<string, string>;
  credentials?: AgentCredentials;
  // How long to wait for an answer, in seconds (none by default): raise it for
  // agents whose answers take long (upgraidator: up to 15 minutes).
  timeout?: number;
}
