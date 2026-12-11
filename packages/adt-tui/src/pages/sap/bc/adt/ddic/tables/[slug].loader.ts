/**
 * Table metadata loader backed by the canonical blueSource schema.
 */

import { tablesContract, type TableResponse } from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type TableMetadata = Extract<
  TableResponse,
  { blueSource: unknown }
>['blueSource'];

export function loadTable(xml: string): TableMetadata {
  assertValidSourceBooleanAttributes(xml, 'Table');
  const parsed = tablesContract.bodySchema.parse(xml);
  if (!('blueSource' in parsed)) {
    throw new Error('Table response does not contain blueSource');
  }
  if (
    typeof parsed.blueSource.name !== 'string' ||
    parsed.blueSource.name.trim().length === 0
  ) {
    throw new Error('Table response does not contain a name');
  }
  return parsed.blueSource;
}
