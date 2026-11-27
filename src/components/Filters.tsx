import { memo, useMemo } from 'react';
import type { FC } from 'react';
import { QUALIFICATION_REGISTRY } from '../data/qualificationRegistry';
import type { FileEntry, RegistryFilterMode } from '../types';

interface FiltersProps {
  data: FileEntry[];
  selectedYear: string;
  onYearChange: (value: string) => void;
  selectedDate: string;
  onDateChange: (value: string) => void;
  selectedDepartment: string;
  onDepartmentChange: (value: string) => void;
  registryFilter: RegistryFilterMode;
  onRegistryFilterChange: (mode: RegistryFilterMode) => void;
}

const QUALIFICATION_DEPARTMENTS = [
  'ННІ філософії, культурології, політології',
  'Факультет РБЕКС',
] as const;

export const Filters: FC<FiltersProps> = memo(({
  data,
  selectedYear,
  onYearChange,
  selectedDate,
  onDateChange,
  selectedDepartment,
  onDepartmentChange,
  registryFilter,
  onRegistryFilterChange,
}) => {
  const years = useMemo(() => {
    const fromFiles = data.map((item) => item.year).filter((y) => y !== 'Не вказано');
    const fromQualification = QUALIFICATION_REGISTRY.map((item) => item.year);
    return Array.from(new Set([...fromFiles, ...fromQualification])).sort((a, b) =>
      b.localeCompare(a)
    );
  }, [data]);

  const dates = useMemo(() => {
    const fromFiles = data.map((item) => item.date).filter((d) => d !== 'Не вказано');
    const fromQualification = QUALIFICATION_REGISTRY.map((item) => item.period).filter(Boolean);
    return Array.from(new Set([...fromFiles, ...fromQualification])).sort();
  }, [data]);

  const selectClassName =
    'block w-full p-3.5 pr-10 text-sm text-slate-900 border border-slate-200 rounded-lg bg-white/95 shadow-md hover:shadow-lg hover:border-primary/60 focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15 transition-all duration-300 appearance-none cursor-pointer';

  return (
    <div className="space-y-5">
      {/* Швидкий корпоративний перемикач бази: Усі документи / Кваліфікаційний реєстр */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80">
        <span className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-[#002b5c]">
          Режим відображення бази:
        </span>
        <div
          className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 w-full sm:w-auto"
          role="group"
          aria-label="Перемикач реєстру"
        >
          <button
            type="button"
            onClick={() => onRegistryFilterChange('all')}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer ${
              registryFilter === 'all'
                ? 'bg-[#002b5c] text-white shadow-sm'
                : 'text-slate-600 hover:text-[#002b5c]'
            }`}
          >
            Усі документи
          </button>
          <button
            type="button"
            onClick={() => onRegistryFilterChange('qualification')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer ${
              registryFilter === 'qualification'
                ? 'bg-[#002b5c] text-[#D4AF37] border border-[#D4AF37] shadow-sm'
                : 'text-[#002b5c] hover:bg-[#D4AF37]/15'
            }`}
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1.06 13.54L7.4 12l1.41-1.41 2.12 2.12 4.24-4.24 1.41 1.41-5.64 5.66z" />
            </svg>
            <span>Кваліфікаційний реєстр ({QUALIFICATION_REGISTRY.length})</span>
          </button>
        </div>
      </div>

      {/* Випадаючі фільтри: Рік випуску, Підрозділ / Факультет, Точна дата / Період */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-2">
        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-primary transition-colors duration-300">
            Рік випуску
          </label>
          <div className="relative">
            <select
              value={selectedYear}
              onChange={(e) => onYearChange(e.target.value)}
              className={selectClassName}
            >
              <option value="">Всі роки</option>
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
              <option value="Не вказано">Не вказано</option>
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-primary/70 group-hover:text-primary transition-all duration-300">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-primary transition-colors duration-300">
            Підрозділ / Факультет
          </label>
          <div className="relative">
            <select
              value={selectedDepartment}
              onChange={(e) => onDepartmentChange(e.target.value)}
              className={selectClassName}
            >
              <option value="">Всі підрозділи</option>
              {QUALIFICATION_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-primary/70 group-hover:text-primary transition-all duration-300">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-primary transition-colors duration-300">
            Точна дата / Період
          </label>
          <div className="relative">
            <select
              value={selectedDate}
              onChange={(e) => onDateChange(e.target.value)}
              className={selectClassName}
            >
              <option value="">Всі періоди</option>
              {dates.map((date) => (
                <option key={date} value={date}>
                  {date}
                </option>
              ))}
              <option value="Не вказано">Не вказано</option>
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-primary/70 group-hover:text-primary transition-all duration-300">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

Filters.displayName = 'Filters';
