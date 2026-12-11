/**
 * Class metadata loader backed by the canonical ADT class schema.
 */

import { classesSchema, type ClassResponse } from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type ClassMetadata = Extract<
  ClassResponse,
  { abapClass: unknown }
>['abapClass'];

export function loadClass(xml: string): ClassMetadata {
  assertValidSourceBooleanAttributes(xml, 'Class metadata');
  const parsed = classesSchema.parse(xml);
  if (!('abapClass' in parsed)) {
    throw new Error('Class metadata response does not contain abapClass');
  }
  if (
    typeof parsed.abapClass.name !== 'string' ||
    parsed.abapClass.name.trim().length === 0
  ) {
    throw new Error('Class metadata response does not contain a name');
  }
  return parsed.abapClass;
}
