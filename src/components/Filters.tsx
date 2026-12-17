import { memo, useMemo } from 'react';
import type { FC } from 'react';
import { QUALIFICATION_REGISTRY } from '../data/qualificationRegistry';
import type { PublicFilterMeta } from '../lib/publicApi';
import type { FileEntry } from '../types';

interface FiltersProps {
  data: FileEntry[];
  apiMeta?: PublicFilterMeta | null;
  selectedYear: string;
  onYearChange: (value: string) => void;
  selectedDate: string;
  onDateChange: (value: string) => void;
  selectedDepartment: string;
  onDepartmentChange: (value: string) => void;
}

export const Filters: FC<FiltersProps> = memo(({
  data,
  apiMeta,
  selectedYear,
  onYearChange,
  selectedDate,
  onDateChange,
  selectedDepartment,
  onDepartmentChange,
}) => {
  const years = useMemo(() => {
    if (apiMeta) {
      return apiMeta.years.filter((y) => y && y !== 'Не вказано');
    }
    const fromFiles = data.map((item) => item.year).filter((y) => y !== 'Не вказано');
    const fromRegistry = QUALIFICATION_REGISTRY.map((item) => item.year);
    return Array.from(new Set([...fromFiles, ...fromRegistry])).sort((a, b) =>
      b.localeCompare(a)
    );
  }, [data, apiMeta]);

  const departments = useMemo(() => {
    if (apiMeta) {
      return apiMeta.departments;
    }
    return Array.from(new Set(QUALIFICATION_REGISTRY.map((item) => item.department))).sort();
  }, [apiMeta]);

  const dates = useMemo(() => {
    if (apiMeta) {
      return apiMeta.periods.filter((d) => d && d !== 'Не вказано');
    }
    const fromFiles = data.map((item) => item.date).filter((d) => d !== 'Не вказано');
    const fromRegistry = QUALIFICATION_REGISTRY.map((item) => item.period).filter(Boolean);
    return Array.from(new Set([...fromFiles, ...fromRegistry])).sort();
  }, [data, apiMeta]);

  const selectClassName =
    'block w-full p-3.5 pr-10 text-sm text-slate-900 border border-slate-200 rounded-lg bg-white shadow-2xs hover:border-[#002b5c]/40 focus:outline-none focus:border-[#002b5c] focus:ring-4 focus:ring-[#002b5c]/10 transition-all duration-200 appearance-none cursor-pointer';

  return (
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
            {departments.map((dept) => (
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
  );
});

Filters.displayName = 'Filters';
