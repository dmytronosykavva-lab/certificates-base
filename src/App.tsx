import { useState, useMemo, useEffect, useCallback } from 'react';
import { Header } from './components/Header';
import { SearchInput } from './components/SearchInput';
import { Filters } from './components/Filters';
import { FilesTable } from './components/FilesTable';
import { AnimatedBackground } from './components/AnimatedBackground';
import { CertificateDetailModal } from './components/CertificateDetailModal';
import { dataEngine } from './lib/DataEngine';
import type { SearchResult } from './lib/DataEngine';
import type { CertificateRecord, FileEntry, RegistryFilterMode } from './types';

const EMPTY_RESULTS: SearchResult[] = [];

/** Як часто (у кількості проіндексованих файлів) оновлювати результати під час фонової індексації. */
const INDEX_REFRESH_STEP = 10;

function App() {
  const [data, setData] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [registryFilter, setRegistryFilter] = useState<RegistryFilterMode>('all');

  const [activeCertificate, setActiveCertificate] = useState<CertificateRecord | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const certId = params.get('cert') || params.get('verify');
    return certId ? (dataEngine.getQualificationById(certId) ?? null) : null;
  });

  const [cacheProgress, setCacheProgress] = useState(0);
  const [cacheTotal, setCacheTotal] = useState(0);
  const [indexVersion, setIndexVersion] = useState(0);

  useEffect(() => {
    const loadData = async () => {
      try {
        const response = await fetch('/files-index.json');
        if (!response.ok) {
          throw new Error('База даних не знайдена. Спочатку запустіть скрипт генерації.');
        }

        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('text/html')) {
          throw new Error('База даних не знайдена. Спочатку запустіть скрипт генерації.');
        }

        const rawData = await response.json();
        const files = rawData as FileEntry[];
        setData(files);

        dataEngine.setFiles(files);
        dataEngine.onProgress((progress, total) => {
          setCacheProgress(progress);
          setCacheTotal(total);
          if (progress === total || progress % INDEX_REFRESH_STEP === 0) {
            setIndexVersion((version) => version + 1);
          }
        });

        dataEngine.loadAllFiles().catch(console.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Помилка при читанні бази даних.');
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  const handleSearch = useCallback((value: string) => {
    setQuery(value);
  }, []);

  const handleYearChange = useCallback((value: string) => {
    setSelectedYear(value);
  }, []);

  const handleDateChange = useCallback((value: string) => {
    setSelectedDate(value);
  }, []);

  const handleDepartmentChange = useCallback((value: string) => {
    setSelectedDepartment(value);
  }, []);

  const handleRegistryFilterChange = useCallback((mode: RegistryFilterMode) => {
    setRegistryFilter(mode);
  }, []);

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setSelectedYear('');
    setSelectedDate('');
    setSelectedDepartment('');
    setRegistryFilter('all');
    setSearchResetKey((k) => k + 1);
  }, []);

  const handleSelectQualification = useCallback((record: CertificateRecord) => {
    setActiveCertificate(record);
    const url = new URL(window.location.href);
    url.searchParams.set('cert', record.id);
    window.history.replaceState({}, '', url.toString());
  }, []);

  const handleCloseCertificate = useCallback(() => {
    setActiveCertificate(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('cert') || url.searchParams.has('verify')) {
      url.searchParams.delete('cert');
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const hasActiveFilters =
    query !== '' ||
    selectedYear !== '' ||
    selectedDate !== '' ||
    selectedDepartment !== '' ||
    registryFilter !== 'all';

  const shouldShowResults =
    query !== '' || registryFilter === 'qualification' || selectedDepartment !== '';

  const searchResults = useMemo(() => {
    if (indexVersion < 0 || !shouldShowResults) return EMPTY_RESULTS;
    return dataEngine.search(
      query,
      selectedYear,
      selectedDate,
      selectedDepartment,
      registryFilter
    );
  }, [
    query,
    selectedYear,
    selectedDate,
    selectedDepartment,
    registryFilter,
    indexVersion,
    shouldShowResults,
  ]);

  return (
    <div className="relative min-h-screen bg-slate-50 overflow-hidden">
      <div className="print-hide-when-modal">
        <AnimatedBackground />

        <Header />

        <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
          {cacheTotal > 0 && cacheProgress < cacheTotal && (
            <div className="mb-6 flex justify-end">
              <div className="text-xs sm:text-sm font-medium text-[#002b5c] bg-white px-4 py-2 rounded-lg border border-slate-200 shadow-2xs">
                Індексація файлів: {cacheProgress} / {cacheTotal}
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-20 text-center text-[#002b5c] text-lg font-medium animate-pulse">
              Завантаження індексу...
            </div>
          ) : error ? (
            <div className="py-20 text-center">
              <div className="inline-block bg-white border border-slate-200 rounded-xl p-8 max-w-lg w-full shadow-xs">
                <p className="text-slate-900 text-lg font-bold font-heading">{error}</p>
                <p className="text-slate-600 mt-2 text-sm">
                  Згенеруйте індекс файлів командою{' '}
                  <code className="bg-slate-100 px-2 py-1 rounded border border-slate-200">
                    npm run update-db
                  </code>
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs">
                <div className="mb-6">
                  <SearchInput key={searchResetKey} onSearch={handleSearch} />
                </div>

                <Filters
                  data={data}
                  selectedYear={selectedYear}
                  onYearChange={handleYearChange}
                  selectedDate={selectedDate}
                  onDateChange={handleDateChange}
                  selectedDepartment={selectedDepartment}
                  onDepartmentChange={handleDepartmentChange}
                  registryFilter={registryFilter}
                  onRegistryFilterChange={handleRegistryFilterChange}
                />
              </div>

              {shouldShowResults && (
                <FilesTable
                  key={`${query}|${selectedYear}|${selectedDate}|${selectedDepartment}|${registryFilter}`}
                  results={searchResults}
                  searchTerm={query}
                  hasActiveFilters={hasActiveFilters}
                  onResetFilters={handleResetFilters}
                  onSelectQualification={handleSelectQualification}
                />
              )}
            </div>
          )}
        </main>
      </div>

      <CertificateDetailModal
        record={activeCertificate}
        onClose={handleCloseCertificate}
      />
    </div>
  );
}

export default App;
