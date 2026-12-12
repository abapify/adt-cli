/**
 * Table type metadata loader backed by the canonical ADT table-type schema.
 */

import {
  tabletypesContract,
  type TableTypeResponse,
} from '@abapify/adt-contracts';
import { assertValidTableTypeBooleanAttributes } from '../../../../../../lib/ddic-boolean-validation';

export type TableTypeMetadata = Extract<
  TableTypeResponse,
  { tableType: unknown }
>['tableType'];

export function loadTableType(xml: string): TableTypeMetadata {
  assertValidTableTypeBooleanAttributes(xml);
  const parsed = tabletypesContract.bodySchema.parse(xml);
  if (!('tableType' in parsed)) {
    throw new Error('Table type response does not contain tableType');
  }
  if (
    typeof parsed.tableType.name !== 'string' ||
    parsed.tableType.name.trim().length === 0
  ) {
    throw new Error('Table type response does not contain a name');
  }
  return parsed.tableType;
}
