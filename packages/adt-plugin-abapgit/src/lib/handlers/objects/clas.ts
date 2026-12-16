/**
 * Class (CLAS) object handler for abapGit format
 */

import {
  FormatMaterializationError,
  type FormatSerializeOptions,
} from '@abapify/adt-plugin';
import { AdkClass, type ClassIncludeType } from '../adk';
import { clas, type InferAbapGitType } from '../../../schemas/generated';
import {
  createHandler,
  type HandlerObject,
  type SerializedFile,
} from '../base';
import { formatAbapGitXml } from '../xml-format';
import {
  buildClasTpoolItems,
  entrySentinel,
  parseExistingClasTpool,
  restoreEntryValues,
  tpoolValues,
  type ClasTpoolItem,
} from './tpool';
import {
  sapLangToIso,
  isoToSapLang,
  abapLangVerToAdt,
  abapLangVerFromAdt,
} from '../lang';

/**
 * Map ADK ClassIncludeType to abapGit file suffix convention (`main` has
 * none). Used for serialization (SAP → Git).
 */
export const ABAPGIT_SUFFIX = new Map<ClassIncludeType, string | undefined>([
  ['main', undefined],
  ['definitions', 'locals_def'],
  ['implementations', 'locals_imp'],
  ['localtypes', 'locals_types'],
  ['macros', 'macros'],
  ['testclasses', 'testclasses'],
]);

/**
 * Reverse mapping: abapGit file suffix to ADK source key
 * Derived from ABAPGIT_SUFFIX to avoid duplication
 */
const SUFFIX_TO_SOURCE_KEY = Object.fromEntries(
  [...ABAPGIT_SUFFIX.entries()].flatMap(([key, suffix]) =>
    suffix !== undefined ? [[suffix, key]] : [],
  ),
) as Record<string, ClassIncludeType>;

/**
 * Map ADT category enum → abapGit numeric code
 * SAP ADT returns string names, abapGit uses numeric codes from SEOCLASSDF-CATEGORY
 */
const CATEGORY_FROM_ADT = new Map<string, string>([
  ['generalObjectType', '00'],
  ['exitClass', '01'],
  ['testClass', '02'],
  ['areaClass', '03'],
  ['factoryClass', '04'],
  ['persistentClass', '30'],
  ['exceptionClass', '40'],
  ['bspClass', '60'],
  ['staticTypedLcpClass', '70'],
  ['behaviorPool', '80'],
  ['rfcProxyClass', '90'],
  ['entityEventHandler', '100'],
  ['communicationConnectionClass', '110'],
]);

/** Map visibility to EXPOSURE code (ADK → abapGit) */
const VISIBILITY_TO_EXPOSURE = new Map<string, string>([
  ['private', '0'],
  ['protected', '1'],
  ['public', '2'],
]);

/** Reverse mapping: EXPOSURE code to visibility (abapGit → ADK) */
const EXPOSURE_TO_VISIBILITY = new Map<
  string,
  'private' | 'protected' | 'public'
>(
  [...VISIBILITY_TO_EXPOSURE.entries()].map(([visibility, code]) => [
    code,
    visibility as 'private' | 'protected' | 'public',
  ]),
);

/** Source components the CLAS handler can map in explicit-source mode. */
const CLAS_SOURCE_KEYS = new Set([
  'main',
  'definitions',
  'implementations',
  'localtypes',
  'macros',
  'testclasses',
  'symbols',
]);

type ClasAbapGitType = InferAbapGitType<typeof clas>;

/**
 * Serialize options extended with the flow-supplied content of the object's
 * existing owned `<name>.clas.xml`, used to preserve `<TPOOL>` text symbols
 * the explicit source selection does not cover.
 */
type ClassSerializeOptions = FormatSerializeOptions & {
  preservedClasXml?: string;
};

/** One ADK class include entry as carried by the class data payload. */
interface ClasIncludeRef {
  includeType?: string;
}

/** Narrow structural view of the ADK class data the handler reads. */
interface ClasDataSync {
  include?: ClasIncludeRef[];
  category?: string;
  visibility?: string;
  language?: string;
  description?: string;
  final?: boolean;
  abstract?: boolean;
  sharedMemoryEnabled?: boolean;
  fixPointArithmetic?: boolean;
  abapLanguageVersion?: string;
  hasTests?: boolean;
  withUnitTests?: boolean;
  superClassRef?: { name?: string };
  messageClassRef?: { name?: string };
}

function clasDataSync(cls: HandlerObject): ClasDataSync {
  return (cls as { dataSync?: ClasDataSync }).dataSync ?? {};
}

function clasIncludeType(include: ClasIncludeRef): ClassIncludeType {
  return (include.includeType ?? 'main') as ClassIncludeType;
}

function classToAbapGit(cls: HandlerObject) {
  const data = clasDataSync(cls);
  const includes = data.include ?? [];
  const hasTestClasses =
    includes.some((inc) => clasIncludeType(inc) === 'testclasses') ||
    data.hasTests === true ||
    data.withUnitTests === true;

  // Map ADT category enum to abapGit numeric code, omit default (00)
  const categoryCode =
    CATEGORY_FROM_ADT.get(data.category ?? '') ?? data.category ?? '00';

  // Map visibility to EXPOSURE code, omit default (2 = public)
  const exposureCode =
    VISIBILITY_TO_EXPOSURE.get(data.visibility ?? 'public') ?? '2';

  return {
    VSEOCLASS: {
      // Required
      CLSNAME: cls.name,

      // Basic metadata
      LANGU: isoToSapLang(data.language),
      DESCRIPT: data.description ?? '',
      STATE: '1', // Active

      // Class attributes — omit defaults (abapGit convention)
      CATEGORY: categoryCode !== '00' ? categoryCode : undefined,
      EXPOSURE: exposureCode !== '2' ? exposureCode : undefined,
      CLSFINAL: data.final ? 'X' : undefined,
      CLSABSTRCT: data.abstract ? 'X' : undefined,
      SHRM_ENABLED: data.sharedMemoryEnabled ? 'X' : undefined,

      // Source attributes
      CLSCCINCL: 'X', // Class constructor include
      FIXPT: data.fixPointArithmetic ? 'X' : undefined,
      UNICODE: 'X', // Always true on modern SAP systems

      // References
      REFCLSNAME: data.superClassRef?.name,
      MSG_ID: data.messageClassRef?.name,

      // ABAP language version
      ABAP_LANGUAGE_VERSION: abapLangVerFromAdt(data.abapLanguageVersion),

      // Test classes flag
      ...(hasTestClasses ? { WITH_UNIT_TESTS: 'X' } : {}),
    },
  };
}

function clasSources(cls: HandlerObject) {
  const includeSource = cls as {
    getIncludeSource?: (type: ClassIncludeType) => Promise<string>;
  };
  return (clasDataSync(cls).include ?? []).map((inc) => {
    const includeType = clasIncludeType(inc);
    return {
      suffix: ABAPGIT_SUFFIX.get(includeType),
      // Optional call keeps the receiver: ADK include reads rely on `this`.
      content: Promise.resolve(
        includeSource.getIncludeSource?.(includeType) ?? '',
      ),
    };
  });
}

function clasXml(
  cls: HandlerObject,
  tpool: ClasTpoolItem[] | undefined,
): string {
  const sentinel = entrySentinel();
  const values = {
    ...classToAbapGit(cls),
    ...(tpool ? { TPOOL: tpoolValues(tpool, sentinel) } : {}),
  };
  // The `as unknown as` double cast is the established pattern in this
  // codebase for schema payload literals (see prog.ts).
  const xml = clas.build(
    {
      abap: { version: '1.0', values },
      version: 'v1.0.0',
      serializer: 'LCL_OBJECT_CLAS',
      serializer_version: 'v1.0.0',
    } as unknown as ClasAbapGitType,
    { pretty: true },
  );
  return formatAbapGitXml(
    tpool ? restoreEntryValues(xml, tpool, sentinel) : xml,
  );
}

/** Handler context surface the class serialize helpers need. */
interface ClasSerializeContext {
  getObjectName(object: HandlerObject): string;
  createAbapFile(
    objectName: string,
    content: string,
    suffix?: string,
  ): SerializedFile;
  createFile(
    path: string,
    content: string,
    encoding?: BufferEncoding,
  ): SerializedFile;
  toAbapGitXml(object: HandlerObject): string;
}

function assertClassSourceKeys(sources: Record<string, string>): void {
  for (const key of Object.keys(sources)) {
    if (!CLAS_SOURCE_KEYS.has(key)) {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        `The CLAS format handler cannot map source component "${key}".`,
      );
    }
  }
}

/** Explicit-source inputs for {@link serializeExplicitClass}. */
interface ExplicitClassOptions {
  sources: Record<string, string>;
  preservedClasXml: string | undefined;
  format: string | undefined;
}

function serializeExplicitClass(
  object: HandlerObject,
  ctx: ClasSerializeContext,
  { sources, preservedClasXml, format }: ExplicitClassOptions,
): SerializedFile[] {
  assertClassSourceKeys(sources);
  if (format === 'aff' && 'symbols' in sources) {
    throw new FormatMaterializationError(
      'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      'Class text pools support only legacy abapGit TPOOL output; AFF class text-pool serialization is intentionally unvalidated.',
    );
  }
  const objectName = ctx.getObjectName(object);
  const files: SerializedFile[] = [];
  const sortedEntries = Object.entries(sources).sort(([left], [right]) =>
    left.localeCompare(right, 'en-US'),
  );
  for (const [key, content] of sortedEntries) {
    if (key === 'symbols' || content === undefined) continue;
    files.push(
      ctx.createAbapFile(
        objectName,
        content,
        ABAPGIT_SUFFIX.get(key as ClassIncludeType),
      ),
    );
  }
  // An explicit `symbols` source (even empty) replaces every preserved
  // symbol, so the preserved XML is not parsed at all in that case.
  const preservedItems =
    preservedClasXml === undefined || 'symbols' in sources
      ? []
      : parseExistingClasTpool(preservedClasXml);
  const tpoolItems = buildClasTpoolItems({ sources, preservedItems });
  files.push({
    path: `${objectName}.clas.xml`,
    content: clasXml(object, tpoolItems.length > 0 ? tpoolItems : undefined),
  });
  return files;
}

async function serializeMutableClass(
  object: HandlerObject,
  ctx: ClasSerializeContext,
): Promise<SerializedFile[]> {
  const objectName = ctx.getObjectName(object);
  const resolved = await Promise.all(
    clasSources(object).map(async ({ suffix, content }) => ({
      suffix,
      content: await content,
    })),
  );
  const files = resolved
    .filter(
      (source): source is { suffix: string | undefined; content: string } =>
        Boolean(source.content),
    )
    .map(({ suffix, content }) =>
      ctx.createAbapFile(objectName, content, suffix),
    );
  files.push(
    ctx.createFile(`${objectName}.clas.xml`, ctx.toAbapGitXml(object)),
  );
  return files;
}

export const classHandler = createHandler(AdkClass, {
  schema: clas,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_CLAS',
  serializer_version: 'v1.0.0',

  // Reverse mapping for deserialization (Git → SAP)
  suffixToSourceKey: SUFFIX_TO_SOURCE_KEY,

  toAbapGit: (cls) => classToAbapGit(cls),

  getSources: (cls) => clasSources(cls),

  serialize: async (object, ctx, options) => {
    const clasOptions = options as ClassSerializeOptions | undefined;
    if (clasOptions?.sources !== undefined) {
      return serializeExplicitClass(object, ctx, {
        sources: { ...clasOptions.sources },
        preservedClasXml: clasOptions.preservedClasXml,
        format: clasOptions.format,
      });
    }
    return serializeMutableClass(object, ctx);
  },

  // Git → SAP: Map abapGit values to ADK data (type inferred from AdkClass)
  fromAbapGit: ({ VSEOCLASS }) => ({
    // Required - uppercase for SAP
    name: (VSEOCLASS?.CLSNAME ?? '').toUpperCase(),
    type: 'CLAS/OC', // ADT object type

    // Basic metadata
    description: VSEOCLASS?.DESCRIPT,
    language: sapLangToIso(VSEOCLASS?.LANGU),
    masterLanguage: sapLangToIso(VSEOCLASS?.LANGU),

    // Class attributes
    category: VSEOCLASS?.CATEGORY,
    final: VSEOCLASS?.CLSFINAL === 'X',
    abstract: VSEOCLASS?.CLSABSTRCT === 'X',
    visibility:
      EXPOSURE_TO_VISIBILITY.get(VSEOCLASS?.EXPOSURE ?? '2') ?? 'public',
    sharedMemoryEnabled: VSEOCLASS?.SHRM_ENABLED === 'X',

    // Source attributes
    fixPointArithmetic: VSEOCLASS?.FIXPT === 'X',
    activeUnicodeCheck: VSEOCLASS?.UNICODE === 'X',

    // Test classes flag (preserved for roundtrip when includes are not available)
    withUnitTests: VSEOCLASS?.WITH_UNIT_TESTS === 'X',

    // References (name only - URI resolved by ADK)
    superClassRef: VSEOCLASS?.REFCLSNAME
      ? { name: VSEOCLASS.REFCLSNAME }
      : undefined,
    messageClassRef: VSEOCLASS?.MSG_ID ? { name: VSEOCLASS.MSG_ID } : undefined,

    // ABAP language version
    abapLanguageVersion: abapLangVerToAdt(VSEOCLASS?.ABAP_LANGUAGE_VERSION),
  }),

  // Git → SAP: Set source files on ADK object (symmetric with getSources)
  // Stores sources as pending for later deploy via ADT
  setSources: (cls, sources) => {
    // Store all sources as pending (will be saved during deploy)
    (
      cls as unknown as { _pendingSources: Record<string, string> }
    )._pendingSources = sources;
    // Also set main source shortcut for simple access
    if (sources.main) {
      (cls as unknown as { _pendingSource: string })._pendingSource =
        sources.main;
    }
  },
});
