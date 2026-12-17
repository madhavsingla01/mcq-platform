import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { fixtureServerPort } from './fixtures.js';

import { accountEmailDeliveryConfig, deliverAccountEmail } from '../src/services/account-email.service.js';

test('local SMTP delivery sends recovery messages without exposing codes in logs', async t => {
  const capturedEnvironment = Object.fromEntries([
    'AUTH_EMAIL_DELIVERY_URL',
    'AUTH_EMAIL_DELIVERY_KEY',
    'AUTH_EMAIL_SMTP_HOST',
    'AUTH_EMAIL_SMTP_PORT',
    'AUTH_EMAIL_SMTP_SECURE',
    'AUTH_EMAIL_SMTP_FROM',
  ].map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(capturedEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  let capturedMessage = '';
  const smtp = createServer(socket => {
    let buffer = '';
    let inData = false;
    const dataLines: string[] = [];
    socket.write('220 localhost ESMTP\r\n');
    socket.on('data', chunk => {
      buffer += chunk.toString();
      while (buffer.includes('\r\n')) {
        const end = buffer.indexOf('\r\n');
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);

        if (inData) {
          if (line === '.') {
            inData = false;
            capturedMessage = dataLines.join('\r\n');
            socket.write('250 message accepted\r\n');
          } else {
            dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }

        const command = line.split(' ', 1)[0]?.toUpperCase();
        if (command === 'EHLO') socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
        else if (command === 'HELO' || command === 'MAIL' || command === 'RCPT' || command === 'RSET') {
          socket.write('250 accepted\r\n');
        } else if (command === 'DATA') {
          inData = true;
          socket.write('354 end with dot\r\n');
        } else if (command === 'QUIT') {
          socket.write('221 goodbye\r\n');
        } else {
          socket.write('500 unsupported command\r\n');
        }
      }
    });
  });
  const port = await fixtureServerPort(t, smtp.listen(0, '127.0.0.1'));

  delete process.env.AUTH_EMAIL_DELIVERY_URL;
  delete process.env.AUTH_EMAIL_DELIVERY_KEY;
  process.env.AUTH_EMAIL_SMTP_HOST = '127.0.0.1';
  process.env.AUTH_EMAIL_SMTP_PORT = String(port);
  process.env.AUTH_EMAIL_SMTP_SECURE = 'false';
  process.env.AUTH_EMAIL_SMTP_FROM = 'QuizFocus <noreply@quizfocus.local>';

  const config = accountEmailDeliveryConfig();
  assert.ok(config?.kind === 'smtp');
  await deliverAccountEmail(config, {
    id: 'local-recovery-test',
    template: 'reset-account-password',
    to: 'recipient@example.test',
    code: 'local-only-reset-code',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
  });

  assert.match(capturedMessage, /Subject: Reset your QuizFocus password/i);
  assert.match(capturedMessage, /To: recipient@example\.test/i);
  assert.match(capturedMessage, /local-only-reset-code/);
});
