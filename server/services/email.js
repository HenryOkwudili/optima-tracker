'use strict';

const nodemailer = require('nodemailer');

function createEmailService(env = process.env, transportFactory = nodemailer.createTransport) {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  const appUrl = env.APP_URL?.trim();
  const port = Number(env.SMTP_PORT || 587);
  const secureSetting = env.SMTP_SECURE?.toLowerCase();
  const secure = secureSetting === 'true' || (!secureSetting && port === 465);
  const user = env.SMTP_USER?.trim();
  const password = env.SMTP_PASS;
  let validAppUrl = false;
  try {
    const parsedUrl = new URL(appUrl);
    validAppUrl = parsedUrl.protocol === 'https:'
      || (parsedUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname));
  } catch {
    validAppUrl = false;
  }
  const configured = Boolean(host && from && validAppUrl && Number.isInteger(port) && port > 0 && port <= 65535)
    && Boolean(!secureSetting || ['true', 'false'].includes(secureSetting))
    && Boolean((!user && !password) || (user && password));
  const transporter = configured ? transportFactory({
    host,
    port,
    secure,
    ...(user ? { auth: { user, pass: password } } : {}),
  }) : null;

  return {
    configured,
    async sendPasswordReset({ email, token }) {
      if (!transporter) return false;
      const link = new URL('/', appUrl);
      link.searchParams.set('reset', token);
      const resetUrl = link.toString();
      await transporter.sendMail({
        from,
        to: email,
        subject: 'Reset your Cortex Tracker password',
        text: `Use this link within one hour to reset your password: ${resetUrl}`,
        html: `<p>Use this link within one hour to reset your password:</p><p><a href="${resetUrl}">Reset password</a></p>`,
      });
      return true;
    },
  };
}

module.exports = { createEmailService };
