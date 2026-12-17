import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import type { DocumentType } from '../../types';
import { AdminApiError, createRecord, updateRecord } from '../api';
import type { AdminCertificateItem, PublishStatus, RecordPayload } from '../types';

interface RecordFormModalProps {
  open: boolean;
  editingRecord: AdminCertificateItem | null;
  onClose: () => void;
  onSaved: (saved: AdminCertificateItem) => void;
}

interface FormState {
  fullName: string;
  documentType: DocumentType;
  registrationNumber: string;
  programTitle: string;
  department: string;
  facultyGroup: string;
  year: string;
  period: string;
  issueDate: string;
  volumeDisplay: string;
  hours: string;
  ects: string;
  deliveryForm: string;
  targetAudience: string;
  signedBy: string;
  notes: string;
  status: PublishStatus;
}

const emptyForm = (): FormState => ({
  fullName: '',
  documentType: 'certificate',
  registrationNumber: '',
  programTitle: '',
  department: '',
  facultyGroup: '',
  year: String(new Date().getFullYear()),
  period: '',
  issueDate: '',
  volumeDisplay: '',
  hours: '',
  ects: '',
  deliveryForm: '',
  targetAudience: '',
  signedBy: '',
  notes: '',
  status: 'published',
});

const toFormState = (rec: AdminCertificateItem): FormState => ({
  fullName: rec.fullName || '',
  documentType: rec.documentType || 'certificate',
  registrationNumber: rec.registrationNumber || '',
  programTitle: rec.programTitle || '',
  department: rec.department || '',
  facultyGroup: rec.facultyGroup || '',
  year: rec.year || '',
  period: rec.period || '',
  issueDate: rec.issueDate || '',
  volumeDisplay: rec.volumeDisplay || '',
  hours: rec.hours !== null && rec.hours !== undefined ? String(rec.hours) : '',
  ects: rec.ects !== null && rec.ects !== undefined ? String(rec.ects) : '',
  deliveryForm: rec.deliveryForm || '',
  targetAudience: rec.targetAudience || '',
  signedBy: rec.signedBy || '',
  notes: rec.notes || '',
  status: rec.status || 'published',
});

const RecordFormBody: FC<{
  editingRecord: AdminCertificateItem | null;
  onClose: () => void;
  onSaved: (saved: AdminCertificateItem) => void;
}> = ({ editingRecord, onClose, onSaved }) => {
  const [form, setForm] = useState<FormState>(() =>
    editingRecord ? toFormState(editingRecord) : emptyForm()
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!form.fullName.trim()) {
      setErrorMsg('ПІБ слухача є обов’язковим полем.');
      return;
    }

    const parsedHours = form.hours.trim() === '' ? null : Number(form.hours.replace(',', '.'));
    if (parsedHours !== null && (!Number.isFinite(parsedHours) || parsedHours < 0)) {
      setErrorMsg('Поле «Години» має бути невід’ємним числом.');
      return;
    }

    const parsedEcts = form.ects.trim() === '' ? null : Number(form.ects.replace(',', '.'));
    if (parsedEcts !== null && (!Number.isFinite(parsedEcts) || parsedEcts < 0)) {
      setErrorMsg('Поле «Кредити ЄКТС» має бути невід’ємним числом.');
      return;
    }

    const payload: RecordPayload = {
      fullName: form.fullName.trim(),
      documentType: form.documentType,
      registrationNumber: form.registrationNumber.trim(),
      rawRegistrationNumber: editingRecord
        ? editingRecord.rawRegistrationNumber
        : form.registrationNumber.trim(),
      programTitle: form.programTitle.trim(),
      department: form.department.trim(),
      facultyGroup: form.facultyGroup.trim() || form.department.trim(),
      year: form.year.trim() || 'Не вказано',
      period: form.period.trim(),
      issueDate: form.issueDate.trim(),
      volumeDisplay: form.volumeDisplay.trim(),
      hours: parsedHours,
      ects: parsedEcts,
      deliveryForm: form.deliveryForm.trim(),
      targetAudience: form.targetAudience.trim(),
      signedBy: form.signedBy.trim(),
      notes: form.notes.trim(),
      status: form.status,
    };

    setSubmitting(true);
    try {
      const saved = editingRecord
        ? await updateRecord(editingRecord.id, payload)
        : await createRecord(payload);
      onSaved(saved);
    } catch (err) {
      setErrorMsg(err instanceof AdminApiError ? err.message : 'Не вдалося зберегти запис.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#002b5c]';
  const labelCls = 'block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1';

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-3xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#002b5c] px-6 py-4 text-white flex items-center justify-between">
          <h3 className="text-base sm:text-lg font-bold font-heading">
            {editingRecord ? 'Редагування запису реєстру' : 'Додавання документа вручну'}
          </h3>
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
            <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={labelCls}>ПІБ слухача *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => updateField('fullName', e.target.value)}
                placeholder="Наприклад: Іваненко Олена Петрівна"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Реєстраційний номер</label>
              <input
                type="text"
                value={form.registrationNumber}
                onChange={(e) => updateField('registrationNumber', e.target.value)}
                placeholder="01-2026"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Тип документа</label>
              <select
                value={form.documentType}
                onChange={(e) => updateField('documentType', e.target.value as DocumentType)}
                className={inputCls}
              >
                <option value="certificate">Сертифікат / Свідоцтво ПК</option>
                <option value="internship">Стажування</option>
                <option value="acknowledgement">Подяка</option>
                <option value="other">Інший документ</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className={labelCls}>Назва освітньої програми</label>
              <input
                type="text"
                value={form.programTitle}
                onChange={(e) => updateField('programTitle', e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Структурний підрозділ / Факультет</label>
              <input
                type="text"
                value={form.department}
                onChange={(e) => updateField('department', e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Статус публікації</label>
              <select
                value={form.status}
                onChange={(e) => updateField('status', e.target.value as PublishStatus)}
                className={inputCls}
              >
                <option value="published">Опубліковано</option>
                <option value="draft">Чернетка (приховано)</option>
                <option value="archived">Архів</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Період навчання</label>
              <input
                type="text"
                value={form.period}
                onChange={(e) => updateField('period', e.target.value)}
                placeholder="10–26.06.2026"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Дата видачі</label>
              <input
                type="text"
                value={form.issueDate}
                onChange={(e) => updateField('issueDate', e.target.value)}
                placeholder="26.06.2026"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Рік випуску</label>
              <input
                type="text"
                value={form.year}
                onChange={(e) => updateField('year', e.target.value)}
                placeholder="2026"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Обсяг (текст відображення)</label>
              <input
                type="text"
                value={form.volumeDisplay}
                onChange={(e) => updateField('volumeDisplay', e.target.value)}
                placeholder="30 год. / 1 кред. ЄКТС"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Години (число)</label>
              <input
                type="text"
                value={form.hours}
                onChange={(e) => updateField('hours', e.target.value)}
                placeholder="30"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Кредити ЄКТС (число)</label>
              <input
                type="text"
                value={form.ects}
                onChange={(e) => updateField('ects', e.target.value)}
                placeholder="1"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Форма реалізації</label>
              <input
                type="text"
                value={form.deliveryForm}
                onChange={(e) => updateField('deliveryForm', e.target.value)}
                placeholder="дистанційна / очна"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Цільова аудиторія</label>
              <input
                type="text"
                value={form.targetAudience}
                onChange={(e) => updateField('targetAudience', e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="md:col-span-2">
              <label className={labelCls}>Посадова особа / Видавець</label>
              <input
                type="text"
                value={form.signedBy}
                onChange={(e) => updateField('signedBy', e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="md:col-span-2">
              <label className={labelCls}>Примітки</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => updateField('notes', e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end gap-2.5">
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
              className="px-5 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Збереження...' : editingRecord ? 'Зберегти зміни' : 'Створити запис'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const RecordFormModal: FC<RecordFormModalProps> = ({
  open,
  editingRecord,
  onClose,
  onSaved,
}) => {
  if (!open) return null;
  return (
    <RecordFormBody
      key={editingRecord?.id ?? 'new'}
      editingRecord={editingRecord}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};
