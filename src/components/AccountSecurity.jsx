import { useState } from 'react';
import { apiRequest } from '../api.js';

export default function AccountSecurity() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function changePassword(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/auth/password/change', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Password changed. Other active sessions were signed out.');
    } catch (requestError) {
      setError(requestError.message || 'The password could not be changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="account-security-title" className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]">
      <div>
        <h3 className="text-sm font-semibold" id="account-security-title">Account security</h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Change your password to sign out other devices.</p>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={changePassword}>
        <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
          Current password
          <input autoComplete="current-password" className="rounded border border-slate-300 px-2 py-2 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" minLength={1} onChange={(event) => setCurrentPassword(event.target.value)} required type="password" value={currentPassword} />
        </label>
        <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
          New password
          <input autoComplete="new-password" className="rounded border border-slate-300 px-2 py-2 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" minLength={12} onChange={(event) => setNewPassword(event.target.value)} required type="password" value={newPassword} />
        </label>
        <button className="justify-self-start rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#96cc35] disabled:opacity-50 sm:col-span-2" disabled={busy} type="submit">{busy ? 'Changing password…' : 'Change password'}</button>
      </form>
      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      {notice && <p className="text-sm text-green-700 dark:text-green-300" role="status">{notice}</p>}
    </section>
  );
}
