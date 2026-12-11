import type { PackageObjectListingCompleteness } from '@abapify/adk';

export function formatReturnedRowsEvidence(
  count: number,
  completeness: PackageObjectListingCompleteness,
): string {
  return `${count} returned rows; completeness: ${completeness}`;
}
