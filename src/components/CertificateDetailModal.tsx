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
    badgeClass: 'bg-[#D4AF37]/20 text-[#fef08a] border-[#D4AF37]/60',
    title: 'СЕРТИФІКАТ ПРО ПІДВИЩЕННЯ КВАЛІФІКАЦІЇ',
  },
  internship: {
    label: 'Міжнародне стажування',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60',
    title: 'ДОКУМЕНТ ПРО НАУКОВО-ПЕДАГОГІЧНЕ СТАЖУВАННЯ',
  },
  acknowledgement: {
    label: 'Подяка',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
    title: 'ОФІЦІЙНА ПОДЯКА ФАКУЛЬТЕТУ',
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
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [record, onClose]);

    if (!record) return null;

    const meta = DOC_TYPE_META[record.documentType];
    const verificationUrl = `${window.location.origin}${window.location.pathname}?cert=${encodeURIComponent(record.id)}`;

    const handleCopyLink = async () => {
      try {
        await navigator.clipboard.writeText(verificationUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2200);
      } catch {
        setCopied(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-[#001026]/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cert-detail-title"
        onClick={onClose}
      >
        <div
          className="relative w-full max-w-4xl rounded-2xl bg-white shadow-[0_25px_70px_rgba(0,43,92,0.45)] border border-[#D4AF37]/70 overflow-hidden my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Фірмова темно-синя шапка цифрового сертифіката (#002b5c + #D4AF37) */}
          <div className="relative bg-gradient-to-br from-[#001a38] via-[#002b5c] to-[#001733] px-5 sm:px-8 py-6 text-white border-b-2 border-[#D4AF37]">
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрити вікно"
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              ✕
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pr-10">
              <div className="flex items-center gap-3.5">
                <img
                  src="/logoofuniversity.jpg"
                  alt="ХНУ імені В. Н. Каразіна"
                  className="h-14 w-auto object-contain rounded-xs shrink-0 shadow-md"
                />
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold tracking-wider uppercase text-[#EBCA88]">
                    Каразінський університет
                  </span>
                  <span className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                    Офіційна верифікація запису у кваліфікаційному реєстрі
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#001630] border border-[#D4AF37] text-[#D4AF37] text-xs font-semibold">
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.06 13.54L7.4 12l1.41-1.41 2.12 2.12 4.24-4.24 1.41 1.41-5.64 5.66z" />
                  </svg>
                  Кваліфікаційний реєстр
                </span>
                <span className={`inline-flex items-center px-2.5 py-1 rounded-full border text-xs font-medium ${meta.badgeClass}`}>
                  {meta.label}
                </span>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-[#D4AF37]/30 text-center">
              <p className="text-[11px] sm:text-xs font-semibold tracking-[0.2em] uppercase text-[#D4AF37]">
                {meta.title}
              </p>
              <h2
                id="cert-detail-title"
                className="text-2xl sm:text-3xl font-bold text-white mt-2 tracking-wide break-words"
              >
                {record.fullName}
              </h2>
              <p className="text-sm sm:text-base text-[#EBCA88] font-medium mt-2 max-w-2xl mx-auto leading-snug break-words">
                {record.programTitle}
              </p>
            </div>
          </div>

          {/* Детальна інформація з реальними полями слухача */}
          <div className="p-5 sm:p-8 bg-slate-50/70 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Реєстраційний номер
                </span>
                <span className="block text-sm sm:text-base font-bold text-[#002b5c] break-words">
                  {record.registrationNumber}
                </span>
                {record.rawRegistrationNumber !== record.registrationNumber && (
                  <span className="block text-xs text-slate-500 mt-0.5 break-words">
                    Оригінал у реєстрі: {record.rawRegistrationNumber}
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  {record.documentType === 'acknowledgement' ? 'Тип відзнаки' : 'Обсяг навчання'}
                </span>
                <span className="block text-sm sm:text-base font-bold text-[#002b5c] break-words">
                  {record.volumeDisplay}
                </span>
                {record.hours !== null && record.ects !== null && (
                  <span className="block text-xs text-slate-500 mt-0.5">
                    {record.hours} акад. год. • {record.ects} кред. ЄКТС
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Дата видачі / Період реалізації
                </span>
                <span className="block text-sm font-semibold text-slate-800 break-words">
                  {record.period}
                </span>
                {record.issueDate && record.issueDate !== record.period && (
                  <span className="block text-xs text-slate-500 mt-0.5">
                    Дата видачі: {record.issueDate}
                  </span>
                )}
              </div>

              <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Структурний підрозділ
                </span>
                <span className="block text-sm font-semibold text-slate-800 break-words">
                  {record.department}
                </span>
              </div>

              {record.targetAudience && (
                <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Цільова аудиторія
                  </span>
                  <span className="block text-sm text-slate-700 break-words">
                    {record.targetAudience}
                  </span>
                </div>
              )}

              {record.deliveryForm && (
                <div className="rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Форма реалізації
                  </span>
                  <span className="block text-sm text-slate-700 capitalize break-words">
                    {record.deliveryForm}
                  </span>
                </div>
              )}

              <div className="md:col-span-2 rounded-lg bg-white p-3.5 border border-slate-200/80 shadow-2xs">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Посадові особи / Організація-видавець
                </span>
                <span className="block text-sm font-medium text-slate-800 break-words">
                  {record.signedBy}
                </span>
              </div>

              {record.notes && (
                <div className="md:col-span-2 rounded-lg bg-[#D4AF37]/[0.07] p-4 border border-[#D4AF37]/40">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-[#002b5c] mb-1">
                    Повна примітка / Деталі документа
                  </span>
                  <p className="text-sm text-slate-700 leading-relaxed break-words">
                    {record.notes}
                  </p>
                </div>
              )}
            </div>

            {/* Нижня панель верифікації: унікальний ID та посилання для перевірки */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <div className="text-xs text-slate-500">
                Ідентифікатор верифікації:{' '}
                <code className="px-2 py-0.5 rounded bg-slate-200/70 text-[#002b5c] font-semibold">
                  {record.id}
                </code>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#002b5c] hover:bg-[#003b7a] text-[#D4AF37] border border-[#D4AF37]/80 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  {copied ? '✓ Посилання скопійовано' : 'Скопіювати посилання верифікації'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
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
