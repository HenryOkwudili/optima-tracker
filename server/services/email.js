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
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);

  return {
    configured,
    invitationUrl(token) {
      if (!validAppUrl) return null;
      const link = new URL('/', appUrl);
      link.searchParams.set('invite', token);
      return link.toString();
    },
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
    async sendWorkspaceInvitation({ email, token, workspaceName, role }) {
      if (!transporter) return false;
      const invitationUrl = this.invitationUrl(token);
      if (!invitationUrl) return false;
      const safeWorkspaceName = escapeHtml(workspaceName);
      const safeRole = escapeHtml(role);
      await transporter.sendMail({
        from,
        to: email,
        subject: `Invitation to ${workspaceName} on Cortex Tracker`,
        text: `You have been invited to join ${workspaceName} as a ${role}. Accept within 14 days: ${invitationUrl}`,
        html: `<p>You have been invited to join ${safeWorkspaceName} as a ${safeRole}.</p><p><a href="${invitationUrl}">Accept invitation</a> within 14 days.</p>`,
      });
      return true;
    },
  };
}

module.exports = { createEmailService };
