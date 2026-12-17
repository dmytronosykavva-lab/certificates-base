import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FC } from 'react';
import { certificateToSearchResult, dataEngine } from '../lib/DataEngine';
import type { SearchResult } from '../lib/DataEngine';
import {
  fetchPublicCertificateById,
  fetchPublicCertificates,
} from '../lib/publicApi';
import type { PublicFilterMeta } from '../lib/publicApi';
import type { CertificateRecord, FileEntry } from '../types';
import { AnimatedBackground } from './AnimatedBackground';
import { CertificateDetailModal } from './CertificateDetailModal';
import { FilesTable } from './FilesTable';
import { Filters } from './Filters';
import { Header } from './Header';
import { SearchInput } from './SearchInput';

const EMPTY_RESULTS: SearchResult[] = [];
const INDEX_REFRESH_STEP = 10;
const API_PAGE_LIMIT = 30;

export const PublicRegistry: FC = () => {
  const [dataSource, setDataSource] = useState<'probing' | 'api' | 'static'>('probing');

  // Static fallback state
  const [data, setData] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cacheProgress, setCacheProgress] = useState(0);
  const [cacheTotal, setCacheTotal] = useState(0);
  const [indexVersion, setIndexVersion] = useState(0);
  const staticLoadedRef = useRef(false);

  // API mode state
  const [apiMeta, setApiMeta] = useState<PublicFilterMeta | null>(null);
  const [apiResults, setApiResults] = useState<SearchResult[]>(EMPTY_RESULTS);
  const [apiTotal, setApiTotal] = useState(0);
  const [apiPage, setApiPage] = useState(1);
  const [apiHasMore, setApiHasMore] = useState(false);
  const [apiSearching, setApiSearching] = useState(false);
  const [apiLoadingMore, setApiLoadingMore] = useState(false);

  // Shared filter state
  const [query, setQuery] = useState('');
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('');

  const [activeCertificate, setActiveCertificate] = useState<CertificateRecord | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const certId = params.get('cert') || params.get('verify');
    return certId ? (dataEngine.getQualificationById(certId) ?? null) : null;
  });

  const startStaticFallback = useCallback(async () => {
    if (staticLoadedRef.current) return;
    staticLoadedRef.current = true;
    setDataSource('static');
    setApiMeta(null);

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
  }, []);

  // Probe server API first (3s timeout) to load ONLY filter metadata (years, departments, periods),
  // without rendering any document list until user searches or chooses a filter.
  useEffect(() => {
    const controller = new AbortController();

    const init = async () => {
      const probe = await fetchPublicCertificates(
        { page: 1, limit: 1 },
        controller.signal
      );
      if (controller.signal.aborted) return;

      if (probe && probe.meta) {
        setDataSource('api');
        setApiMeta(probe.meta);
        setLoading(false);
      } else {
        await startStaticFallback();
      }
    };

    init();
    return () => controller.abort();
  }, [startStaticFallback]);

  // Hydrate direct ?cert=... or ?verify=... verification link from API (covers all 6,974+ DB rows & live edits)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const certId = params.get('cert') || params.get('verify');
    if (!certId) return;

    const controller = new AbortController();
    fetchPublicCertificateById(certId, controller.signal).then((record) => {
      if (!controller.signal.aborted && record) {
        setActiveCertificate(record);
      }
    });

    return () => controller.abort();
  }, []);

  const hasActiveFilters =
    query.trim() !== '' ||
    selectedYear !== '' ||
    selectedDate !== '' ||
    selectedDepartment !== '';

  const shouldShowResults =
    dataSource === 'api'
      ? hasActiveFilters
      : query.trim() !== '' || selectedDepartment !== '';

  // Execute API search only when user enters a query or selects at least one filter
  useEffect(() => {
    if (dataSource !== 'api' || !shouldShowResults) return;

    const controller = new AbortController();

    fetchPublicCertificates(
      {
        q: query.trim() || undefined,
        year: selectedYear || undefined,
        department: selectedDepartment || undefined,
        period: selectedDate || undefined,
        page: 1,
        limit: API_PAGE_LIMIT,
      },
      controller.signal
    ).then((res) => {
      if (controller.signal.aborted) return;
      setApiSearching(false);

      if (!res) {
        // Graceful fallback if API drops mid-session
        void startStaticFallback();
        return;
      }

      setApiMeta(res.meta);
      setApiResults(res.items.map(certificateToSearchResult));
      setApiTotal(res.pagination.total);
      setApiPage(1);
      setApiHasMore(res.pagination.page < res.pagination.totalPages);
    });

    return () => controller.abort();
  }, [
    dataSource,
    shouldShowResults,
    query,
    selectedYear,
    selectedDate,
    selectedDepartment,
    startStaticFallback,
  ]);

  const handleLoadMoreApi = useCallback(async () => {
    if (apiLoadingMore || !apiHasMore || dataSource !== 'api') return;
    setApiLoadingMore(true);

    const nextPage = apiPage + 1;
    const res = await fetchPublicCertificates({
      q: query || undefined,
      year: selectedYear || undefined,
      department: selectedDepartment || undefined,
      period: selectedDate || undefined,
      page: nextPage,
      limit: API_PAGE_LIMIT,
    });

    setApiLoadingMore(false);
    if (!res) return;

    setApiResults((prev) => [...prev, ...res.items.map(certificateToSearchResult)]);
    setApiTotal(res.pagination.total);
    setApiPage(nextPage);
    setApiHasMore(res.pagination.page < res.pagination.totalPages);
  }, [
    apiLoadingMore,
    apiHasMore,
    dataSource,
    apiPage,
    query,
    selectedYear,
    selectedDepartment,
    selectedDate,
  ]);

  const handleSearch = useCallback(
    (value: string) => {
      setQuery(value);
      if (dataSource === 'api') {
        const nextActive =
          value.trim() !== '' ||
          selectedYear !== '' ||
          selectedDate !== '' ||
          selectedDepartment !== '';
        setApiSearching(nextActive);
      }
    },
    [dataSource, selectedYear, selectedDate, selectedDepartment]
  );

  const handleYearChange = useCallback(
    (value: string) => {
      setSelectedYear(value);
      if (dataSource === 'api') {
        const nextActive =
          query.trim() !== '' ||
          value !== '' ||
          selectedDate !== '' ||
          selectedDepartment !== '';
        setApiSearching(nextActive);
      }
    },
    [dataSource, query, selectedDate, selectedDepartment]
  );

  const handleDateChange = useCallback(
    (value: string) => {
      setSelectedDate(value);
      if (dataSource === 'api') {
        const nextActive =
          query.trim() !== '' ||
          selectedYear !== '' ||
          value !== '' ||
          selectedDepartment !== '';
        setApiSearching(nextActive);
      }
    },
    [dataSource, query, selectedYear, selectedDepartment]
  );

  const handleDepartmentChange = useCallback(
    (value: string) => {
      setSelectedDepartment(value);
      if (dataSource === 'api') {
        const nextActive =
          query.trim() !== '' ||
          selectedYear !== '' ||
          selectedDate !== '' ||
          value !== '';
        setApiSearching(nextActive);
      }
    },
    [dataSource, query, selectedYear, selectedDate]
  );

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setSelectedYear('');
    setSelectedDate('');
    setSelectedDepartment('');
    setApiResults(EMPTY_RESULTS);
    setApiTotal(0);
    setApiPage(1);
    setApiHasMore(false);
    setApiSearching(false);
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

  const staticSearchResults = useMemo(() => {
    if (dataSource !== 'static' || indexVersion < 0 || !shouldShowResults) {
      return EMPTY_RESULTS;
    }
    return dataEngine.search(query, selectedYear, selectedDate, selectedDepartment);
  }, [dataSource, query, selectedYear, selectedDate, selectedDepartment, indexVersion, shouldShowResults]);

  return (
    <div className="relative min-h-screen bg-slate-50 overflow-hidden">
      <div className="print-hide-when-modal">
        <AnimatedBackground />

        <Header />

        <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
          {dataSource === 'static' && cacheTotal > 0 && cacheProgress < cacheTotal && (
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
                  apiMeta={dataSource === 'api' ? apiMeta : null}
                  selectedYear={selectedYear}
                  onYearChange={handleYearChange}
                  selectedDate={selectedDate}
                  onDateChange={handleDateChange}
                  selectedDepartment={selectedDepartment}
                  onDepartmentChange={handleDepartmentChange}
                />
              </div>

              {shouldShowResults && (
                dataSource === 'api' ? (
                  apiSearching ? (
                    <div className="py-12 text-center bg-white border border-slate-200 rounded-xl shadow-2xs text-[#002b5c] text-sm font-medium">
                      Пошук у реєстрі...
                    </div>
                  ) : (
                    <FilesTable
                      key={`api|${query}|${selectedYear}|${selectedDate}|${selectedDepartment}`}
                      results={apiResults}
                      searchTerm={query}
                      totalCount={apiTotal}
                      hasMoreExternal={apiHasMore}
                      loadingMore={apiLoadingMore}
                      onLoadMore={handleLoadMoreApi}
                      hasActiveFilters={hasActiveFilters}
                      onResetFilters={handleResetFilters}
                      onSelectQualification={handleSelectQualification}
                    />
                  )
                ) : (
                  <FilesTable
                    key={`static|${query}|${selectedYear}|${selectedDate}|${selectedDepartment}`}
                    results={staticSearchResults}
                    searchTerm={query}
                    hasActiveFilters={hasActiveFilters}
                    onResetFilters={handleResetFilters}
                    onSelectQualification={handleSelectQualification}
                  />
                )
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
};
