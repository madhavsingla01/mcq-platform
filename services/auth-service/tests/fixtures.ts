import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:net';
import type { TestContext } from 'node:test';
import mongoose from 'mongoose';
import { isRecord } from '../src/utils/requestValues.js';

export function fixtureMongoUri(testName: string) {
  return `mongodb://127.0.0.1:27017/qf_${testName}_${randomUUID().replaceAll('-', '')}`;
}

export async function openFixtureDatabase(t: TestContext, uri: string) {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27017\/qf_[a-z_]+_[a-f0-9]{32}$/);
  const expected = new URL(uri).pathname.slice(1);
  const { connection } = await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  const db = connection.db;
  if (!db || db.databaseName !== expected) {
    await mongoose.disconnect();
    assert.fail('Connected database does not match the disposable fixture');
  }
  t.after(async () => {
    try { await db.dropDatabase(); } finally { await mongoose.disconnect(); }
  });
  return db;
}

export async function fixtureServerPort(t: TestContext, server: Server) {
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return address.port;
}

export function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value), 'Expected a JSON object');
  return value;
}

export function string(value: unknown): string {
  assert.ok(typeof value === 'string', 'Expected a string');
  return value;
}

export function fixtureMail(value: unknown) {
  const input = record(value);
  return { id: string(input.id), to: string(input.to), template: string(input.template), code: string(input.code) };
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | undefined;
  origin?: string;
  anonymous?: boolean;
}

interface AuthResponse {
  status: number;
  body: Record<string, unknown>;
  token: string | undefined;
}

export function authClient(origin: string) {
  const cookies = new Map<string, string>();
  async function call(path: string, options: RequestOptions = {}): Promise<AuthResponse> {
    const { method = 'GET', body, token, origin: requestOrigin, anonymous = false } = options;
    const headers = new Headers();
    if (body) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (requestOrigin) headers.set('Origin', requestOrigin);
    if (!anonymous && cookies.size) {
      headers.set('Cookie', [...cookies].map(([key, value]) => `${key}=${value}`).join('; '));
      const csrfToken = cookies.get('csrfToken');
      if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
          (cookies.has('accessToken') || cookies.has('registrationToken'))) {
        headers.set('x-csrf-token', csrfToken);
      }
    }
    const response = await fetch(origin + '/api/v1/auth' + path, {
      method, headers, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';', 1);
      assert.ok(pair);
      const separator = pair.indexOf('=');
      const key = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (!value || /Max-Age=0/i.test(raw)) cookies.delete(key);
      else cookies.set(key, value);
    }
    const responseBody: unknown = await response.json();
    return { status: response.status, body: record(responseBody), token: cookies.get('accessToken') };
  }
  return Object.assign(call, { cookies });
}
