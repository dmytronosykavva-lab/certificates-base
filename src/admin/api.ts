import type {
  AdminCertificateItem,
  AdminRole,
  AdminStatsResponse,
  AdminUserItem,
  AuditLogItem,
  AuthenticatedAdmin,
  ExcelPreviewResponse,
  HealthResponse,
  ImportBatchItem,
  PaginationMeta,
  ParsedPreviewRow,
  PublishStatus,
  RecordPayload,
} from './types';

export class AdminApiError extends Error {
  status: number;
  retryAfterSec?: number;
  code?: string;

  constructor(status: number, message: string, retryAfterSec?: number, code?: string) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
    this.code = code;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 30_000;

async function adminFetch<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal: externalSignal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'include',
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new AdminApiError(
        408,
        'Час очікування відповіді від сервера вичерпано (таймаут). Перевірте стан API та натисніть «Повторити».'
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new AdminApiError(
      0,
      'Сервер API недоступний. Перевірте, чи запущений бекенд (або використовується статичний хостинг).'
    );
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || res.ok) {
      throw new AdminApiError(
        res.status || 404,
        'API-сервер не налаштований на поточному хостингу.'
      );
    }
    throw new AdminApiError(res.status, `Помилка сервера (${res.status}).`);
  }

  const data = (await res.json()) as {
    message?: string;
    error?: string;
    code?: string;
    retryAfterSec?: number;
  } & T;

  if (!res.ok) {
    throw new AdminApiError(
      res.status,
      data.message || data.error || `Помилка запиту (${res.status}).`,
      data.retryAfterSec,
      data.code || data.error
    );
  }

  return data;
}

// === Auth ===
export async function getMe(signal?: AbortSignal): Promise<AuthenticatedAdmin> {
  const res = await adminFetch<{ admin: AuthenticatedAdmin }>('/api/admin/auth/me', { signal });
  return res.admin;
}

export async function login(
  username: string,
  password: string
): Promise<AuthenticatedAdmin> {
  const res = await adminFetch<{ admin: AuthenticatedAdmin }>('/api/admin/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  return res.admin;
}

export async function logout(): Promise<void> {
  await adminFetch<{ ok: boolean }>('/api/admin/auth/logout', { method: 'POST' });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; message: string }> {
  return adminFetch('/api/admin/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
}

// === Stats & Health ===
export function getStats(signal?: AbortSignal): Promise<AdminStatsResponse> {
  return adminFetch<AdminStatsResponse>('/api/admin/stats', { signal });
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return adminFetch<HealthResponse>('/api/health', { signal });
}

// === Records ===
export interface AdminRecordsQuery {
  q?: string;
  status?: PublishStatus | '';
  batchId?: number | '';
  year?: string;
  department?: string;
  duplicatesOnly?: boolean;
  trash?: boolean;
  page?: number;
  limit?: number;
}

function buildRecordsQueryString(params: AdminRecordsQuery): string {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.status) qs.set('status', params.status);
  if (params.batchId) qs.set('batchId', String(params.batchId));
  if (params.year) qs.set('year', params.year);
  if (params.department) qs.set('department', params.department);
  if (params.duplicatesOnly) qs.set('duplicatesOnly', 'true');
  if (params.trash) qs.set('trash', 'true');
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return qs.toString();
}

export function getAdminRecords(
  params: AdminRecordsQuery,
  signal?: AbortSignal
): Promise<{ items: AdminCertificateItem[]; pagination: PaginationMeta }> {
  const qs = buildRecordsQueryString(params);
  return adminFetch(`/api/admin/records${qs ? `?${qs}` : ''}`, { signal });
}

export function getRecordsExportUrl(params: AdminRecordsQuery): string {
  const qs = buildRecordsQueryString(params);
  return `/api/admin/export${qs ? `?${qs}` : ''}`;
}

export async function createRecord(
  payload: RecordPayload
): Promise<AdminCertificateItem> {
  const res = await adminFetch<{ item: AdminCertificateItem }>('/api/admin/records', {
    method: 'POST',
    body: payload,
  });
  return res.item;
}

export async function updateRecord(
  id: string,
  payload: Partial<RecordPayload>
): Promise<AdminCertificateItem> {
  const res = await adminFetch<{ item: AdminCertificateItem }>(
    `/api/admin/records/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: payload,
    }
  );
  return res.item;
}

export function deleteRecord(id: string, permanent = false): Promise<{ ok: boolean }> {
  const suffix = permanent ? '?permanent=true' : '';
  return adminFetch(`/api/admin/records/${encodeURIComponent(id)}${suffix}`, {
    method: 'DELETE',
  });
}

export async function restoreRecord(id: string): Promise<AdminCertificateItem> {
  const res = await adminFetch<{ item: AdminCertificateItem }>(
    `/api/admin/records/${encodeURIComponent(id)}/restore`,
    { method: 'POST' }
  );
  return res.item;
}

export type BulkActionType =
  | 'publish'
  | 'draft'
  | 'archive'
  | 'delete'
  | 'restore'
  | 'permanent_delete';

export function bulkRecords(
  ids: string[],
  action: BulkActionType
): Promise<{ ok: boolean; action: BulkActionType; affected: number }> {
  return adminFetch('/api/admin/records/bulk', {
    method: 'POST',
    body: { ids, action },
  });
}

// === Files / Import Batches ===
export function previewExcelFile(
  file: File,
  meta?: { department?: string; year?: string; programTitle?: string }
): Promise<ExcelPreviewResponse> {
  const form = new FormData();
  form.append('file', file);
  if (meta?.department) form.append('department', meta.department);
  if (meta?.year) form.append('year', meta.year);
  if (meta?.programTitle) form.append('programTitle', meta.programTitle);

  return adminFetch<ExcelPreviewResponse>('/api/admin/files/preview', {
    method: 'POST',
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function previewParsedExcelRows(
  payload: ExcelPreviewResponse
): Promise<ExcelPreviewResponse> {
  return adminFetch<ExcelPreviewResponse>('/api/admin/files/preview', {
    method: 'POST',
    body: payload,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function commitExcelImport(payload: {
  originalFilename: string;
  department: string;
  year: string;
  status: PublishStatus;
  notes: string;
  rows: ParsedPreviewRow[];
}): Promise<{ batch: ImportBatchItem; recordsImported: number }> {
  return adminFetch('/api/admin/files/commit', {
    method: 'POST',
    body: payload,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function getImportBatches(
  params: { status?: PublishStatus | ''; year?: string; q?: string } = {},
  signal?: AbortSignal
): Promise<{ items: ImportBatchItem[] }> {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.year) qs.set('year', params.year);
  if (params.q) qs.set('q', params.q);
  const str = qs.toString();
  return adminFetch(`/api/admin/files${str ? `?${str}` : ''}`, { signal });
}

export async function updateImportBatch(
  id: number,
  payload: {
    originalFilename?: string;
    department?: string;
    year?: string;
    status?: PublishStatus;
    notes?: string;
    propagateStatus?: boolean;
  }
): Promise<ImportBatchItem> {
  const res = await adminFetch<{ batch: ImportBatchItem }>(`/api/admin/files/${id}`, {
    method: 'PATCH',
    body: payload,
  });
  return res.batch;
}

export function getBatchExportUrl(id: number): string {
  return `/api/admin/files/${id}/export`;
}

export function deleteImportBatch(
  id: number,
  permanent = false
): Promise<{ ok: boolean; mode: string; affectedRecords: number }> {
  const suffix = permanent ? '?permanent=true' : '';
  return adminFetch(`/api/admin/files/${id}${suffix}`, {
    method: 'DELETE',
  });
}

// === Audit Logs ===
export function getAuditLogs(
  params: { action?: string; username?: string; page?: number; limit?: number } = {},
  signal?: AbortSignal
): Promise<{ items: AuditLogItem[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  if (params.action) qs.set('action', params.action);
  if (params.username) qs.set('username', params.username);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  const str = qs.toString();
  return adminFetch(`/api/admin/audit-logs${str ? `?${str}` : ''}`, { signal });
}

// === Admin Users ===
export function getAdminUsers(signal?: AbortSignal): Promise<{ items: AdminUserItem[] }> {
  return adminFetch('/api/admin/users', { signal });
}

export async function createAdminUser(payload: {
  username: string;
  fullName: string;
  role: AdminRole;
  password: string;
}): Promise<AdminUserItem> {
  const res = await adminFetch<{ user: AdminUserItem }>('/api/admin/users', {
    method: 'POST',
    body: payload,
  });
  return res.user;
}

export async function updateAdminUser(
  id: number,
  payload: {
    fullName?: string;
    role?: AdminRole;
    isActive?: boolean;
    password?: string;
  }
): Promise<AdminUserItem> {
  const res = await adminFetch<{ user: AdminUserItem }>(`/api/admin/users/${id}`, {
    method: 'PATCH',
    body: payload,
  });
  return res.user;
}

// === Backup ===
export function getBackupUrl(format: 'sqlite' | 'sql' | 'json'): string {
  return `/api/admin/backup?format=${format}`;
}
