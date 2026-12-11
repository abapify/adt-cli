/**
 * Include metadata loader backed by the canonical ADT includes schema.
 */

import { includesSchema, type IncludeResponse } from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type IncludeMetadata = Extract<
  IncludeResponse,
  { abapInclude: unknown }
>['abapInclude'];

export function loadInclude(xml: string): IncludeMetadata {
  assertValidSourceBooleanAttributes(xml, 'Include metadata');
  const parsed = includesSchema.parse(xml);
  if (!('abapInclude' in parsed)) {
    throw new Error('Include metadata response does not contain abapInclude');
  }
  if (
    typeof parsed.abapInclude.name !== 'string' ||
    parsed.abapInclude.name.trim().length === 0
  ) {
    throw new Error('Include metadata response does not contain a name');
  }
  return parsed.abapInclude;
}
