/**
 * Narrow transaction evidence helpers.
 *
 * The raw navigation response may supply only an untrusted activation hint.
 * Typed evidence must come from the host's verified transaction read port;
 * these helpers never derive AFF or consistency proof from response bodies.
 */

import { XMLValidator } from 'fast-xml-parser';
import {
  validateTransactionAffV1,
  type TransactionMetadataResponse,
} from '@abapify/adt-contracts';
import { localXmlName, namespacePreservingRootElement } from './xml-root';
import type {
  ReadVerifiedTransactionFn,
  VerifiedTransactionSnapshot,
} from './types';

const BLUE_SOURCE_NAMESPACE = 'http://www.sap.com/wbobj/blue';
const ADT_CORE_NAMESPACE = 'http://www.sap.com/adt/core';
const TRANSACTION_TYPE = 'TRAN/T';
const SOURCE_RELATION = 'http://www.sap.com/adt/relations/source';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

interface RootNamespaceInput {
  readonly rootValue: Record<string, unknown>;
  readonly namespace: string;
}

interface RootNameNamespaceInput extends RootNamespaceInput {
  readonly rootName: string;
}

function rootHasNamespace(input: RootNameNamespaceInput): boolean {
  const separator = input.rootName.indexOf(':');
  const attribute =
    separator === -1
      ? '@_xmlns'
      : `@_xmlns:${input.rootName.slice(0, separator)}`;
  return input.rootValue[attribute] === input.namespace;
}

interface NamespacedAttributeInput extends RootNamespaceInput {
  readonly localName: string;
}

function namespacedAttributeValue(input: NamespacedAttributeInput): unknown {
  for (const [key, value] of Object.entries(input.rootValue)) {
    if (!key.startsWith('@_')) continue;
    const attributeName = key.slice('@_'.length);
    const separator = attributeName.indexOf(':');
    if (separator === -1) continue;
    const prefix = attributeName.slice(0, separator);
    if (
      attributeName.slice(separator + 1) === input.localName &&
      input.rootValue[`@_xmlns:${prefix}`] === input.namespace
    ) {
      return value;
    }
  }
  return undefined;
}

/**
 * Extract the untrusted transaction object-name hint used to decide whether
 * the optional service read is relevant. A successful hint is not typed
 * evidence by itself.
 */
export function transactionMetadataNameHint(xml: string): string | undefined {
  if (XMLValidator.validate(xml) !== true) return undefined;
  const root = namespacePreservingRootElement(xml);
  if (!root || localXmlName(root.name) !== 'blueSource') return undefined;
  if (
    !rootHasNamespace({
      rootName: root.name,
      rootValue: root.value,
      namespace: BLUE_SOURCE_NAMESPACE,
    })
  ) {
    return undefined;
  }

  const attributeInput = {
    rootValue: root.value,
    namespace: ADT_CORE_NAMESPACE,
  };
  const name = namespacedAttributeValue({
    ...attributeInput,
    localName: 'name',
  });
  const type = namespacedAttributeValue({
    ...attributeInput,
    localName: 'type',
  });
  if (!nonEmptyString(name) || type !== TRANSACTION_TYPE) return undefined;
  return name;
}

function serverRelativeUrl(input: string): URL | undefined {
  if (!input.startsWith('/') || input.startsWith('//')) return undefined;
  if (input.includes('?') || input.includes('#')) return undefined;
  try {
    return new URL(input, 'https://adt.invalid');
  } catch {
    return undefined;
  }
}

function decodedLowercaseSegment(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return undefined;
  }
}

function serverRelativePathSegments(input: string): string[] | undefined {
  const url = serverRelativeUrl(input);
  if (!url) return undefined;
  if (url.search || url.hash) return undefined;
  return url.pathname.split('/');
}

function sameCollectionSegments(
  currentSegments: readonly string[],
  canonicalSegments: readonly string[],
): boolean {
  if (currentSegments.length !== canonicalSegments.length) return false;
  if (canonicalSegments.length < 2) return false;
  return canonicalSegments
    .slice(0, -1)
    .every((segment, index) => currentSegments[index] === segment);
}

function sameFinalObjectSegment(
  currentSegments: readonly string[],
  canonicalSegments: readonly string[],
): boolean {
  const currentObject = decodedLowercaseSegment(
    currentSegments[currentSegments.length - 1],
  );
  const canonicalObject = decodedLowercaseSegment(
    canonicalSegments[canonicalSegments.length - 1],
  );
  if (currentObject === undefined || canonicalObject === undefined) {
    return false;
  }
  return currentObject === canonicalObject;
}

/**
 * Compare a navigated server-relative object URL with the service-canonical
 * object URI. Collection segments are exact; the final object segment is
 * decoded as one segment and compared case-insensitively.
 */
export interface TransactionObjectUrlIdentity {
  readonly url: string;
  readonly objectUri: string;
}

export function transactionUrlMatchesObjectUri(
  identity: TransactionObjectUrlIdentity,
): boolean {
  const currentSegments = serverRelativePathSegments(identity.url);
  const canonicalSegments = serverRelativePathSegments(identity.objectUri);
  if (!currentSegments || !canonicalSegments) return false;
  if (!sameCollectionSegments(currentSegments, canonicalSegments)) {
    return false;
  }
  return sameFinalObjectSegment(currentSegments, canonicalSegments);
}

interface ObjectUriNameIdentity {
  readonly objectUri: string;
  readonly name: string;
}

function objectUriHasName(identity: ObjectUriNameIdentity): boolean {
  const segments = serverRelativePathSegments(identity.objectUri);
  const objectSegment = segments?.at(-1);
  if (!objectSegment) return false;
  return decodedLowercaseSegment(objectSegment) === identity.name.toLowerCase();
}

function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.codePointAt(end - 1) === 47) {
    end -= 1;
  }
  return path.slice(0, end);
}

const METADATA_STRING_FIELDS = [
  'description',
  'responsible',
  'version',
  'masterLanguage',
  'language',
  'abapLanguageVersion',
  'createdBy',
  'createdAt',
  'changedBy',
  'changedAt',
] as const;

const LINK_STRING_FIELDS = ['rel', 'type', 'title', 'etag'] as const;

function optionalStrings(
  value: Record<string, unknown>,
  fields: readonly string[],
): boolean {
  return fields.every(
    (field) => value[field] === undefined || typeof value[field] === 'string',
  );
}

function validLinkArray(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  return value.every(
    (link) =>
      isRecord(link) &&
      nonEmptyString(link.href) &&
      optionalStrings(link, LINK_STRING_FIELDS),
  );
}

function validPackageRef(value: unknown): boolean {
  if (value === undefined) return true;
  return (
    isRecord(value) &&
    optionalStrings(value, ['uri', 'type', 'name', 'description'])
  );
}

function validSourceConsistencyLink(link: unknown): boolean {
  return (
    isRecord(link) &&
    link.rel === SOURCE_RELATION &&
    nonEmptyString(link.href) &&
    nonEmptyString(link.etag)
  );
}

function hasSourceConsistencyLink(value: unknown): boolean {
  return Array.isArray(value) && value.some(validSourceConsistencyLink);
}

function validMetadataResponse(
  value: unknown,
): value is TransactionMetadataResponse {
  if (!isRecord(value) || !isRecord(value.blueSource)) return false;
  const metadata = value.blueSource;
  if (!nonEmptyString(metadata.name)) return false;
  if (metadata.type !== TRANSACTION_TYPE) return false;
  if (!optionalStrings(metadata, METADATA_STRING_FIELDS)) return false;
  if (!validPackageRef(metadata.packageRef)) return false;
  if (!validLinkArray(metadata.link)) return false;
  return hasSourceConsistencyLink(metadata.link);
}

/**
 * Validate the runtime shape boundary of host-provided transaction evidence.
 * Validation cannot reproduce the service's response-header consistency check;
 * it merely rejects malformed evidence before rendering. The port contract
 * remains responsible for consistency verification.
 */
export function verifiedTransactionSnapshotOf(
  value: unknown,
): VerifiedTransactionSnapshot | undefined {
  try {
    if (!isRecord(value)) return undefined;
    if (!validMetadataResponse(value.response)) return undefined;
    if (!nonEmptyString(value.collectionUri)) return undefined;
    if (!nonEmptyString(value.objectUri)) return undefined;

    const metadata = value.response.blueSource;
    if (
      !objectUriHasName({
        objectUri: value.objectUri,
        name: metadata.name,
      })
    )
      return undefined;

    const collectionUri = trimTrailingSlashes(value.collectionUri);
    if (!value.objectUri.startsWith(`${collectionUri}/`)) return undefined;

    const source = validateTransactionAffV1(value.source);
    return {
      response: value.response,
      source,
      collectionUri: value.collectionUri,
      objectUri: value.objectUri,
    };
  } catch {
    return undefined;
  }
}

const TRANSACTION_EVIDENCE_TIMEOUT_MS = 5000;

async function bounded<T>(
  work: () => Promise<T>,
  timeoutMs: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([work(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface ReadVerifiedTransactionEvidenceInput {
  url: string;
  xml: string;
  readVerifiedTransaction: ReadVerifiedTransactionFn | undefined;
  timeoutMs?: number;
}

/**
 * Read service-verified transaction evidence for one navigated object. Every
 * failure returns undefined so centralized page selection can use the generic
 * raw-response boundary rather than partial typed trust.
 */
export async function readVerifiedTransactionEvidence({
  url,
  xml,
  readVerifiedTransaction,
  timeoutMs = TRANSACTION_EVIDENCE_TIMEOUT_MS,
}: ReadVerifiedTransactionEvidenceInput): Promise<
  VerifiedTransactionSnapshot | undefined
> {
  if (!readVerifiedTransaction) return undefined;
  const hintedName = transactionMetadataNameHint(xml);
  if (!hintedName) return undefined;

  let candidate: unknown;
  try {
    candidate = await bounded(
      () => readVerifiedTransaction(hintedName),
      timeoutMs,
    );
  } catch {
    return undefined;
  }

  const snapshot = verifiedTransactionSnapshotOf(candidate);
  if (!snapshot) return undefined;
  if (
    snapshot.response.blueSource.name.toUpperCase() !== hintedName.toUpperCase()
  ) {
    return undefined;
  }
  if (
    !transactionUrlMatchesObjectUri({
      url,
      objectUri: snapshot.objectUri,
    })
  ) {
    return undefined;
  }
  return snapshot;
}
