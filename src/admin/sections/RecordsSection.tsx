import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FC } from 'react';
import { CertificateDetailModal } from '../../components/CertificateDetailModal';
import { fetchPublicCertificates } from '../../lib/publicApi';
import type { PublicFilterMeta } from '../../lib/publicApi';
import type { CertificateRecord } from '../../types';
import {
  AdminApiError,
  bulkRecords,
  deleteRecord,
  getAdminRecords,
  getImportBatches,
  getRecordsExportUrl,
  restoreRecord,
} from '../api';
import type { BulkActionType } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { RecordFormModal } from '../components/RecordFormModal';
import { DOC_TYPE_LABELS, STATUS_LABELS } from '../types';
import type {
  AdminCertificateItem,
  AdminRole,
  ImportBatchItem,
  PaginationMeta,
  PublishStatus,
} from '../types';

interface RecordsSectionProps {
  adminRole: AdminRole;
  initialBatchId?: number | '';
  initialDuplicatesOnly?: boolean;
  initialOpenCreate?: boolean;
  onConsumeOpenCreate?: () => void;
}

type StatusTab = 'all_active' | 'published' | 'draft' | 'archived' | 'trash';

export const RecordsSection: FC<RecordsSectionProps> = ({
  adminRole,
  initialBatchId = '',
  initialDuplicatesOnly = false,
  initialOpenCreate = false,
  onConsumeOpenCreate,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusTab, setStatusTab] = useState<StatusTab>('all_active');
  const [year, setYear] = useState('');
  const [department, setDepartment] = useState('');
  const [batchId, setBatchId] = useState<number | ''>(initialBatchId);
  const [duplicatesOnly, setDuplicatesOnly] = useState(initialDuplicatesOnly);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminCertificateItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 30,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [metaOptions, setMetaOptions] = useState<PublicFilterMeta>({
    years: [],
    departments: [],
    periods: [],
  });
  const [batches, setBatches] = useState<ImportBatchItem[]>([]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [formOpen, setFormOpen] = useState(initialOpenCreate);
  const [editingRecord, setEditingRecord] = useState<AdminCertificateItem | null>(null);

  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    danger: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // One-shot consume of Dashboard "Add record manually" trigger so navigating back never re-opens modal
  useEffect(() => {
    if (initialOpenCreate && onConsumeOpenCreate) {
      onConsumeOpenCreate();
    }
  }, [initialOpenCreate, onConsumeOpenCreate]);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Load filter options (years, departments, batches)
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicCertificates({ page: 1, limit: 1 }, controller.signal).then((res) => {
      if (res?.meta && !controller.signal.aborted) {
        setMetaOptions(res.meta);
      }
    });
    getImportBatches({}, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setBatches(res.items);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const currentQueryParams = useMemo(() => {
    const isTrash = statusTab === 'trash';
    const statusFilter: PublishStatus | '' =
      statusTab === 'published' || statusTab === 'draft' || statusTab === 'archived'
        ? statusTab
        : '';

    return {
      q: debouncedQuery || undefined,
      status: statusFilter,
      batchId,
      year: year || undefined,
      department: department || undefined,
      duplicatesOnly: !isTrash && duplicatesOnly,
      trash: isTrash,
      page,
      limit: 30,
    };
  }, [debouncedQuery, statusTab, batchId, year, department, duplicatesOnly, page]);

  const [reloadTick, setReloadTick] = useState(0);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getAdminRecords(currentQueryParams, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(res.items);
        setPagination(res.pagination);
        setSelectedIds(new Set());
        setErrorMsg(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setErrorMsg(
            err instanceof AdminApiError ? err.message : 'Не вдалося завантажити записи.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [currentQueryParams, reloadTick]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    if (items.length === 0) return;
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const handleBulk = async (action: BulkActionType) => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;

    if (action === 'permanent_delete') {
      setConfirmState({
        open: true,
        title: 'Остаточне видалення записів',
        description: `Ви впевнені, що хочете назавжди видалити ${ids.length} запис(ів) із бази даних? Цю дію неможливо скасувати.`,
        danger: true,
        onConfirm: async () => {
          await bulkRecords(ids, action);
          triggerReload();
        },
      });
      return;
    }

    setLoading(true);
    try {
      await bulkRecords(ids, action);
      triggerReload();
    } catch (err) {
      setErrorMsg(err instanceof AdminApiError ? err.message : 'Помилка масової операції.');
      setLoading(false);
    }
  };

  const handleSingleDelete = (rec: AdminCertificateItem, permanent: boolean) => {
    setConfirmState({
      open: true,
      title: permanent ? 'Видалити запис назавжди?' : 'Перемістити запис у кошик?',
      description: permanent
        ? `Документ «${rec.fullName}» (${rec.registrationNumber || rec.id}) буде остаточно видалено з SQLite.`
        : `Документ «${rec.fullName}» буде приховано з публічного реєстру та переміщено до кошика.`,
      danger: permanent,
      onConfirm: async () => {
        await deleteRecord(rec.id, permanent);
        triggerReload();
      },
    });
  };

  const handleSingleRestore = async (rec: AdminCertificateItem) => {
    try {
      await restoreRecord(rec.id);
      triggerReload();
    } catch (err) {
      setErrorMsg(err instanceof AdminApiError ? err.message : 'Не вдалося відновити запис.');
    }
  };

  const executeConfirm = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      setErrorMsg(err instanceof AdminApiError ? err.message : 'Помилка операції.');
    } finally {
      setConfirmLoading(false);
    }
  };

  const tabs: Array<{ id: StatusTab; label: string }> = [
    { id: 'all_active', label: 'Усі активні' },
    { id: 'published', label: 'Опубліковано' },
    { id: 'draft', label: 'Чернетки' },
    { id: 'archived', label: 'Архів' },
    { id: 'trash', label: 'Кошик' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-heading">
            Записи реєстру
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Пошук, модерація, редагування, кошик та експорт документів про освіту
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={getRecordsExportUrl(currentQueryParams)}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:border-[#002b5c] text-slate-700 hover:text-[#002b5c] text-xs sm:text-sm font-medium"
          >
            Експорт вибірки в .xlsx
          </a>
          <button
            type="button"
            onClick={() => {
              setEditingRecord(null);
              setFormOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            + Додати запис вручну
          </button>
        </div>
      </div>

      {/* Status tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl w-fit border border-slate-200">
        {tabs.map((tab) => {
          const active = statusTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusTab(tab.id);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#002b5c] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Search & filters card */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Пошук за ПІБ, номером, програмою..."
            className="md:col-span-2 px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
          />

          <select
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#002b5c]"
          >
            <option value="">Усі роки</option>
            {metaOptions.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#002b5c]"
          >
            <option value="">Усі підрозділи</option>
            {metaOptions.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <select
              value={batchId}
              onChange={(e) => {
                setBatchId(e.target.value ? Number(e.target.value) : '');
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white max-w-xs"
            >
              <option value="">Усі файли-джерела</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  #{b.id} — {b.original_filename}
                </option>
              ))}
            </select>

            {statusTab !== 'trash' && (
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={duplicatesOnly}
                  onChange={(e) => {
                    setDuplicatesOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-slate-300 text-[#002b5c]"
                />
                <span>Лише потенційні дублікати</span>
              </label>
            )}
          </div>

          <div className="text-xs font-semibold text-slate-500">
            Знайдено: {pagination.total.toLocaleString('uk-UA')} записів
          </div>
        </div>
      </div>

      {/* Bulk actions bar */}
      {selectedIds.size > 0 && (
        <div className="rounded-xl bg-[#002b5c] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <span className="text-xs sm:text-sm font-semibold">
            Обрано записів: {selectedIds.size}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {statusTab !== 'trash' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleBulk('publish')}
                  className="px-3 py-1.5 rounded-lg bg-white text-[#002b5c] text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Опублікувати
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulk('draft')}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
                >
                  У чернетки
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulk('archive')}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
                >
                  В архів
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulk('delete')}
                  className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  У кошик
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleBulk('restore')}
                  className="px-3 py-1.5 rounded-lg bg-white text-[#002b5c] text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Відновити обрані
                </button>
                {adminRole === 'superadmin' && (
                  <button
                    type="button"
                    onClick={() => void handleBulk('permanent_delete')}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Видалити назавжди
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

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

      {/* Records table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs sm:text-sm divide-y divide-slate-200">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="p-3 text-left">
                  <input
                    type="checkbox"
                    checked={items.length > 0 && selectedIds.size === items.length}
                    onChange={toggleSelectAllOnPage}
                    aria-label="Обрати всі на сторінці"
                    className="rounded border-slate-300"
                  />
                </th>
                <th className="p-3 text-left font-semibold">ПІБ / Програма</th>
                <th className="p-3 text-left font-semibold">Номер / Тип</th>
                <th className="p-3 text-left font-semibold">Підрозділ / Рік</th>
                <th className="p-3 text-left font-semibold">Статус</th>
                <th className="p-3 text-right font-semibold">Дії</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Завантаження записів...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    Записів за обраними параметрами не знайдено.
                  </td>
                </tr>
              ) : (
                items.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/80 align-top">
                    <td className="p-3 pt-3.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(rec.id)}
                        onChange={() => toggleSelect(rec.id)}
                        className="rounded border-slate-300"
                      />
                    </td>
                    <td className="p-3 max-w-md">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{rec.fullName}</span>
                        {rec.isDuplicate && (
                          <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-semibold">
                            Дублікат
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                        {rec.programTitle || '—'}
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="font-semibold text-[#002b5c]">
                        {rec.registrationNumber || '—'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {DOC_TYPE_LABELS[rec.documentType] ?? rec.documentType}
                      </div>
                    </td>
                    <td className="p-3 max-w-xs">
                      <div className="text-xs text-slate-800 line-clamp-2">
                        {rec.department || '—'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {rec.year}
                        {rec.volumeDisplay ? ` • ${rec.volumeDisplay}` : ''}
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded border text-xs font-medium ${
                          rec.deletedAt
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : rec.status === 'published'
                              ? 'bg-[#002b5c]/10 text-[#002b5c] border-[#002b5c]/20'
                              : rec.status === 'draft'
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : 'bg-slate-200/70 text-slate-600 border-slate-300'
                        }`}
                      >
                        {rec.deletedAt ? 'У кошику' : STATUS_LABELS[rec.status]}
                      </span>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap space-x-2">
                      {!rec.deletedAt ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewCert(rec)}
                            className="text-xs font-semibold text-[#002b5c] hover:underline cursor-pointer"
                          >
                            Перегляд
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRecord(rec);
                              setFormOpen(true);
                            }}
                            className="text-xs font-medium text-slate-700 hover:text-[#002b5c] hover:underline cursor-pointer"
                          >
                            Редагувати
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSingleDelete(rec, false)}
                            className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                          >
                            У кошик
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleSingleRestore(rec)}
                            className="text-xs font-semibold text-[#002b5c] hover:underline cursor-pointer"
                          >
                            Відновити
                          </button>
                          {adminRole === 'superadmin' && (
                            <button
                              type="button"
                              onClick={() => handleSingleDelete(rec, true)}
                              className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                            >
                              Видалити назавжди
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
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

      <RecordFormModal
        open={formOpen}
        editingRecord={editingRecord}
        onClose={() => {
          setFormOpen(false);
          onConsumeOpenCreate?.();
        }}
        onSaved={() => {
          setFormOpen(false);
          onConsumeOpenCreate?.();
          triggerReload();
        }}
      />

      <CertificateDetailModal
        record={previewCert}
        onClose={() => setPreviewCert(null)}
      />

      <ConfirmModal
        open={Boolean(confirmState?.open)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        danger={Boolean(confirmState?.danger)}
        loading={confirmLoading}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
