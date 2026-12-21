import { useCallback, useEffect, useState } from 'react';
import type { FC, FormEvent } from 'react';
import { AdminApiError, changePassword, getBackupUrl, getHealth } from '../api';
import type { AdminRole, HealthResponse } from '../types';

interface SettingsSectionProps {
  adminRole: AdminRole;
}

export const SettingsSection: FC<SettingsSectionProps> = ({ adminRole }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthTick, setHealthTick] = useState(0);

  const handleRefreshHealth = useCallback(() => {
    setHealthLoading(true);
    setHealthTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setHealth(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHealth(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHealthLoading(false);
      });

    return () => controller.abort();
  }, [healthTick]);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);

    if (!currentPassword || !newPassword) {
      setPwdError('Заповніть поточний та новий паролі.');
      return;
    }
    if (newPassword.length < 10) {
      setPwdError('Новий пароль має містити щонайменше 10 символів.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('Підтвердження пароля не збігається.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      setPwdSuccess(res.message || 'Пароль успішно оновлено.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwdError(
        err instanceof AdminApiError ? err.message : 'Не вдалося змінити пароль.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isMysqlBackend = Boolean(
    health?.driver &&
      (health.driver.toLowerCase().includes('mysql') ||
        health.driver.toLowerCase().includes('pdo'))
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
          Налаштування та резервні копії
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Безпека облікового запису, моніторинг стану БД та резервне копіювання реєстру
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Own password change */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
              Зміна власного пароля
            </h2>
          </div>

          <form onSubmit={handlePasswordSubmit} className="p-5 space-y-4">
            {pwdError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
                {pwdError}
              </div>
            )}
            {pwdSuccess && (
              <div className="rounded-lg bg-slate-100 border border-[#002b5c]/25 px-3.5 py-2.5 text-sm font-medium text-[#002b5c]">
                {pwdSuccess}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Поточний пароль
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Новий пароль (мінімум 10 символів)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1">
                Підтвердіть новий пароль
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Збереження...' : 'Змінити пароль'}
            </button>
          </form>
        </div>

        {/* System Health + Backup */}
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
                Стан сервера та бази даних
              </h2>
              <button
                type="button"
                onClick={handleRefreshHealth}
                className="text-xs font-semibold text-[#002b5c] hover:underline cursor-pointer"
              >
                Перевірити
              </button>
            </div>

            <div className="p-5 text-sm space-y-2.5">
              {healthLoading && !health ? (
                <p className="text-slate-500">Перевірка з’єднання...</p>
              ) : health ? (
                <>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Статус API</span>
                    <span className="font-semibold text-[#002b5c] uppercase">
                      {health.status} ({health.database})
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">
                      {isMysqlBackend ? 'Драйвер БД' : 'Драйвер SQLite'}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-800">
                      {health.driver}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Опубліковано документів</span>
                    <span className="font-semibold text-slate-900">
                      {health.publishedCertificates.toLocaleString('uk-UA')}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Опублікованих пакетів</span>
                    <span className="font-semibold text-slate-900">
                      {health.publishedBatches}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-500">Останній відгук</span>
                    <span className="text-xs text-slate-600">
                      {new Date(health.timestamp).toLocaleString('uk-UA')}
                    </span>
                  </div>
                </>
              ) : (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700">
                  <span>Не вдалося отримати відповідь від /api/health.</span>
                  <button
                    type="button"
                    onClick={handleRefreshHealth}
                    className="px-3 py-1 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
                  >
                    Повторити
                  </button>
                </div>
              )}
            </div>
          </div>

          {adminRole === 'superadmin' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 bg-slate-50 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
                  Резервне копіювання БД (Superadmin)
                </h2>
              </div>
              <div className="p-5 space-y-4">
                {isMysqlBackend ? (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Повний дамп бази MariaDB/MySQL формується у форматі{' '}
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-xs">
                      .sql
                    </code>{' '}
                    (батчами по 200 рядків для зручного імпорту в phpMyAdmin) або{' '}
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-xs">
                      .json
                    </code>
                    . Кожне завантаження фіксується в журналі аудиту.
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Онлайн-знімок формується без зупинки сервера через нативний механізм{' '}
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-xs">
                      node:sqlite backup()
                    </code>
                    . Кожне завантаження фіксується в журналі аудиту.
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <a
                    href={getBackupUrl(isMysqlBackend ? 'sql' : 'sqlite')}
                    className="px-4 py-2.5 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-xs sm:text-sm font-semibold"
                  >
                    {isMysqlBackend
                      ? 'Завантажити SQL-дамп (.sql)'
                      : 'Завантажити SQLite (.sqlite)'}
                  </a>
                  <a
                    href={getBackupUrl('json')}
                    className="px-4 py-2.5 rounded-lg bg-white border border-slate-300 hover:border-[#002b5c] text-slate-700 hover:text-[#002b5c] text-xs sm:text-sm font-medium"
                  >
                    Завантажити JSON-архів (.json)
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
