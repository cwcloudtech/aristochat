import { Agent } from '../types/agent';
import { ChatResponsePayload } from '../types/chat';
import { parseTroubleshoot, providerLines, reproduceText } from '../utils/troubleshoot';

function buildHeaders(agent: Agent): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (agent.headers) {
    Object.assign(headers, agent.headers);
  } else if (agent.credentials?.username) {
    const { username, password = '' } = agent.credentials;
    headers.Authorization = `Basic ${window.btoa(`${username}:${password}`)}`;
  }

  return headers;
}

// AgentError is a failed call to an agent, with what the troubleshooting
// console shows: the agent's HTTP status (null when unreachable), the request
// and the raw response body.
export class AgentError extends Error {
  status: number | null;
  endpoint: string;
  body: string;

  constructor(message: string, status: number | null, endpoint: string, body: string) {
    super(message);
    this.name = 'AgentError';
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}

function prettyBody(body: string): string {
  const text = body.trim();
  if (!text) {
    return '';
  }
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return body;
  }
}

// The troubleshooting console's plain text for a failed call: agent, HTTP
// status, request, the provider's details when the agent (or CWCloud) gave
// them (HTTP code, endpoint, step, response) and the raw body (pretty-printed
// when JSON), ready to be copied.
export function errorConsoleText(agentName: string, error: unknown): string {
  if (!(error instanceof AgentError)) {
    return [`agent: ${agentName}`, `error: ${(error as Error)?.message || String(error)}`].join('\n');
  }
  const body = prettyBody(error.body);
  const provider = providerLines(parseTroubleshoot(error.body).provider);
  return [
    `agent: ${agentName}`,
    error.status === null ? 'HTTP ? (the agent could not be reached)' : `HTTP ${error.status}`,
    error.endpoint,
    error.status === null ? `error: ${error.message}` : '',
    provider.length ? `\n${provider.join('\n')}` : '',
    body ? `\nagent response:\n${body}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// The "Request to reproduce" console's text: the provider request the agent
// (or CWCloud) sent for the call that failed, as curl then raw for Postman,
// secrets masked as *******. "" when the error carries no request.
export function reproduceConsoleText(error: unknown): string {
  return error instanceof AgentError ? reproduceText(parseTroubleshoot(error.body)) : '';
}

interface SendMessageOptions {
  message: string;
  adapter: string;
  maxTokens: number;
  regenerate: boolean;
  enableHistory: boolean;
}

export async function sendMessage(
  agent: Agent,
  { message, adapter, maxTokens, regenerate, enableHistory }: SendMessageOptions
): Promise<ChatResponsePayload> {
  const endpoint = new URL('/', agent.url).toString();
  const request = `POST ${endpoint}`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(agent),
      body: JSON.stringify({
        adapter,
        settings: { max_tokens: maxTokens },
        message,
        regenerate,
        enable_history: enableHistory,
      }),
    });
  } catch (error) {
    throw new AgentError(`Unable to reach "${agent.name}": ${(error as Error).message}`, null, request, '');
  }

  //? read as text first: the body is shown as is in the troubleshooting console
  const raw = await response.text().catch(() => '');
  let data: ChatResponsePayload | null = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    // Not JSON (a proxy's error page...): kept as the raw body.
  }

  if (!response.ok || data?.status !== 'ok' || !data) {
    throw new AgentError(
      data?.message || `"${agent.name}" returned an error (${response.status}).`,
      response.status,
      request,
      raw
    );
  }

  return data;
}
