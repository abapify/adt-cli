import type { ObjectDescriptor } from './schemas';
import { posix } from 'node:path';
import type { TransportSourceManifestObject } from '@abapify/adk';
import { AdtFlowError } from './types';
import type { FlowObjectIdentity } from './types';

function normalized(value: string): string {
  return value.trim().toUpperCase();
}

export function objectIdentity(
  object: TransportSourceManifestObject,
): FlowObjectIdentity {
  const pgmid = normalized(object.pgmid);
  const normalizedType = normalized(object.type);
  const type =
    normalizedType === 'PROG/PX' || normalizedType === 'CLAS/PX'
      ? normalizedType
      : normalizedType.split('/')[0];
  const name = normalized(object.name);
  const adtType = normalizedType !== type ? normalizedType : undefined;
  return {
    ...object,
    pgmid,
    type,
    name,
    canonical: `${pgmid}/${type}/${name}`,
    ...(adtType ? { adtType } : {}),
  };
}

export function encodeObjectName(name: string): string {
  const normalizedName = normalized(name);
  if (/^[A-Z0-9_$]+$/.test(normalizedName)) {
    return normalizedName.toLowerCase();
  }
  return `~${Buffer.from(normalizedName, 'utf8').toString('base64url')}`;
}

export function objectDescriptorPath(identity: FlowObjectIdentity): string {
  const type = identity.type.toUpperCase();
  const pathType = type.replaceAll('/', '%2F');
  return posix.join(
    '.adt',
    'objects',
    pathType,
    `${encodeObjectName(identity.name)}.${pathType.toLowerCase()}.adt.json`,
  );
}

export function transportDescriptorPath(transport: string): string {
  const normalizedTransport = normalized(transport);
  if (!/^[A-Z0-9]+$/.test(normalizedTransport)) {
    throw new AdtFlowError(
      'invalid_input',
      'Transport identifier contains invalid characters.',
      { transport: normalizedTransport },
    );
  }
  return posix.join('.adt', 'tr', `${normalizedTransport}.json`);
}

/**
 * Normalize a raw SAP Note number to the canonical zero-padded 10-digit form
 * used by `.adt/notes/<note>.json` descriptors. Input may be bare or padded,
 * but must be digits only and greater than zero.
 */
export function normalizeSapNoteNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d{1,10}$/.test(trimmed) || !/[1-9]/.test(trimmed)) {
    throw new AdtFlowError(
      'invalid_input',
      'A SAP Note number must be 1-10 digits and greater than zero.',
      { note: raw },
    );
  }
  return trimmed.padStart(10, '0');
}

/** Public SAP Note URL for a note number, without leading zeros. */
export function sapNoteUrl(noteNumber: string): string {
  const note = normalizeSapNoteNumber(noteNumber);
  return `https://me.sap.com/notes/${note.replace(/^0+/, '')}`;
}

/** Repository path of the metadata-only descriptor for one SAP Note. */
export function noteDescriptorPath(noteNumber: string): string {
  return posix.join(
    '.adt',
    'notes',
    `${normalizeSapNoteNumber(noteNumber)}.json`,
  );
}

export function createTombstoneDescriptor(
  identity: FlowObjectIdentity,
  previous: ObjectDescriptor | undefined,
  configDigest: string,
  formatDigest: string,
): ObjectDescriptor {
  return {
    schemaVersion: 1,
    formatVersion: 1,
    identity: {
      canonical: identity.canonical,
      pgmid: identity.pgmid,
      type: identity.type,
      name: identity.name,
    },
    state: 'deleted',
    packagePath: previous?.packagePath ?? [],
    selections: [],
    ownedFiles: [],
    configDigest,
    formatDigest,
  };
}
