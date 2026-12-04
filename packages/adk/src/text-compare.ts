export function compareText(pair: readonly [string, string]): number {
  const [left, right] = pair;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
