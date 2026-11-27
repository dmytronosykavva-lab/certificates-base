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
    'block w-full p-3.5 pr-10 text-sm text-slate-900 border border-slate-200 rounded-lg bg-white shadow-2xs hover:border-[#002b5c]/40 focus:outline-none focus:border-[#002b5c] focus:ring-4 focus:ring-[#002b5c]/10 transition-all duration-200 appearance-none cursor-pointer';

  return (
    <div className="space-y-5">
      {/* Лаконічний segmented control (перемикач вкладок) без іконок і світінь */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <span className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-700">
          Режим відображення бази
        </span>
        <div
          className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200/80 w-full sm:w-auto"
          role="group"
          aria-label="Перемикач реєстру"
        >
          <button
            type="button"
            onClick={() => onRegistryFilterChange('all')}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors duration-200 cursor-pointer ${
              registryFilter === 'all'
                ? 'bg-[#002b5c] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Усі документи
          </button>
          <button
            type="button"
            onClick={() => onRegistryFilterChange('qualification')}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors duration-200 cursor-pointer ${
              registryFilter === 'qualification'
                ? 'bg-[#002b5c] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Кваліфікаційний реєстр ({QUALIFICATION_REGISTRY.length})
          </button>
        </div>
      </div>

      {/* Випадаючі фільтри: Рік випуску, Підрозділ / Факультет, Точна дата / Період */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-1">
        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-slate-700">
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
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-500 group-hover:text-[#002b5c] transition-colors duration-200">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-slate-700">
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
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-500 group-hover:text-[#002b5c] transition-colors duration-200">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>

        <div className="flex flex-col relative group">
          <label className="mb-2 text-sm font-semibold text-slate-700">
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
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-500 group-hover:text-[#002b5c] transition-colors duration-200">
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
