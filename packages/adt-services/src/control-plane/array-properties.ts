function isArrayIndexKey(key: string, length: number): boolean {
  if (key.length === 0) return false;
  const index = Number(key);
  return (
    Number.isSafeInteger(index) &&
    index >= 0 &&
    index < length &&
    String(index) === key
  );
}

export function hasCustomArrayProperty(value: readonly unknown[]): boolean {
  const hasCustomStringProperty = Object.getOwnPropertyNames(value).some(
    (key) => key !== 'length' && !isArrayIndexKey(key, value.length),
  );
  return (
    hasCustomStringProperty || Object.getOwnPropertySymbols(value).length > 0
  );
}
