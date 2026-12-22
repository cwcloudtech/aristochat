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
  // The agent's certificate is not checked: the docker image's nginx relays the
  // calls, since a browser can't ignore an invalid certificate.
  tls_ignore?: boolean;
  // The relay's path, set by the docker image for the agents with tls_ignore.
  proxy?: string;
}
