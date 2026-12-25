import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  APP_ENV: z.string().default('development'),
  APP_TIMEZONE: z.string().default('Asia/Jakarta'),
  HOST: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  API_PORT: z.coerce.number().int().min(1024).max(65535).default(4710),
  DATABASE_URL: z.string().min(10),
  REDIS_URL: z.string().min(6).default('memory'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  QR_TOKEN_DEFAULT_TTL_SECONDS: z.coerce.number().int().min(15).max(300).default(90),
  MQTT_BROKER_URL: z.string().optional(),
  MQTT_API_USER: z.string().optional(),
  MQTT_API_PASSWORD: z.string().optional(),
  IOT_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(4000),
  IOT_IN_PROCESS_SIMULATOR: z.enum(['true', 'false']).default('false'),
  MINIO_ENDPOINT: z.string().default('http://127.0.0.1:59000'),
  MINIO_ROOT_USER: z.string().default(''),
  MINIO_ROOT_PASSWORD: z.string().default(''),
  MINIO_REGION: z.string().default('ap-southeast-3'),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true'),
  MINIO_BUCKET_PACKAGES: z.string().default('avara-packages'),
  MINIO_BUCKET_MAINTENANCE: z.string().default('avara-maintenance'),
  MINIO_BUCKET_CCTV_DEMO: z.string().default('avara-cctv-demo'),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  BILLING_WEBHOOK_HMAC_SECRET: z.string().min(16),
  CORS_ALLOWED_ORIGINS: z.string().default(''),
  DEMO_MODE_ENABLED: z.enum(['true', 'false']).default('false'),
  DEMO_PUBLIC_PASSWORD: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}
