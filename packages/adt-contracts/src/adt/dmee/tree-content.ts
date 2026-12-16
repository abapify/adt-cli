/**
 * DMEE format-tree download — read-only OData V2 function import.
 *
 * `GET /sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent`
 * returns the active (`version = '000'`) classic DMEE or DMEEX format tree
 * for one tree type / tree id pair. There is no `/sap/bc/adt/*` equivalent.
 */

import { http } from '../../base';
import { dmeeXmlTreeContentSchema, odataStringLiteral } from './schema';

const BASE = '/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent';

/**
 * Download the active XML format tree for `treeType` / `treeId`.
 *
 * Both keys travel as OData single-quoted string literals in the query
 * string; `$format=json` selects the JSON envelope (`{ d: { ... } }`).
 */
const getXmlTreeContent = (treeType: string, treeId: string) =>
  http.get(BASE, {
    query: {
      HierarchyTree: odataStringLiteral(treeId),
      HierarchyTreeType: odataStringLiteral(treeType),
      $format: 'json',
    },
    responses: { 200: dmeeXmlTreeContentSchema },
    headers: { Accept: 'application/json' },
  });

export const treeContent = {
  getXmlTreeContent,
};

export type TreeContentContract = typeof treeContent;
