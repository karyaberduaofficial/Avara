import type { ApiResponse, ErrorCode, OccupancyMode, RoleCode } from '@avara/shared-types';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from './secure-storage';

const API_BASE =
  process.env.EXPO_PUBLIC_API_URL || 'https://avara-api.vercel.app/api/v1';

export class MobileApiError extends Error {
  public readonly code: ErrorCode | 'NETWORK_ERROR';
  public readonly status: number;

  constructor(code: ErrorCode | 'NETWORK_ERROR', message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface ResidentUnitScope {
  unitId: string;
  unitCode: string;
  relationshipType: string;
  occupancyMode: OccupancyMode;
}

export interface ResidentProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  roles: RoleCode[];
  permissions: string[];
  unitRelationships?: Array<{
    relationshipType: string;
    unit: {
      id: string;
      unitCode: string;
      occupancyMode: OccupancyMode;
      floor: { floorNumber: number; name: string };
    };
  }>;
}

export interface LoginPayload {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: ResidentProfile;
}

async function tryRefreshSession(): Promise<string | null> {
  const refreshToken = await getRefreshToken();
  if (!refreshToken || !API_BASE) return null;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const parsed = (await res.json()) as ApiResponse<{
      accessToken: string;
      refreshToken: string;
    }>;
    if (!res.ok || !parsed.success) {
      await clearTokens();
      return null;
    }
    await saveTokens(parsed.data.accessToken, parsed.data.refreshToken);
    return parsed.data.accessToken;
  } catch {
    return null;
  }
}

export async function mobileApiRequest<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  if (!API_BASE) {
    throw new MobileApiError(
      'NETWORK_ERROR',
      'Konfigurasi endpoint API belum tersedia pada environment aplikasi.',
      0,
    );
  }

  const useAuth = options.auth !== false;
  let token = useAuth ? await getAccessToken() : null;

  const execFetch = async (bearer: string | null) =>
    fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(options.headers ?? {}),
      },
    });

  let response: Response;
  try {
    response = await execFetch(token);
  } catch {
    throw new MobileApiError(
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server AVARA. Periksa koneksi internet Anda.',
      0,
    );
  }

  if (response.status === 401 && useAuth) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      token = refreshed;
      response = await execFetch(token);
    }
  }

  const parsed = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !parsed.success) {
    const err = !parsed.success ? parsed.error : undefined;
    throw new MobileApiError(
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Permintaan gagal diproses.',
      response.status,
    );
  }
  return parsed.data;
}
