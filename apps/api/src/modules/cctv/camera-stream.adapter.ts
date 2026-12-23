import { Injectable } from '@nestjs/common';
import { IntegrationMode } from '@prisma/client';
import { StorageService } from '../../common/storage/storage.service';

export interface CameraStreamSessionResult {
  integrationMode: IntegrationMode;
  isLiveStream: boolean;
  overlayLabel: string;
  streamUrl: string;
  mimeType: string;
  expiresInSeconds: number;
  expiresAtUtc: string;
  adapterName: string;
}

/**
 * Hardware/VMS Stream Adapter Contract (FR-CCTV-007..009, FR-CCTV-012).
 * Production deployments swap SimulatedDemoStreamAdapter with an authenticated
 * MediaMTX / NVR / VMS WebRTC-HLS signed token adapter without modifying CCTV RBAC/Privacy logic.
 */
export interface CameraStreamAdapter {
  readonly adapterName: string;
  createProtectedSession(params: {
    cameraCode: string;
    integrationMode: IntegrationMode;
    streamBucket: string;
    streamSourceRef: string;
    ttlSeconds?: number;
  }): Promise<CameraStreamSessionResult>;
}

@Injectable()
export class ProtectedDemoStreamAdapter implements CameraStreamAdapter {
  readonly adapterName = 'AVARA-PROTECTED-MINIO-DEMO-ADAPTER';

  constructor(private readonly storage: StorageService) {}

  async createProtectedSession(params: {
    cameraCode: string;
    integrationMode: IntegrationMode;
    streamBucket: string;
    streamSourceRef: string;
    ttlSeconds?: number;
  }): Promise<CameraStreamSessionResult> {
    const ttl = Math.min(300, Math.max(60, params.ttlSeconds ?? 120));
    const signed = await this.storage.createPresignedDownloadUrl(
      params.streamBucket,
      params.streamSourceRef,
      ttl,
    );
    const expiresAtUtc = new Date(Date.now() + signed.expiresInSeconds * 1000).toISOString();

    return {
      integrationMode: IntegrationMode.DEMO_MEDIA,
      isLiveStream: false,
      overlayLabel: 'DEMO FOOTAGE — BUKAN LIVE STREAM',
      streamUrl: signed.url,
      mimeType: 'video/mp4',
      expiresInSeconds: signed.expiresInSeconds,
      expiresAtUtc,
      adapterName: this.adapterName,
    };
  }
}
