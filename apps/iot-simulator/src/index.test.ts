import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySimulatedCommand,
  buildSimulatedAccessEvent,
  buildSimulatedCommandAck,
} from './index.js';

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
    { deviceId: 'dev-1', deviceCode: 'CURT-12A', hasDoorSensor: false, online: false, state: {} },
    {
      commandId: 'c1',
      deviceId: 'dev-1',
      command: 'SET_POSITION',
      payload: { value: 100 },
      issuedAtUtc: new Date().toISOString(),
      idempotencyKey: 'idem-12345678',
    },
  );
  assert.equal(ack.status, 'FAILED');
  assert.equal(ack.reasonCode, 'DEVICE_OFFLINE');
});

test('Simulator blocks commands targeting safety-critical sensors and updates lamp state accurately', () => {
  const safeRes = applySimulatedCommand(
    { deviceId: 'smk', deviceCode: 'SMK-12A', hasDoorSensor: false, online: true, isSafetyCritical: true, state: { armed: true } },
    {
      commandId: 'c2',
      deviceId: 'smk',
      command: 'SET_POWER',
      payload: { value: false },
      issuedAtUtc: new Date().toISOString(),
      idempotencyKey: 'idem-safe-0001',
    },
  );
  assert.equal(safeRes.ack.status, 'FAILED');
  assert.equal(safeRes.ack.reasonCode, 'SAFETY_DEVICE_PROTECTED');

  const lampRes = applySimulatedCommand(
    { deviceId: 'lamp', deviceCode: 'LAMP-12A', hasDoorSensor: false, online: true, state: { power: true, brightness: 80 } },
    {
      commandId: 'c3',
      deviceId: 'lamp',
      command: 'SET_POWER',
      payload: { value: false },
      issuedAtUtc: new Date().toISOString(),
      idempotencyKey: 'idem-lamp-0001',
    },
  );
  assert.equal(lampRes.ack.status, 'SUCCEEDED');
  assert.equal(lampRes.nextState?.power, false);
});
