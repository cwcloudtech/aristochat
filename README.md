# aristochat

This chat is a web interface similar to chatGPT for CWCloud's agents like [`cwc`](https://www.cwcloud.tech/docs/tutorials/cli/public/#create-a-web-agent), [`qwctl`](https://www.cwcloud.tech/docs/tutorials/observability/qwctl/#create-a-web-agent) or [`edtctl`](https://www.cwcloud.tech/docs/tutorials/observability/edtctl/#create-a-web-agent).

![aristochat-1](./img/aristochat-1.png)

![aristochat-2](./img/aristochat-2.png)

## Complete documentation

You can find the complete documentation [here](https://www.cwcloud.tech/docs/tutorials/aristochat).

## Getting started

### Using pnpm

#### Build

```sh
cd aristochat-ui
pnpm install
pnpm start
```

`aristochat-ui/.env.development` contains a sample `REACT_APP_AGENTS_ENDPOINTS` so the app has agents to pick from out of the box; edit it to point at real agent URLs.

### Configuring agents

`REACT_APP_AGENTS_ENDPOINTS` is a JSON array of agents:

```json
[
  { "name": "cwc", "url": "https://cwc.cwcloud.tech", "headers": { "X-Api-Key": "<key>" } },
  { "name": "qwctl", "url": "https://qwctl.cwcloud.tech", "credentials": { "username": "admin", "password": "admin" } },
  { "name": "edtctl", "url": "https://edtctl.cwcloud.tech" }
]
```

`headers`, `credentials` (turned into HTTP Basic auth), or neither may be provided per agent.

`timeout` (seconds, optional) is how long aristochat waits for an agent's answer; without it, the browser waits as long as the connection stays open. Set it above the agent's own limit, so the agent's error details arrive first: upgraidator stops a prompt after 15 minutes, hence `{ "name": "upgraidator", "url": "https://upgraidator.example.com", "timeout": 930 }`. A proxy or gateway in front of the agent needs a timeout at least as long (an Envoy route defaults to 15 seconds). Past it, the troubleshooting console says the agent did not answer within its timeout.

### Basic auth on the web page

`ARISTOCHAT_AUTHS` is an optional JSON array of accounts. When it is set, the docker image asks for one of them (HTTP basic auth) on every page. Its entrypoint generates the nginx configuration at startup; only a hash of the passwords is written in the container:

```sh
ARISTOCHAT_AUTHS='[{"username":"foo","password":"bar"}]'
```

Unset or empty: no authentication. An invalid value stops the container with an error, rather than leaving the page open. Basic auth sends the password with each request: put TLS in front.

⚠️ aristochat calls the agents from the browser, so whoever opens the page can read their `headers` and `credentials` (except with `tls_ignore`, see below). Set `ARISTOCHAT_AUTHS` as soon as an agent has some.

### Agent with an invalid certificate

A web page can't ignore an invalid certificate: the browser blocks the call to the agent. Set `tls_ignore` to `true` on that agent (`false` by default):

```json
[
  { "name": "upgraidator", "url": "https://upgraidator.example.com", "tls_ignore": true, "headers": { "X-Api-Key": "<key>" } }
]
```

The nginx of the docker image then relays the calls (`/agents/<index>`) without checking the certificate, so the container must be able to reach the agent. It adds the agent's `headers` or `credentials` itself: they are no longer readable in the browser, and the agent doesn't need CORS. This option has no effect with `pnpm start`.

⚠️ Without `ARISTOCHAT_AUTHS`, anyone who reaches aristochat can use this relay. And since the certificate isn't checked, someone on the network between aristochat and the agent could read the calls: prefer a valid certificate when you can.

### Using docker

```sh
docker compose up --build --force-recreate
```

Note: __any double quote in the `AGENTS_ENDPOINTS` environment variable must be backslash-escaped__ (`\"`) or the substitution will produce invalid JavaScript.

A public image is available here `rg.fr-par.scw.cloud/aristochat-g3kljh/aristochat-ui:latest`.
