/**
 * Domain metadata loader backed by the canonical ADT domain schema.
 */

import { domainsContract, type DomainResponse } from '@abapify/adt-contracts';
import { assertValidDomainBooleanElements } from '../../../../../../lib/ddic-boolean-validation';

export type DomainMetadata = Extract<
  DomainResponse,
  { domain: unknown }
>['domain'];

export function loadDomain(xml: string): DomainMetadata {
  assertValidDomainBooleanElements(xml);
  const parsed = domainsContract.bodySchema.parse(xml);
  if (!('domain' in parsed)) {
    throw new Error('Domain response does not contain domain');
  }
  if (
    typeof parsed.domain.name !== 'string' ||
    parsed.domain.name.trim().length === 0
  ) {
    throw new Error('Domain response does not contain a name');
  }
  return parsed.domain;
}
