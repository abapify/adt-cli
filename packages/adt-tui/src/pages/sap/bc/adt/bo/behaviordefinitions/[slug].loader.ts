/**
 * Behavior definition metadata loader backed by the canonical blueSource schema.
 */

import {
  behaviordefinitionsContract,
  type BehaviorDefinitionResponse,
} from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type BehaviorDefinitionMetadata = Extract<
  BehaviorDefinitionResponse,
  { blueSource: unknown }
>['blueSource'];

export function loadBehaviorDefinition(
  xml: string,
): BehaviorDefinitionMetadata {
  assertValidSourceBooleanAttributes(xml, 'Behavior definition');
  const parsed = behaviordefinitionsContract.bodySchema.parse(xml);
  if (!('blueSource' in parsed)) {
    throw new Error('Behavior definition response does not contain blueSource');
  }
  if (
    typeof parsed.blueSource.name !== 'string' ||
    parsed.blueSource.name.trim().length === 0
  ) {
    throw new Error('Behavior definition response does not contain a name');
  }
  return parsed.blueSource;
}
