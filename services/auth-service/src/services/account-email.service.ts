import nodemailer from 'nodemailer';

export function accountEmailDeliveryConfig() {
  const target = process.env.AUTH_EMAIL_DELIVERY_URL;
  const key = process.env.AUTH_EMAIL_DELIVERY_KEY;
  if (target || key) {
    if (!target || !key || Buffer.byteLength(key) < 32 || /[\r\n]/.test(key)) return null;
    try {
      const url = new URL(target);
      const testLoopback = process.env.NODE_ENV === 'test' && url.protocol === 'http:'
        && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if ((!testLoopback && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) return null;
      return { kind: 'relay' as const, url, key };
    } catch {
      return null;
    }
  }

  const host = process.env.AUTH_EMAIL_SMTP_HOST?.trim();
  const port = Number(process.env.AUTH_EMAIL_SMTP_PORT || 1025);
  const from = process.env.AUTH_EMAIL_SMTP_FROM?.trim();
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from.replace(/^.*<([^<>]+)>$/, '$1'))) return null;
  return {
    kind: 'smtp' as const,
    host,
    port,
    secure: process.env.AUTH_EMAIL_SMTP_SECURE === 'true',
    from,
  };
}

interface AccountEmail {
  id: string;
  template: 'verify-account-email' | 'reset-account-password';
  to: string;
  code: string;
  expiresAt: string;
}

export async function deliverAccountEmail(config: NonNullable<ReturnType<typeof accountEmailDeliveryConfig>>, message: AccountEmail) {
  if (config.kind === 'relay') {
    const response = await fetch(config.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.id },
      body: JSON.stringify(message),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Account email delivery unavailable');
    return;
  }

  const isPasswordReset = message.template === 'reset-account-password';
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });
  await transporter.sendMail({
    from: config.from,
    to: message.to,
    subject: isPasswordReset ? 'Reset your QuizFocus password' : 'Verify your QuizFocus email',
    text: [
      isPasswordReset ? 'Use this code to reset your password:' : 'Use this code to verify your email address:',
      '',
      message.code,
      '',
      `This code expires at ${message.expiresAt}.`,
      'If you did not request this, you can ignore this email.',
    ].join('\n'),
    messageId: `<${message.id}@quizfocus.local>`,
  });
}
