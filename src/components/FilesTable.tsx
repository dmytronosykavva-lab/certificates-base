import { memo, useCallback, useMemo, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type { SearchResult } from '../lib/DataEngine';
import type { CertificateRecord, DocumentType } from '../types';

const highlightText = (text: string, query: string): ReactNode => {
  const trimmedQuery = query.trim();
  if (!trimmedQuery || !text) return text;

  const escapedQuery = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escapedQuery})`, 'gi'));

  return parts.map((part, index) =>
    part.toLowerCase() === trimmedQuery.toLowerCase() ? (
      <mark key={index} className="bg-[#002b5c]/10 text-[#002b5c] font-semibold rounded px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
};

interface ExtraField {
  key: string;
  label: string;
  value: string;
}

interface ParsedCertificate {
  id: string;
  documentType: DocumentType;
  qualificationRecord?: CertificateRecord;
  matchedName: string;
  fullName: string;
  department: string;
  period: string;
  program: string;
  volume: string;
  topic: string;
  documentNumber: string;
  signatory: string;
  notes: string;
  extraFields: ExtraField[];
  hasDetails: boolean;
}

const cleanValue = (val: unknown): string => {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!str || str === '-' || str === '—') return '';
  return str;
};

const stripNotesPrefix = (val: string): string => {
  const cleaned = cleanValue(val);
  if (!cleaned) return '';
  return cleaned.replace(/^(?:примітк[аи]\s*:\s*)+/i, '').trim();
};

const parseCertificateRow = (item: SearchResult, index: number): ParsedCertificate | null => {
  // 1. Запис із типізованого реєстру РБЕКС (154 записи)
  if (item.qualificationRecord) {
    const rec = item.qualificationRecord;
    const extraFields: ExtraField[] = [];
    if (rec.targetAudience) {
      extraFields.push({
        key: 'targetAudience',
        label: 'Цільова аудиторія',
        value: rec.targetAudience,
      });
    }
    if (rec.deliveryForm) {
      extraFields.push({
        key: 'deliveryForm',
        label: 'Форма реалізації',
        value: rec.deliveryForm,
      });
    }

    return {
      id: rec.id,
      documentType: rec.documentType,
      qualificationRecord: rec,
      matchedName: rec.fullName,
      fullName: rec.fullName,
      department: rec.department,
      period: rec.period,
      program: rec.programTitle,
      volume: rec.volumeDisplay,
      topic: '',
      documentNumber: rec.registrationNumber,
      signatory: rec.signedBy,
      notes: stripNotesPrefix(rec.notes ?? ''),
      extraFields,
      hasDetails: true,
    };
  }

  // 2. Загальні Excel-таблиці з public/programs/
  const { file, matchedName, matchedRowData } = item;
  const cleanedMatchedName = cleanValue(matchedName);

  if (
    cleanedMatchedName.toLowerCase().includes('таблиця обліку') ||
    cleanedMatchedName.toLowerCase().includes('збіг у назві файлу')
  ) {
    return null;
  }

  let fullName = '';
  let department = '';
  let period = '';
  let program = '';
  let volume = '';
  let topic = '';
  let documentNumber = '';
  let signatory = '';
  const extraFields: ExtraField[] = [];

  if (matchedRowData && typeof matchedRowData === 'object') {
    const allValuesStr = Object.values(matchedRowData)
      .map(cleanValue)
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (
      (allValuesStr.includes('таблиця обліку') &&
        (allValuesStr.includes('сертифікат') ||
          allValuesStr.includes('вчителям') ||
          allValuesStr.includes('документ') ||
          allValuesStr.includes('свідоцтв'))) ||
      (allValuesStr.includes('структурного підрозділу') && allValuesStr.includes('терміни'))
    ) {
      return null;
    }

    for (const [rawKey, rawVal] of Object.entries(matchedRowData)) {
      const val = cleanValue(rawVal);
      if (!val) continue;

      const lowerKey = rawKey.toLowerCase().trim();

      if (
        lowerKey === '№' ||
        lowerKey.includes('№ з/п') ||
        lowerKey.startsWith('__empty') ||
        lowerKey.includes('таблиця обліку')
      ) {
        continue;
      }

      if (
        lowerKey.includes('яка підписала') ||
        lowerKey.includes('що підписала') ||
        lowerKey.includes('посадова особа') ||
        lowerKey.includes('посада') ||
        lowerKey.includes('підпис') ||
        lowerKey.includes('проректор')
      ) {
        if (!signatory) signatory = val;
      } else if (
        lowerKey.includes('прізвище') ||
        lowerKey.includes('піб') ||
        lowerKey.includes('слухач') ||
        lowerKey.includes('здобувач')
      ) {
        if (!fullName) fullName = val;
      } else if (
        lowerKey.includes('найменування структурного') ||
        lowerKey.includes('структурного підрозділу') ||
        lowerKey.includes('структурний підрозділ') ||
        lowerKey.includes('підрозділ')
      ) {
        if (!department) department = val;
      } else if (
        lowerKey.includes('терміни') ||
        lowerKey.includes('строки навчання') ||
        lowerKey.includes('період')
      ) {
        if (!period) period = val;
      } else if (
        lowerKey.includes('назва програми') ||
        lowerKey.includes('назва освітньої програми') ||
        lowerKey.includes('назва кафедри') ||
        lowerKey.includes('програма')
      ) {
        if (!program) program = val;
      } else if (
        lowerKey.includes('програмних результатів') ||
        lowerKey.includes('кредит') ||
        lowerKey.includes('обсяг') ||
        lowerKey.includes('годин')
      ) {
        if (!volume) volume = val;
      } else if (
        lowerKey.includes('назва теми') ||
        lowerKey.includes('підсумкові роботи') ||
        lowerKey.includes('випускної роботи') ||
        lowerKey.includes('тема')
      ) {
        if (!topic) topic = val;
      } else if (
        lowerKey.includes('реєстраційний номер') ||
        lowerKey.includes('серія') ||
        lowerKey.includes('номер документа') ||
        lowerKey.includes('номер сертифіката')
      ) {
        if (!documentNumber) documentNumber = val;
      } else {
        extraFields.push({ key: rawKey, label: rawKey.trim(), value: val });
      }
    }
  }

  const hasDetails = Boolean(
    department ||
      period ||
      program ||
      volume ||
      topic ||
      documentNumber ||
      signatory ||
      extraFields.length > 0
  );

  if (!fullName && !cleanedMatchedName && !documentNumber && !hasDetails) {
    return null;
  }

  return {
    id: `${file.id}-${index}`,
    documentType: 'certificate',
    matchedName: cleanedMatchedName || fullName,
    fullName,
    department,
    period,
    program,
    volume,
    topic,
    documentNumber,
    signatory,
    notes: '',
    extraFields,
    hasDetails,
  };
};

const fieldBoxClass =
  'flex flex-col sm:flex-row items-start gap-1 sm:gap-2 p-2.5 rounded-md bg-slate-50/70 border border-slate-100 w-full h-auto break-words whitespace-normal';
const labelClass =
  'text-sm font-semibold text-[#002b5c] break-words whitespace-normal w-full sm:w-auto';
const valueClass =
  'text-sm text-slate-700 break-words whitespace-normal w-full sm:flex-1';

interface CertificateCardProps {
  item: ParsedCertificate;
  searchTerm: string;
  onSelectQualification?: (record: CertificateRecord) => void;
}

const CertificateCard: FC<CertificateCardProps> = memo(
  ({ item, searchTerm, onSelectQualification }) => {
    const isInteractive = Boolean(item.qualificationRecord);
    const headerTitle = item.fullName || item.matchedName;

    if (!item.hasDetails) {
      if (!headerTitle) return null;

      return (
        <div className="w-full h-auto rounded-lg border border-slate-200 bg-white px-4 py-3 hover:border-[#002b5c]/40 hover:shadow-sm transition-all duration-200 flex items-center">
          <span className="text-sm sm:text-base font-semibold text-slate-900 break-words whitespace-normal">
            {highlightText(headerTitle, searchTerm)}
          </span>
        </div>
      );
    }

    const handleCardClick = () => {
      if (item.qualificationRecord && onSelectQualification) {
        onSelectQualification(item.qualificationRecord);
      }
    };

    const cardContainerClass = isInteractive
      ? 'w-full h-auto rounded-lg border border-slate-200 border-l-[3px] border-l-[#002b5c] bg-white hover:border-[#002b5c]/40 hover:border-l-[#002b5c] hover:shadow-sm p-4 sm:p-5 transition-all duration-200 flex flex-col gap-3.5 cursor-pointer'
      : 'w-full h-auto rounded-lg border border-slate-200 bg-white hover:border-[#002b5c]/40 hover:shadow-sm p-4 sm:p-5 transition-all duration-200 flex flex-col gap-3.5';

    return (
      <div
        className={cardContainerClass}
        onClick={isInteractive ? handleCardClick : undefined}
        role={isInteractive ? 'button' : undefined}
        tabIndex={isInteractive ? 0 : undefined}
        onKeyDown={
          isInteractive
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardClick();
                }
              }
            : undefined
        }
      >
        {/* Верхній заголовок картки: чиста типографіка ПІБ (плюс акуратний сірий тег «Подяка» для запису №95) */}
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {headerTitle && (
              <span className="text-base sm:text-lg font-semibold text-slate-900 break-words whitespace-normal">
                {highlightText(headerTitle, searchTerm)}
              </span>
            )}

            {item.documentType === 'acknowledgement' && (
              <span className="inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                Подяка
              </span>
            )}
          </div>

          {isInteractive && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#002b5c] hover:underline shrink-0">
              <span>Детальніше / Верифікація</span>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 w-full h-auto items-start">
          {item.department && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Підрозділ:</span>
              <span className={valueClass}>{highlightText(item.department, searchTerm)}</span>
            </div>
          )}

          {item.period && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Період навчання:</span>
              <span className={valueClass}>{highlightText(item.period, searchTerm)}</span>
            </div>
          )}

          {item.program && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Освітня програма:</span>
              <span className={valueClass}>{highlightText(item.program, searchTerm)}</span>
            </div>
          )}

          {item.volume && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>
                {item.documentType === 'acknowledgement'
                  ? 'Статус відзнаки:'
                  : 'Обсяг (години/кредити):'}
              </span>
              <span className={valueClass}>{highlightText(item.volume, searchTerm)}</span>
            </div>
          )}

          {item.topic && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Тема роботи:</span>
              <span className={valueClass}>{highlightText(item.topic, searchTerm)}</span>
            </div>
          )}

          {item.documentNumber && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Номер документа:</span>
              <span className={valueClass}>{highlightText(item.documentNumber, searchTerm)}</span>
            </div>
          )}

          {item.signatory && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Підписант:</span>
              <span className={valueClass}>{highlightText(item.signatory, searchTerm)}</span>
            </div>
          )}

          {item.extraFields.map((field) => (
            <div key={field.key} className={fieldBoxClass}>
              <span className={labelClass}>{field.label}:</span>
              <span className={valueClass}>{highlightText(field.value, searchTerm)}</span>
            </div>
          ))}

          {item.notes && (
            <div className={`${fieldBoxClass} md:col-span-2`}>
              <span className={labelClass}>Примітки:</span>
              <span className={valueClass}>
                {highlightText(stripNotesPrefix(item.notes), searchTerm)}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
);

CertificateCard.displayName = 'CertificateCard';

/** Кількість карток, що рендеряться за один раз. */
const PAGE_SIZE = 30;

const parsedCache = new WeakMap<SearchResult, ParsedCertificate | null>();

const getParsed = (item: SearchResult, index: number): ParsedCertificate | null => {
  if (parsedCache.has(item)) return parsedCache.get(item) ?? null;
  const parsed = parseCertificateRow(item, index);
  parsedCache.set(item, parsed);
  return parsed;
};

interface FilesTableProps {
  results: SearchResult[];
  searchTerm: string;
  totalCount?: number;
  hasMoreExternal?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onSelectQualification?: (record: CertificateRecord) => void;
}

export const FilesTable: FC<FilesTableProps> = memo(
  ({
    results,
    searchTerm,
    totalCount,
    hasMoreExternal,
    loadingMore = false,
    onLoadMore,
    hasActiveFilters = false,
    onResetFilters,
    onSelectQualification,
  }) => {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const isExternalPagination = typeof onLoadMore === 'function';
    const effectiveTotal = totalCount ?? results.length;

    const { items, hasMore } = useMemo(() => {
      const limit = isExternalPagination ? results.length : visibleCount;
      const collected: ParsedCertificate[] = [];
      let cursor = 0;
      while (cursor < results.length && collected.length < limit) {
        const parsed = getParsed(results[cursor], cursor);
        if (parsed) collected.push(parsed);
        cursor++;
      }
      return {
        items: collected,
        hasMore: isExternalPagination ? Boolean(hasMoreExternal) : cursor < results.length,
      };
    }, [results, visibleCount, isExternalPagination, hasMoreExternal]);

    const handleShowMore = useCallback(() => {
      if (isExternalPagination && onLoadMore) {
        onLoadMore();
        return;
      }
      setVisibleCount((count) => count + PAGE_SIZE);
    }, [isExternalPagination, onLoadMore]);

    if (items.length === 0) {
      return (
        <div className="text-center py-12 px-4 bg-white border border-slate-200 rounded-xl shadow-2xs space-y-3">
          <p className="text-slate-500 text-base sm:text-lg">За вашим запитом нічого не знайдено.</p>
          {hasActiveFilters && onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#002b5c] hover:underline cursor-pointer"
            >
              <span>✕ Скинути фільтри</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="w-full h-auto overflow-hidden bg-white rounded-xl border border-slate-200 shadow-2xs">
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-slate-50 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs uppercase text-[#002b5c] font-bold tracking-wider">
              Знайдено записів ({effectiveTotal})
            </span>
            {hasActiveFilters && onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#002b5c] hover:underline transition-colors cursor-pointer"
              >
                <span>✕ Скинути фільтри</span>
              </button>
            )}
          </div>

          {effectiveTotal > items.length && (
            <span className="text-xs font-medium text-slate-500">
              Показано {items.length} з {effectiveTotal}
            </span>
          )}
        </div>

        <div className="p-4 sm:p-6 flex flex-col gap-4 h-auto bg-white">
          {items.map((item) => (
            <CertificateCard
              key={item.id}
              item={item}
              searchTerm={searchTerm}
              onSelectQualification={onSelectQualification}
            />
          ))}

          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={handleShowMore}
              className="self-center mt-2 px-6 py-2.5 rounded-lg border border-slate-300 bg-white text-[#002b5c] text-sm font-semibold hover:bg-[#002b5c] hover:text-white hover:border-[#002b5c] disabled:opacity-50 focus:outline-none focus:ring-4 focus:ring-[#002b5c]/15 transition-colors duration-200 cursor-pointer"
            >
              {loadingMore ? 'Завантаження...' : 'Показати ще'}
            </button>
          )}
        </div>
      </div>
    );
  }
);

FilesTable.displayName = 'FilesTable';
