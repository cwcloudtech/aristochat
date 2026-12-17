import { AgentError, errorConsoleText, reproduceConsoleText } from '../services/chatApi';
import { curlCommand, parseTroubleshoot, providerLines, rawRequest, reproduceText, shellQuote } from './troubleshoot';

const agentError = {
  status: 'ko',
  message: 'the AI provider refused the request (http 429)',
  usage: {},
  upstream: {
    http_code: 429,
    endpoint: 'https://api.openai.com/v1/chat/completions',
    step: 'model',
    body: '{"error":{"message":"Rate limit reached"}}',
  },
  request: {
    method: 'POST',
    url: 'https://api.openai.com/v1/chat/completions',
    headers: { Authorization: 'Bearer *******', 'Content-Type': 'application/json' },
    body: '{"model":"gpt-4o","messages":[{"role":"user","content":"it\'s me"}]}',
  },
};

const tokenError = {
  status: 'ko',
  message: 'the OIDC token endpoint refused the request (http 401)',
  usage: {},
  upstream: { http_code: 401, endpoint: 'https://idp.example.com/token', step: 'token', body: 'invalid_client' },
  token_request: {
    method: 'POST',
    url: 'https://idp.example.com/token',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&client_assertion=*******',
    form: { grant_type: 'client_credentials', client_assertion: '*******', scope: 'a b' },
  },
};

describe('parseTroubleshoot', () => {
  it('reads the web agent error shape', () => {
    const details = parseTroubleshoot(JSON.stringify(agentError));
    expect(details.provider).toEqual({
      httpCode: 429,
      endpoint: 'https://api.openai.com/v1/chat/completions',
      step: 'model',
      body: '{"error":{"message":"Rate limit reached"}}',
    });
    expect(details.request?.headers.Authorization).toBe('Bearer *******');
    expect(details.tokenRequest).toBe(false);
  });

  it('reads a token request', () => {
    const details = parseTroubleshoot(JSON.stringify(tokenError));
    expect(details.tokenRequest).toBe(true);
    expect(details.request?.form).toEqual({ grant_type: 'client_credentials', client_assertion: '*******', scope: 'a b' });
    expect(details.provider?.step).toBe('token');
  });

  it("reads the adapter's details inside CWCloud's 424", () => {
    const cwcloud = {
      status: 'ko',
      i18n_code: 'cwai_upstream_error',
      upstream: { http_code: 502, source: 'adapter', adapter: 'cwc', body: JSON.stringify(agentError) },
      request: { method: 'POST', url: 'https://cwc.example.com/', headers: { 'X-Auth-Token': '*******' }, body: '{}' },
    };
    const details = parseTroubleshoot(JSON.stringify(cwcloud));
    expect(details.provider?.httpCode).toBe(429);
    expect(details.provider?.endpoint).toBe('https://api.openai.com/v1/chat/completions');
    expect(details.request?.url).toBe('https://api.openai.com/v1/chat/completions');
  });

  it("falls back on CWCloud's own upstream and request when the adapter's body is not JSON", () => {
    const cwcloud = {
      error: JSON.stringify({ http_code: 500, body: 'boom', source: 'adapter' }),
      request: { method: 'post', url: 'https://cwc.example.com/', headers: { 'X-Auth-Token': '*******' }, body: '{"a":1}' },
    };
    const details = parseTroubleshoot(JSON.stringify(cwcloud));
    expect(details.provider).toEqual({ httpCode: 500, endpoint: '', step: '', body: 'boom' });
    expect(details.request?.method).toBe('POST');
    expect(details.request?.url).toBe('https://cwc.example.com/');
  });

  it('gives nothing for a body without details', () => {
    expect(parseTroubleshoot('<html>bad gateway</html>')).toEqual({ provider: null, request: null, tokenRequest: false });
    expect(parseTroubleshoot('{"status":"ko","message":"bad payload"}')).toEqual({
      provider: null,
      request: null,
      tokenRequest: false,
    });
  });
});

describe('curl and raw', () => {
  it('quotes for the shell', () => {
    expect(shellQuote("it's")).toBe("'it'\\''s'");
  });

  it('builds the curl command with every header and the pretty body', () => {
    const request = parseTroubleshoot(JSON.stringify(agentError)).request!;
    expect(curlCommand(request)).toBe(
      [
        "curl -X POST 'https://api.openai.com/v1/chat/completions'",
        "  -H 'Authorization: Bearer *******'",
        "  -H 'Content-Type: application/json'",
        `  --data-raw '{\n  "model": "gpt-4o",\n  "messages": [\n    {\n      "role": "user",\n      "content": "it'\\''s me"\n    }\n  ]\n}'`,
      ].join(' \\\n')
    );
    expect(rawRequest(request)).toBe(
      [
        'POST https://api.openai.com/v1/chat/completions',
        'Authorization: Bearer *******',
        'Content-Type: application/json',
        '',
        JSON.stringify(JSON.parse(agentError.request.body), null, 2),
      ].join('\n')
    );
  });

  it('builds a token request from its form', () => {
    const request = parseTroubleshoot(JSON.stringify(tokenError)).request!;
    expect(curlCommand(request)).toContain("--data-urlencode 'client_assertion=*******'");
    expect(rawRequest(request).split('\n').pop()).toBe(
      'grant_type=client_credentials&client_assertion=*******&scope=a%20b'
    );
  });

  it('starts the reproduce text with the masked note', () => {
    const textModel = reproduceText(parseTroubleshoot(JSON.stringify(agentError)));
    expect(textModel.split('\n')[0]).toContain('*******');
    expect(textModel).toContain('# raw request (Postman)');
    expect(textModel).not.toContain('OIDC token request');
    expect(reproduceText(parseTroubleshoot(JSON.stringify(tokenError)))).toContain('OIDC token request');
    expect(reproduceText({ provider: null, request: null, tokenRequest: false })).toBe('');
  });
});

describe('consoles of a failed agent call', () => {
  const error = new AgentError('refused', 502, 'POST https://cwc.example.com/', JSON.stringify(agentError));

  it('adds the provider details to the troubleshooting console', () => {
    const consoleText = errorConsoleText('cwc', error);
    expect(consoleText).toContain('HTTP 502');
    expect(consoleText).toContain('provider: HTTP 429');
    expect(consoleText).toContain('endpoint: https://api.openai.com/v1/chat/completions');
    expect(consoleText).toContain('step: model');
    expect(consoleText).toContain('"message": "Rate limit reached"');
  });

  it('gives the request to reproduce only when the error has one', () => {
    expect(reproduceConsoleText(error)).toContain("curl -X POST 'https://api.openai.com/v1/chat/completions'");
    expect(reproduceConsoleText(new AgentError('down', null, 'POST https://cwc.example.com/', ''))).toBe('');
    expect(reproduceConsoleText(new Error('x'))).toBe('');
  });
});

describe('a failed kubectl or helm command (upgraidator)', () => {
  const body = JSON.stringify({
    status: 'ko',
    message: 'the prompt timed out after 15m0s; last failed command: kubectl get pods -n x (exit code 1)',
    usage: { total: 35, prompt: 30, completion: 5 },
    upstream: {
      endpoint: 'kubectl get pods -n x',
      step: 'kubectl',
      body: 'exit code: 1\nError from server (Forbidden): pods is forbidden',
    },
    command_errors: [{ tool: 'kubectl', command: 'kubectl get pods -n x', exit_code: 1 }],
  });

  it('shows the command, its exit code and its output, not an unreachable provider', () => {
    const details = parseTroubleshoot(body);
    expect(providerLines(details.provider)).toEqual([
      'command failed: kubectl (exit code 1)',
      'command: kubectl get pods -n x',
      'output:\nError from server (Forbidden): pods is forbidden',
    ]);
    expect(details.request).toBeNull();
    const text = errorConsoleText('upgraidator', new AgentError('x', 504, 'POST https://upgraidator/', body));
    expect(text).toContain('HTTP 504');
    expect(text).toContain('command failed: kubectl (exit code 1)');
    expect(text).not.toContain('could not be reached');
    expect(reproduceConsoleText(new AgentError('x', 504, 'POST https://upgraidator/', body))).toBe('');
  });

  it('still reads a provider without http code as unreachable', () => {
    const provider = { httpCode: null, endpoint: 'https://api.example.com', step: 'model', body: 'dial tcp: timeout' };
    expect(providerLines(provider)[0]).toBe('provider: HTTP ? (the provider could not be reached)');
  });
});
