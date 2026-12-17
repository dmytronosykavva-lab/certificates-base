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

async function fetchJsonSafe<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }

    return (await res.json()) as T;
  } catch {
    return null;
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
