import type { ApiResponse, ErrorCode } from '@avara/shared-types';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? '/api/v1';

export class ApiClientError extends Error {
  public readonly code: ErrorCode | 'NETWORK_ERROR';
  public readonly status: number;
  public readonly requestId?: string;

  constructor(code: ErrorCode | 'NETWORK_ERROR', message: string, status: number, requestId?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server API. Periksa koneksi jaringan atau status backend.',
      0,
    );
  }

  let parsed: ApiResponse<T> | null = null;
  try {
    parsed = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError('INTERNAL_ERROR', 'Respons server tidak valid.', response.status);
  }

  if (!response.ok || !parsed.success) {
    const err = !parsed.success ? parsed.error : undefined;
    throw new ApiClientError(
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Permintaan gagal diproses.',
      response.status,
      parsed.meta?.requestId,
    );
  }

  return parsed.data;
}

export function formatJakartaDateTime(isoUtc: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(isoUtc));
  } catch {
    return isoUtc;
  }
}
