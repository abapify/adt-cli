/**
 * DDL source metadata loader backed by the canonical ADT DDL schema.
 */

import {
  ddlSourcesContract,
  type DdlSourceResponse,
} from '@abapify/adt-contracts';
import { assertValidSourceBooleanAttributes } from '../../../../../../../lib/source-boolean-validation';

export type DdlSourceMetadata = Extract<
  DdlSourceResponse,
  { ddlSource: unknown }
>['ddlSource'];

export function loadDdlSource(xml: string): DdlSourceMetadata {
  assertValidSourceBooleanAttributes(xml, 'DDL source');
  const parsed = ddlSourcesContract.bodySchema.parse(xml);
  let metadata: DdlSourceMetadata | undefined;
  if ('ddlSource' in parsed) {
    metadata = parsed.ddlSource;
  } else if ('source' in parsed) {
    metadata = parsed.source;
  }
  if (!metadata) {
    throw new Error('DDL source response does not contain a DDL source root');
  }
  if (typeof metadata.name !== 'string' || metadata.name.trim().length === 0) {
    throw new Error('DDL source response does not contain a name');
  }
  return metadata;
}
