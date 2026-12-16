/**
 * Data Medium Exchange Engine (DMEE) format-tree OData schemas.
 *
 * The standard SAP service `MANAGE_OUTGOING_FORMAT_SRV` exports the active
 * (`version = '000'`) format tree for a tree type / tree id pair as a single
 * XML document inside an OData V2 JSON envelope. SAP returns `XMLContent` as
 * one minified line; pretty-printing is the serializer's responsibility, not
 * this contract's.
 */

import type { Serializable } from '@abapify/speci/rest';

/** One `GetXMLTreeContent` entity of `MANAGE_OUTGOING_FORMAT_SRV`. */
export interface DmeeXmlTreeContent {
  HierarchyTree?: string;
  HierarchyTreeType?: string;
  XMLContent?: string;
  MessageType?: string;
  Message?: string;
  [extra: string]: unknown;
}

/** OData V2 single-entity envelope: `{ d: DmeeXmlTreeContent }`. */
export interface DmeeXmlTreeContentResponse {
  d?: DmeeXmlTreeContent;
  [extra: string]: unknown;
}

function jsonSchema<T>(): Serializable<T> {
  return {
    _infer: undefined as unknown as T,
    parse: (raw: string): T => {
      if (raw == null || raw === '') return {} as T;
      return JSON.parse(raw) as T;
    },
    build: (data: T): string => JSON.stringify(data),
  };
}

export const dmeeXmlTreeContentSchema =
  jsonSchema<DmeeXmlTreeContentResponse>();

/** Extract the `d` entity from a `GetXMLTreeContent` response. */
export function normalizeDmeeXmlTreeContent(
  response: DmeeXmlTreeContentResponse,
): DmeeXmlTreeContent | undefined {
  return response?.d;
}

/**
 * Encode a value as an OData V2 single-quoted string literal.
 *
 * Embedded single quotes are doubled per OData V2 string-literal rules
 * (`O'Brien` becomes `'O''Brien'`); percent-encoding is left to the HTTP
 * adapter's query serialization.
 */
export function odataStringLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
