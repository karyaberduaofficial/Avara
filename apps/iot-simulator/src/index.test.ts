import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSimulatedAccessEvent, buildSimulatedCommandAck } from './index.js';

test('Simulator reports DEVICE_ACKNOWLEDGED (never DOOR_OPEN_CONFIRMED) when hasDoorSensor is false', () => {
  const ev = buildSimulatedAccessEvent({
    eventId: 'ev-1',
    accessPointId: 'ap-12a',
    granted: true,
    hasDoorSensor: false,
    reasonCode: 'VALID_DYNAMIC_QR',
  });
  assert.equal(ev.decision, 'GRANTED');
  assert.equal(ev.progress, 'DEVICE_ACKNOWLEDGED');
});

test('Simulator never fakes success when simulated device is offline', () => {
  const ack = buildSimulatedCommandAck(
    { deviceId: 'dev-1', deviceCode: 'LOCK-12A', hasDoorSensor: false, online: false, state: {} },
    {
      commandId: 'c1',
      deviceId: 'dev-1',
      command: 'UNLOCK',
      payload: {},
      issuedAtUtc: new Date().toISOString(),
      idempotencyKey: 'idem-12345678',
    },
  );
  assert.equal(ack.status, 'FAILED');
  assert.equal(ack.reasonCode, 'DEVICE_OFFLINE');
});
