import crypto from 'node:crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { get as blobGet, issueSignedToken, presignUrl, put as blobPut } from '@vercel/blob';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { getEnv } from '../../config/env';
import { AvaraException } from '../exceptions/avara.exception';

export interface UploadedPrivateObject {
  bucket: string;
  objectPath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

const ALLOWED_MIME_LIMITS: Record<string, number> = {
  'image/jpeg': 10 * 1024 * 1024,
  'image/png': 10 * 1024 * 1024,
  'image/webp': 10 * 1024 * 1024,
  'application/pdf': 10 * 1024 * 1024,
  'video/mp4': 25 * 1024 * 1024,
};

/**
 * Private Object Storage Service.
 * Supports both S3-compatible private buckets (MinIO / Railway Bucket / R2) and
 * Vercel Private Blob Store (when BLOB_READ_WRITE_TOKEN is configured).
 * All objects remain strictly PRIVATE; read access is only granted via short-lived presigned URLs.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: S3Client | null = null;

  private useVercelBlob(): boolean {
    const env = getEnv();
    return Boolean(env.BLOB_READ_WRITE_TOKEN) && !(env.MINIO_ROOT_USER && env.MINIO_ROOT_PASSWORD);
  }

  private blobPathname(bucket: string, objectPath: string): string {
    const cleanBucket = bucket.replace(/^\/+|\/+$/g, '');
    const cleanKey = objectPath.replace(/^\/+/, '');
    return `${cleanBucket}/${cleanKey}`;
  }

  private getClient(): S3Client {
    if (this.client) return this.client;
    const env = getEnv();
    if (!env.MINIO_ROOT_USER || !env.MINIO_ROOT_PASSWORD) {
      throw new AvaraException(
        'STORAGE_NOT_CONFIGURED',
        'Konfigurasi private object storage belum tersedia.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    this.client = new S3Client({
      endpoint: env.MINIO_ENDPOINT,
      region: env.MINIO_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
      credentials: {
        accessKeyId: env.MINIO_ROOT_USER,
        secretAccessKey: env.MINIO_ROOT_PASSWORD,
      },
    });
    return this.client;
  }

  getBuckets() {
    const env = getEnv();
    return {
      packages: env.MINIO_BUCKET_PACKAGES,
      maintenance: env.MINIO_BUCKET_MAINTENANCE,
      cctvDemo: env.MINIO_BUCKET_CCTV_DEMO,
    };
  }

  async uploadBase64PrivateObject(params: {
    bucket: string;
    prefix: string;
    fileName: string;
    mimeType: string;
    contentBase64: string;
  }): Promise<UploadedPrivateObject> {
    const maxBytes = ALLOWED_MIME_LIMITS[params.mimeType];
    if (!maxBytes) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Tipe file "${params.mimeType}" tidak diizinkan.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const stripped = params.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) {
      throw new AvaraException('VALIDATION_ERROR', 'Isi lampiran kosong atau tidak valid.', HttpStatus.BAD_REQUEST);
    }
    if (buffer.length > maxBytes) {
      throw new AvaraException(
        'PAYLOAD_TOO_LARGE',
        `Ukuran file (${buffer.length} byte) melebihi batas maksimum (${maxBytes} byte).`,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }

    const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const uniquePart = crypto.randomBytes(8).toString('hex');
    const objectPath = `${params.prefix}/${Date.now()}_${uniquePart}_${safeName}`;
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    if (this.useVercelBlob()) {
      const env = getEnv();
      const pathname = this.blobPathname(params.bucket, objectPath);
      try {
        await blobPut(pathname, buffer, {
          access: 'private',
          contentType: params.mimeType,
          addRandomSuffix: false,
          allowOverwrite: true,
          token: env.BLOB_READ_WRITE_TOKEN,
        });
      } catch (err) {
        this.logger.error(
          `Failed uploading private blob ${pathname}: ${err instanceof Error ? err.message : String(err)}`,
        );
        throw new AvaraException(
          'STORAGE_UPLOAD_FAILED',
          'Gagal menyimpan lampiran ke private storage.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      return {
        bucket: params.bucket,
        objectPath,
        mimeType: params.mimeType,
        sizeBytes: buffer.length,
        sha256,
      };
    }

    const s3 = this.getClient();
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: params.bucket,
          Key: objectPath,
          Body: buffer,
          ContentType: params.mimeType,
          Metadata: { sha256 },
        }),
      );
    } catch (err) {
      this.logger.error(
        `Failed uploading object to ${params.bucket}/${objectPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new AvaraException(
        'STORAGE_UPLOAD_FAILED',
        'Gagal menyimpan lampiran ke private storage.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return {
      bucket: params.bucket,
      objectPath,
      mimeType: params.mimeType,
      sizeBytes: buffer.length,
      sha256,
    };
  }

  async createPresignedDownloadUrl(bucket: string, objectPath: string, ttlSeconds?: number): Promise<{
    url: string;
    expiresInSeconds: number;
  }> {
    const env = getEnv();
    const expiresInSeconds = Math.min(3600, Math.max(30, ttlSeconds ?? env.SIGNED_URL_TTL_SECONDS));

    if (this.useVercelBlob()) {
      const pathname = this.blobPathname(bucket, objectPath);
      const validUntil = Date.now() + expiresInSeconds * 1000;
      const signedToken = await issueSignedToken({
        pathname,
        operations: ['get'],
        validUntil,
        token: env.BLOB_READ_WRITE_TOKEN,
      });
      const { presignedUrl } = await presignUrl(signedToken, {
        operation: 'get',
        pathname,
        access: 'private',
        validUntil,
      });
      return { url: presignedUrl, expiresInSeconds };
    }

    const s3 = this.getClient();
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: objectPath }),
      { expiresIn: expiresInSeconds },
    );
    return { url, expiresInSeconds };
  }

  async downloadObjectBuffer(bucket: string, objectPath: string): Promise<{
    buffer: Buffer;
    contentType: string;
  }> {
    if (this.useVercelBlob()) {
      const env = getEnv();
      const pathname = this.blobPathname(bucket, objectPath);
      try {
        const result = await blobGet(pathname, {
          access: 'private',
          token: env.BLOB_READ_WRITE_TOKEN,
        });
        if (!result || result.statusCode !== 200 || !result.stream) {
          throw new AvaraException('NOT_FOUND', 'File gambar tidak ditemukan.', HttpStatus.NOT_FOUND);
        }
        const reader = result.stream.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
        const buffer = Buffer.concat(chunks);
        if (buffer.length === 0) {
          throw new AvaraException('NOT_FOUND', 'File gambar tidak ditemukan.', HttpStatus.NOT_FOUND);
        }
        return {
          buffer,
          contentType: result.blob.contentType || 'image/jpeg',
        };
      } catch (err) {
        if (err instanceof AvaraException) throw err;
        this.logger.warn(
          `Failed downloading private blob ${pathname}: ${err instanceof Error ? err.message : String(err)}`,
        );
        throw new AvaraException('NOT_FOUND', 'File gambar tidak tersedia di storage.', HttpStatus.NOT_FOUND);
      }
    }

    const s3 = this.getClient();
    try {
      const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: objectPath }));
      const bytes = await response.Body?.transformToByteArray();
      if (!bytes || bytes.length === 0) {
        throw new AvaraException('NOT_FOUND', 'File gambar tidak ditemukan.', HttpStatus.NOT_FOUND);
      }
      return {
        buffer: Buffer.from(bytes),
        contentType: response.ContentType || 'image/jpeg',
      };
    } catch (err) {
      if (err instanceof AvaraException) throw err;
      this.logger.warn(
        `Failed downloading object ${bucket}/${objectPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new AvaraException('NOT_FOUND', 'File gambar tidak tersedia di storage.', HttpStatus.NOT_FOUND);
    }
  }
}
