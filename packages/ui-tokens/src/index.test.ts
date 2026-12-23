import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEVICE_LIFECYCLE_STATUSES,
  DOOR_COMMAND_PROGRESSES,
  INTEGRATION_MODES,
} from '@avara/shared-types';
import {
  DEVICE_LIFECYCLE_BADGES,
  DOOR_PROGRESS_LABELS,
  INTEGRATION_MODE_BADGES,
  getConcentricInnerRadius,
} from './index.js';

test('Every integration mode has an explicit text label (never color-only)', () => {
  for (const mode of INTEGRATION_MODES) {
    const badge = INTEGRATION_MODE_BADGES[mode];
    assert.ok(badge && badge.label.trim().length > 0, `Missing label for ${mode}`);
  }
  assert.equal(INTEGRATION_MODE_BADGES.DEMO_MEDIA.label, 'DEMO FOOTAGE');
  assert.equal(INTEGRATION_MODE_BADGES.SIMULATED.label, 'SIMULATED');
});

test('Every device lifecycle status and door progress state has a text label', () => {
  for (const status of DEVICE_LIFECYCLE_STATUSES) {
    assert.ok(DEVICE_LIFECYCLE_BADGES[status].label.trim().length > 0);
  }
  for (const progress of DOOR_COMMAND_PROGRESSES) {
    assert.ok(DOOR_PROGRESS_LABELS[progress].label.trim().length > 0);
  }
  assert.notEqual(
    DOOR_PROGRESS_LABELS.UNLOCK_COMMAND_SENT.label,
    DOOR_PROGRESS_LABELS.DOOR_OPEN_CONFIRMED.label,
  );
});

test('Concentric inner radius helper maintains minimum 4px floor', () => {
  assert.equal(getConcentricInnerRadius(14, 6), 8);
  assert.equal(getConcentricInnerRadius(10, 12), 4);
});
