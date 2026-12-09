import { assertAdtUri } from '@abapify/adt-client';

export interface TransportObjectOwnerReference {
  pgmid?: string;
  type?: string;
  wbtype?: string;
  name?: string;
  uri?: string;
}

/** Decoded SAP repository identifier: `/NS/NAME` or a plain `NAME`. */
const SAP_IDENTIFIER = /^(?:\/[A-Z0-9_]+\/)?[A-Z0-9_]+$/;

function validSapIdentifier(name: string | undefined): name is string {
  return name !== undefined && SAP_IDENTIFIER.test(name);
}

export type ProgramRepresentationType = 'PROG' | 'PROG/I';

const EMBEDDED_FUNCTION_INCLUDE_URI =
  /^\/sap\/bc\/adt\/functions\/groups\/[^/]+\/(?:includes|fmodules)\/[^/]+(?:[/?#]|$)/i;

const CLASS_COMPONENT_WBTYPES: Record<string, string> = {
  CLSD: 'CLAS/OC',
  CPUB: 'CLAS/OSU',
  METH: 'CLAS/OM',
  CPRI: 'CLAS/OSI',
  CINC: 'CLAS/OCN',
  // LIMU CPRO ("protected header") carries the class name as its transport
  // object name — sections are identified by type, not by include name.
  CPRO: 'CLAS/OSP',
};

interface ClassComponentType {
  type: string;
  wbtype: string;
}

function normalizeReferenceValue(
  value: string | undefined,
): string | undefined {
  return value?.trim().toUpperCase() || undefined;
}

function getClassComponentType(
  reference: TransportObjectOwnerReference,
): ClassComponentType | undefined {
  if (normalizeReferenceValue(reference.pgmid) !== 'LIMU') return undefined;

  const type = normalizeReferenceValue(reference.type);
  if (!type) return undefined;

  const wbtype = CLASS_COMPONENT_WBTYPES[type];
  return wbtype ? { type, wbtype } : undefined;
}

function hasMatchingWorkbenchType(
  actualWbtype: string | undefined,
  expectedWbtype: string,
): boolean {
  const normalizedWbtype = normalizeReferenceValue(actualWbtype);
  return (
    normalizedWbtype === undefined ||
    normalizedWbtype === 'CLAS' ||
    normalizedWbtype === expectedWbtype
  );
}

/** The OO class resource sits directly under the ADT root; a deeper prefix
 * (`/sap/bc/adt/other/oo/classes/...`) is a different resource shape and
 * carries no class-owner evidence. */
const OO_CLASS_URI = /^\/sap\/bc\/adt\/oo\/classes\/([^/?#]+)(?:\/|$)/i;

function classNameFromUri(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  let safeUri: string;
  try {
    safeUri = assertAdtUri(uri.trim());
  } catch {
    // An unsafe ADT URI carries no trustworthy owner evidence — fail closed.
    return undefined;
  }
  const encodedName = OO_CLASS_URI.exec(safeUri.split('?', 1)[0])?.[1];
  if (!encodedName) return undefined;

  try {
    const decoded = decodeURIComponent(encodedName).trim().toUpperCase();
    return validSapIdentifier(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

function functionGroupIncludeFromUri(uri: string | undefined): boolean {
  return uri !== undefined && EMBEDDED_FUNCTION_INCLUDE_URI.test(uri.trim());
}

/** True when a LIMU/REPS row carries class-owner evidence. */
export function isClassOwnedRepsReference(
  reference: TransportObjectOwnerReference,
): boolean {
  if (
    normalizeReferenceValue(reference.pgmid) !== 'LIMU' ||
    normalizeReferenceValue(reference.type) !== 'REPS'
  ) {
    return false;
  }
  const wbtype = normalizeReferenceValue(reference.wbtype);
  return (
    wbtype?.split('/')[0] === 'CLAS' ||
    classNameFromUri(reference.uri) !== undefined
  );
}

/** True when a LIMU/REPS row identifies a function-group include. */
export function isFunctionGroupRepsReference(
  reference: TransportObjectOwnerReference,
): boolean {
  if (
    normalizeReferenceValue(reference.pgmid) !== 'LIMU' ||
    normalizeReferenceValue(reference.type) !== 'REPS'
  ) {
    return false;
  }
  const wbtype = normalizeReferenceValue(reference.wbtype);
  return (
    wbtype?.startsWith('FUGR/') === true ||
    functionGroupIncludeFromUri(reference.uri)
  );
}

/** Classify only the LIMU/REPS variants whose program identity is supported. */
export function resolveProgramRepresentationType(
  reference: TransportObjectOwnerReference,
): ProgramRepresentationType | undefined {
  if (
    normalizeReferenceValue(reference.pgmid) !== 'LIMU' ||
    normalizeReferenceValue(reference.type) !== 'REPS' ||
    isClassOwnedRepsReference(reference) ||
    isFunctionGroupRepsReference(reference)
  ) {
    return undefined;
  }

  const wbtype = normalizeReferenceValue(reference.wbtype);
  if (wbtype === undefined || wbtype === 'PROG' || wbtype === 'PROG/P') {
    return 'PROG';
  }
  if (wbtype === 'PROG/I' || wbtype === 'INCL') {
    return 'PROG/I';
  }
  return undefined;
}

/** Class-part CTS owner fields carry the class name first: a 30-character
 * padded field (`CLASS==============================CCIMP` or the padded
 * `CLASS==============================METHOD` form) or the short
 * `CLASS->METHOD` pair. Everything from the `->` separator onward is method
 * identity, and trailing `=` padding is field filler, not owner identity. */
function trimOwnerPadding(ownerField: string | undefined): string | undefined {
  if (ownerField === undefined) return undefined;

  let end = ownerField.length;
  while (end > 0) {
    const character = ownerField.charAt(end - 1);
    if (character !== '=' && character.trim().length > 0) break;
    end -= 1;
  }

  return ownerField.slice(0, end);
}

/** Normalize one class-part owner field: optionally bound the padded field
 * to its first 30 characters, strip trailing `=` padding and whitespace,
 * uppercase, and accept only clean SAP identifiers of at most 30 characters
 * — anything else is malformed evidence and fails closed. */
function normalizeClassOwner(
  ownerField: string | undefined,
  bounded: boolean,
): string | undefined {
  const field = bounded ? ownerField?.slice(0, 30) : ownerField;
  const candidate = normalizeReferenceValue(trimOwnerPadding(field));
  return validSapIdentifier(candidate) && candidate.length <= 30
    ? candidate
    : undefined;
}

function classNameFromTransportName(
  name: string | undefined,
  type: string,
): string | undefined {
  if (type === 'METH') {
    // The `->METHOD` tail is method identity: split it off BEFORE bounding
    // the padded class field to 30 characters, so a 29-character class keeps
    // its full `->` separator instead of a dangling `-`.
    return normalizeClassOwner(name?.split('->', 1)[0], true);
  }
  // Non-METH class parts never carry a `->` separator: a malformed row fails
  // closed instead of silently losing method identity.
  if (name?.includes('->')) return undefined;
  return normalizeClassOwner(name, type === 'CINC');
}

/** Resolve a LIMU class component to the complete CLAS repository owner. */
export function resolveClassComponentOwnerName(
  reference: TransportObjectOwnerReference,
): string | undefined {
  if (isClassOwnedRepsReference(reference)) {
    return classNameFromUri(reference.uri);
  }

  const component = getClassComponentType(reference);
  if (
    !component ||
    !hasMatchingWorkbenchType(reference.wbtype, component.wbtype)
  ) {
    return undefined;
  }

  // An explicit URI is authoritative: when it is present but unsafe or not a
  // class URI, the row fails closed instead of falling back to the CTS name.
  const uri = reference.uri?.trim();
  if (uri) return classNameFromUri(uri);
  return classNameFromTransportName(reference.name, component.type);
}
