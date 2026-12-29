/**
 * SRVB (RAP Service Binding) object handler for abapGit format
 *
 * Unlike BDEF/SRVD, SRVB is **metadata-only** — there is no source text.
 * Supports BOTH formats:
 *   - Legacy XML (default): `<name>.srvb.xml` with SKEY + BINDING block
 *   - AFF JSON:             `<name>.srvb.json` with formatVersion + header
 *
 * File layout (legacy):
 *   src/zui_foo.srvb.xml     — metadata only
 *
 * File layout (AFF):
 *   src/zui_foo.srvb.json    — metadata only
 *
 * The AFF output must validate against the official `srvb-v1.json` schema:
 * required top-level `bindingType` (1..30), `bindingTypeCategory`
 * (`ui | webApi`) and `services` with complete name/version rows, so missing
 * or unmappable evidence fails closed instead of emitting schema-invalid
 * JSON. Mirrors the minimal-block approach used by
 * zcl_abapgit_object_srvb (abapGit upstream serialiser).
 */

import {
  FormatMaterializationError,
  type FormatSerializeOptions,
} from '@abapify/adt-plugin';
import { srvb } from '../../../schemas/generated';
import { createHandler, type SerializedFile, unwrapData } from '../base';
import { buildAffJson } from '../source-resolver';
import { encodeAffObjectName } from '../../filename-parser';
import { abapLangVerToAdt, sapLangToIso } from '../lang';

/** Structural subset of the serialize context the helpers consume. */
interface SerializeContext {
  getObjectName(object: unknown): string;
  fileExtension: string;
  createFile(path: string, content: string): SerializedFile;
  toAbapGitXml(object: unknown): string;
}

/**
 * Structural input the SRVB handler accepts: an ADK-loaded payload carrier
 * (`dataSync`, unwrapped by `unwrapData`) or the flat wire object itself.
 * Evidence fields stay `unknown` — every consumed value is validated at
 * runtime and unmappable evidence fails closed, so the handler never trusts
 * the wire shape (coding guidelines: no undocumented `any`).
 */
export interface SrvbHandlerInput {
  name: string;
  /** ADK-loaded payload carrier; `unwrapData` reads the fields from it. */
  dataSync?: unknown;
  description?: unknown;
  originalLanguage?: unknown;
  masterLanguage?: unknown;
  language?: unknown;
  abapLanguageVersion?: unknown;
  bindingType?: unknown;
  bindingVersion?: unknown;
  bindingTypeCategory?: unknown;
  binding?: {
    type?: unknown;
    version?: unknown;
    category?: unknown;
  };
  services?: unknown;
}

/** srvb-v1.json bindingTypeCategory enum values. */
type AffBindingTypeCategory = 'ui' | 'webApi';

/** One srvb-v1.json service version row (all required fields evidenced). */
interface AffServiceVersion {
  serviceVersion: string;
  serviceBuildVersion?: string;
  serviceDefinition: string;
}

/** One srvb-v1.json service row (name + versions both required). */
interface AffService {
  name: string;
  versions: AffServiceVersion[];
}

interface AffBindingEvidence {
  description: string;
  originalLanguage: string;
  abapLanguageVersion: string | undefined;
  bindingType: string;
  bindingTypeCategory: AffBindingTypeCategory;
  services: AffService[];
}

const BINDING_TYPE_CATEGORY_UI = new Set([
  '0',
  'ui',
  'odata_v4_ui',
  'odata_v2_ui',
]);

const BINDING_TYPE_CATEGORY_WEB_API = new Set([
  '1',
  'webapi',
  'web_api',
  'odata_v4_web_api',
  'odata_v2_web_api',
]);

const AFF_ABAP_LANGUAGE_VERSIONS = new Set([
  'standard',
  'keyUser',
  'cloudDevelopment',
]);

const AFF_BINDING_TYPE_MAX_LENGTH = 30;
const AFF_DESCRIPTION_MAX_LENGTH = 60;
const AFF_ORIGINAL_LANGUAGE_MIN_LENGTH = 2;
const AFF_SERVICE_NAME_MAX_LENGTH = 40;
const AFF_SERVICE_VERSION_MAX_LENGTH = 24;
const AFF_SERVICE_DEFINITION_MAX_LENGTH = 30;
const AFF_SERVICE_BUILD_VERSION_MAX_LENGTH = 10;
const SERVICE_BUILD_VERSION_PATTERN = /^[0-9]+$/;

// SRVB is not derived from AdkObject: the handler declares the structural
// wire shape it consumes instead of casting through `any`.
export const serviceBindingHandler = createHandler<
  SrvbHandlerInput,
  typeof srvb
>('SRVB', {
  schema: srvb,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_SRVB',
  serializer_version: 'v1.0.0',

  toAbapGit: (raw) => {
    const obj = unwrapData<SrvbHandlerInput>(raw);
    return {
      SKEY: {
        TYPE: 'SRVB',
        NAME: String(obj?.name ?? '').toUpperCase(),
      },
      BINDING: evidencedBindingValues(obj),
    };
  },

  fromAbapGit: ({ SKEY, BINDING }) => ({
    name: String(SKEY?.NAME ?? '').toUpperCase(),
    // Preserve binding metadata for round-trip when evidenced in BINDING.
    ...optionalBindingField(BINDING?.TYPE, 'bindingType'),
    ...optionalBindingField(BINDING?.VERSION, 'bindingVersion'),
    ...optionalBindingField(BINDING?.CATEGORY, 'bindingTypeCategory'),
  }),

  fromAffJson: (json) => {
    const record = json as {
      header?: {
        description?: string;
        originalLanguage?: string;
        abapLanguageVersion?: string;
      };
      // srvb-v1.json top-level fields
      bindingType?: string;
      bindingTypeCategory?: string;
      services?: unknown[];
      // Legacy nested envelope (round-trip compatibility)
      binding?: {
        bindingType?: string;
        bindingTypeCategory?: string;
        services?: unknown[];
      };
    };
    const header = record?.header;
    const binding = record?.binding;
    return {
      // Filename-derived name (injected by deserializer)
      name: '',
      description: header?.description,
      originalLanguage: header?.originalLanguage,
      abapLanguageVersion: header?.abapLanguageVersion,
      // Preserve binding metadata for round-trip
      bindingType: record?.bindingType ?? binding?.bindingType,
      bindingTypeCategory:
        record?.bindingTypeCategory ?? binding?.bindingTypeCategory,
      services: record?.services ?? binding?.services,
    };
  },

  // Metadata-only: emit either .xml (legacy) or .json (AFF) depending on format option.
  serialize(
    object,
    ctx,
    options?: FormatSerializeOptions,
  ): Promise<SerializedFile[]> {
    rejectExplicitSources(options);
    if (options?.format === 'aff') {
      return affSerialize(object, ctx as SerializeContext);
    }
    return xmlSerialize(object, ctx as SerializeContext);
  },
});

function unsupportedMaterialization(message: string): never {
  throw new FormatMaterializationError(
    'FORMAT_MATERIALIZATION_UNSUPPORTED',
    message,
  );
}

/** Coerce evidenced values to non-empty trimmed strings; anything that is
 * not a string (including objects from malformed documents) is absent, so
 * `requireBindingType` fails closed instead of serializing `[object Object]`. */
function bindingFieldValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/**
 * BINDING values are evidenced from the loaded binding document only.
 * Never fabricate OData V4 defaults: an OData V2 / WebAPI / INA / SQL
 * binding must not serialize as `odataV4`/`4`/`odata_v4_ui`.
 */
function evidencedBindingValues(obj: SrvbHandlerInput): Record<string, string> {
  const type = bindingFieldValue(obj?.binding?.type ?? obj?.bindingType);
  const version = bindingFieldValue(
    obj?.binding?.version ?? obj?.bindingVersion,
  );
  const category = bindingFieldValue(
    obj?.binding?.category ?? obj?.bindingTypeCategory,
  );
  return {
    ...(type !== undefined ? { TYPE: type } : {}),
    ...(version !== undefined ? { VERSION: version } : {}),
    ...(category !== undefined ? { CATEGORY: category } : {}),
  };
}

function optionalBindingField(
  value: unknown,
  key: string,
): Record<string, string> {
  const text = bindingFieldValue(value);
  return text === undefined ? {} : { [key]: text };
}

/** SRVB is metadata-only: explicit source components are a caller bug. */
function rejectExplicitSources(
  options: FormatSerializeOptions | undefined,
): void {
  const sourceKeys = Object.keys(options?.sources ?? {});
  if (sourceKeys.length > 0) {
    throw new FormatMaterializationError(
      'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      'The SRVB format handler does not serialize source components.',
    );
  }
}

function xmlSerialize(
  object: SrvbHandlerInput,
  ctx: SerializeContext,
): Promise<SerializedFile[]> {
  const objectName = ctx.getObjectName(object);
  const xmlContent = ctx.toAbapGitXml(object);
  return Promise.resolve([
    ctx.createFile(`${objectName}.${ctx.fileExtension}.xml`, xmlContent),
  ]);
}

function affSerialize(
  object: SrvbHandlerInput,
  ctx: SerializeContext,
): Promise<SerializedFile[]> {
  // AFF filenames encode namespaced names as `(ns)name` — never the
  // legacy `#ns#` escaping that ctx.getObjectName applies.
  const unwrapped = unwrapData<SrvbHandlerInput>(object);
  const aff = affBindingEvidence(unwrapped);
  const jsonContent = buildAffJson(
    aff.description,
    aff.originalLanguage,
    aff.abapLanguageVersion,
    {
      bindingType: aff.bindingType,
      bindingTypeCategory: aff.bindingTypeCategory,
      services: aff.services,
    },
  );
  return Promise.resolve([
    ctx.createFile(
      `${encodeAffObjectName(String(object?.name ?? ''))}.${ctx.fileExtension}.json`,
      jsonContent,
    ),
  ]);
}

/** Collect and validate every srvb-v1.json-required AFF field, fail closed. */
function affBindingEvidence(unwrapped: SrvbHandlerInput): AffBindingEvidence {
  return {
    description: affDescription(unwrapped),
    originalLanguage: affOriginalLanguage(unwrapped),
    abapLanguageVersion: affAbapLanguageVersion(unwrapped),
    bindingType: requireBindingType(unwrapped),
    bindingTypeCategory: requireBindingTypeCategory(unwrapped),
    services: requireAffServices(unwrapped?.services),
  };
}

function affDescription(unwrapped: SrvbHandlerInput): string {
  const description = String(unwrapped?.description ?? unwrapped?.name ?? '');
  if (description.length > AFF_DESCRIPTION_MAX_LENGTH) {
    return unsupportedMaterialization(
      `SRVB AFF header.description exceeds the srvb-v1.json maxLength of ${AFF_DESCRIPTION_MAX_LENGTH}.`,
    );
  }
  return description;
}

function affOriginalLanguage(unwrapped: SrvbHandlerInput): string {
  const candidates = [
    unwrapped?.originalLanguage,
    unwrapped?.masterLanguage,
    unwrapped?.language,
  ];
  const evidenced = candidates.find(
    (value) => typeof value === 'string' && value.trim() !== '',
  );
  const normalized = sapLangToIso(
    String(evidenced ?? 'en').trim(),
  ).toLowerCase();
  if (normalized.length < AFF_ORIGINAL_LANGUAGE_MIN_LENGTH) {
    return unsupportedMaterialization(
      `SRVB AFF header.originalLanguage must be at least ${AFF_ORIGINAL_LANGUAGE_MIN_LENGTH} characters for srvb-v1.json.`,
    );
  }
  return normalized;
}

function affAbapLanguageVersion(
  unwrapped: SrvbHandlerInput,
): string | undefined {
  const raw = unwrapped?.abapLanguageVersion;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return undefined;
  }
  const normalized = abapLangVerToAdt(String(raw));
  if (!isAffAbapLanguageVersion(normalized)) {
    return unsupportedMaterialization(
      'SRVB abapLanguageVersion must map onto standard | keyUser | cloudDevelopment for srvb-v1.json.',
    );
  }
  return normalized;
}

function isAffAbapLanguageVersion(
  value: string | undefined,
): value is 'standard' | 'keyUser' | 'cloudDevelopment' {
  return value !== undefined && AFF_ABAP_LANGUAGE_VERSIONS.has(value);
}

function requireBindingType(unwrapped: SrvbHandlerInput): string {
  const value = bindingFieldValue(
    unwrapped?.binding?.type ?? unwrapped?.bindingType,
  );
  if (value === undefined) {
    return unsupportedMaterialization(
      'SRVB AFF metadata requires an evidenced bindingType; blank or missing binding type cannot be materialized as schema-valid srvb-v1.json.',
    );
  }
  if (value.length > AFF_BINDING_TYPE_MAX_LENGTH) {
    return unsupportedMaterialization(
      `SRVB bindingType exceeds the srvb-v1.json maxLength of ${AFF_BINDING_TYPE_MAX_LENGTH}.`,
    );
  }
  return value;
}

function requireBindingTypeCategory(
  unwrapped: SrvbHandlerInput,
): AffBindingTypeCategory {
  const category = normalizeBindingTypeCategory(
    unwrapped?.binding?.category ?? unwrapped?.bindingTypeCategory,
  );
  if (category === undefined) {
    return unsupportedMaterialization(
      'SRVB AFF metadata requires bindingTypeCategory to map onto the srvb-v1.json enum (ui | webApi).',
    );
  }
  return category;
}

/**
 * Map the ADT binding category evidence onto the srvb-v1.json enum.
 * Comparison is case-insensitive (`webApi`, `webapi`, `web_api` all map to
 * `webApi`); unmappable evidence fails closed in AFF mode.
 */
function normalizeBindingTypeCategory(
  value: unknown,
): AffBindingTypeCategory | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (BINDING_TYPE_CATEGORY_UI.has(normalized)) return 'ui';
  if (BINDING_TYPE_CATEGORY_WEB_API.has(normalized)) return 'webApi';
  return undefined;
}

function requireAffServices(entries: unknown): AffService[] {
  if (entries === undefined || entries === null) return [];
  if (!Array.isArray(entries)) {
    return unsupportedMaterialization(
      'SRVB AFF services evidence must be an array for srvb-v1.json.',
    );
  }
  return entries.map(affServiceRow);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function affServiceRow(entry: unknown): AffService {
  const record = asRecord(entry);
  if (!record) {
    return unsupportedMaterialization('SRVB services entry must be an object.');
  }
  return {
    name: requireServiceName(record),
    versions: requireServiceVersions(record),
  };
}

function requireServiceName(record: Record<string, unknown>): string {
  const value = record['name'];
  if (typeof value !== 'string' || value.trim() === '') {
    return unsupportedMaterialization(
      'SRVB services entry requires a non-empty name.',
    );
  }
  if (value.length > AFF_SERVICE_NAME_MAX_LENGTH) {
    return unsupportedMaterialization(
      `SRVB service name exceeds the srvb-v1.json maxLength of ${AFF_SERVICE_NAME_MAX_LENGTH}.`,
    );
  }
  return value;
}

function requireServiceVersions(
  record: Record<string, unknown>,
): AffServiceVersion[] {
  if (Array.isArray(record['versions'])) {
    return (record['versions'] as unknown[]).map(affNormalizedVersionRow);
  }
  if (Array.isArray(record['content'])) {
    return (record['content'] as unknown[]).map(affWireVersionRow);
  }
  return unsupportedMaterialization(
    'SRVB services entry requires a versions array (or srvb:services content rows).',
  );
}

function affNormalizedVersionRow(row: unknown): AffServiceVersion {
  const record = asRecord(row);
  if (!record) {
    return unsupportedMaterialization(
      'SRVB service version row must be an object.',
    );
  }
  const serviceVersion = requireVersionField(
    record,
    'serviceVersion',
    AFF_SERVICE_VERSION_MAX_LENGTH,
  );
  const serviceDefinition = requireVersionField(
    record,
    'serviceDefinition',
    AFF_SERVICE_DEFINITION_MAX_LENGTH,
  );
  const serviceBuildVersion = optionalServiceBuildVersion(
    record['serviceBuildVersion'],
  );
  return {
    serviceVersion,
    serviceDefinition,
    ...(serviceBuildVersion !== undefined ? { serviceBuildVersion } : {}),
  };
}

function affWireVersionRow(row: unknown): AffServiceVersion {
  const record = asRecord(row);
  if (!record) {
    return unsupportedMaterialization(
      'SRVB service content row must be an object.',
    );
  }
  const definition = asRecord(record['serviceDefinition']);
  return affNormalizedVersionRow({
    serviceVersion: record['version'],
    serviceBuildVersion: record['buildVersion'],
    serviceDefinition: definition?.['name'],
  });
}

function requireVersionField(
  record: Record<string, unknown>,
  key: string,
  maxLength: number,
): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return unsupportedMaterialization(
      `SRVB service version '${key}' is required and must be a non-empty string.`,
    );
  }
  if (value.length > maxLength) {
    return unsupportedMaterialization(
      `SRVB service version '${key}' exceeds the srvb-v1.json maxLength of ${maxLength}.`,
    );
  }
  return value;
}

function optionalServiceBuildVersion(value: unknown): string | undefined {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }
  const text = String(value);
  if (
    !SERVICE_BUILD_VERSION_PATTERN.test(text) ||
    text.length > AFF_SERVICE_BUILD_VERSION_MAX_LENGTH
  ) {
    return unsupportedMaterialization(
      'SRVB serviceBuildVersion must match ^[0-9]+$ with at most 10 digits.',
    );
  }
  return text;
}
