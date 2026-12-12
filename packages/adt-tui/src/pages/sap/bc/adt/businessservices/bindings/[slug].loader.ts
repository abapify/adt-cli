/**
 * Service binding metadata loader backed by the canonical ADT service binding schema.
 */

import {
  bindingsContract,
  type ServiceBindingResponse,
} from '@abapify/adt-contracts';
import { assertValidRootBooleanAttributes } from '../../../../../../lib/xml-boolean-validation';

const ROOT_BOOLEAN_ATTRIBUTES = [
  'releaseSupported',
  'published',
  'repair',
  'bindingCreated',
] as const;

export type ServiceBindingMetadata = Extract<
  ServiceBindingResponse,
  { serviceBinding: unknown }
>['serviceBinding'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNonBlankString(value: unknown, label: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Service binding response does not contain ${label}`);
  }
}

function requireCanonicalShape(
  value: unknown,
): asserts value is ServiceBindingMetadata {
  if (!isRecord(value)) {
    throw new Error('Service binding response does not contain serviceBinding');
  }
  requireNonBlankString(value.name, 'a name');
  requireNonBlankString(value.type, 'a type');
  if (!isRecord(value.serviceDefinition)) {
    throw new Error(
      'Service binding response does not contain serviceDefinition',
    );
  }
  if (!Array.isArray(value.services) || value.services.length === 0) {
    throw new Error('Service binding response does not contain services');
  }
  for (const service of value.services) {
    if (!isRecord(service)) {
      throw new Error('Service binding response contains an invalid service');
    }
    if (!Array.isArray(service.content) || service.content.length === 0) {
      throw new Error(
        'Service binding response contains a service without content',
      );
    }
    for (const content of service.content) {
      if (!isRecord(content) || !isRecord(content.serviceDefinition)) {
        throw new Error(
          'Service binding response contains content without serviceDefinition',
        );
      }
    }
  }
  if (!isRecord(value.binding)) {
    throw new Error('Service binding response does not contain binding');
  }
  if (!isRecord(value.binding.implementation)) {
    throw new Error(
      'Service binding response does not contain binding implementation',
    );
  }
}

export function loadServiceBinding(xml: string): ServiceBindingMetadata {
  assertValidRootBooleanAttributes(
    { xml, objectLabel: 'Service binding' },
    ROOT_BOOLEAN_ATTRIBUTES,
  );
  const parsed = bindingsContract.bodySchema.parse(xml);
  if (!('serviceBinding' in parsed)) {
    throw new Error('Service binding response does not contain serviceBinding');
  }
  const serviceBinding: unknown = parsed.serviceBinding;
  requireCanonicalShape(serviceBinding);
  return serviceBinding;
}
