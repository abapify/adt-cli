import { isRecord } from './validate-core';

function isFreezableValue(value: unknown): value is object {
  if (value === null) return false;
  return typeof value === 'object' || typeof value === 'function';
}

function freezeChildren(value: object, seen: Set<object>): void {
  if (Array.isArray(value)) {
    for (const item of value) freezeControlPlaneData(item, seen);
    return;
  }
  if (!isRecord(value)) return;
  for (const item of Object.values(value)) freezeControlPlaneData(item, seen);
}

/** Deeply freeze canonical contract data already accepted by strict validators. */
export function freezeControlPlaneData<T>(
  value: T,
  seen = new Set<object>(),
): T {
  if (!isFreezableValue(value) || seen.has(value)) return value;
  seen.add(value);
  freezeChildren(value, seen);
  Object.freeze(value);
  return value;
}
