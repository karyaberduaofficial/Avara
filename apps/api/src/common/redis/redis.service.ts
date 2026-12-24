import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { getEnv } from '../../config/env';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis | null;
  private readonly memoryBuckets = new Map<string, { count: number; expiresAtMs: number }>();

  constructor() {
    const env = getEnv();
    if (!env.REDIS_URL || env.REDIS_URL === 'memory') {
      this.client = null;
      this.logger.warn('RedisService running in in-memory rate-limit mode (REDIS_URL=memory).');
      return;
    }
    this.client = new Redis(env.REDIS_URL, {
      family: 0,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
  }

  async ping(): Promise<string> {
    if (!this.client) return 'PONG';
    return this.client.ping();
  }

  async checkRateLimit(
    key: string,
    maxAttempts: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const namespacedKey = `avara:rl:${key}`;
    if (!this.client) {
      const now = Date.now();
      const existing = this.memoryBuckets.get(namespacedKey);
      let entry = existing;
      if (!entry || entry.expiresAtMs <= now) {
        entry = { count: 0, expiresAtMs: now + windowSeconds * 1000 };
      }
      entry.count += 1;
      this.memoryBuckets.set(namespacedKey, entry);
      const ttl = Math.max(1, Math.ceil((entry.expiresAtMs - now) / 1000));
      const allowed = entry.count <= maxAttempts;
      return {
        allowed,
        remaining: Math.max(0, maxAttempts - entry.count),
        retryAfterSeconds: allowed ? 0 : ttl,
      };
    }

    const current = await this.client.incr(namespacedKey);
    if (current === 1) {
      await this.client.expire(namespacedKey, windowSeconds);
    }
    const ttl = Math.max(1, await this.client.ttl(namespacedKey));
    const allowed = current <= maxAttempts;
    return {
      allowed,
      remaining: Math.max(0, maxAttempts - current),
      retryAfterSeconds: allowed ? 0 : ttl,
    };
  }

  async resetRateLimit(key: string): Promise<void> {
    const namespacedKey = `avara:rl:${key}`;
    if (!this.client) {
      this.memoryBuckets.delete(namespacedKey);
      return;
    }
    await this.client.del(namespacedKey);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit();
    }
  }
}
