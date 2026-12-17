import { useCallback, useEffect, useState } from 'react';
import type { FC } from 'react';
import {
  AdminApiError,
  deleteImportBatch,
  getBatchExportUrl,
  getImportBatches,
} from '../api';
import { BatchEditModal } from '../components/BatchEditModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { ExcelImportPanel } from '../components/ExcelImportPanel';
import { STATUS_LABELS } from '../types';
import type { AdminRole, ImportBatchItem, PublishStatus } from '../types';

interface FilesSectionProps {
  adminRole: AdminRole;
  onViewBatchRecords: (batchId: number) => void;
}

export const FilesSection: FC<FilesSectionProps> = ({
  adminRole,
  onViewBatchRecords,
}) => {
  const [batches, setBatches] = useState<ImportBatchItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<PublishStatus | ''>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingBatch, setEditingBatch] = useState<ImportBatchItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    batch: ImportBatchItem;
    permanent: boolean;
  } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const loadBatches = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await getImportBatches(
          {
            status: statusFilter || undefined,
            q: searchQuery.trim() || undefined,
          },
          signal
        );
        if (!signal?.aborted) {
          setBatches(res.items);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(
          err instanceof AdminApiError ? err.message : 'Не вдалося завантажити список файлів.'
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [statusFilter, searchQuery]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadBatches(controller.signal);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadBatches]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await deleteImportBatch(deleteTarget.batch.id, deleteTarget.permanent);
      setDeleteTarget(null);
      await loadBatches();
    } catch (err) {
      setErrorMsg(
        err instanceof AdminApiError ? err.message : 'Не вдалося видалити пакет імпорту.'
      );
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
          Файли реєстрів (.xlsx / .xls)
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Завантаження нових таблиць із попереднім редагуванням та керування імпортованими пакетами
        </p>
      </div>

      <ExcelImportPanel
        onImported={() => void loadBatches()}
        onViewBatchRecords={onViewBatchRecords}
      />

      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
            Завантажені пакети ({batches.length})
          </h2>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Пошук файлу або підрозділу..."
              className="px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as PublishStatus | '')}
              className="px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Усі статуси</option>
              <option value="published">Опубліковано</option>
              <option value="draft">Чернетка</option>
              <option value="archived">Архів</option>
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="m-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadBatches()}
              className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
            >
              Повторити
            </button>
          </div>
        )}

        <div className="w-full overflow-x-auto">
          <table className="w-full text-xs sm:text-sm divide-y divide-slate-200">
            <thead className="bg-slate-50/70 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3 text-left font-semibold">Файл / Підрозділ</th>
                <th className="p-3 text-left font-semibold whitespace-nowrap">Рік</th>
                <th className="p-3 text-left font-semibold whitespace-nowrap">Записів</th>
                <th className="p-3 text-left font-semibold whitespace-nowrap">Завантажено</th>
                <th className="p-3 text-left font-semibold whitespace-nowrap">Статус</th>
                <th className="p-3 text-right font-semibold min-w-[230px]">Дії</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Завантаження списку файлів...
                  </td>
                </tr>
              ) : batches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Пакетів імпорту не знайдено.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 align-top">
                    <td className="p-3 max-w-xs lg:max-w-sm">
                      <div className="font-semibold text-slate-900 break-words">
                        #{b.id} • {b.original_filename}
                      </div>
                      {b.department && (
                        <div className="text-xs text-slate-600 mt-0.5 break-words">{b.department}</div>
                      )}
                      {b.notes && (
                        <div className="text-[11px] text-slate-500 mt-0.5 break-words">{b.notes}</div>
                      )}
                    </td>
                    <td className="p-3 whitespace-nowrap text-slate-700">
                      {b.year || '—'}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span className="font-semibold text-[#002b5c]">
                        {b.active_records_count ?? b.records_count}
                      </span>
                      <span className="text-xs text-slate-400"> / {b.records_count}</span>
                    </td>
                    <td className="p-3 whitespace-nowrap text-xs text-slate-600">
                      <div>{new Date(b.created_at).toLocaleString('uk-UA')}</div>
                      <div className="text-slate-400 mt-0.5">
                        {b.uploaded_by_username ? `@${b.uploaded_by_username}` : 'міграція'}
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                          b.status === 'published'
                            ? 'bg-[#002b5c]/10 text-[#002b5c] border-[#002b5c]/20'
                            : b.status === 'draft'
                              ? 'bg-slate-100 text-slate-700 border-slate-200'
                              : 'bg-slate-200/70 text-slate-600 border-slate-300'
                        }`}
                      >
                        {STATUS_LABELS[b.status]}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewBatchRecords(b.id)}
                          className="px-2 py-1 rounded border border-[#002b5c]/25 bg-[#002b5c]/[0.06] text-xs font-semibold text-[#002b5c] hover:bg-[#002b5c] hover:text-white transition-colors cursor-pointer"
                        >
                          Записи файлу
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingBatch(b)}
                          className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-[#002b5c]/40 hover:text-[#002b5c] transition-colors cursor-pointer"
                        >
                          Редагувати
                        </button>
                        <a
                          href={getBatchExportUrl(b.id)}
                          className="px-2 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-[#002b5c]/40 hover:text-[#002b5c] transition-colors"
                        >
                          .xlsx
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ batch: b, permanent: false })}
                          className="px-2 py-1 rounded border border-red-200 bg-red-50/70 text-xs font-medium text-red-600 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                        >
                          Відкотити
                        </button>
                        {adminRole === 'superadmin' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ batch: b, permanent: true })}
                            className="px-2 py-1 rounded border border-red-300 bg-white text-xs font-semibold text-red-600 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                          >
                            Видалити назавжди
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <BatchEditModal
        batch={editingBatch}
        onClose={() => setEditingBatch(null)}
        onSaved={() => {
          setEditingBatch(null);
          void loadBatches();
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.permanent
            ? 'Остаточно видалити пакет імпорту?'
            : 'Відкотити імпорт у кошик?'
        }
        description={
          deleteTarget
            ? deleteTarget.permanent
              ? `Пакет #${deleteTarget.batch.id} («${deleteTarget.batch.original_filename}») та всі його ${deleteTarget.batch.records_count} записів будуть остаточно видалені з БД без можливості відновлення.`
              : `Усі активні записи (${deleteTarget.batch.active_records_count ?? deleteTarget.batch.records_count}) з файлу «${deleteTarget.batch.original_filename}» буде переміщено в кошик, а сам пакет — переведено в архів.`
            : ''
        }
        confirmLabel={deleteTarget?.permanent ? 'Видалити назавжди' : 'Відкотити в кошик'}
        danger
        loading={deleteLoading}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
