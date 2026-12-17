import { useCallback, useEffect, useState } from 'react';
import type { FC, FormEvent } from 'react';
import {
  AdminApiError,
  createAdminUser,
  getAdminUsers,
  updateAdminUser,
} from '../api';
import type { AdminRole, AdminUserItem, AuthenticatedAdmin } from '../types';

interface UsersSectionProps {
  currentAdmin: AuthenticatedAdmin;
}

export const UsersSection: FC<UsersSectionProps> = ({ currentAdmin }) => {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('moderator');
  const [newPassword, setNewPassword] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Edit / reset password modal
  const [editingUser, setEditingUser] = useState<AdminUserItem | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<AdminRole>('moderator');
  const [editPassword, setEditPassword] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (currentAdmin.role !== 'superadmin') return;
    const controller = new AbortController();

    getAdminUsers(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setUsers(res.items);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setErrorMsg(
            err instanceof AdminApiError
              ? err.message
              : 'Не вдалося завантажити список користувачів.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [currentAdmin.role, reloadTick]);

  if (currentAdmin.role !== 'superadmin') {
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-6 text-sm text-red-700">
        Доступ заборонено. Керування обліковими записами адміністраторів доступне лише для ролі «Суперадміністратор».
      </div>
    );
  }

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!newUsername.trim() || !newFullName.trim() || newPassword.length < 10) {
      setModalError('Вкажіть коректний логін, ПІБ та пароль від 10 символів.');
      return;
    }

    setCreateLoading(true);
    try {
      await createAdminUser({
        username: newUsername.trim(),
        fullName: newFullName.trim(),
        role: newRole,
        password: newPassword,
      });
      setCreateOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setNewRole('moderator');
      triggerReload();
    } catch (err) {
      setModalError(
        err instanceof AdminApiError ? err.message : 'Не вдалося створити обліковий запис.'
      );
    } finally {
      setCreateLoading(false);
    }
  };

  const handleToggleActive = async (user: AdminUserItem) => {
    setErrorMsg(null);
    try {
      await updateAdminUser(user.id, { isActive: !user.isActive });
      triggerReload();
    } catch (err) {
      setErrorMsg(
        err instanceof AdminApiError ? err.message : 'Не вдалося змінити статус доступу.'
      );
    }
  };

  const openEditModal = (user: AdminUserItem) => {
    setEditingUser(user);
    setEditFullName(user.fullName);
    setEditRole(user.role);
    setEditPassword('');
    setModalError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setModalError(null);

    if (!editFullName.trim()) {
      setModalError('ПІБ адміністратора не може бути порожнім.');
      return;
    }
    if (editPassword && editPassword.length < 10) {
      setModalError('Новий пароль повинен містити щонайменше 10 символів.');
      return;
    }

    setEditLoading(true);
    try {
      await updateAdminUser(editingUser.id, {
        fullName: editFullName.trim(),
        role: editRole,
        password: editPassword || undefined,
      });
      setEditingUser(null);
      triggerReload();
    } catch (err) {
      setModalError(
        err instanceof AdminApiError ? err.message : 'Не вдалося оновити користувача.'
      );
    } finally {
      setEditLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
            Адміністратори та модератори
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Розмежування ролей доступу, створення модераторів, блокування та скидання паролів
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setCreateOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-sm font-semibold cursor-pointer"
        >
          + Створити адміністратора
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={triggerReload}
            className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
          >
            Повторити
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs sm:text-sm divide-y divide-slate-200">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3.5 text-left font-semibold">Логін / ПІБ</th>
                <th className="p-3.5 text-left font-semibold">Роль</th>
                <th className="p-3.5 text-left font-semibold">Стан</th>
                <th className="p-3.5 text-left font-semibold">Останній вхід</th>
                <th className="p-3.5 text-right font-semibold">Дії</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    Завантаження списку адміністраторів...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentAdmin.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-900">
                          {u.fullName}{' '}
                          {isSelf && (
                            <span className="text-xs font-normal text-slate-500">(Ви)</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">@{u.username}</div>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                            u.role === 'superadmin'
                              ? 'bg-[#002b5c]/10 text-[#002b5c] border-[#002b5c]/20'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {u.role === 'superadmin' ? 'Суперадміністратор' : 'Модератор'}
                        </span>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                            u.isActive
                              ? 'bg-slate-100 text-slate-800 border-slate-300'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {u.isActive ? 'Активний' : 'Деактивований'}
                        </span>
                      </td>
                      <td className="p-3.5 whitespace-nowrap text-xs text-slate-600">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString('uk-UA')
                          : 'Ще не входив'}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="text-xs font-semibold text-[#002b5c] hover:underline cursor-pointer"
                        >
                          Редагувати / Скинути пароль
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              u.isActive ? 'text-red-600' : 'text-[#002b5c]'
                            }`}
                          >
                            {u.isActive ? 'Деактивувати' : 'Активувати'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create admin modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !createLoading && setCreateOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#002b5c] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold font-heading">Новий обліковий запис</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4">
              {modalError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Логін (латиницею)
                </label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="moderator_rbeks"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  ПІБ співробітника
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Роль доступу
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as AdminRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="moderator">Модератор (імпорт, редагування, кошик)</option>
                  <option value="superadmin">Суперадміністратор (повний доступ + бекап)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Початковий пароль (мін. 10 символів)
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  disabled={createLoading}
                  className="px-4 py-2 rounded-lg bg-[#002b5c] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {createLoading ? 'Створення...' : 'Створити'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit admin modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !editLoading && setEditingUser(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#002b5c] px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold font-heading">
                Редагування @{editingUser.username}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              {modalError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  ПІБ співробітника
                </label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Роль доступу
                </label>
                <select
                  value={editRole}
                  disabled={editingUser.id === currentAdmin.id}
                  onChange={(e) => setEditRole(e.target.value as AdminRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                >
                  <option value="moderator">Модератор</option>
                  <option value="superadmin">Суперадміністратор</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                  Скинути пароль (залиште порожнім, щоб не змінювати)
                </label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Мінімум 10 символів"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="px-4 py-2 rounded-lg bg-[#002b5c] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {editLoading ? 'Збереження...' : 'Зберегти'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
