import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const fieldClass = 'rounded border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100';

export default function WorkspaceManagement({
  workspace,
  workspaces = [],
  deletedWorkspaces = [],
  members = [],
  userId,
  onSwitchWorkspace = () => {},
  onRefreshWorkspaces = async () => {},
  onRefreshMembers = async () => {},
}) {
  const [name, setName] = useState(workspace?.name || '');
  const [timezone, setTimezone] = useState(workspace?.timezone || 'Africa/Lagos');
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [invitations, setInvitations] = useState([]);
  const [invitationUrl, setInvitationUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canAdmin = ['admin', 'owner'].includes(workspace?.role);

  useEffect(() => {
    setName(workspace?.name || '');
    setTimezone(workspace?.timezone || 'Africa/Lagos');
    setError('');
    setNotice('');
    setInvitationUrl('');
  }, [workspace?.id]);

  useEffect(() => {
    if (!workspace || !canAdmin) {
      setInvitations([]);
      return;
    }
    let active = true;
    apiRequest(`/api/workspaces/${workspace.id}/invitations`)
      .then((result) => {
        if (active) setInvitations(result.invitations);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Invitations could not be loaded.');
      });
    return () => { active = false; };
  }, [workspace?.id, canAdmin]);

  async function run(action, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await action();
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (requestError) {
      setError(requestError.message || 'The workspace request could not be completed.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function updateSettings(event) {
    event.preventDefault();
    const result = await run(() => apiRequest(`/api/workspaces/${workspace.id}/settings`, {
      method: 'PATCH',
      body: { name, timezone },
    }), 'Workspace settings saved.');
    if (result) await onRefreshWorkspaces(workspace.id);
  }

  async function createWorkspace(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const result = await run(() => apiRequest('/api/workspaces', {
      method: 'POST',
      body: { name: String(formData.get('newWorkspaceName') || '').trim() },
    }));
    if (result) {
      form.reset();
      setNotice(`Workspace "${result.workspace.name}" created.`);
      await onRefreshWorkspaces(result.workspace.id);
    }
  }

  async function createInvitation(event) {
    event.preventDefault();
    const result = await run(() => apiRequest(`/api/workspaces/${workspace.id}/invitations`, {
      method: 'POST',
      body: { email, role: inviteRole },
    }));
    if (result) {
      setInvitations((current) => [
        { id: result.invitation.id, email: result.invitation.email, role: result.invitation.role, expiresAt: result.invitation.expiresAt },
        ...current.filter((item) => item.email !== result.invitation.email),
      ]);
      setInvitationUrl(result.invitation.invitationUrl || '');
      setEmail('');
      setNotice(result.invitation.emailSent
        ? 'Invitation sent. The one-time link is shown here for this session.'
        : 'Invitation created. Copy the one-time link and send it to the invited person.');
      if (result.invitation.deliveryWarning) setError(result.invitation.deliveryWarning);
    }
  }

  async function changeRole(member, role) {
    await run(async () => {
      await apiRequest(`/api/workspaces/${workspace.id}/members/${member.id}`, {
        method: 'PATCH',
        body: { role },
      });
      await onRefreshMembers();
    }, `${member.displayName}'s role was updated.`);
  }

  async function removeMember(member) {
    await run(async () => {
      await apiRequest(`/api/workspaces/${workspace.id}/members/${member.id}`, { method: 'DELETE' });
      await onRefreshMembers();
    }, `${member.displayName} was removed and their assigned work was unassigned.`);
  }

  async function revokeInvitation(invitation) {
    await run(async () => {
      await apiRequest(`/api/workspaces/${workspace.id}/invitations/${invitation.id}`, { method: 'DELETE' });
      setInvitations((current) => current.filter((item) => item.id !== invitation.id));
    }, `Invitation for ${invitation.email} was revoked.`);
  }

  async function leaveWorkspace() {
    const result = await run(() => apiRequest(`/api/workspaces/${workspace.id}/leave`, { method: 'POST', body: {} }),
      'You left the workspace.');
    if (result) await onRefreshWorkspaces();
  }

  async function deleteWorkspace(event) {
    event.preventDefault();
    const confirmedName = event.currentTarget.elements.confirmName.value;
    const result = await run(() => apiRequest(`/api/workspaces/${workspace.id}`, {
      method: 'DELETE',
      body: { name: confirmedName },
    }));
    if (result) {
      setNotice(`Workspace deleted. Restore it before ${new Date(result.restoreBefore).toLocaleDateString()}.`);
      await onRefreshWorkspaces();
    }
  }

  async function restoreWorkspace(item) {
    const result = await run(() => apiRequest(`/api/workspaces/${item.id}/restore`, {
      method: 'POST',
      body: {},
    }));
    if (result) {
      setNotice(`Workspace "${result.workspace.name}" restored.`);
      await onRefreshWorkspaces(item.id);
    }
  }

  if (!workspace) {
    return (
      <section aria-labelledby="workspace-recovery-title" className="m-5 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-[#242a33] dark:bg-[#14171c]">
        <div>
          <h1 className="text-xl font-semibold" id="workspace-recovery-title">Workspace access</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">This account has no active workspace. Restore an eligible workspace or ask an existing Admin or Owner for an invitation.</p>
        </div>
        {deletedWorkspaces.map((item) => (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]" key={item.id}>
            <div className="mr-auto">
              <p className="font-medium">{item.name}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">Restorable until {new Date(item.restoreBefore).toLocaleString()}</p>
            </div>
            <button className="rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy} onClick={() => restoreWorkspace(item)} type="button">Restore workspace</button>
          </div>
        ))}
        {deletedWorkspaces.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">No workspaces are available to restore.</p>}
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        {notice && <p className="text-sm text-green-700 dark:text-green-300" role="status">{notice}</p>}
      </section>
    );
  }

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]" open>
      <summary className="cursor-pointer text-lg font-semibold">Workspace settings and members</summary>
      <div className="mt-4 grid gap-5">
        {workspaces.length > 1 && (
          <label className="grid max-w-md gap-1 text-sm">
            Active workspace
            <select className={fieldClass} onChange={(event) => onSwitchWorkspace(event.target.value)} value={workspace.id}>
              {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        )}

        {deletedWorkspaces.length > 0 && (
          <section aria-label="Deleted workspaces" className="grid gap-2">
            <h2 className="font-semibold">Recently deleted workspaces</h2>
            {deletedWorkspaces.map((item) => (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]" key={item.id}>
                <span className="mr-auto text-sm">{item.name} — restore before {new Date(item.restoreBefore).toLocaleDateString()}</span>
                <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busy} onClick={() => restoreWorkspace(item)} type="button">Restore</button>
              </div>
            ))}
          </section>
        )}

        {canAdmin ? (
          <>
            <form className="grid max-w-2xl gap-3 sm:grid-cols-2" onSubmit={updateSettings}>
              <label className="grid gap-1 text-sm">Workspace name<input className={fieldClass} maxLength={80} onChange={(event) => setName(event.target.value)} required value={name} /></label>
              <label className="grid gap-1 text-sm">Time zone<input className={fieldClass} onChange={(event) => setTimezone(event.target.value)} required value={timezone} /></label>
              <button className="justify-self-start rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50 sm:col-span-2" disabled={busy} type="submit">Save workspace settings</button>
            </form>

            <form className="grid max-w-2xl gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]" onSubmit={createWorkspace}>
              <label className="grid gap-1 text-sm">Create another workspace<input className={fieldClass} maxLength={80} name="newWorkspaceName" placeholder="Workspace name" required /></label>
              <span className="self-end pb-2 text-xs text-slate-600 dark:text-slate-400">You become its Owner.</span>
              <button className="self-end rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busy} type="submit">Create workspace</button>
            </form>

            <section aria-labelledby="workspace-invite-title" className="grid gap-3">
              <h2 className="font-semibold" id="workspace-invite-title">Invite by email</h2>
              <form className="grid max-w-3xl gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]" onSubmit={createInvitation}>
                <label className="grid gap-1 text-sm">Email address<input autoComplete="email" className={fieldClass} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label>
                <label className="grid gap-1 text-sm">Role<select className={fieldClass} onChange={(event) => setInviteRole(event.target.value)} value={inviteRole}>
                  <option value="member">Member</option><option value="viewer">Viewer</option>
                  {workspace.role === 'owner' && <option value="admin">Admin</option>}
                </select></label>
                <button className="self-end rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy} type="submit">Create invitation</button>
              </form>
              {invitationUrl && <label className="grid max-w-3xl gap-1 text-sm">One-time invitation link<input className={fieldClass} readOnly value={invitationUrl} /></label>}
              <ul aria-label="Pending invitations" className="grid gap-2">
                {invitations.map((item) => (
                  <li className="flex flex-wrap items-center gap-3 text-sm" key={item.id}>
                    <span className="mr-auto">{item.email} · {item.role} · expires {new Date(item.expiresAt).toLocaleDateString()}</span>
                    <button className="text-red-700 underline dark:text-red-300" disabled={busy} onClick={() => revokeInvitation(item)} type="button">Revoke</button>
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : <p className="text-sm text-amber-800 dark:text-amber-200" role="status">Only workspace Admins and Owners can manage settings, invitations, and membership.</p>}

        <section aria-labelledby="workspace-members-title" className="grid gap-2">
          <h2 className="font-semibold" id="workspace-members-title">Members</h2>
          {members.map((member) => (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-2 text-sm dark:border-[#242a33]" key={member.id}>
              <span className="mr-auto">{member.displayName} · {member.email}</span>
              {canAdmin && member.id !== userId ? (
                <>
                  <select aria-label={`Role for ${member.displayName}`} className={fieldClass} disabled={busy || (workspace.role !== 'owner' && member.role === 'owner')} onChange={(event) => changeRole(member, event.target.value)} value={member.role}>
                    <option value="member">Member</option><option value="viewer">Viewer</option><option value="admin">Admin</option>
                    {workspace.role === 'owner' && <option value="owner">Owner</option>}
                  </select>
                  <button className="text-red-700 underline dark:text-red-300" disabled={busy || member.role === 'owner' && workspace.role !== 'owner'} onClick={() => removeMember(member)} type="button">Remove</button>
                </>
              ) : <span className="rounded bg-slate-100 px-2 py-1 text-xs capitalize dark:bg-slate-700">{member.role}</span>}
            </div>
          ))}
        </section>

        {workspace.role !== 'owner' || members.filter((member) => member.role === 'owner').length > 1 ? (
          <button className="justify-self-start rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busy} onClick={leaveWorkspace} type="button">Leave workspace</button>
        ) : null}
        {canAdmin && (
          <form className="grid max-w-md gap-2 border-t border-red-200 pt-4 dark:border-red-900" onSubmit={deleteWorkspace}>
            <h2 className="font-semibold text-red-800 dark:text-red-300">Delete workspace</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">Access ends immediately. The workspace can be restored for 14 days before it is permanently purged.</p>
            <label className="grid gap-1 text-sm">Type “{workspace.name}” to confirm<input className={fieldClass} name="confirmName" required /></label>
            <button className="justify-self-start rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700 disabled:opacity-50 dark:border-red-900 dark:text-red-300" disabled={busy} type="submit">Delete workspace</button>
          </form>
        )}
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        {notice && <p className="text-sm text-green-700 dark:text-green-300" role="status">{notice}</p>}
      </div>
    </details>
  );
}
