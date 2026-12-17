import { Router } from 'express';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { authAddressLimit, authRateLimit } from '../middleware/rateLimit.middleware.js';
import { readRequiredString, validateBody } from '../middleware/validation.middleware.js';
import type { FieldRules } from '../middleware/validation.middleware.js';
import { accountEmailDeliveryConfig } from '../services/account-email.service.js';
import { requestPasswordReset, resetPassword } from '../services/password-reset.service.js';
import { auditSession } from '../services/security-audit.service.js';
import { clearAuthCookies } from '../services/session.service.js';

const router = Router();
const email: FieldRules = { required: true, type: 'string', email: true, max: 320 };

router.post('/password-reset/request', authAddressLimit, authRateLimit, validateBody({ email }), catchAsync(async (req, res) => {
  const delivery = accountEmailDeliveryConfig();
  if (!delivery) throw new AppError('Password recovery email is temporarily unavailable', 503);
  const address = readRequiredString(req.body, 'email');
  res.status(202).json({ success: true, message: 'If the account can be recovered, a reset code will be sent.' });
  // The HTTP response is independent of account lookup, rate admission, and mail delivery.
  void requestPasswordReset(address, delivery).catch(() => {
    console.error(JSON.stringify({ category: 'identity-security', event: 'password_reset_delivery_failed' }));
  });
}));

router.post('/password-reset/confirm', authAddressLimit, authRateLimit, validateBody({
  email, code: { required: true, type: 'string', min: 43, max: 43 },
  password: { required: true, type: 'string', min: 6, max: 72 },
}), catchAsync(async (req, res) => {
  const address = readRequiredString(req.body, 'email');
  const code = readRequiredString(req.body, 'code');
  const password = readRequiredString(req.body, 'password');
  const userId = await resetPassword(address, code, password);
  await auditSession(req, 'password_reset', 'revoked', userId);
  clearAuthCookies(res);
  res.json({ success: true, message: 'Password reset. Sign in with your new password.' });
}));

export default router;
