import assert from 'node:assert/strict';
import test from 'node:test';
import {
  menuRowBudget,
  resolveAdaptiveContentPageSize,
} from '../src/lib/viewport-budget';

test('resolveAdaptiveContentPageSize uses deterministic fallback when rows are unavailable or invalid', () => {
  assert.equal(resolveAdaptiveContentPageSize(undefined, 10, 20), 20);
  assert.equal(resolveAdaptiveContentPageSize(0, 10, 20), 20);
  assert.equal(resolveAdaptiveContentPageSize(24.5, 10, 20), 20);
  assert.equal(resolveAdaptiveContentPageSize('24', 10, 20), 20);
});

test('resolveAdaptiveContentPageSize subtracts reserves without capping tall terminals', () => {
  assert.equal(resolveAdaptiveContentPageSize(24, 21, 20), 3);
  assert.equal(resolveAdaptiveContentPageSize(50, 21, 20), 29);
  assert.equal(resolveAdaptiveContentPageSize(10, 21, 20), 1);
});

test('viewport budget rejects invalid reserve and fallback inputs', () => {
  assert.throws(
    () => resolveAdaptiveContentPageSize(24, -1, 20),
    /reserveRows must be non-negative/,
  );
  assert.throws(
    () => resolveAdaptiveContentPageSize(24, 1.5, 20),
    /reserveRows must be a safe integer/,
  );
  assert.throws(
    () => resolveAdaptiveContentPageSize(24, 10, 0),
    /fallbackPageSize must be positive/,
  );
});

test('menuRowBudget reserves actual rows plus worst-case directional indicators', () => {
  assert.equal(menuRowBudget(0), 0);
  assert.equal(menuRowBudget(3), 3);
  assert.equal(menuRowBudget(15), 15);
  assert.equal(menuRowBudget(16), 16);
  assert.equal(menuRowBudget(17), 17);
  assert.equal(menuRowBudget(100), 17);
  assert.throws(() => menuRowBudget(-1), /menuLength must be non-negative/);
});
