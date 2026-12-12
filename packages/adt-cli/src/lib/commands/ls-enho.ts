/**
 * Evidence-bound ENHO subtype extraction for `adt ls`.
 *
 * This module intentionally reads only local subtype evidence needed for URI
 * generation. It is not a full enhancement-object parser or AFF validator.
 */

import { readFile, stat } from 'node:fs/promises';
import { DOMParser, onErrorStopParsing } from '@xmldom/xmldom';
import type { Element as XmlElement } from '@xmldom/xmldom';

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
    uri: `${input.uriPath}/${encodeURIComponent(input.name.toLowerCase())}`,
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

function firstAbapXmlChild(
  parent: XmlElement,
  localName: string,
): XmlElement | undefined {
  return elementChildren(parent).find(
    (element) =>
      element.localName === localName &&
      element.namespaceURI === ABAPXML_NAMESPACE,
  );
}

function parseAbapgitXml(xml: string) {
  const xmlWithoutBom = xml.startsWith('\ufeff') ? xml.slice(1) : xml;
  return new DOMParser({
    onError: onErrorStopParsing,
  }).parseFromString(xmlWithoutBom, 'text/xml');
}

function isCanonicalAbapGitRoot(root: XmlElement): boolean {
  return root.tagName === 'abapGit' && root.namespaceURI === null;
}

function abapGitRoot(xml: string): XmlElement {
  const root = parseAbapgitXml(xml).documentElement;
  if (!root) throw new Error('missing abapGit root element');
  if (!isCanonicalAbapGitRoot(root)) {
    throw new Error('missing abapGit root element');
  }
  return root;
}

function abapGitValues(root: XmlElement): XmlElement | undefined {
  const abap = firstAbapXmlChild(root, 'abap');
  if (!abap) return undefined;
  return firstAbapXmlChild(abap, 'values');
}

function isDirectToolElement(element: XmlElement): boolean {
  return (
    element.tagName === 'TOOL' &&
    element.namespaceURI === null &&
    elementChildren(element).length === 0
  );
}

function directToolValues(values: XmlElement): string[] {
  return elementChildren(values)
    .filter(isDirectToolElement)
    .map((element) => element.textContent ?? '');
}

function extractAbapgitEnhoTools(xml: string): string[] {
  const values = abapGitValues(abapGitRoot(xml));
  if (!values) return [];
  return directToolValues(values);
}

async function missingSourceMetadata(
  input: SerializedObjectFileInput,
  metadataPath: string,
): Promise<ParsedEnhoFile | undefined> {
  try {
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

  const name = parts.slice(0, -2).join('.').toUpperCase().replace(/#/g, '/');
  if (!isCompleteObjectName(name)) {
    return skippedEnho({ path, reason: 'invalid object filename' });
  }

  let tools: string[];
  try {
    tools = extractAbapgitEnhoTools(await readFile(input.fullPath, 'utf8'));
  } catch {
    return skippedEnho({ path, reason: 'malformed XML metadata' });
  }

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
    parts[parts.length - 1] === 'abap' &&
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

export function hasAffMetadataShape(content: string): boolean {
  try {
    const metadata = asRecord(JSON.parse(content));
    return (
      metadata !== undefined &&
      typeof metadata.formatVersion === 'string' &&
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

function isAffV2SourceCodePlugin(
  metadata: Record<string, unknown>,
  generalInformation: Record<string, unknown>,
): boolean {
  if (generalInformation.kind !== 'sourceCodePlugin') return false;
  if (metadata.badiInformation !== undefined) return false;
  if (metadata.badiImplementations !== undefined) return false;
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
  'enhancementSpot',
  'referencedObjects',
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
  return fields.some((field) => metadata[field] !== undefined);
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
  if (metadata.formatVersion === '2') return affV2MetadataUriPath(metadata);
  if (metadata.formatVersion === '1') return affV1MetadataUriPath(metadata);
  return undefined;
}

function normalizeAffObjectName(fileNameName: string): string {
  const namespaced = /^\(([^)]+)\)(.+)$/.exec(fileNameName);
  if (!namespaced) return fileNameName.toUpperCase();
  return `/${namespaced[1]}/${namespaced[2]}`.toUpperCase();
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

  let metadata: unknown;
  try {
    metadata = JSON.parse(await readFile(input.fullPath, 'utf8'));
  } catch {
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
  if (input.fileName.endsWith('.enho.json')) return parseAffEnhoFile(input);
  if (input.fileName.endsWith('.enho.abap')) {
    return missingSourceMetadata(
      input,
      `${input.fullPath.slice(0, -'.enho.abap'.length)}.enho.json`,
    );
  }
  return undefined;
}
