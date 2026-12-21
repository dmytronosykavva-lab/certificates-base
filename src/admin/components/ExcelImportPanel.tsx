import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, FC } from 'react';
import type { DocumentType } from '../../types';
import {
  AdminApiError,
  commitExcelImport,
  previewExcelFile,
  previewParsedExcelRows,
} from '../api';
import { parseExcelFileInBrowser } from '../lib/clientExcelParser';
import type { ExcelPreviewResponse, ParsedPreviewRow, PublishStatus } from '../types';

interface ExcelImportPanelProps {
  onImported: () => void;
  onViewBatchRecords?: (batchId: number) => void;
}

interface EditablePreviewItem {
  row: ParsedPreviewRow;
  included: boolean;
}

export const ExcelImportPanel: FC<ExcelImportPanelProps> = ({
  onImported,
  onViewBatchRecords,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [fallbackDepartment, setFallbackDepartment] = useState('');
  const [fallbackYear, setFallbackYear] = useState('');
  const [publishStatus, setPublishStatus] = useState<PublishStatus>('published');
  const [batchNotes, setBatchNotes] = useState('');

  const [previewLoading, setPreviewLoading] = useState(false);
  const [commitLoading, setCommitLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [clientFallbackNotice, setClientFallbackNotice] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    message: string;
    batchId: number;
  } | null>(null);

  const [previewMeta, setPreviewMeta] = useState<ExcelPreviewResponse | null>(null);
  const [batchDept, setBatchDept] = useState('');
  const [batchYear, setBatchYear] = useState('');
  const [editableItems, setEditableItems] = useState<EditablePreviewItem[]>([]);

  const handleFileSelected = async (file: File) => {
    setErrorMsg(null);
    setClientFallbackNotice(null);
    setSuccessInfo(null);

    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setErrorMsg('Оберіть файл формату .xlsx або .xls.');
      return;
    }

    const metaOptions = {
      department: fallbackDepartment.trim() || undefined,
      year: fallbackYear.trim() || undefined,
    };

    setPreviewLoading(true);
    try {
      let res: ExcelPreviewResponse;
      try {
        res = await previewExcelFile(file, metaOptions);
      } catch (serverErr) {
        const needsClientFallback =
          serverErr instanceof AdminApiError &&
          (serverErr.status === 501 ||
            serverErr.code === 'ZIP_EXTENSION_MISSING' ||
            serverErr.code === 'XLS_CLIENT_PARSE_REQUIRED');
        if (!needsClientFallback) {
          throw serverErr;
        }

        const parsedLocally = await parseExcelFileInBrowser(file, {
          fallbackDepartment: metaOptions.department,
          fallbackYear: metaOptions.year,
        });
        res = await previewParsedExcelRows(parsedLocally);
        setClientFallbackNotice(
          'Файл оброблено у браузері через SheetJS (на PHP-хостингу недоступний модуль zip або використано формат .xls); перевірку дублікатів виконано на сервері.'
        );
      }

      setPreviewMeta(res);
      setBatchDept(res.detectedDepartment || fallbackDepartment.trim());
      setBatchYear(
        res.detectedYear && res.detectedYear !== 'Не вказано'
          ? res.detectedYear
          : fallbackYear.trim()
      );
      setEditableItems(
        res.rows.map((row) => ({
          row,
          included: true,
        }))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof AdminApiError ? err.message : 'Не вдалося розібрати Excel-файл.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFileSelected(file);
    e.target.value = '';
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileSelected(file);
  };

  const updateRowField = <K extends keyof ParsedPreviewRow>(
    tempKey: string,
    field: K,
    value: ParsedPreviewRow[K]
  ) => {
    setEditableItems((prev) =>
      prev.map((item) =>
        item.row.tempKey === tempKey
          ? { ...item, row: { ...item.row, [field]: value } }
          : item
      )
    );
  };

  const toggleInclude = (tempKey: string) => {
    setEditableItems((prev) =>
      prev.map((item) =>
        item.row.tempKey === tempKey ? { ...item, included: !item.included } : item
      )
    );
  };

  const excludeAllDuplicates = () => {
    setEditableItems((prev) =>
      prev.map((item) => (item.row.isDuplicate ? { ...item, included: false } : item))
    );
  };

  const cancelPreview = () => {
    setPreviewMeta(null);
    setEditableItems([]);
    setErrorMsg(null);
    setClientFallbackNotice(null);
  };

  const handleCommit = async () => {
    if (!previewMeta) return;
    const selectedRows = editableItems
      .filter((item) => item.included && item.row.fullName.trim().length > 0)
      .map((item) => item.row);

    if (selectedRows.length === 0) {
      setErrorMsg('Оберіть принаймні один рядок із заповненим ПІБ для імпорту.');
      return;
    }

    setCommitLoading(true);
    setErrorMsg(null);
    try {
      const res = await commitExcelImport({
        originalFilename: previewMeta.originalFilename,
        department: batchDept.trim(),
        year: batchYear.trim(),
        status: publishStatus,
        notes: batchNotes.trim(),
        rows: selectedRows,
      });

      setPreviewMeta(null);
      setEditableItems([]);
      setBatchNotes('');
      setClientFallbackNotice(null);
      setSuccessInfo({
        batchId: res.batch.id,
        message: `Успішно імпортовано ${res.recordsImported} записів із файлу «${res.batch.original_filename}» (Пакет #${res.batch.id}).`,
      });
      onImported();
    } catch (err) {
      setErrorMsg(
        err instanceof AdminApiError ? err.message : 'Помилка збереження імпорту.'
      );
    } finally {
      setCommitLoading(false);
    }
  };

  const autoFixesCount = previewMeta
    ? previewMeta.warnings.filter((w) => w.level === 'info').length
    : 0;
  const warningsCount = previewMeta
    ? previewMeta.warnings.filter((w) => w.level === 'warning').length
    : 0;
  const includedCount = editableItems.filter((i) => i.included).length;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-heading">
            Імпорт нового Excel-реєстру (.xlsx / .xls)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Автоматичне вирівнювання дат, ПІБ, вертикальних об’єднань та перевірка дублікатів перед записом у базу
          </p>
        </div>
      </div>

      <div className="p-5 space-y-4">
        {errorMsg && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {clientFallbackNotice && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-xs sm:text-sm text-amber-800">
            {clientFallbackNotice}
          </div>
        )}

        {successInfo && (
          <div className="rounded-lg bg-slate-100 border border-[#002b5c]/25 px-4 py-3 text-sm text-[#002b5c] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="font-medium">{successInfo.message}</span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onViewBatchRecords && (
                <button
                  type="button"
                  onClick={() => onViewBatchRecords(successInfo.batchId)}
                  className="px-3 py-1.5 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-xs font-semibold cursor-pointer"
                >
                  Переглянути записи цього файлу
                </button>
              )}
              <a
                href={`${window.location.origin}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-white border border-[#002b5c]/30 text-[#002b5c] hover:bg-slate-50 text-xs font-semibold"
              >
                Перевірити в публічному реєстрі (/) ↗
              </a>
            </div>
          </div>
        )}

        {!previewMeta ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
                  Статус після імпорту
                </label>
                <select
                  value={publishStatus}
                  onChange={(e) => setPublishStatus(e.target.value as PublishStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#002b5c]"
                >
                  <option value="published">Опублікувати одразу</option>
                  <option value="draft">Зберегти як чернетку</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
                  Підрозділ за замовчуванням (необов’язково)
                </label>
                <input
                  type="text"
                  value={fallbackDepartment}
                  onChange={(e) => setFallbackDepartment(e.target.value)}
                  placeholder="Автоматично з файлу"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
                  Рік за замовчуванням (необов’язково)
                </label>
                <input
                  type="text"
                  value={fallbackYear}
                  onChange={(e) => setFallbackYear(e.target.value)}
                  placeholder="Автоматично з файлу"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
                />
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => !previewLoading && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer ${
                dragOver
                  ? 'border-[#002b5c] bg-[#002b5c]/5'
                  : 'border-slate-300 bg-slate-50/70 hover:border-[#002b5c]/50 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={onInputChange}
                className="hidden"
              />
              <div className="mx-auto w-11 h-11 rounded-lg bg-[#002b5c]/10 text-[#002b5c] flex items-center justify-center mb-3">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.8}
                    d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M12 4v12m0-12l-4 4m4-4l4 4"
                  />
                </svg>
              </div>
              <p className="text-sm font-semibold text-slate-900">
                {previewLoading
                  ? 'Розбір таблиці та перевірка дублікатів...'
                  : 'Перетягніть файл .xlsx або .xls сюди, або натисніть для вибору'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Максимальний розмір файлу — 15 МБ</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Summary banner */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#002b5c]">
                  Попередній перегляд: {previewMeta.originalFilename}
                </div>
                <div className="text-xs sm:text-sm text-slate-700 mt-1">
                  Розпізнано <strong>{previewMeta.totalRows}</strong> записів • Автовиправлень:{' '}
                  <strong>{autoFixesCount}</strong> • Попереджень / дублікатів:{' '}
                  <strong className={previewMeta.duplicatesCount > 0 ? 'text-red-700' : ''}>
                    {warningsCount} (дублікатів: {previewMeta.duplicatesCount})
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {previewMeta.duplicatesCount > 0 && (
                  <button
                    type="button"
                    onClick={excludeAllDuplicates}
                    className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-50 text-xs font-medium cursor-pointer"
                  >
                    Виключити всі дублікати ({previewMeta.duplicatesCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={cancelPreview}
                  disabled={commitLoading}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                >
                  Скасувати
                </button>
              </div>
            </div>

            {/* Batch metadata controls */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Підрозділ пакета
                </label>
                <input
                  type="text"
                  value={batchDept}
                  onChange={(e) => setBatchDept(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Рік пакета
                </label>
                <input
                  type="text"
                  value={batchYear}
                  onChange={(e) => setBatchYear(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Статус публікації
                </label>
                <select
                  value={publishStatus}
                  onChange={(e) => setPublishStatus(e.target.value as PublishStatus)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="published">Опублікувати одразу</option>
                  <option value="draft">Зберегти як чернетку</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Примітка до імпорту
                </label>
                <input
                  type="text"
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  placeholder="Напр.: Подання від деканату"
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {previewMeta.warnings.length > 0 && (
              <details className="rounded-lg border border-slate-200 bg-slate-50/70">
                <summary className="px-4 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  Деталі діагностики та автовиправлень ({previewMeta.warnings.length})
                </summary>
                <div className="px-4 pb-3 pt-1 max-h-44 overflow-y-auto space-y-1 text-xs">
                  {previewMeta.warnings.map((w, idx) => (
                    <div
                      key={idx}
                      className={w.level === 'warning' ? 'text-red-700' : 'text-slate-600'}
                    >
                      • [{w.sheetName}] {w.message}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* Editable preview table */}
            <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-[460px]">
              <table className="min-w-full text-xs divide-y divide-slate-200">
                <thead className="bg-slate-100 sticky top-0 z-10 text-slate-700">
                  <tr>
                    <th className="p-2.5 text-left font-semibold">Вкл.</th>
                    <th className="p-2.5 text-left font-semibold">№</th>
                    <th className="p-2.5 text-left font-semibold min-w-[200px]">ПІБ слухача</th>
                    <th className="p-2.5 text-left font-semibold min-w-[120px]">Реєстр. №</th>
                    <th className="p-2.5 text-left font-semibold min-w-[130px]">Тип</th>
                    <th className="p-2.5 text-left font-semibold min-w-[220px]">Програма</th>
                    <th className="p-2.5 text-left font-semibold min-w-[170px]">Підрозділ</th>
                    <th className="p-2.5 text-left font-semibold min-w-[120px]">Обсяг</th>
                    <th className="p-2.5 text-left font-semibold min-w-[130px]">Період</th>
                    <th className="p-2.5 text-left font-semibold min-w-[80px]">Рік</th>
                    <th className="p-2.5 text-left font-semibold min-w-[180px]">Підписант</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {editableItems.map(({ row, included }) => (
                    <tr
                      key={row.tempKey}
                      className={`${!included ? 'opacity-45 bg-slate-50' : ''} ${
                        row.isDuplicate ? 'bg-red-50/40' : ''
                      }`}
                    >
                      <td className="p-2 align-top">
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={() => toggleInclude(row.tempKey)}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="p-2 align-top text-slate-500">
                        <div>{row.rowNumber}</div>
                        {row.isDuplicate && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-semibold">
                            Дублікат
                          </span>
                        )}
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.fullName}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'fullName', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                        {row.warnings.length > 0 && (
                          <div className="mt-1 text-[11px] text-slate-500">
                            {row.warnings[0]}
                          </div>
                        )}
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.registrationNumber}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'registrationNumber', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <select
                          value={row.documentType}
                          onChange={(e) =>
                            updateRowField(
                              row.tempKey,
                              'documentType',
                              e.target.value as DocumentType
                            )
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        >
                          <option value="certificate">Сертифікат</option>
                          <option value="internship">Стажування</option>
                          <option value="acknowledgement">Подяка</option>
                          <option value="other">Інший</option>
                        </select>
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.programTitle}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'programTitle', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.department}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'department', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.volumeDisplay}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'volumeDisplay', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.period}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'period', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.year}
                          onChange={(e) => updateRowField(row.tempKey, 'year', e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                      <td className="p-2 align-top">
                        <input
                          type="text"
                          value={row.signedBy}
                          onChange={(e) =>
                            updateRowField(row.tempKey, 'signedBy', e.target.value)
                          }
                          className="w-full px-2 py-1 border border-slate-200 rounded bg-white"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-xs text-slate-600">
                До імпорту відібрано <strong>{includedCount}</strong> з{' '}
                <strong>{editableItems.length}</strong> записів
              </span>

              <button
                type="button"
                disabled={commitLoading || includedCount === 0}
                onClick={handleCommit}
                className="px-5 py-2.5 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {commitLoading
                  ? 'Збереження в БД...'
                  : `Підтвердити та імпортувати (${includedCount})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
