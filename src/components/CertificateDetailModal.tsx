import { memo, useEffect, useState } from 'react';
import type { FC } from 'react';
import type { CertificateRecord } from '../types';

interface CertificateDetailModalProps {
  record: CertificateRecord | null;
  onClose: () => void;
}

const DOC_TYPE_META = {
  certificate: {
    label: 'Сертифікат / Свідоцтво ПК',
    title: 'СЕРТИФІКАТ ПРО ПІДВИЩЕННЯ КВАЛІФІКАЦІЇ',
  },
  internship: {
    label: 'Стажування',
    title: 'ДОКУМЕНТ ПРО НАУКОВО-ПЕДАГОГІЧНЕ СТАЖУВАННЯ',
  },
  acknowledgement: {
    label: 'Подяка',
    title: 'ОФІЦІЙНА ПОДЯКА ФАКУЛЬТЕТУ',
  },
  other: {
    label: 'Документ про освіту',
    title: 'ДОКУМЕНТ ПРО ОСВІТУ',
  },
} as const;

export const CertificateDetailModal: FC<CertificateDetailModalProps> = memo(
  ({ record, onClose }) => {
    const [copied, setCopied] = useState(false);

    useEffect(() => {
      if (!record) return;
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') onClose();
      };
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.body.setAttribute('data-cert-modal-open', 'true');
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = prevOverflow;
        document.body.removeAttribute('data-cert-modal-open');
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [record, onClose]);

    if (!record) return null;

    const meta = DOC_TYPE_META[record.documentType] ?? DOC_TYPE_META.certificate;
    const verificationUrl = `${window.location.origin}/?cert=${encodeURIComponent(record.id)}`;
    const cleanedNotes = record.notes
      ? record.notes.replace(/^(?:примітк[аи]\s*:\s*)+/i, '').trim()
      : '';

    const handleCopyLink = async () => {
      try {
        await navigator.clipboard.writeText(verificationUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        setCopied(false);
      }
    };

    const handlePrint = () => {
      window.print();
    };

    return (
      <div
        id="cert-modal-backdrop"
        className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cert-detail-title"
        onClick={onClose}
      >
        <div
          id="cert-verification-print-card"
          className="relative w-full max-w-4xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Строга темно-синя шапка модального вікна (#002b5c) */}
          <div className="relative bg-[#002b5c] px-5 sm:px-8 py-6 text-white">
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрити вікно"
              className="print-hidden absolute top-4 right-4 w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              ✕
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:pr-10">
              <div className="flex items-center gap-3.5">
                <img
                  src="/logoofuniversity.jpg"
                  alt="ХНУ імені В. Н. Каразіна"
                  className="h-14 w-auto object-contain rounded-xs shrink-0"
                />
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold tracking-wider uppercase text-white">
                    Каразінський університет
                  </span>
                  <span className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                    Офіційна верифікація документа в реєстрі Каразінського університету
                  </span>
                </div>
              </div>

              {/* Монохромна напівпрозора плашка типу документа */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-white/10 text-white/90 border border-white/20 text-xs font-medium">
                  {meta.label}
                </span>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-white/15 text-center">
              <p className="text-slate-300 text-xs tracking-wider uppercase font-medium">
                {meta.title}
              </p>
              <h2
                id="cert-detail-title"
                className="text-2xl sm:text-3xl font-bold text-white mt-2 tracking-wide break-words"
              >
                {record.fullName}
              </h2>
              <p className="text-sm sm:text-base text-slate-200 font-normal mt-2 max-w-2xl mx-auto leading-snug break-words">
                {record.programTitle}
              </p>
            </div>
          </div>

          {/* Детальна інформація на чистому білому полотні */}
          <div className="p-5 sm:p-8 bg-white space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Реєстраційний номер
                </span>
                <span className="block text-sm sm:text-base font-bold text-[#002b5c] break-words">
                  {record.registrationNumber || '—'}
                </span>
                {record.rawRegistrationNumber &&
                  record.rawRegistrationNumber !== record.registrationNumber && (
                  <span className="block text-xs text-slate-500 mt-0.5 break-words">
                    Оригінал у реєстрі: {record.rawRegistrationNumber}
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  {record.documentType === 'acknowledgement' ? 'Тип відзнаки' : 'Обсяг навчання'}
                </span>
                <span
                  className={`block text-sm sm:text-base break-words ${
                    record.volumeDisplay
                      ? 'font-bold text-[#002b5c]'
                      : 'font-medium text-slate-600'
                  }`}
                >
                  {record.volumeDisplay || 'Не передбачено (оцінювання компетентностей)'}
                </span>
              </div>

              <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Дата видачі / Період реалізації
                </span>
                <span className="block text-sm font-semibold text-slate-900 break-words">
                  {record.period || record.issueDate || 'Не вказано'}
                </span>
                {record.issueDate && record.issueDate !== record.period && (
                  <span className="block text-xs text-slate-500 mt-0.5">
                    Дата видачі: {record.issueDate}
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Структурний підрозділ
                </span>
                <span className="block text-sm font-semibold text-slate-900 break-words">
                  {record.department || 'ХНУ імені В. Н. Каразіна'}
                </span>
              </div>

              {record.targetAudience && (
                <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Цільова аудиторія
                  </span>
                  <span className="block text-sm text-slate-700 break-words">
                    {record.targetAudience}
                  </span>
                </div>
              )}

              {record.deliveryForm && (
                <div className="rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Форма реалізації
                  </span>
                  <span className="block text-sm text-slate-700 capitalize break-words">
                    {record.deliveryForm}
                  </span>
                </div>
              )}

              <div className="md:col-span-2 rounded-lg bg-slate-50/70 p-3.5 border border-slate-200">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Посадові особи / Організація-видавець
                </span>
                <span className="block text-sm font-medium text-slate-900 break-words">
                  {record.signedBy || 'ХНУ імені В. Н. Каразіна'}
                </span>
              </div>

              {cleanedNotes && (
                <details className="md:col-span-2 group rounded-lg bg-slate-50 border border-slate-200 text-slate-700 overflow-hidden">
                  <summary className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-600 hover:text-[#002b5c] cursor-pointer select-none flex items-center justify-between list-none">
                    <span>Показати повну примітку з реєстру</span>
                    <svg
                      className="w-4 h-4 text-slate-400 transition-transform duration-200 group-open:rotate-180 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </summary>
                  <div className="px-4 pb-4 pt-2 border-t border-slate-200/80 text-sm text-slate-700 leading-relaxed break-words">
                    {cleanedNotes}
                  </div>
                </details>
              )}
            </div>

            {/* Нижня панель на чистій білій підкладці */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 bg-white">
              <div className="text-xs text-slate-500">
                Ідентифікатор верифікації:{' '}
                <code className="px-2 py-0.5 rounded bg-slate-100 text-[#002b5c] font-semibold border border-slate-200">
                  {record.id}
                </code>
              </div>

              <div className="print-hidden flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#002b5c]/90 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                >
                  {copied ? 'Посилання скопійовано ✓' : 'Скопіювати посилання верифікації'}
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002b5c] border border-slate-300 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.8}
                      d="M6 9V3h12v6M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v7H6v-7z"
                    />
                  </svg>
                  <span>Друк / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                >
                  Закрити
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

CertificateDetailModal.displayName = 'CertificateDetailModal';
