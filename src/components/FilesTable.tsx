import { memo, useCallback, useMemo, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type { SearchResult } from '../lib/DataEngine';
import type { CertificateRecord, DocumentType, RegistryCategory } from '../types';

const highlightText = (text: string, query: string, isQualification = false): ReactNode => {
  const trimmedQuery = query.trim();
  if (!trimmedQuery || !text) return text;

  const escapedQuery = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escapedQuery})`, 'gi'));
  const markClass = isQualification
    ? 'bg-[#D4AF37]/25 text-[#002b5c] font-semibold rounded px-1'
    : 'bg-yellow-200 text-slate-900 rounded px-1';

  return parts.map((part, index) =>
    part.toLowerCase() === trimmedQuery.toLowerCase() ? (
      <mark key={index} className={markClass}>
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
  registryCategory: RegistryCategory;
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

const parseCertificateRow = (item: SearchResult, index: number): ParsedCertificate | null => {
  // 1. Якщо це запис із нормалізованої кваліфікаційної бази (163 записи)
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
      registryCategory: 'qualification',
      documentType: rec.documentType,
      qualificationRecord: rec,
      matchedName: rec.fullName,
      fullName: rec.fullName,
      department: rec.department,
      period: rec.period,
      program: rec.programTitle,
      volume: rec.volumeDisplay,
      topic: '',
      documentNumber:
        rec.rawRegistrationNumber !== rec.registrationNumber
          ? `${rec.registrationNumber} (${rec.rawRegistrationNumber})`
          : rec.registrationNumber,
      signatory: rec.signedBy,
      notes: rec.notes ?? '',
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
    registryCategory: 'general',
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
  'flex flex-col sm:flex-row items-start gap-1 sm:gap-2 p-2.5 rounded-md bg-white/90 hover:bg-white border border-slate-100 w-full h-auto break-words whitespace-normal transition-all duration-300';
const labelClass =
  'text-sm font-semibold text-primary break-words whitespace-normal w-full sm:w-auto';
const valueClass =
  'text-sm text-slate-700 break-words whitespace-normal w-full sm:flex-1';

interface CertificateCardProps {
  item: ParsedCertificate;
  searchTerm: string;
  onSelectQualification?: (record: CertificateRecord) => void;
}

const CertificateCard: FC<CertificateCardProps> = memo(
  ({ item, searchTerm, onSelectQualification }) => {
    const isQualification = item.registryCategory === 'qualification';

    // Fallback UI: суперкомпактна картка, якщо крім ПІБ немає жодних інших даних
    if (!item.hasDetails) {
      const displayTitle = item.fullName || item.matchedName;
      if (!displayTitle) return null;

      return (
        <div className="w-full h-auto rounded-lg border border-slate-200 bg-slate-50/90 px-4 py-3 shadow-2xs hover:shadow-md hover:border-primary/30 transition-all duration-300 flex items-center">
          <span className="inline-block max-w-full bg-accent/25 text-primary font-medium border border-accent/40 px-3 py-1 rounded-md text-xs sm:text-sm break-words whitespace-normal">
            {highlightText(displayTitle, searchTerm)}
          </span>
        </div>
      );
    }

    const handleCardClick = () => {
      if (item.qualificationRecord && onSelectQualification) {
        onSelectQualification(item.qualificationRecord);
      }
    };

    const cardContainerClass = isQualification
      ? 'w-full h-auto rounded-lg border border-[#D4AF37]/45 border-l-4 border-l-[#D4AF37] bg-[#D4AF37]/[0.06] hover:bg-[#D4AF37]/[0.12] p-4 sm:p-5 shadow-xs hover:shadow-md transition-all duration-300 flex flex-col gap-3 cursor-pointer'
      : 'w-full h-auto rounded-lg border border-slate-200 bg-slate-50/90 p-4 sm:p-5 shadow-2xs hover:shadow-md hover:border-primary/30 transition-all duration-300 flex flex-col gap-3';

    return (
      <div
        className={cardContainerClass}
        onClick={isQualification ? handleCardClick : undefined}
        role={isQualification ? 'button' : undefined}
        tabIndex={isQualification ? 0 : undefined}
        onKeyDown={
          isQualification
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardClick();
                }
              }
            : undefined
        }
      >
        {/* Верхній рядок картки: ПІБ + контрастні корпоративні бейджі для кваліфікаційної бази */}
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {isQualification ? (
              <>
                <span className="text-base sm:text-lg font-semibold text-[#002b5c] break-words whitespace-normal">
                  {highlightText(item.fullName, searchTerm, true)}
                </span>

                {/* Контрастний корпоративний pill-badge «Кваліфікаційний реєстр» */}
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#002b5c] border border-[#D4AF37] text-[#D4AF37] text-[11px] sm:text-xs font-semibold tracking-wide shrink-0 shadow-2xs">
                  <svg
                    className="w-3.5 h-3.5 shrink-0"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.06 13.54L7.4 12l1.41-1.41 2.12 2.12 4.24-4.24 1.41 1.41-5.64 5.66z" />
                  </svg>
                  <span>Кваліфікаційний реєстр</span>
                </span>

                {/* Вторинний тег для міжнародних стажувань та подяк */}
                {item.documentType === 'internship' && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-900/10 border border-emerald-700/35 text-emerald-900 text-[11px] sm:text-xs font-semibold shrink-0">
                    Міжнародне стажування
                  </span>
                )}
                {item.documentType === 'acknowledgement' && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-700/40 text-amber-950 text-[11px] sm:text-xs font-semibold shrink-0">
                    Подяка
                  </span>
                )}
              </>
            ) : (
              item.matchedName && (
                <span className="inline-block max-w-full bg-accent/25 text-primary font-medium border border-accent/40 px-3 py-1 rounded-md text-xs break-words whitespace-normal transition-all duration-300">
                  {highlightText(item.matchedName, searchTerm)}
                </span>
              )
            )}
          </div>

          {isQualification && item.qualificationRecord && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#002b5c] hover:underline shrink-0">
              <span>Детальніше / Верифікація</span>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 w-full h-auto items-start">
          {item.fullName && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>ПІБ:</span>
              <span
                className={
                  isQualification
                    ? 'text-sm font-semibold text-[#002b5c] break-words whitespace-normal w-full sm:flex-1'
                    : valueClass
                }
              >
                {highlightText(item.fullName, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.department && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Підрозділ:</span>
              <span className={valueClass}>
                {highlightText(item.department, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.period && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Період навчання:</span>
              <span className={valueClass}>
                {highlightText(item.period, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.program && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Освітня програма / Кафедра:</span>
              <span className={valueClass}>
                {highlightText(item.program, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.volume && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>
                {item.documentType === 'acknowledgement'
                  ? 'Статус відзнаки:'
                  : 'Обсяг (години/кредити):'}
              </span>
              <span className={valueClass}>
                {highlightText(item.volume, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.topic && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Тема роботи:</span>
              <span className={valueClass}>
                {highlightText(item.topic, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.documentNumber && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Номер документа:</span>
              <span className={valueClass}>
                {highlightText(item.documentNumber, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.signatory && (
            <div className={fieldBoxClass}>
              <span className={labelClass}>Підписант:</span>
              <span className={valueClass}>
                {highlightText(item.signatory, searchTerm, isQualification)}
              </span>
            </div>
          )}

          {item.extraFields.map((field) => (
            <div key={field.key} className={fieldBoxClass}>
              <span className={labelClass}>{field.label}:</span>
              <span className={valueClass}>
                {highlightText(field.value, searchTerm, isQualification)}
              </span>
            </div>
          ))}

          {item.notes && (
            <div className={`${fieldBoxClass} md:col-span-2`}>
              <span className={labelClass}>Примітки:</span>
              <span className={valueClass}>
                {highlightText(item.notes, searchTerm, isQualification)}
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
  onSelectQualification?: (record: CertificateRecord) => void;
}

export const FilesTable: FC<FilesTableProps> = memo(
  ({ results, searchTerm, onSelectQualification }) => {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const { items, hasMore } = useMemo(() => {
      const collected: ParsedCertificate[] = [];
      let cursor = 0;
      while (cursor < results.length && collected.length < visibleCount) {
        const parsed = getParsed(results[cursor], cursor);
        if (parsed) collected.push(parsed);
        cursor++;
      }
      return { items: collected, hasMore: cursor < results.length };
    }, [results, visibleCount]);

    const handleShowMore = useCallback(() => {
      setVisibleCount((count) => count + PAGE_SIZE);
    }, []);

    if (items.length === 0) {
      return (
        <div className="text-center py-12 px-4 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg shadow-md transition-all duration-300">
          <p className="text-slate-500 text-base sm:text-lg">За вашим запитом нічого не знайдено.</p>
        </div>
      );
    }

    return (
      <div className="w-full h-auto overflow-hidden bg-white/95 backdrop-blur-xs rounded-lg border border-primary/15 shadow-md transition-all duration-300">
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs uppercase bg-primary/5 border-b border-primary/15 text-primary font-bold tracking-wider">
          <span>Знайдено записів ({results.length})</span>
          {results.length > items.length && (
            <span className="normal-case font-medium tracking-normal text-slate-500">
              Показано {items.length} з {results.length}
            </span>
          )}
        </div>

        <div className="p-4 sm:p-6 flex flex-col gap-4 h-auto">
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
              onClick={handleShowMore}
              className="self-center mt-2 px-6 py-2.5 rounded-lg border border-primary/30 bg-white text-primary text-sm font-semibold shadow-xs hover:bg-primary hover:text-white hover:shadow-md focus:outline-none focus:ring-4 focus:ring-primary/15 transition-all duration-300 cursor-pointer"
            >
              Показати ще
            </button>
          )}
        </div>
      </div>
    );
  }
);

FilesTable.displayName = 'FilesTable';
