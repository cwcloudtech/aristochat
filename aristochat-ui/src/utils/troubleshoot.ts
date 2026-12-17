// global/ai-instruct-6: the troubleshooting details of a failed agent call.
// (upgraidator also uses `upstream` for the last failed kubectl or helm
// command of a failed, timed-out or cancelled prompt: step kubectl|helm, no
// http_code; shown as a failed command, not as an unreachable provider.)
//
// A web agent (cwc, qwctl, edtctl, cwclock-cli serve) answers a provider
// failure with HTTP 502 {status, message, usage, upstream{http_code, endpoint,
// step, body}, request{method, url, headers, body} | token_request{method, url,
// headers, body, form}}, every secret already masked as ******* by the agent.
// Reached through CWCloud (an external adapter), the error is CWCloud's 424
// cwai_upstream_error: its `upstream` object (or the JSON in `error`) holds the
// adapter's error body as text in `upstream.body`, and it may carry its own
// `request` / `token_request` (CWCloud's subscription path). Every part is
// parsed defensively: anything may be missing or malformed.

// What the agent / CWCloud writes in place of every secret.
export const MASKED = '*******';

export interface ProviderDetails {
  httpCode: number | null;
  endpoint: string;
  step: string;
  body: string;
}

export interface ReproRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  form: Record<string, string> | null;
}

export interface TroubleshootDetails {
  provider: ProviderDetails | null;
  request: ReproRequest | null;
  // true when `request` is an OIDC token request (the token endpoint failed)
  tokenRequest: boolean;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function text(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// A JSON body pretty-printed, anything else as is.
export function pretty(body: unknown): string {
  if (body === undefined || body === null) {
    return '';
  }
  if (typeof body !== 'string') {
    try {
      return JSON.stringify(body, null, 2);
    } catch {
      return String(body);
    }
  }
  const parsed = parseJson(body.trim());
  return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : body;
}

function stringMap(value: unknown): Record<string, string> {
  const object = asObject(value);
  if (!object) {
    return {};
  }
  const result: Record<string, string> = {};
  Object.entries(object).forEach(([name, v]) => {
    result[name] = text(v);
  });
  return result;
}

function toRequest(value: unknown): ReproRequest | null {
  const object = asObject(value);
  if (!object || typeof object.url !== 'string' || !object.url) {
    return null;
  }
  const form = asObject(object.form);
  return {
    method: typeof object.method === 'string' && object.method ? object.method.toUpperCase() : 'POST',
    url: object.url,
    headers: stringMap(object.headers),
    body: text(object.body),
    form: form && Object.keys(form).length ? stringMap(form) : null,
  };
}

function toProvider(value: unknown): ProviderDetails | null {
  const object = asObject(value);
  if (!object) {
    return null;
  }
  const provider = {
    httpCode: typeof object.http_code === 'number' && Number.isInteger(object.http_code) ? object.http_code : null,
    endpoint: typeof object.endpoint === 'string' ? object.endpoint : '',
    step: typeof object.step === 'string' ? object.step : '',
    body: text(object.body),
  };
  return provider.httpCode !== null || provider.endpoint || provider.step || provider.body ? provider : null;
}

function hasDetails(object: Json): boolean {
  return Boolean(asObject(object.upstream) || asObject(object.request) || asObject(object.token_request));
}

function fromPayload(data: Json, depth: number): TroubleshootDetails {
  // CWCloud: `upstream`, else the same object as JSON in `error`
  const upstream = asObject(data.upstream) || asObject(parseJson(data.error));
  let provider = toProvider(upstream);
  let request = toRequest(data.request);
  let tokenRequest = false;
  if (!request) {
    request = toRequest(data.token_request);
    tokenRequest = request !== null;
  }

  // Through CWCloud: the adapter's own error JSON in `upstream.body` holds the
  // provider's details (deeper, so more precise) and the request it sent.
  const inner = asObject(parseJson(upstream?.body));
  if (inner && depth < 3 && hasDetails(inner)) {
    const nested = fromPayload(inner, depth + 1);
    if (nested.provider) {
      provider = nested.provider;
    }
    if (nested.request) {
      request = nested.request;
      tokenRequest = nested.tokenRequest;
    }
  }
  return { provider, request, tokenRequest };
}

// The troubleshooting details of an agent's (or CWCloud's) error body.
export function parseTroubleshoot(body: string): TroubleshootDetails {
  const data = asObject(parseJson(body));
  if (!data) {
    return { provider: null, request: null, tokenRequest: false };
  }
  return fromPayload(data, 0);
}

// The upstream steps that are commands run by the agent (upgraidator answers
// a failed prompt with the last failed kubectl or helm command as upstream:
// endpoint = the command line, body = "exit code: N" then the output), not
// HTTP calls to the AI provider.
const COMMAND_STEPS = ['kubectl', 'helm'];

// The command's lines of the troubleshooting console.
function commandLines(provider: ProviderDetails): string[] {
  const match = /^exit code: (-?\d+)\r?\n?/.exec(provider.body);
  const output = (match ? provider.body.slice(match[0].length) : provider.body).trim();
  return [
    match ? `command failed: ${provider.step} (exit code ${match[1]})` : `command failed: ${provider.step}`,
    provider.endpoint ? `command: ${provider.endpoint}` : '',
    output ? `output:\n${output}` : '',
  ].filter(Boolean);
}

// The provider's lines of the troubleshooting console ([] without details).
export function providerLines(provider: ProviderDetails | null): string[] {
  if (!provider) {
    return [];
  }
  if (provider.httpCode === null && COMMAND_STEPS.includes(provider.step)) {
    return commandLines(provider);
  }
  const step =
    provider.step === 'token' ? 'token (OIDC token endpoint)' : provider.step === 'model' ? 'model' : provider.step;
  const body = pretty(provider.body);
  return [
    provider.httpCode !== null
      ? `provider: HTTP ${provider.httpCode}`
      : 'provider: HTTP ? (the provider could not be reached)',
    provider.endpoint ? `endpoint: ${provider.endpoint}` : '',
    step ? `step: ${step}` : '',
    body ? `provider response:\n${body}` : '',
  ].filter(Boolean);
}

// A value inside single quotes for a POSIX shell.
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// The request as a curl command: method, full URL, every header, then the
// token form (one --data-urlencode per field) or the body (pretty JSON).
export function curlCommand(request: ReproRequest): string {
  const lines = [`curl -X ${request.method} ${shellQuote(request.url)}`];
  Object.entries(request.headers).forEach(([name, value]) => {
    lines.push(`  -H ${shellQuote(`${name}: ${value}`)}`);
  });
  if (request.form) {
    Object.entries(request.form).forEach(([name, value]) => {
      lines.push(`  --data-urlencode ${shellQuote(`${name}=${value}`)}`);
    });
  } else if (request.body) {
    lines.push(`  --data-raw ${shellQuote(pretty(request.body))}`);
  }
  return lines.join(' \\\n');
}

// The same request for Postman: METHOD URL, "Name: value" lines, a blank
// line, the body (the url-encoded form of a token request).
export function rawRequest(request: ReproRequest): string {
  const lines = [`${request.method} ${request.url}`];
  Object.entries(request.headers).forEach(([name, value]) => lines.push(`${name}: ${value}`));
  if (request.form) {
    lines.push(
      '',
      Object.entries(request.form)
        .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
        .join('&')
    );
  } else if (request.body) {
    lines.push('', pretty(request.body));
  }
  return lines.join('\n');
}

// The "Request to reproduce" console's text ("" without a request).
export function reproduceText(details: TroubleshootDetails): string {
  const { request } = details;
  if (!request) {
    return '';
  }
  return [
    `# secrets are masked as ${MASKED}: replace them with the real values before replaying`,
    ...(details.tokenRequest ? ['# the OIDC token request failed: this is the token request'] : []),
    '',
    '# curl',
    curlCommand(request),
    '',
    '# raw request (Postman)',
    rawRequest(request),
  ].join('\n');
}
