'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useRBAC } from '@/hooks/useRBAC';
import { AccountRecord, CategoryHolderAssignment, UserRole } from '@/types/rbac';
import {
  UserPlus,
  Trash2,
  Edit2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Mail,
  Shield,
  X,
  Save,
  Lock,
  MapPin,
  Users,
  FolderOpen,
} from 'lucide-react';

export default function LCVPTeamPage() {
  const { user, role, isLCVP, session, logout, loading: authLoading } = useRBAC();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [assignments, setAssignments] = useState<CategoryHolderAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Account Add / Edit Modal
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('holder');
  const [formCategory, setFormCategory] = useState('');
  const [formStatus, setFormStatus] = useState<'active' | 'disabled'>('active');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Category Custody Edit Modal
  const [editingHolder, setEditingHolder] = useState<CategoryHolderAssignment | null>(null);
  const [holderName, setHolderName] = useState('');
  const [holderEmail, setHolderEmail] = useState('');
  const [storageLocation, setStorageLocation] = useState('');
  const [savingHolder, setSavingHolder] = useState(false);

  const showToast = useCallback((msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => {
      setSuccessMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const fetchAll = useCallback(async () => {
    if (!session?.access_token || !isLCVP) return;
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const [accRes, holdRes] = await Promise.all([
        fetch('/api/lcvp/accounts', { headers }),
        fetch('/api/lcvp/holders', { headers }),
      ]);
      const accData = await accRes.json();
      const holdData = await holdRes.json();
      if (!accRes.ok) throw new Error(accData.error || 'Failed to load accounts');
      if (!holdRes.ok) throw new Error(holdData.error || 'Failed to load custody assignments');
      setAccounts(accData.accounts || []);
      setAssignments(holdData.assignments || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error loading team directory');
    } finally {
      setLoading(false);
    }
  }, [session, isLCVP]);

  useEffect(() => {
    if (session?.access_token && isLCVP) {
      fetchAll();
    }
  }, [session, isLCVP, fetchAll]);

  useEffect(() => {
    if (!isAccountModalOpen && !editingHolder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAccountModalOpen && !saving) setIsAccountModalOpen(false);
        if (editingHolder && !savingHolder) setEditingHolder(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isAccountModalOpen, editingHolder, saving, savingHolder]);

  const handleOpenCreateAccount = () => {
    setEditingAccount(null);
    setModalError(null);
    setFormName('');
    setFormEmail('');
    setFormPassword('');
    setFormRole('holder');
    setFormCategory('');
    setFormStatus('active');
    setIsAccountModalOpen(true);
  };

  const handleOpenEditAccount = (acc: AccountRecord) => {
    setEditingAccount(acc);
    setModalError(null);
    setFormName(acc.name);
    setFormEmail(acc.email);
    setFormPassword('');
    setFormRole(acc.role);
    setFormCategory(acc.assignedCategory || '');
    setFormStatus(acc.status === 'disabled' ? 'disabled' : 'active');
    setIsAccountModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLCVP) return;

    setSaving(true);
    setModalError(null);

    try {
      const res = await fetch('/api/lcvp/accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          email: formEmail.trim(),
          name: formName.trim(),
          password: formPassword.trim() || undefined,
          role: formRole,
          assignedCategory: formCategory.trim(),
          status: formStatus,
        }),
      });

      const data = await res.json();
      if (res.status === 401) {
        await logout();
        throw new Error('Session expired. Please sign in again.');
      }
      if (!res.ok) throw new Error(data.error || 'Failed to save account');

      showToast(editingAccount ? `Updated ${formEmail}` : `Added ${formEmail}`);
      setIsAccountModalOpen(false);
      await fetchAll();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async (id: string, email: string) => {
    if (!isLCVP) return;
    if (!confirm(`Remove account ${email}?`)) return;

    setDeletingId(id);
    setError(null);

    try {
      const res = await fetch(`/api/lcvp/accounts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete account');

      showToast(`Removed ${email}`);
      await fetchAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete account');
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenEditHolder = (item: CategoryHolderAssignment) => {
    setModalError(null);
    setEditingHolder(item);
    setHolderName(item.holderName);
    setHolderEmail(item.holderEmail);
    setStorageLocation(item.storageLocation || 'Student Lounge');
  };

  const handleSaveHolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHolder || !isLCVP) return;

    setSavingHolder(true);
    setModalError(null);

    try {
      const res = await fetch('/api/lcvp/holders', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          category: editingHolder.category,
          holderName: holderName.trim(),
          holderEmail: holderEmail.trim(),
          storageLocation: storageLocation.trim(),
        }),
      });

      const data = await res.json();
      if (res.status === 401) {
        await logout();
        throw new Error('Session expired. Please sign in again.');
      }
      if (!res.ok) throw new Error(data.error || 'Failed to update assignment');

      showToast(`Updated ${editingHolder.category} holder`);
      setEditingHolder(null);
      await fetchAll();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingHolder(false);
    }
  };

  if (!authLoading && !isLCVP) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F5F6F8] select-none">
        <Navbar user={user} role={role} onLogout={logout} />
        <main className="flex-1 max-w-lg w-full mx-auto px-4 py-16 flex items-center justify-center">
          <div className="w-full bg-white p-8 rounded-xl border border-slate-200 shadow-2xs text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#1E252B]">LCVP Only</h2>
              <p className="text-xs text-[#52565E] mt-1">
                Sign in with an LCVP account to manage team roles and custody.
              </p>
            </div>
            <div className="pt-1">
              <Link
                href="/"
                className="inline-block px-4 py-2 rounded-lg bg-[#1E252B] text-white text-xs font-bold hover:bg-slate-800 transition"
              >
                Back to Assets
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6F8] select-none">
      <Navbar user={user} role={role} onLogout={logout} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Header */}
        <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-[#1E252B] tracking-tight">
            Team &amp; Custody
          </h1>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={fetchAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:scale-95 transition shadow-2xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#037EF3]' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleOpenCreateAccount}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#037EF3] hover:bg-[#0266C5] text-white text-xs font-bold shadow-2xs transition active:scale-95"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Account</span>
            </button>
          </div>
        </div>

        {/* Floating Toast */}
        {successMessage && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 max-w-md w-11/12 animate-in fade-in-0 slide-in-from-top-4 duration-200">
            <div className="p-3 rounded-xl bg-[#1E252B] text-white shadow-xl border border-slate-800 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#00C16E] shrink-0" />
                <span className="font-medium truncate">{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-slate-400 hover:text-white p-0.5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Section 1: Category Custody Assignments */}
        <section className="space-y-3">
          <h2 className="text-sm font-extrabold text-[#1E252B] uppercase tracking-wider">
            Category Custody
          </h2>

          {loading && assignments.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
              <RefreshCw className="w-5 h-5 text-[#037EF3] animate-spin mx-auto" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {assignments.map((item) => (
                <div
                  key={item.category}
                  className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-[#1E252B]">
                        {item.category}
                      </h3>
                      <button
                        type="button"
                        onClick={() => handleOpenEditHolder(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-xs font-bold text-[#52565E] hover:text-[#037EF3] hover:border-[#037EF3]/40 transition"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <p className="font-bold text-[#1E252B] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#037EF3] shrink-0" />
                        <span className="truncate">{item.holderName || 'Unassigned'}</span>
                      </p>
                      <p className="text-[#52565E] flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{item.holderEmail || '—'}</span>
                      </p>
                      <p className="text-[#52565E] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{item.storageLocation || 'Unspecified'}</span>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 2: Team Accounts Directory */}
        <section className="space-y-3">
          <h2 className="text-sm font-extrabold text-[#1E252B] uppercase tracking-wider">
            Accounts ({accounts.length})
          </h2>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            {loading && accounts.length === 0 ? (
              <div className="p-10 text-center">
                <RefreshCw className="w-5 h-5 text-[#037EF3] animate-spin mx-auto" />
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No accounts yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[#52565E] font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Scope</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accounts.map((acc) => {
                      const isDeleting = deletingId === acc.id;
                      const isLcvpRole = acc.role === 'lcvp';
                      const isDisabled = acc.status === 'disabled';
                      const isSelf = acc.email.toLowerCase() === user?.email?.toLowerCase();

                      return (
                        <tr key={acc.id} className="hover:bg-slate-50/70 transition">
                          <td className="py-3 px-4">
                            <p className="font-bold text-[#1E252B]">
                              {acc.name}
                              {isSelf && (
                                <span className="ml-1.5 text-[10px] font-bold text-[#037EF3]">
                                  (You)
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-[#52565E] flex items-center gap-1 mt-0.5">
                              <Mail className="w-3 h-3 text-slate-400" />
                              {acc.email}
                            </p>
                          </td>

                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 font-bold text-xs ${
                                isLcvpRole ? 'text-[#037EF3]' : 'text-[#1E252B]'
                              }`}
                            >
                              <Shield className="w-3.5 h-3.5" />
                              {isLcvpRole ? 'LCVP' : 'Asset Holder'}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-[#52565E] font-medium">
                            {acc.assignedCategory || (isLcvpRole ? 'All Categories' : '—')}
                          </td>

                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold capitalize ${
                                isDisabled ? 'text-slate-400' : 'text-emerald-700'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isDisabled ? 'bg-slate-300' : 'bg-[#00C16E]'
                                }`}
                              />
                              {acc.status}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenEditAccount(acc)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-[#1E252B] hover:bg-slate-100 transition"
                                title="Edit account"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAccount(acc.id, acc.email)}
                                disabled={isDeleting || isSelf}
                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition disabled:opacity-30 disabled:cursor-not-allowed"
                                title={isSelf ? 'Cannot delete your own account' : 'Remove account'}
                              >
                                {isDeleting ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Add / Edit Account Modal */}
        {isAccountModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => !saving && setIsAccountModalOpen(false)}
          >
            <div
              className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#037EF3]" />
                  <h3 className="font-extrabold text-base text-[#1E252B]">
                    {editingAccount ? 'Edit Account' : 'Add Account'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAccountModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveAccount} className="space-y-3.5">
                {modalError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Email <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    disabled={!!editingAccount}
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="name@aiesec.net"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Password {editingAccount ? '(optional)' : ''}
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder={editingAccount ? 'Leave blank to keep' : 'Min 8 chars (default: LCAU2026!)'}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#1E252B] mb-1">
                      Role
                    </label>
                    <select
                      value={formRole}
                      onChange={(e) => setFormRole(e.target.value as UserRole)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none bg-white"
                    >
                      <option value="holder">Asset Holder</option>
                      <option value="lcvp">LCVP</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E252B] mb-1">
                      Status
                    </label>
                    <select
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value as 'active' | 'disabled')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none bg-white"
                    >
                      <option value="active">Active</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </div>
                </div>

                {formRole === 'holder' && (
                  <div>
                    <label className="block text-xs font-bold text-[#1E252B] mb-1">
                      Category Scope
                    </label>
                    <input
                      type="text"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="e.g. Stationary & General"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                    />
                  </div>
                )}

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAccountModalOpen(false)}
                    disabled={saving}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-bold text-[#52565E] hover:bg-slate-100 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-[#037EF3] hover:bg-[#0266C5] text-white text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Category Custody Modal */}
        {editingHolder && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => !savingHolder && setEditingHolder(null)}
          >
            <div
              className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-[#037EF3]" />
                  <h3 className="font-extrabold text-base text-[#1E252B]">
                    {editingHolder.category} Custody
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingHolder(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveHolder} className="space-y-3.5">
                {modalError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                {accounts.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-[#1E252B] mb-1">
                      Quick Select from Team
                    </label>
                    <select
                      value={
                        accounts.find(
                          (a) => a.email.toLowerCase() === holderEmail.trim().toLowerCase()
                        )?.id || ''
                      }
                      onChange={(e) => {
                        const match = accounts.find((a) => a.id === e.target.value);
                        if (match) {
                          setHolderName(match.name);
                          setHolderEmail(match.email);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none bg-white text-[#52565E]"
                    >
                      <option value="">Custom or select an account...</option>
                      {accounts
                        .filter((a) => a.status !== 'disabled')
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.email})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder="Holder name"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Email <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={holderEmail}
                    onChange={(e) => setHolderEmail(e.target.value)}
                    placeholder="name@aiesec.net"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E252B] mb-1">
                    Location <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={storageLocation}
                    onChange={(e) => setStorageLocation(e.target.value)}
                    placeholder="e.g. Student Lounge Locker"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#037EF3] focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingHolder(null)}
                    disabled={savingHolder}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-bold text-[#52565E] hover:bg-slate-100 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingHolder}
                    className="px-4 py-2 rounded-lg bg-[#037EF3] hover:bg-[#0266C5] text-white text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {savingHolder ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
