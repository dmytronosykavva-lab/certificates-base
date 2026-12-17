import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { AdminApiError, updateImportBatch } from '../api';
import type { ImportBatchItem, PublishStatus } from '../types';

interface BatchEditModalProps {
  batch: ImportBatchItem | null;
  onClose: () => void;
  onSaved: (updated: ImportBatchItem) => void;
}

const BatchEditForm: FC<{
  batch: ImportBatchItem;
  onClose: () => void;
  onSaved: (updated: ImportBatchItem) => void;
}> = ({ batch, onClose, onSaved }) => {
  const [originalFilename, setOriginalFilename] = useState(batch.original_filename);
  const [department, setDepartment] = useState(batch.department || '');
  const [year, setYear] = useState(batch.year || '');
  const [status, setStatus] = useState<PublishStatus>(batch.status);
  const [notes, setNotes] = useState(batch.notes || '');
  const [propagateStatus, setPropagateStatus] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const updated = await updateImportBatch(batch.id, {
        originalFilename: originalFilename.trim(),
        department: department.trim(),
        year: year.trim(),
        status,
        notes: notes.trim(),
        propagateStatus,
      });
      onSaved(updated);
    } catch (err) {
      setErrorMsg(err instanceof AdminApiError ? err.message : 'Не вдалося оновити метадані пакета.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#002b5c] px-6 py-4 text-white flex items-center justify-between">
          <h3 className="text-base font-bold font-heading">Редагування пакета імпорту #{batch.id}</h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="text-white/80 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Назва файлу
            </label>
            <input
              type="text"
              required
              value={originalFilename}
              onChange={(e) => setOriginalFilename(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Підрозділ / Факультет
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
                Рік
              </label>
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Статус пакета
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PublishStatus)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#002b5c]"
            >
              <option value="published">Опубліковано</option>
              <option value="draft">Чернетка</option>
              <option value="archived">Архів</option>
            </select>
          </div>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={propagateStatus}
              onChange={(e) => setPropagateStatus(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#002b5c]"
            />
            <span>Застосувати змінений статус до всіх активних записів цього пакета</span>
          </label>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Примітки
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm font-medium cursor-pointer"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Збереження...' : 'Зберегти'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const BatchEditModal: FC<BatchEditModalProps> = ({ batch, onClose, onSaved }) => {
  if (!batch) return null;
  return <BatchEditForm key={batch.id} batch={batch} onClose={onClose} onSaved={onSaved} />;
};
