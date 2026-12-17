import type { CertificateRecord } from '../types';

export interface PublicFilterMeta {
  years: string[];
  departments: string[];
  periods: string[];
}

export interface PublicSearchResponse {
  items: CertificateRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  meta: PublicFilterMeta;
}

export interface PublicSearchParams {
  q?: string;
  year?: string;
  department?: string;
  period?: string;
  page?: number;
  limit?: number;
}

const PUBLIC_API_TIMEOUT_MS = 3000;

async function fetchJsonSafe<T>(
  url: string,
  externalSignal?: AbortSignal,
  timeoutMs = PUBLIC_API_TIMEOUT_MS
): Promise<T | null> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) return null;
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }

    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchPublicCertificates(
  params: PublicSearchParams = {},
  signal?: AbortSignal
): Promise<PublicSearchResponse | null> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.year) qs.set('year', params.year);
  if (params.department) qs.set('department', params.department);
  if (params.period) qs.set('period', params.period);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));

  const queryStr = qs.toString();
  const url = queryStr ? `/api/certificates?${queryStr}` : '/api/certificates';
  return fetchJsonSafe<PublicSearchResponse>(url, signal);
}

export async function fetchPublicCertificateById(
  id: string,
  signal?: AbortSignal
): Promise<CertificateRecord | null> {
  const data = await fetchJsonSafe<{ item?: CertificateRecord }>(
    `/api/certificates/${encodeURIComponent(id)}`,
    signal
  );
  return data?.item ?? null;
}
