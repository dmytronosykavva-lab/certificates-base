import { useCallback, useEffect, useState } from 'react';
import type { FC } from 'react';
import { AdminApiError, getAuditLogs } from '../api';
import { AUDIT_ACTION_LABELS } from '../types';
import type { AuditAction, AuditLogItem, PaginationMeta } from '../types';

export const AuditSection: FC = () => {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });
  const [actionFilter, setActionFilter] = useState('');
  const [usernameFilter, setUsernameFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLogs = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await getAuditLogs(
          {
            action: actionFilter || undefined,
            username: usernameFilter.trim() || undefined,
            page,
            limit: 50,
          },
          signal
        );
        if (!signal?.aborted) {
          setItems(res.items);
          setPagination(res.pagination);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(
          err instanceof AdminApiError ? err.message : 'Не вдалося завантажити журнал аудиту.'
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [actionFilter, usernameFilter, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadLogs(controller.signal);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
          Журнал аудиту безпеки
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Незмінна фіксація входів, змін записів, імпортів, видалень і завантажень резервних копій
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 flex-1">
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Усі типи подій</option>
            {(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).map((key) => (
              <option key={key} value={key}>
                {AUDIT_ACTION_LABELS[key]}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={usernameFilter}
            onChange={(e) => {
              setUsernameFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Фільтр за логіном (напр. admin)"
            className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg w-full sm:w-64"
          />
        </div>

        <span className="text-xs font-semibold text-slate-500">
          Усього записів: {pagination.total.toLocaleString('uk-UA')}
        </span>
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadLogs()}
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
                <th className="p-3.5 text-left font-semibold">Дата й час</th>
                <th className="p-3.5 text-left font-semibold">Користувач</th>
                <th className="p-3.5 text-left font-semibold">Дія</th>
                <th className="p-3.5 text-left font-semibold">Об’єкт</th>
                <th className="p-3.5 text-left font-semibold">IP-адреса</th>
                <th className="p-3.5 text-left font-semibold">Деталі</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Завантаження журналу аудиту...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Подій за обраними фільтрами не знайдено.
                  </td>
                </tr>
              ) : (
                items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 align-top">
                    <td className="p-3.5 whitespace-nowrap text-slate-600">
                      {new Date(log.createdAt).toLocaleString('uk-UA')}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-semibold text-slate-900">
                      {log.adminUsername}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                          log.action === 'login_failed' ||
                          log.action === 'record_delete' ||
                          log.action === 'file_delete'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-[#002b5c]/10 text-[#002b5c] border-[#002b5c]/20'
                        }`}
                      >
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                    </td>
                    <td className="p-3.5 whitespace-nowrap text-slate-700">
                      {log.entityType}
                      {log.entityId ? ` #${log.entityId}` : ''}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-mono text-xs text-slate-500">
                      {log.ipAddress || '—'}
                    </td>
                    <td className="p-3.5 max-w-md">
                      {log.details !== null && log.details !== undefined ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer font-medium text-[#002b5c] hover:underline select-none">
                            Показати JSON
                          </summary>
                          <pre className="mt-2 p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-700 overflow-x-auto max-w-sm whitespace-pre-wrap break-all">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        </details>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs sm:text-sm">
            <span className="text-slate-600">
              Сторінка {pagination.page} з {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                ← Попередня
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Наступна →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
