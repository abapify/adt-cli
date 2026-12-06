/**
 * Class metadata loader backed by the canonical ADT class schema.
 */

import { classesSchema, type ClassResponse } from '@abapify/adt-contracts';

export type ClassMetadata = Extract<
  ClassResponse,
  { abapClass: unknown }
>['abapClass'];

export function loadClass(xml: string): ClassMetadata {
  const parsed = classesSchema.parse(xml) as ClassResponse;
  if (!('abapClass' in parsed)) {
    throw new Error('Class metadata response does not contain abapClass');
  }
  return parsed.abapClass;
}
