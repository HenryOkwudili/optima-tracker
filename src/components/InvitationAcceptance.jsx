import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const fieldClass = 'mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100';

export default function InvitationAcceptance({ token }) {
  const [invitation, setInvitation] = useState(null);
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState('new');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acceptedWorkspace, setAcceptedWorkspace] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest(`/api/invitations/${encodeURIComponent(token)}`),
      apiRequest('/api/auth/me').catch((requestError) => {
        if (requestError.status === 401) return null;
        throw requestError;
      }),
    ]).then(([inviteResult, accountResult]) => {
      if (!active) return;
      setInvitation(inviteResult.invitation);
      setUser(accountResult?.user || null);
      setMode(accountResult?.user ? 'existing' : 'new');
    }).catch((requestError) => {
      if (active) setError(requestError.message || 'This invitation could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [token]);

  async function accept(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'existing' && !user) {
        const login = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: { email: invitation.email, password },
        });
        setUser(login.user);
      }
      const body = mode === 'new' && !user ? { displayName, password } : {};
      const result = await apiRequest(`/api/invitations/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        body,
      });
      setUser(result.user);
      setAcceptedWorkspace(result.workspace.name);
    } catch (requestError) {
      setError(requestError.message || 'The invitation could not be accepted.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      setUser(null);
      setPassword('');
      setMode('new');
    } catch (requestError) {
      setError(requestError.message || 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f5f7] px-4 py-8 text-slate-900 dark:bg-[#0c0e11] dark:text-slate-100">
      <section aria-labelledby="invitation-title" className="grid w-full max-w-lg gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#343b47] dark:bg-[#14171c]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime-700 dark:text-lime-400">Cortex Tracker</p>
          <h1 className="mt-2 text-2xl font-semibold" id="invitation-title">Workspace invitation</h1>
        </div>
        {loading && <p role="status">Loading invitation…</p>}
        {!loading && invitation && !acceptedWorkspace && (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              You are invited to <strong>{invitation.workspaceName}</strong> as a <strong>{invitation.role}</strong>.
              The invitation is for <strong>{invitation.email}</strong> and expires {new Date(invitation.expiresAt).toLocaleDateString()}.
            </p>
            {user && user.email.toLowerCase() === invitation.email.toLowerCase() ? (
              <form className="grid gap-3" onSubmit={accept}>
                <p className="text-sm">Accept as {user.displayName} ({user.email})?</p>
                <button className="h-11 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy} type="submit">Accept invitation</button>
              </form>
            ) : (
              <>
                <div aria-label="Account action" className="flex gap-2" role="group">
                  <button aria-pressed={mode === 'new'} className="rounded-lg border border-slate-300 px-3 py-2 text-sm aria-pressed:border-[#86bc25] dark:border-[#343b47]" onClick={() => setMode('new')} type="button">Create account</button>
                  <button aria-pressed={mode === 'existing'} className="rounded-lg border border-slate-300 px-3 py-2 text-sm aria-pressed:border-[#86bc25] dark:border-[#343b47]" onClick={() => setMode('existing')} type="button">I already have an account</button>
                </div>
                <form className="grid gap-3" onSubmit={accept}>
                  {mode === 'new' ? (
                    <>
                      <label className="text-sm">Display name<input autoComplete="name" className={fieldClass} maxLength={80} onChange={(event) => setDisplayName(event.target.value)} required value={displayName} /></label>
                      <label className="text-sm">Create a password<input autoComplete="new-password" className={fieldClass} minLength={12} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
                      <button className="h-11 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy} type="submit">Create account and accept</button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm">Sign in as {invitation.email} to accept this invitation.</p>
                      <label className="text-sm">Password<input autoComplete="current-password" className={fieldClass} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
                      <button className="h-11 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy} type="submit">Sign in and accept</button>
                    </>
                  )}
                </form>
              </>
            )}
          </>
        )}
        {acceptedWorkspace && (
          <div className="grid gap-3">
            <p className="text-sm text-green-700 dark:text-green-300" role="status">You joined {acceptedWorkspace}.</p>
            <a className="justify-self-start rounded-lg bg-[#86bc25] px-4 py-3 text-sm font-semibold text-slate-950" href="/">Continue to Cortex Tracker</a>
          </div>
        )}
        {!loading && !invitation && !error && <p role="alert">This invitation is invalid or has expired.</p>}
        {user && invitation && user.email.toLowerCase() !== invitation.email.toLowerCase() && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p>Signed in as {user.email}, but this invitation is for {invitation.email}.</p>
            <button className="underline" disabled={busy} onClick={signOut} type="button">Sign out to continue</button>
          </div>
        )}
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      </section>
    </main>
  );
}
