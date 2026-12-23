import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCameraSchema,
  mqttTopics,
  roleHasPermission,
} from './index.js';

test('SUPER_ADMIN does not automatically have private unit CCTV view permission', () => {
  assert.equal(roleHasPermission('SUPER_ADMIN', 'cctv:view:private:scoped'), false);
  assert.equal(roleHasPermission('SUPER_ADMIN', 'cctv:config:manage'), true);
});

test('createCameraSchema rejects PROHIBITED_PRIVATE cameras (FR-CCTV-006)', () => {
  const result = createCameraSchema.safeParse({
    deviceId: '11111111-1111-4111-8111-111111111111',
    cameraName: 'Restroom Cam',
    privacyZone: 'PROHIBITED_PRIVATE',
    streamSourceRef: 'demo/lobby.mp4',
  });
  assert.equal(result.success, false);
});

test('mqttTopics generates valid topic and rejects wildcards or PII spaces', () => {
  assert.equal(
    mqttTopics.deviceCommand('avara-res-01', 'lamp-101'),
    'avara/avara-res-01/devices/lamp-101/command',
  );
  assert.throws(() => mqttTopics.deviceCommand('avara/#', 'lamp-101'));
  assert.throws(() => mqttTopics.deviceCommand('avara-res-01', 'Budi Santoso'));
});
