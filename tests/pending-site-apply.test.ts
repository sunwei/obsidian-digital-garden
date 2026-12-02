// Run: npm test   (node --test, native TypeScript type stripping; Node >= 22.6)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takePendingSiteApply } from '../src/services/pending-site-apply.ts';

test('queues until register: pending is taken when epoch still matches', () => {
	const pending = { state: { name: 'Garden' }, epoch: 3 };
	assert.deepEqual(takePendingSiteApply(pending, 3), pending);
});

test('stale pending is dropped when selectionEpoch moved on', () => {
	const pending = { state: { name: 'Old' }, epoch: 2 };
	assert.equal(takePendingSiteApply(pending, 4), null);
});

test('null / undefined pending yields null', () => {
	assert.equal(takePendingSiteApply(null, 1), null);
	assert.equal(takePendingSiteApply(undefined, 1), null);
});

test('pending without epoch always flushes', () => {
	const pending = { state: { name: 'Any' } };
	assert.deepEqual(takePendingSiteApply(pending, 99), pending);
});
