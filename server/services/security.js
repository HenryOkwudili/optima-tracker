'use strict';
const crypto = require('crypto');
const PASSWORD_MIN_LENGTH = 12;
const COMMON_PASSWORDS = new Set([
  'password1234', 'qwertyuiop123', 'letmein12345', 'welcome12345', 'adminpassword',
]);

function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

function setSessionCookie(res, token, expiresAt) {
  const parts = [
    `session=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    `Expires=${expiresAt.toUTCString()}`,
    'Path=/',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.append('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/');
}

function hashSecret(secret) {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const [algorithm, salt, expected] = String(stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function validatePassword(password, email) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return 'Use at least 12 characters.';
  }
  const normalized = password.toLowerCase();
  const emailName = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
  if (COMMON_PASSWORDS.has(normalized)) return 'Choose a less common password.';
  if (/(.)\1{3}/.test(normalized)) return 'Do not repeat the same character.';
  const sequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  if (sequences.some((sequence) => normalized.includes(sequence))) {
    return 'Do not use a simple sequence.';
  }
  if (emailName.length >= 3 && normalized.includes(emailName)) {
    return 'Do not include your email name.';
  }
  return null;
}


module.exports = { parseCookies, setSessionCookie, clearSessionCookie, hashSecret, hashPassword, verifyPassword, validatePassword };
