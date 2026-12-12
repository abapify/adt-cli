/**
 * ADT object endpoint recognition.
 *
 * This is intentionally a read-only projection of the object URI surface used
 * by the CLI. It does not claim typed semantic support; it lets generic TUI
 * pages identify which repository object family is being inspected.
 */

export interface AdtObjectEndpoint {
  type: string;
  label: string;
  collectionPath: string;
}

const ENDPOINT_ROWS = [
  ['CLAS', 'Class', '/sap/bc/adt/oo/classes'],
  ['INTF', 'Interface', '/sap/bc/adt/oo/interfaces'],
  ['INCL', 'Include', '/sap/bc/adt/programs/includes'],
  ['DEVC', 'Package', '/sap/bc/adt/packages'],
  ['PROG', 'Program', '/sap/bc/adt/programs/programs'],
  ['FUGR', 'Function Group', '/sap/bc/adt/functions/groups'],
  ['TABL', 'Table', '/sap/bc/adt/ddic/tables'],
  ['TABL/DS', 'Structure', '/sap/bc/adt/ddic/structures'],
  ['DTEL', 'Data Element', '/sap/bc/adt/ddic/dataelements'],
  ['DOMA', 'Domain', '/sap/bc/adt/ddic/domains'],
  ['SHLP', 'Search Help', '/sap/bc/adt/ddic/searchhelps'],
  ['TTYP', 'Table Type', '/sap/bc/adt/ddic/tabletypes'],
  ['VIEW', 'View', '/sap/bc/adt/ddic/views'],
  ['DDLS', 'DDL Source', '/sap/bc/adt/ddic/ddl/sources'],
  ['DCLS', 'DCL Source', '/sap/bc/adt/acm/dcl/sources'],
  ['BDEF', 'Behavior Definition', '/sap/bc/adt/bo/behaviordefinitions'],
  ['SRVD', 'Service Definition', '/sap/bc/adt/ddic/srvd/sources'],
  ['SRVB', 'Service Binding', '/sap/bc/adt/businessservices/bindings'],
  ['MSAG', 'Message Class', '/sap/bc/adt/messageclass'],
  ['TRAN', 'Transaction', '/sap/bc/adt/transactions'],
  // Discovery evidence publishes the XHH enhancement implementation
  // collection at enhoxhh; the former enhobjects row has no matching
  // discovery, schema, fixture, or contract evidence and is not canonical.
  [
    'ENHO/XHH',
    'Enhancement Implementation',
    '/sap/bc/adt/enhancements/enhoxhh',
  ],
  ['ENHS', 'Enhancement Spot', '/sap/bc/adt/enhancements/enhspots'],
  ['XSLT', 'Transformation', '/sap/bc/adt/xslt/transformations'],
] as const;

export const ADT_OBJECT_ENDPOINTS: readonly AdtObjectEndpoint[] =
  ENDPOINT_ROWS.map(([type, label, collectionPath]) => ({
    type,
    label,
    collectionPath,
  }));

function hasPathPrefix(url: string, prefix: string): boolean {
  return url === prefix || url.startsWith(`${prefix}/`);
}

const SORTED_ENDPOINTS = [...ADT_OBJECT_ENDPOINTS].sort(
  (a, b) => b.collectionPath.length - a.collectionPath.length,
);

export function objectEndpointForUrl(
  url: string,
): AdtObjectEndpoint | undefined {
  const pathname = url.split('?')[0];
  return SORTED_ENDPOINTS.find((endpoint) =>
    hasPathPrefix(pathname, endpoint.collectionPath),
  );
}
