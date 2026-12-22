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

// The agent's timeout in milliseconds, 0 when it has none (a number or a
// numeric string of seconds in AGENTS_ENDPOINTS).
export function agentTimeoutMs(agent: Agent): number {
  const seconds = Number(agent.timeout);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
}

// "15 min", "1 min 30 s", "45 s".
export function formatSeconds(ms: number): string {
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return [minutes ? `${minutes} min` : '', seconds || !minutes ? `${seconds} s` : ''].filter(Boolean).join(' ');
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
  const agentUrl = new URL('/', agent.url).toString();
  const endpoint = agent.proxy || agentUrl;
  const request = `POST ${agentUrl}${agent.proxy ? ` (through aristochat's ${agent.proxy})` : ''}`;

  const timeoutMs = agentTimeoutMs(agent);
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  const timedOut = () =>
    new AgentError(`"${agent.name}" did not answer within ${formatSeconds(timeoutMs)} (its timeout).`, null, request, '');

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      signal: controller?.signal,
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
    clearTimeout(timer);
    if (controller?.signal.aborted) {
      throw timedOut();
    }
    throw new AgentError(`Unable to reach "${agent.name}": ${(error as Error).message}`, null, request, '');
  }

  //? read as text first: the body is shown as is in the troubleshooting console
  const raw = await response.text().catch(() => '');
  clearTimeout(timer);
  if (controller?.signal.aborted && !raw) {
    throw timedOut();
  }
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
