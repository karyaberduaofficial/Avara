import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { getEnv } from '../../config/env';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    const env = getEnv();
    this.client = new Redis(env.REDIS_URL, {
      family: 0,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
  }

  async ping(): Promise<string> {
    return this.client.ping();
  }

  async checkRateLimit(
    key: string,
    maxAttempts: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const namespacedKey = `avara:rl:${key}`;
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
    await this.client.del(`avara:rl:${key}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
