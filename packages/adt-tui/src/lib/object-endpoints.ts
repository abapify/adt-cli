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

export const ADT_OBJECT_ENDPOINTS: readonly AdtObjectEndpoint[] = [
  { type: 'CLAS', label: 'Class', collectionPath: '/sap/bc/adt/oo/classes' },
  {
    type: 'INTF',
    label: 'Interface',
    collectionPath: '/sap/bc/adt/oo/interfaces',
  },
  {
    type: 'INCL',
    label: 'Include',
    collectionPath: '/sap/bc/adt/programs/includes',
  },
  {
    type: 'DEVC',
    label: 'Package',
    collectionPath: '/sap/bc/adt/packages',
  },
  {
    type: 'PROG',
    label: 'Program',
    collectionPath: '/sap/bc/adt/programs/programs',
  },
  {
    type: 'FUGR',
    label: 'Function Group',
    collectionPath: '/sap/bc/adt/functions/groups',
  },
  {
    type: 'TABL',
    label: 'Table',
    collectionPath: '/sap/bc/adt/ddic/tables',
  },
  {
    type: 'DTEL',
    label: 'Data Element',
    collectionPath: '/sap/bc/adt/ddic/dataelements',
  },
  {
    type: 'DOMA',
    label: 'Domain',
    collectionPath: '/sap/bc/adt/ddic/domains',
  },
  {
    type: 'SHLP',
    label: 'Search Help',
    collectionPath: '/sap/bc/adt/ddic/searchhelps',
  },
  {
    type: 'TTYP',
    label: 'Table Type',
    collectionPath: '/sap/bc/adt/ddic/tabletypes',
  },
  { type: 'VIEW', label: 'View', collectionPath: '/sap/bc/adt/ddic/views' },
  {
    type: 'DDLS',
    label: 'DDL Source',
    collectionPath: '/sap/bc/adt/ddic/ddl/sources',
  },
  {
    type: 'DCLS',
    label: 'DCL Source',
    collectionPath: '/sap/bc/adt/acm/dcl/sources',
  },
  {
    type: 'BDEF',
    label: 'Behavior Definition',
    collectionPath: '/sap/bc/adt/bo/behaviordefinitions',
  },
  {
    type: 'SRVD',
    label: 'Service Definition',
    collectionPath: '/sap/bc/adt/ddic/srvd/sources',
  },
  {
    type: 'SRVB',
    label: 'Service Binding',
    collectionPath: '/sap/bc/adt/businessservices/bindings',
  },
  {
    type: 'MSAG',
    label: 'Message Class',
    collectionPath: '/sap/bc/adt/messageclass',
  },
  {
    type: 'TRAN',
    label: 'Transaction',
    collectionPath: '/sap/bc/adt/transactions',
  },
  {
    type: 'ENHO',
    label: 'Enhancement Object',
    collectionPath: '/sap/bc/adt/enhancements/enhobjects',
  },
  {
    type: 'ENHS',
    label: 'Enhancement Spot',
    collectionPath: '/sap/bc/adt/enhancements/enhspots',
  },
  {
    type: 'XSLT',
    label: 'XSLT Transformation',
    collectionPath: '/sap/bc/adt/transformations/xslt',
  },
];

function hasPathPrefix(url: string, prefix: string): boolean {
  return url === prefix || url.startsWith(`${prefix}/`);
}

export function objectEndpointForUrl(
  url: string,
): AdtObjectEndpoint | undefined {
  return [...ADT_OBJECT_ENDPOINTS]
    .sort((a, b) => b.collectionPath.length - a.collectionPath.length)
    .find((endpoint) => hasPathPrefix(url, endpoint.collectionPath));
}
