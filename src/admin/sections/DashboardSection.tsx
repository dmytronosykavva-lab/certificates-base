import { useCallback, useEffect, useState } from 'react';
import type { FC } from 'react';
import {
  AdminApiError,
  getAuditLogs,
  getBackupUrl,
  getRecordsExportUrl,
  getStats,
} from '../api';
import { AUDIT_ACTION_LABELS } from '../types';
import type {
  AdminRole,
  AdminSection,
  AdminStatsResponse,
  AuditLogItem,
} from '../types';

interface DashboardSectionProps {
  adminRole: AdminRole;
  onNavigateSection: (section: AdminSection) => void;
  onOpenManualCreate: () => void;
  onOpenDuplicatesFilter: () => void;
}

export const DashboardSection: FC<DashboardSectionProps> = ({
  adminRole,
  onNavigateSection,
  onOpenManualCreate,
  onOpenDuplicatesFilter,
}) => {
  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [recentLogs, setRecentLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setErrorMsg(null);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getStats(controller.signal),
      getAuditLogs({ limit: 5, page: 1 }, controller.signal),
    ])
      .then(([statsRes, logsRes]) => {
        if (controller.signal.aborted) return;
        setStats(statsRes);
        setRecentLogs(logsRes.items);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setErrorMsg(
            err instanceof AdminApiError
              ? err.message
              : 'Не вдалося завантажити статистику дашборду.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reloadTick]);

  if (loading && !stats) {
    return (
      <div className="py-16 text-center text-sm font-medium text-[#002b5c] animate-pulse">
        Завантаження огляду реєстру...
      </div>
    );
  }

  if (errorMsg && !stats) {
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-6 flex flex-wrap items-center justify-between gap-4 text-sm text-red-700">
        <span>{errorMsg}</span>
        <button
          type="button"
          onClick={handleRefresh}
          className="px-4 py-2 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
        >
          Повторити
        </button>
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
            Огляд реєстру документів
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Актуальна статистика SQLite-бази та останні адміністративні операції
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:border-[#002b5c] hover:text-[#002b5c] cursor-pointer"
        >
          Оновити дані
        </button>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Опубліковано документів
          </div>
          <div className="text-3xl font-bold text-[#002b5c] mt-2 font-heading">
            {stats.counts.published.toLocaleString('uk-UA')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Усього активних записів: {stats.counts.totalActive.toLocaleString('uk-UA')}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Завантажено файлів
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2 font-heading">
            {stats.counts.totalBatches}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Опублікованих пакетів: {stats.counts.publishedBatches}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Чернетки / Архів / Кошик
          </div>
          <div className="text-3xl font-bold text-slate-900 mt-2 font-heading">
            {stats.counts.draft + stats.counts.archived + stats.counts.trash}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Чернетки: {stats.counts.draft} • Архів: {stats.counts.archived} • Кошик:{' '}
            {stats.counts.trash}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenDuplicatesFilter}
          className="text-left bg-white rounded-xl border border-slate-200 hover:border-[#002b5c]/40 p-5 shadow-2xs transition-colors cursor-pointer"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Потенційні дублікати
          </div>
          <div
            className={`text-3xl font-bold mt-2 font-heading ${
              stats.counts.potentialDuplicates > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {stats.counts.potentialDuplicates}
          </div>
          <div className="text-xs text-[#002b5c] font-medium mt-1 hover:underline">
            Переглянути збіги у записах →
          </div>
        </button>
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 mb-3">
          Швидкі дії
        </h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigateSection('files')}
            className="px-4 py-2.5 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-sm font-semibold cursor-pointer"
          >
            Завантажити Excel-реєстр
          </button>

          <button
            type="button"
            onClick={onOpenManualCreate}
            className="px-4 py-2.5 rounded-lg bg-white border border-slate-300 hover:border-[#002b5c] text-[#002b5c] text-sm font-semibold cursor-pointer"
          >
            Додати документ вручну
          </button>

          <a
            href={getRecordsExportUrl({})}
            className="px-4 py-2.5 rounded-lg bg-white border border-slate-300 hover:border-[#002b5c] text-slate-700 hover:text-[#002b5c] text-sm font-medium"
          >
            Експортувати базу в Excel (.xlsx)
          </a>

          {adminRole === 'superadmin' && (
            <a
              href={getBackupUrl('sqlite')}
              className="px-4 py-2.5 rounded-lg bg-slate-100 border border-slate-300 hover:bg-slate-200 text-slate-800 text-sm font-medium"
            >
              Завантажити резервну копію БД (.sqlite)
            </a>
          )}
        </div>
      </div>

      {/* Breakdown tables */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-800">
              Розподіл за підрозділами (топ-15)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm divide-y divide-slate-200">
              <thead className="bg-slate-50/70 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 text-left font-semibold">Підрозділ / Факультет</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Записів</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.byDepartment.map((row) => (
                  <tr key={row.department} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 text-slate-800">{row.department}</td>
                    <td className="px-5 py-2.5 text-right font-semibold text-[#002b5c]">
                      {row.count.toLocaleString('uk-UA')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-800">Розподіл за роками</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm divide-y divide-slate-200">
              <thead className="bg-slate-50/70 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 text-left font-semibold">Рік</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Записів</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stats.byYear.map((row) => (
                  <tr key={row.year || 'empty'} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 text-slate-800">
                      {row.year || 'Не вказано'}
                    </td>
                    <td className="px-5 py-2.5 text-right font-semibold text-[#002b5c]">
                      {row.count.toLocaleString('uk-UA')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Latest 5 audit events */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">Останні 5 подій аудиту</h2>
          <button
            type="button"
            onClick={() => onNavigateSection('audit')}
            className="text-xs font-semibold text-[#002b5c] hover:underline cursor-pointer"
          >
            Увесь журнал →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs sm:text-sm divide-y divide-slate-200">
            <thead className="bg-slate-50/70 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-2.5 text-left font-semibold">Час</th>
                <th className="px-5 py-2.5 text-left font-semibold">Адмін</th>
                <th className="px-5 py-2.5 text-left font-semibold">Дія</th>
                <th className="px-5 py-2.5 text-left font-semibold">Об’єкт</th>
                <th className="px-5 py-2.5 text-left font-semibold">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-slate-500">
                    Подій аудиту ще немає.
                  </td>
                </tr>
              ) : (
                recentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 text-slate-600 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('uk-UA')}
                    </td>
                    <td className="px-5 py-2.5 font-medium text-slate-900">
                      {log.adminUsername}
                    </td>
                    <td className="px-5 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                          log.action === 'login_failed'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                    </td>
                    <td className="px-5 py-2.5 text-slate-600">
                      {log.entityType}
                      {log.entityId ? ` #${log.entityId}` : ''}
                    </td>
                    <td className="px-5 py-2.5 text-slate-500 font-mono text-xs">
                      {log.ipAddress || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
