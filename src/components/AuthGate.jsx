import { useMemo, useState } from 'react';
import { apiRequest } from '../api.js';

function passwordStrength(password) {
  let score = 0;
  if (password.length >= 12) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  if (password.length >= 16) score++;
  return score;
}

function suggestedPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*_-';
  const groups = [upper, lower, digits, symbols];
  const all = groups.join('');
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  const chars = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let index = chars.length; index < 16; index++) {
    chars.push(all[bytes[index] % all.length]);
  }
  for (let index = chars.length - 1; index > 0; index--) {
    const swap = bytes[index] % (index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join('');
}

export default function AuthGate({ setupRequired, onAuthenticated }) {
  const [mode, setMode] = useState(setupRequired ? 'setup' : new URLSearchParams(location.search).has('reset') ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const strength = useMemo(() => passwordStrength(password), [password]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const result = await apiRequest('/api/auth/password-reset/request', {
          method: 'POST',
          body: { email },
        });
        setNotice(result.message);
      } else if (mode === 'reset') {
        await apiRequest('/api/auth/password-reset/submit', {
          method: 'POST',
          body: { token: new URLSearchParams(location.search).get('reset') || '', password },
        });
        window.history.replaceState({}, '', window.location.pathname);
        setPassword('');
        setMode('login');
        setNotice('Your password has been reset. Sign in with your new password.');
      } else if (setupRequired) {
        await apiRequest('/api/auth/setup', {
          method: 'POST',
          body: { email, displayName, workspaceName, password },
        });
      } else {
        await apiRequest('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
      }
      await onAuthenticated();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  const labels = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f5f7] px-4 dark:bg-[#0c0e11]">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#343b47] dark:bg-[#14171c]" aria-labelledby="auth-title">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime-700 dark:text-lime-400">Cortex Tracker</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950 dark:text-white" id="auth-title">
          {setupRequired ? 'Set up your workspace' : mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : 'Sign in'}
        </h1>
        <form className="mt-6 grid gap-4" onSubmit={submit}>
          {mode === 'setup' && (
            <>
              <label className="grid gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                Display name
                <input className="h-11 rounded-lg border border-slate-300 px-3 text-slate-950 dark:border-[#343b47] dark:bg-[#181c22] dark:text-white" maxLength={80} onChange={(event) => setDisplayName(event.target.value)} required value={displayName} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                Workspace name
                <input className="h-11 rounded-lg border border-slate-300 px-3 text-slate-950 dark:border-[#343b47] dark:bg-[#181c22] dark:text-white" maxLength={80} onChange={(event) => setWorkspaceName(event.target.value)} required value={workspaceName} />
              </label>
            </>
          )}
          {mode !== 'reset' && <label className="grid gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
            Email
            <input autoComplete="email" className="h-11 rounded-lg border border-slate-300 px-3 text-slate-950 dark:border-[#343b47] dark:bg-[#181c22] dark:text-white" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
          </label>}
          {(mode === 'setup' || mode === 'login' || mode === 'reset') && <label className="grid gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
            {mode === 'reset' ? 'New password' : 'Password'}
            <input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className="h-11 rounded-lg border border-slate-300 px-3 text-slate-950 dark:border-[#343b47] dark:bg-[#181c22] dark:text-white" minLength={12} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
          </label>}
          {mode === 'setup' && (
            <div className="grid gap-2">
              <div className="flex items-center gap-2">
                <div
                  aria-label={`Password strength: ${labels[strength]}`}
                  aria-valuemax={5}
                  aria-valuemin={0}
                  aria-valuenow={strength}
                  className="h-1.5 flex-1 overflow-hidden rounded bg-slate-200 dark:bg-slate-700"
                  role="progressbar"
                >
                  <div className="h-full bg-lime-600" style={{ width: `${Math.max(10, strength * 20)}%` }} />
                </div>
                <span className="text-xs text-slate-500">{labels[strength]}</span>
              </div>
              <button className="w-fit text-sm font-medium text-lime-700 underline decoration-lime-500/40 underline-offset-4 dark:text-lime-400" onClick={() => setPassword(suggestedPassword())} type="button">Suggest a strong password</button>
            </div>
          )}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200" role="alert">{error}</p>}
          {notice && <p className="rounded-lg bg-lime-50 px-3 py-2 text-sm text-lime-900 dark:bg-lime-950/40 dark:text-lime-100" role="status">{notice}</p>}
          <button className="h-11 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e] disabled:opacity-50" disabled={busy} type="submit">
            {busy ? 'Please wait…' : mode === 'setup' ? 'Create workspace' : mode === 'forgot' ? 'Send reset link' : mode === 'reset' ? 'Reset password' : 'Sign in'}
          </button>
          {!setupRequired && mode === 'login' && <button className="w-fit text-sm font-medium text-lime-700 underline dark:text-lime-400" onClick={() => { setError(''); setNotice(''); setMode('forgot'); }} type="button">Forgot password?</button>}
          {!setupRequired && (mode === 'forgot' || mode === 'reset') && <button className="w-fit text-sm font-medium text-lime-700 underline dark:text-lime-400" onClick={() => { setError(''); setNotice(''); setMode('login'); window.history.replaceState({}, '', window.location.pathname); }} type="button">Back to sign in</button>}
        </form>
      </section>
    </main>
  );
}
