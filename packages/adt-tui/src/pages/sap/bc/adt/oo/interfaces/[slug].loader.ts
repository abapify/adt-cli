/**
 * Interface metadata loader backed by the canonical ADT interface schema.
 */

import {
  interfacesSchema,
  type InterfaceResponse,
} from '@abapify/adt-contracts';

export type InterfaceMetadata = Extract<
  InterfaceResponse,
  { abapInterface: unknown }
>['abapInterface'];

export function loadInterface(xml: string): InterfaceMetadata {
  const parsed = interfacesSchema.parse(xml);
  if (!('abapInterface' in parsed)) {
    throw new Error(
      'Interface metadata response does not contain abapInterface',
    );
  }
  if (
    typeof parsed.abapInterface.name !== 'string' ||
    parsed.abapInterface.name.trim().length === 0
  ) {
    throw new Error('Interface metadata response does not contain a name');
  }
  return parsed.abapInterface;
}
