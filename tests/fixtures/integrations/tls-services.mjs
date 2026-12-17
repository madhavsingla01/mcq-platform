import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:https';
import path from 'node:path';

export async function startIntegrationFixtures(directory, gateway) {
  const certPath = path.join(directory, 'fixture-ca.pem');
  const keyPath = path.join(directory, 'fixture-key.pem');
  const gitOpenSsl = 'C:/Program Files/Git/usr/bin/openssl.exe';
  const openssl = process.env.OPENSSL_BINARY || (process.platform === 'win32' && existsSync(gitOpenSsl) ? gitOpenSsl : 'openssl');
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', keyPath, '-out', certPath], { windowsHide: true, stdio: 'ignore', timeout: 15000 });

  const control = randomBytes(32).toString('hex');
  const webhookSecret = randomBytes(32).toString('hex');
  const generatorToken = randomBytes(32).toString('hex');
  const basic = 'Basic ' + Buffer.from('quizfocus-fixture:' + control).toString('base64');
  const revoked = new Set();
  const codes = new Map();
  const accessTokens = new Map();
  const knownDeliveries = new Map();
  let failedProvider = false;
  let origin;
  const server = createServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, async (req, res) => {
    const url = new URL(req.url, 'https://127.0.0.1');
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(200, {
        issuer: origin, authorization_endpoint: origin + '/__fixture/authorize', token_endpoint: origin + '/__fixture/token',
        response_types_supported: ['code'], grant_types_supported: ['authorization_code'],
        code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: ['quizfocus:read', 'quizfocus:write'],
      });
    }
    if (!url.pathname.startsWith('/__fixture/')) {
      if (!url.pathname.startsWith('/api/v1/ai/') && !url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
        return json(404, {});
      }
      const upstream = httpRequest(new URL(url.pathname + url.search, gateway), {
        method: req.method, headers: req.headers,
      }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.setTimeout(15000, () => upstream.destroy());
      upstream.on('error', () => { if (!res.headersSent) json(502, {}); else res.destroy(); });
      req.pipe(upstream);
      return;
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) return json(413, {});
        chunks.push(chunk);
      }
      const text = Buffer.concat(chunks).toString();
      switch (url.pathname) {
        case '/__fixture/introspect': {
          if (req.headers.authorization !== basic) return json(401, {});
          const token = new URLSearchParams(text).get('token') ?? '';
          if (revoked.has(token)) return json(200, { active: false });
          const authorized = accessTokens.get(token);
          if (authorized) return json(200, { active: true, iss: origin, ...authorized });
          const actor = /^(read|write|full|other-audience)\.([a-f\d]{24})$/.exec(token);
          if (!actor) return json(200, { active: false });
          const scope = actor[1] === 'read' ? 'quizfocus:read' : actor[1] === 'write' ? 'quizfocus:write' : 'quizfocus:read quizfocus:write';
          return json(200, { active: true, iss: origin, scope, quizfocus_user_id: actor[2],
            aud: actor[1] === 'other-audience' ? origin + '/different-resource' : origin + '/api/v1/ai/mcp',
            exp: Math.floor(Date.now() / 1000) + 60,
          });
        }
        case '/__fixture/authorize': {
          const params = url.searchParams;
          // The disposable fixture pre-registers exactly one redirect for each test account.
          const client = /^fixture-client\.([a-f\d]{24})$/.exec(params.get('client_id') ?? '');
          const redirectUri = origin + '/__fixture/callback';
          const resource = origin + '/api/v1/ai/mcp';
          const challenge = params.get('code_challenge');
          const state = params.get('state');
          const scope = params.get('scope') ?? 'quizfocus:read quizfocus:write';
          if (!client || params.get('redirect_uri') !== redirectUri || params.get('resource') !== resource ||
              params.get('response_type') !== 'code' || params.get('code_challenge_method') !== 'S256' ||
              !challenge || !state || scope.split(' ').some(value => !['quizfocus:read', 'quizfocus:write'].includes(value))) {
            return json(400, { error: 'invalid_request' });
          }
          const code = randomBytes(32).toString('hex');
          codes.set(code, { clientId: client[0], account: client[1], challenge, scope, resource, redirectUri });
          const callback = new URL(redirectUri);
          callback.search = new URLSearchParams({ code, state, iss: origin }).toString();
          res.writeHead(302, { Location: callback.href }).end();
          return;
        }
        case '/__fixture/token': {
          const params = new URLSearchParams(text);
          const code = params.get('code');
          const session = codes.get(code);
          const digest = createHash('sha256').update(params.get('code_verifier') ?? '').digest('base64url');
          if (!session || digest !== session.challenge || params.get('grant_type') !== 'authorization_code' ||
              params.get('client_id') !== session.clientId || params.get('redirect_uri') !== session.redirectUri ||
              params.get('resource') !== session.resource) return json(400, { error: 'invalid_grant' });
          codes.delete(code);
          const access_token = randomBytes(32).toString('hex');
          accessTokens.set(access_token, { aud: session.resource, scope: session.scope, quizfocus_user_id: session.account,
            exp: Math.floor(Date.now() / 1000) + 60 });
          return json(200, { access_token, token_type: 'Bearer', expires_in: 60, scope: session.scope });
        }
        case '/__fixture/revoke':
          if (req.headers.authorization !== basic) return json(401, {});
          revoked.add(text);
          return json(200, {});
        case '/__fixture/generate': {
          if (req.headers.authorization !== 'Bearer ' + generatorToken) return json(401, {});
          const input = JSON.parse(text);
          if (input.schema !== 'quizfocus.mcq-generation.v1') return json(400, {});
          if (input.topic === 'Temporary generation outage' && !failedProvider) {
            failedProvider = true;
            return json(503, {});
          }
          const correctIndex = input.topic === 'Malformed provider result' ? 9 : 0;
          return json(200, { questions: [{ prompt: 'Which number is even?', choices: ['4', '5'], correctIndex }] });
        }
        case '/__fixture/webhook': {
          const id = req.headers['webhook-id'];
          const timestamp = req.headers['webhook-timestamp'];
          const signature = req.headers['webhook-signature'];
          if (typeof id !== 'string' || typeof timestamp !== 'string' || !/^\d+$/.test(timestamp) ||
              Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 || typeof signature !== 'string' ||
              !/^v1=[a-f\d]{64}$/.test(signature)) return json(401, {});
          const verified = createHmac('sha256', webhookSecret).update(id + '.' + timestamp + '.' + text).digest();
          if (!timingSafeEqual(verified, Buffer.from(signature.slice(3), 'hex'))) return json(401, {});
          if (!knownDeliveries.has(id)) {
            knownDeliveries.set(id, text);
            return json(503, {});
          }
          if (knownDeliveries.get(id) !== text) return json(409, {});
          res.writeHead(204).end();
          return;
        }
        default: return json(404, {});
      }
    } catch {
      if (!res.headersSent) json(400, {});
      else res.destroy();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'https://127.0.0.1:' + server.address().port;
  return {
    environment: {
      NODE_EXTRA_CA_CERTS: certPath, MCP_PUBLIC_ORIGIN: origin, MCP_OAUTH_ISSUER: origin,
      MCP_OAUTH_INTROSPECTION_URL: origin + '/__fixture/introspect',
      MCP_OAUTH_INTROSPECTION_CLIENT_ID: 'quizfocus-fixture', MCP_OAUTH_INTROSPECTION_CLIENT_SECRET: control,
      INTEGRATION_GENERATION_URL: origin + '/__fixture/generate', INTEGRATION_GENERATION_TOKEN: generatorToken,
      INTEGRATION_GENERATION_DAILY_LIMIT: '3', VERIFICATION_WEBHOOK_SECRET: webhookSecret,
      DRAFT_READS_PER_MINUTE: '20', DRAFT_WRITES_PER_MINUTE: '15', AI_GATEWAY_REQUESTS_PER_MINUTE: '1000',
    },
    close: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}
