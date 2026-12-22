import { AgentError, agentTimeoutMs, formatSeconds, sendMessage } from './chatApi';

const options = { message: 'hi', adapter: 'x', maxTokens: 100, regenerate: false, enableHistory: false };

describe('agent timeout', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reads the timeout in seconds, none by default', () => {
    expect(agentTimeoutMs({ name: 'a', url: 'https://a' })).toBe(0);
    expect(agentTimeoutMs({ name: 'a', url: 'https://a', timeout: 930 })).toBe(930000);
    expect(agentTimeoutMs({ name: 'a', url: 'https://a', timeout: '90' as unknown as number })).toBe(90000);
    expect(agentTimeoutMs({ name: 'a', url: 'https://a', timeout: -1 })).toBe(0);
    expect(formatSeconds(930000)).toBe('15 min 30 s');
    expect(formatSeconds(900000)).toBe('15 min');
    expect(formatSeconds(45000)).toBe('45 s');
  });

  it('aborts the call after the timeout with a clear error', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    global.fetch = jest.fn((_url, init?: RequestInit) => {
      signal = init?.signal || undefined;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }) as unknown as typeof fetch;
    const call = sendMessage({ name: 'upgraidator', url: 'https://u', timeout: 930 }, options);
    jest.advanceTimersByTime(930000);
    await expect(call).rejects.toThrow('"upgraidator" did not answer within 15 min 30 s (its timeout).');
    await call.catch((error) => expect((error as AgentError).status).toBeNull());
  });

  it('does not abort without a timeout', async () => {
    global.fetch = jest.fn((_url, init?: RequestInit) => {
      expect(init?.signal).toBeUndefined();
      return Promise.resolve(new Response('{"status":"ok","response":"hello"}', { status: 200 }));
    }) as unknown as typeof fetch;
    await expect(sendMessage({ name: 'edtctl', url: 'https://e' }, options)).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('tls_ignore', () => {
  it("calls the agent through nginx's relay, and shows the agent's url in the errors", async () => {
    global.fetch = jest.fn(() => Promise.resolve(new Response('bad gateway', { status: 502 }))) as unknown as typeof fetch;
    const agent = { name: 'u', url: 'https://u.example.com', tls_ignore: true, proxy: '/agents/1' };
    const error = await sendMessage(agent, options).catch((e) => e as AgentError);
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('/agents/1');
    expect((error as AgentError).endpoint).toBe("POST https://u.example.com/ (through aristochat's /agents/1)");
  });
});
