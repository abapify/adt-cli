/**
 * Structure metadata loader backed by the canonical blueSource schema.
 */

import {
  structuresContract,
  type StructureResponse,
} from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type StructureMetadata = Extract<
  StructureResponse,
  { blueSource: unknown }
>['blueSource'];

export function loadStructure(xml: string): StructureMetadata {
  assertValidSourceBooleanAttributes(xml, 'Structure');
  const parsed = structuresContract.bodySchema.parse(xml);
  if (!('blueSource' in parsed)) {
    throw new Error('Structure response does not contain blueSource');
  }
  if (
    typeof parsed.blueSource.name !== 'string' ||
    parsed.blueSource.name.trim().length === 0
  ) {
    throw new Error('Structure response does not contain a name');
  }
  return parsed.blueSource;
}
