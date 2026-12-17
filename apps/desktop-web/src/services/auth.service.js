import api from '../api/axios';

/**
 * AuthService (SOLID: Single Responsibility Principle)
 * Handles all authentication and profile networking.
 */
export const AuthService = {
  login: async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    return data;
  },

  register: async (registration) => {
    const { data } = await api.post('/auth/register', registration, { skipAuthRefresh: true });
    return data;
  },

  getRegistrationPolicy: async () => {
    const { data } = await api.get('/auth/registration-policy');
    return data.data;
  },

  checkUsername: async (username, signal) => {
    const { data } = await api.get('/auth/check-username', { params: { username }, signal });
    return data;
  },

  getEmailVerificationStatus: async () => {
    const { data } = await api.get('/auth/me/email-verification');
    return data.data;
  },

  getRegistrationVerificationStatus: async () => {
    const { data } = await api.get('/auth/verification-status', { skipAuthRefresh: true });
    return data.data;
  },

  sendEmailVerification: async () => {
    const { data } = await api.post('/auth/me/email-verification', {});
    return data.data;
  },

  resendRegistrationVerification: async () => {
    const { data } = await api.post('/auth/resend-verification', {}, { skipAuthRefresh: true });
    return data.data;
  },

  confirmEmailVerification: async (challengeId, code) => {
    const { data } = await api.post('/auth/me/email-verification/confirm', { challengeId, code });
    return data.data;
  },

  confirmRegistrationEmail: async (challengeId, code) => {
    const { data } = await api.post('/auth/verify-email', { challengeId, code }, { skipAuthRefresh: true });
    return data.data;
  },

  logout: async () => {
    const { data } = await api.post('/auth/logout');
    return data;
  },

  getCurrentUser: async () => {
    const { data } = await api.get('/auth/bootstrap', { skipAuthRefresh: true });
    return data?.data?.authenticated ? data.data.user : null;
  },

  updateProfile: async (profileData) => {
    const { data } = await api.patch('/auth/me', profileData);
    return data?.data?.user;
  },
};

export default AuthService;
