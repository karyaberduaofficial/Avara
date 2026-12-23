import { Injectable, Logger } from '@nestjs/common';

export interface PushDispatchPayload {
  userId: string;
  title: string;
  displayBody: string;
  isCritical: boolean;
  category: string;
  resourceType?: string | null;
  resourceId?: string | null;
}

export interface PushProviderAdapter {
  readonly providerName: string;
  readonly integrationMode: 'SIMULATED' | 'PHYSICAL_INTEGRATION';
  dispatch(payload: PushDispatchPayload): Promise<{ delivered: boolean; providerRef: string }>;
}

/**
 * Push Notification Provider Adapter (FR-NOT-004 & FR-NOT-005).
 * Replaceable by FCM / APNs production adapter without altering service logic.
 */
@Injectable()
export class SimulatedPushProviderAdapter implements PushProviderAdapter {
  private readonly logger = new Logger(SimulatedPushProviderAdapter.name);
  readonly providerName = 'AVARA-FCM-APNS-SIM';
  readonly integrationMode = 'SIMULATED' as const;

  async dispatch(payload: PushDispatchPayload): Promise<{ delivered: boolean; providerRef: string }> {
    this.logger.debug(
      `[PUSH:${this.integrationMode}] user=${payload.userId} category=${payload.category} critical=${payload.isCritical} lockScreen="${payload.displayBody}"`,
    );
    return {
      delivered: true,
      providerRef: `sim_push_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
  }
}
