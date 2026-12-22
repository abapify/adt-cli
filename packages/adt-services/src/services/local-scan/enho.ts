/**
 * Evidence-bound ENHO subtype extraction for `adt ls`.
 *
 * This module intentionally reads only local subtype evidence needed for URI
 * generation. It is not a full enhancement-object parser or AFF validator.
 */

import { readFile, stat } from 'node:fs/promises';
import type { Element as XmlElement } from '@xmldom/xmldom';
import { parseXmlDocument } from '@abapify/ts-xsd';
import { getNodeValue, parseTree } from 'jsonc-parser';
import type { Node as JsonNode, ParseError } from 'jsonc-parser';
import {
  normalizeAbapgitObjectName,
  normalizeAffObjectName,
  objectUri,
} from './object-names';

export interface SerializedObjectFileInput {
  fileName: string;
  fullPath: string;
  dir: string;
}

export interface EnhoObjectIdentity {
  uri: string;
  type: 'ENHO';
  name: string;
  path: string;
}

export interface ParsedEnhoFile {
  object?: EnhoObjectIdentity;
  diagnostic?: string;
}

export function affMetadataObjectType(fileName: string): string | undefined {
  const parts = fileName.split('.');
  if (parts.length < 3 || parts.at(-1) !== 'json') {
    return undefined;
  }
  return parts.at(-2)?.toLowerCase();
}

const ENHOXHH_URI_PATH = '/sap/bc/adt/enhancements/enhoxhh';
const ENHOXHB_URI_PATH = '/sap/bc/adt/enhancements/enhoxhb';
const ABAPXML_NAMESPACE = 'http://www.sap.com/abapxml';
const ABAPGIT_TOOL_URI_PATHS = new Map<string, string>([
  ['HOOK_IMPL', ENHOXHH_URI_PATH],
  ['BADI_IMPL', ENHOXHB_URI_PATH],
]);

function relativePath(
  input: Pick<SerializedObjectFileInput, 'fullPath' | 'dir'>,
): string {
  return input.fullPath.replace(`${input.dir}/`, '');
}

function encodedEnhoObject(input: {
  uriPath: string;
  name: string;
  path: string;
}): EnhoObjectIdentity {
  return {
    uri: objectUri({ uriPath: input.uriPath, name: input.name }),
    type: 'ENHO',
    name: input.name,
    path: input.path,
  };
}

function skippedEnho(input: { path: string; reason: string }): ParsedEnhoFile {
  return {
    diagnostic: `Skipping ENHO ${input.path}: ${input.reason}`,
  };
}

function isCompleteObjectName(name: string): boolean {
  return name.trim().length > 0 && !name.endsWith('/');
}

function elementChildren(parent: XmlElement): XmlElement[] {
  const children: XmlElement[] = [];
  for (let index = 0; index < parent.childNodes.length; index += 1) {
    const child = parent.childNodes.item(index);
    if (child?.nodeType === 1) children.push(child as XmlElement);
  }
  return children;
}

interface AbapXmlChildMatch {
  element?: XmlElement;
  duplicate: boolean;
}

function singleAbapXmlChild(
  parent: XmlElement,
  localName: string,
): AbapXmlChildMatch {
  const matches = elementChildren(parent).filter(
    (element) =>
      element.localName === localName &&
      element.namespaceURI === ABAPXML_NAMESPACE,
  );
  return {
    element: matches.length === 1 ? matches[0] : undefined,
    duplicate: matches.length > 1,
  };
}

function isCanonicalAbapGitRoot(root: XmlElement): boolean {
  return root.tagName === 'abapGit' && root.namespaceURI === null;
}

function abapGitRoot(xml: string): XmlElement {
  const root = parseXmlDocument(xml).documentElement;
  if (!root) throw new Error('missing abapGit root element');
  if (!isCanonicalAbapGitRoot(root)) {
    throw new Error('missing abapGit root element');
  }
  return root;
}

interface AbapGitEnvelope {
  values?: XmlElement;
  duplicateEnvelope: boolean;
}

interface AbapGitToolEvidence {
  tools: string[];
  duplicateEnvelope: boolean;
}

function abapGitValues(root: XmlElement): AbapGitEnvelope {
  const abap = singleAbapXmlChild(root, 'abap');
  if (abap.duplicate) return { duplicateEnvelope: true };
  if (!abap.element) return { duplicateEnvelope: false };
  const values = singleAbapXmlChild(abap.element, 'values');
  return {
    values: values.element,
    duplicateEnvelope: values.duplicate,
  };
}

function isToolElement(element: XmlElement): boolean {
  return element.tagName === 'TOOL' && element.namespaceURI === null;
}

function directToolValues(values: XmlElement): string[] {
  const tools = elementChildren(values).filter(isToolElement);
  if (tools.length !== 1) return tools.map((tool) => tool.textContent ?? '');
  const [tool] = tools;
  return elementChildren(tool).length === 0 ? [tool.textContent ?? ''] : [];
}

function extractAbapgitEnhoTools(xml: string): AbapGitToolEvidence {
  const envelope = abapGitValues(abapGitRoot(xml));
  return {
    tools: envelope.values ? directToolValues(envelope.values) : [],
    duplicateEnvelope: envelope.duplicateEnvelope,
  };
}

async function missingSourceMetadata(
  input: SerializedObjectFileInput,
  metadataPath: string,
): Promise<ParsedEnhoFile | undefined> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- ENHO scanning intentionally checks a metadata path derived from an evidence file within the operator-selected repository's src tree.
    const metadata = await stat(metadataPath);
    if (metadata.isFile()) return undefined;
  } catch {
    // Missing and unreadable metadata are both fail-closed evidence gaps.
  }
  return skippedEnho({
    path: relativePath(input),
    reason: 'missing or unreadable object metadata',
  });
}

export async function parseAbapgitEnhoFile(
  input: SerializedObjectFileInput,
): Promise<ParsedEnhoFile> {
  const path = relativePath(input);
  const parts = input.fileName.split('.');
  if (parts.length < 3) {
    return skippedEnho({ path, reason: 'invalid object filename' });
  }

  const name = normalizeAbapgitObjectName(parts.slice(0, -2).join('.'));
  if (!isCompleteObjectName(name)) {
    return skippedEnho({ path, reason: 'invalid object filename' });
  }

  let xml: string;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- ENHO parsing intentionally reads an evidence file discovered within the operator-selected repository's src tree.
    xml = await readFile(input.fullPath, 'utf8');
  } catch {
    return skippedEnho({ path, reason: 'unreadable object metadata' });
  }

  let evidence: AbapGitToolEvidence;
  try {
    evidence = extractAbapgitEnhoTools(xml);
  } catch {
    return skippedEnho({ path, reason: 'malformed XML metadata' });
  }

  if (evidence.duplicateEnvelope) {
    return skippedEnho({ path, reason: 'duplicate subtype evidence' });
  }
  const tools = evidence.tools;
  if (tools.length > 1) {
    return skippedEnho({ path, reason: 'duplicate subtype evidence' });
  }
  const tool = tools[0];
  if (!tool) return skippedEnho({ path, reason: 'missing subtype evidence' });

  const uriPath = ABAPGIT_TOOL_URI_PATHS.get(tool);
  if (!uriPath) {
    return skippedEnho({ path, reason: 'unsupported subtype evidence' });
  }
  return { object: encodedEnhoObject({ uriPath, name, path }) };
}

export function isAbapgitEnhoSourceFile(fileName: string): boolean {
  const parts = fileName.split('.');
  const enhoIndex = parts.lastIndexOf('enho');
  return (
    parts.at(-1) === 'abap' &&
    enhoIndex > 0 &&
    enhoIndex < parts.length - 1 &&
    parts.slice(enhoIndex + 1, -1).every((part) => part.length > 0)
  );
}

function abapgitEnhoMetadataPath(sourcePath: string): string {
  const markerIndex = sourcePath.lastIndexOf('.enho.');
  return `${sourcePath.slice(0, markerIndex)}.enho.xml`;
}

export async function parseAbapgitEnhoEvidenceFile(
  input: SerializedObjectFileInput,
): Promise<ParsedEnhoFile | undefined> {
  if (input.fileName.endsWith('.enho.xml')) return parseAbapgitEnhoFile(input);
  if (isAbapgitEnhoSourceFile(input.fileName)) {
    return missingSourceMetadata(
      input,
      abapgitEnhoMetadataPath(input.fullPath),
    );
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isNonBlankString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function isMissingOrArray(value: unknown): boolean {
  return value === undefined || Array.isArray(value);
}

function hasAffHeader(metadata: Record<string, unknown>): boolean {
  const header = asRecord(metadata.header);
  return (
    typeof header?.description === 'string' &&
    typeof header?.originalLanguage === 'string'
  );
}

function isOptionalVersionString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function consistentFormatVersions(
  rootVersion: string | undefined,
  headerVersion: string | undefined,
): boolean {
  return (
    rootVersion === undefined ||
    headerVersion === undefined ||
    rootVersion === headerVersion
  );
}

function affMetadataFormatVersion(
  metadata: Record<string, unknown>,
): string | undefined {
  const rootVersion = metadata.formatVersion;
  const headerVersion = asRecord(metadata.header)?.formatVersion;
  if (!isOptionalVersionString(rootVersion)) return undefined;
  if (!isOptionalVersionString(headerVersion)) return undefined;
  if (!consistentFormatVersions(rootVersion, headerVersion)) return undefined;
  return rootVersion ?? headerVersion;
}

export function hasAffMetadataShape(content: string): boolean {
  try {
    const metadata = asRecord(JSON.parse(content));
    return (
      metadata !== undefined &&
      affMetadataFormatVersion(metadata) !== undefined &&
      hasAffHeader(metadata)
    );
  } catch {
    return false;
  }
}

function isValidAffObjectReference(value: unknown): boolean {
  const reference = asRecord(value);
  return (
    isNonBlankString(reference?.objectType) &&
    isNonBlankString(reference?.objectName)
  );
}

const AFF_LEGACY_V1_ROOT_FIELDS = [
  'enhancementSpot',
  'referencedObjects',
] as const;

function isAffV2SourceCodePlugin(
  metadata: Record<string, unknown>,
  generalInformation: Record<string, unknown>,
): boolean {
  if (generalInformation.kind !== 'sourceCodePlugin') return false;
  if (metadata.badiInformation !== undefined) return false;
  if (metadata.badiImplementations !== undefined) return false;
  if (hasAnyMetadataField(metadata, AFF_LEGACY_V1_ROOT_FIELDS)) return false;
  if (!isMissingOrArray(metadata.sourceCodePlugins)) return false;
  const enhancedObject = asRecord(metadata.enhancedObject);
  return isValidAffObjectReference(enhancedObject?.mainObject);
}

function isAffV2BadiImplementation(
  metadata: Record<string, unknown>,
  generalInformation: Record<string, unknown>,
): boolean {
  if (generalInformation.kind !== 'badiImplementation') return false;
  if (metadata.enhancedObject !== undefined) return false;
  if (metadata.sourceCodePlugins !== undefined) return false;
  if (hasAnyMetadataField(metadata, AFF_LEGACY_V1_ROOT_FIELDS)) return false;
  if (!isMissingOrArray(metadata.badiImplementations)) return false;
  const badiInformation = asRecord(metadata.badiInformation);
  return isNonBlankString(badiInformation?.enhancementSpot);
}

function affV2EnhoUriPath(input: {
  metadata: Record<string, unknown>;
  generalInformation: Record<string, unknown>;
}): string | undefined {
  if (isAffV2SourceCodePlugin(input.metadata, input.generalInformation)) {
    return ENHOXHH_URI_PATH;
  }
  if (isAffV2BadiImplementation(input.metadata, input.generalInformation)) {
    return ENHOXHB_URI_PATH;
  }
  return undefined;
}

const AFF_CURRENT_V1_FORBIDDEN_FIELDS = [
  ...AFF_LEGACY_V1_ROOT_FIELDS,
  'enhancedObject',
  'sourceCodePlugins',
  'badiInformation',
] as const;

const AFF_LEGACY_V1_FORBIDDEN_FIELDS = [
  'generalInformation',
  'enhancedObject',
  'sourceCodePlugins',
  'badiInformation',
] as const;

function hasAnyMetadataField(
  metadata: Record<string, unknown>,
  fields: readonly string[],
): boolean {
  return Object.entries(metadata).some(
    ([field, value]) => value !== undefined && fields.includes(field),
  );
}

function affV1EnhoUriPath(input: {
  metadata: Record<string, unknown>;
  generalInformation: Record<string, unknown>;
}): string | undefined {
  if (!isNonBlankString(input.generalInformation.enhancementSpot)) {
    return undefined;
  }
  if (input.generalInformation.kind !== undefined) return undefined;
  if (!isMissingOrArray(input.metadata.badiImplementations)) return undefined;
  if (hasAnyMetadataField(input.metadata, AFF_CURRENT_V1_FORBIDDEN_FIELDS)) {
    return undefined;
  }
  return ENHOXHB_URI_PATH;
}

function isLegacyAffV1BadiOnly(metadata: Record<string, unknown>): boolean {
  if (!isNonBlankString(metadata.enhancementSpot)) return false;
  if (!Array.isArray(metadata.referencedObjects)) return false;
  if (!isMissingOrArray(metadata.badiImplementations)) return false;
  return !hasAnyMetadataField(metadata, AFF_LEGACY_V1_FORBIDDEN_FIELDS);
}

function affV2MetadataUriPath(
  metadata: Record<string, unknown>,
): string | undefined {
  const generalInformation = asRecord(metadata.generalInformation);
  if (!generalInformation) return undefined;
  return affV2EnhoUriPath({ metadata, generalInformation });
}

function affCurrentV1MetadataUriPath(
  metadata: Record<string, unknown>,
): string | undefined {
  const generalInformation = asRecord(metadata.generalInformation);
  if (!generalInformation) return undefined;
  return affV1EnhoUriPath({ metadata, generalInformation });
}

function affV1MetadataUriPath(
  metadata: Record<string, unknown>,
): string | undefined {
  if (metadata.generalInformation !== undefined) {
    return affCurrentV1MetadataUriPath(metadata);
  }
  return isLegacyAffV1BadiOnly(metadata) ? ENHOXHB_URI_PATH : undefined;
}

function affEnhoUriPath(value: unknown): string | undefined {
  const metadata = asRecord(value);
  if (!metadata || !hasAffHeader(metadata)) return undefined;
  const formatVersion = affMetadataFormatVersion(metadata);
  if (formatVersion === '2') return affV2MetadataUriPath(metadata);
  if (formatVersion === '1') return affV1MetadataUriPath(metadata);
  return undefined;
}
function inspectJsonObjectNode(node: JsonNode, pending: JsonNode[]): boolean {
  const keys = new Set<string>();
  for (const property of node.children ?? []) {
    const [key, value] = property.children ?? [];
    if (key?.type === 'string' && typeof key.value === 'string') {
      if (keys.has(key.value)) return true;
      keys.add(key.value);
    }
    if (value) pending.push(value);
  }
  return false;
}

function hasDuplicateJsonKeys(root: JsonNode): boolean {
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node) continue;
    if (node.type === 'array') pending.push(...(node.children ?? []));
    if (node.type === 'object' && inspectJsonObjectNode(node, pending)) {
      return true;
    }
  }
  return false;
}

class DuplicateJsonKeysError extends Error {}

function parseStrictJson(json: string): unknown {
  const errors: ParseError[] = [];
  const tree = parseTree(json, errors, {
    allowEmptyContent: false,
    allowTrailingComma: false,
    disallowComments: true,
  });
  if (!tree || errors.length > 0) {
    throw new Error('malformed JSON metadata');
  }
  if (hasDuplicateJsonKeys(tree)) throw new DuplicateJsonKeysError();
  return getNodeValue(tree) as unknown;
}

export async function parseAffEnhoFile(
  input: SerializedObjectFileInput,
): Promise<ParsedEnhoFile> {
  const path = relativePath(input);
  const parts = input.fileName.split('.');
  if (parts.length < 3) {
    return skippedEnho({ path, reason: 'invalid object filename' });
  }
  const name = normalizeAffObjectName(parts.slice(0, -2).join('.'));
  if (!isCompleteObjectName(name)) {
    return skippedEnho({ path, reason: 'invalid object filename' });
  }

  let json: string;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- ENHO parsing intentionally reads an evidence file discovered within the operator-selected repository's src tree.
    json = await readFile(input.fullPath, 'utf8');
  } catch {
    return skippedEnho({ path, reason: 'unreadable object metadata' });
  }

  let metadata: unknown;
  try {
    metadata = parseStrictJson(json);
  } catch (error) {
    if (error instanceof DuplicateJsonKeysError) {
      return skippedEnho({ path, reason: 'duplicate subtype evidence' });
    }
    return skippedEnho({ path, reason: 'malformed JSON metadata' });
  }

  const uriPath = affEnhoUriPath(metadata);
  if (!uriPath) {
    return skippedEnho({
      path,
      reason: 'missing or unsupported subtype evidence',
    });
  }
  return { object: encodedEnhoObject({ uriPath, name, path }) };
}

export async function parseAffEnhoEvidenceFile(
  input: SerializedObjectFileInput,
): Promise<ParsedEnhoFile | undefined> {
  if (affMetadataObjectType(input.fileName) === 'enho') {
    return parseAffEnhoFile(input);
  }
  if (input.fileName.endsWith('.enho.abap')) {
    return missingSourceMetadata(
      input,
      `${input.fullPath.slice(0, -'.enho.abap'.length)}.enho.json`,
    );
  }
  return undefined;
}
