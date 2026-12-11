/**
 * Function group metadata loader backed by the canonical ADT groups schema.
 */

import {
  groupsSchema,
  type FunctionGroupResponse,
} from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../lib/source-boolean-validation';

export type FunctionGroupMetadata = Extract<
  FunctionGroupResponse,
  { abapFunctionGroup: unknown }
>['abapFunctionGroup'];

export function loadFunctionGroup(xml: string): FunctionGroupMetadata {
  assertValidSourceBooleanAttributes(xml, 'Function group metadata');
  const parsed = groupsSchema.parse(xml);
  if (!('abapFunctionGroup' in parsed)) {
    throw new Error(
      'Function group metadata response does not contain abapFunctionGroup',
    );
  }
  if (
    typeof parsed.abapFunctionGroup.name !== 'string' ||
    parsed.abapFunctionGroup.name.trim().length === 0
  ) {
    throw new Error('Function group metadata response does not contain a name');
  }
  return parsed.abapFunctionGroup;
}
