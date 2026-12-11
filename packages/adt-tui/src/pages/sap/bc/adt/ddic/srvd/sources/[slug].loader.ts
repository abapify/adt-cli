/**
 * Service definition metadata loader backed by the canonical ADT SRVD schema.
 */

import {
  srvdSourcesContract,
  type SrvdSourceResponse,
} from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../../lib/source-boolean-validation';

export type SrvdSourceMetadata = Extract<
  SrvdSourceResponse,
  { srvdSource: unknown }
>['srvdSource'];

export function loadSrvdSource(xml: string): SrvdSourceMetadata {
  assertValidSourceBooleanAttributes(xml, 'SRVD source');
  const parsed = srvdSourcesContract.bodySchema.parse(xml);
  if (!('srvdSource' in parsed)) {
    throw new Error('SRVD source response does not contain srvdSource');
  }
  if (
    typeof parsed.srvdSource.name !== 'string' ||
    parsed.srvdSource.name.trim().length === 0
  ) {
    throw new Error('SRVD source response does not contain a name');
  }
  return parsed.srvdSource;
}
