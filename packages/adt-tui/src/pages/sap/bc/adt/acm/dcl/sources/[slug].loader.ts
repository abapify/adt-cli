/**
 * DCL source metadata loader backed by the canonical ADT DCL schema.
 */

import {
  dclSourcesContract,
  type DclSourceResponse,
} from '@abapify/adt-contracts';

export type DclSourceMetadata = Extract<
  DclSourceResponse,
  { dclSource: unknown }
>['dclSource'];

export function loadDclSource(xml: string): DclSourceMetadata {
  const parsed = dclSourcesContract.bodySchema.parse(xml);
  if (!('dclSource' in parsed)) {
    throw new Error('DCL source response does not contain dclSource');
  }
  if (
    typeof parsed.dclSource.name !== 'string' ||
    parsed.dclSource.name.trim().length === 0
  ) {
    throw new Error('DCL source response does not contain a name');
  }
  return parsed.dclSource;
}
