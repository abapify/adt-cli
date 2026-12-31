import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourceVersionRef } from '@abapify/adt-client';
import type { AdkContext } from '../src/base/context';

const resolveTransportObjectsMock = vi.hoisted(() => vi.fn());
const createAdkFactoryMock = vi.hoisted(() => vi.fn());
const functionModuleGetMock = vi.hoisted(() => vi.fn());
const functionIncludeGetMock = vi.hoisted(() => vi.fn());

vi.mock('../src/objects/cts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/objects/cts')>()),
  resolveTransportObjects: resolveTransportObjectsMock,
}));

vi.mock('../src/factory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/factory')>()),
  createAdkFactory: createAdkFactoryMock,
}));

vi.mock('../src/objects/repository/fugr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/objects/repository/fugr')>()),
  AdkFunctionModule: { get: functionModuleGetMock },
  AdkFunctionInclude: { get: functionIncludeGetMock },
}));

import {
  buildTransportSourceManifest,
  listObjectSourceVersions,
  ObjectSourceHistoryError,
  selectTransportSourceVersions,
} from '../src/transport-source-manifest';
import {
  buildTransportSourceManifest as publicBuildTransportSourceManifest,
  isRepositoryObjectSubtypeConflictDiagnostic,
  listObjectSourceVersions as publicListObjectSourceVersions,
  METADATA_SNAPSHOT_OBJECT_TYPES,
  selectTransportSourceVersions as publicSelectTransportSourceVersions,
} from '../src/index';

const VERSIONS_RELATION = 'http://www.sap.com/adt/relations/versions';

function version(
  id: string,
  ordinal: number,
  transports: string[],
  updatedAt?: string,
): SourceVersionRef {
  return {
    id,
    ordinal,
    sourceUri: `/sap/bc/adt/repository/source/versions/${id}/content`,
    transports,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

interface FakeTransportObjectOptions {
  name: string;
  type?: string;
  pgmid?: string;
  wbtype?: string;
  deleted?: boolean;
  objectUri?: string;
  includeReferenceUri?: boolean;
  factoryName?: string;
  metadata?: Record<string, unknown>;
  load?: () => Promise<void>;
}

const factoryObjects = new Map<string, unknown>();
const factoryGet = vi.fn();
const functionModuleObjects = new Map<string, unknown>();

function functionModuleObject(
  groupName: string,
  name: string,
  metadata: Record<string, unknown> = Object.fromEntries(
    Object.entries(rootSourceMetadata()).filter(
      ([key]) => key !== 'packageRef',
    ),
  ),
) {
  const model = {
    objectUri: `/sap/bc/adt/functions/groups/${groupName.toLowerCase()}/fmodules/${name.toLowerCase()}`,
    metadataSnapshot: () => metadata,
    load: vi.fn().mockResolvedValue(undefined),
  };
  functionModuleObjects.set(`${groupName}/${name}`, model);
  return model;
}

const functionIncludeObjects = new Map<string, unknown>();

function functionIncludeObject(
  groupName: string,
  name: string,
  metadata: Record<string, unknown> = rootSourceMetadata(),
) {
  const model = {
    objectUri: `/sap/bc/adt/functions/groups/${encodeURIComponent(
      groupName.toLowerCase(),
    )}/includes/${encodeURIComponent(name.toLowerCase())}`,
    metadataSnapshot: () => metadata,
    load: vi.fn().mockResolvedValue(undefined),
  };
  functionIncludeObjects.set(`${groupName}/${name}`, model);
  return model;
}

function transportObject(opts: FakeTransportObjectOptions) {
  const {
    name,
    type = 'PROG',
    pgmid = 'R3TR',
    deleted = false,
    objectUri = `/sap/bc/adt/programs/programs/${name.toLowerCase()}`,
    includeReferenceUri = true,
    factoryName = name,
    metadata = {},
    load,
  } = opts;
  // An explicit `wbtype: undefined` must stay absent — the CTS type default
  // only applies when the test does not address wbtype at all, so a
  // missing-subtype fixture really reaches the resolver without evidence.
  const wbtype = 'wbtype' in opts ? opts.wbtype : type;
  const key = `${pgmid}/${type}/${name}`;
  factoryObjects.set(factoryName, {
    objectUri,
    metadataSnapshot: () => metadata,
    load: load ?? vi.fn().mockResolvedValue(undefined),
  });
  return {
    key,
    pgmid,
    type,
    name,
    wbtype,
    ...(includeReferenceUri ? { uri: objectUri } : {}),
    objFunc: deleted ? 'D' : '',
    isDeleted: deleted,
  };
}

function rootSourceMetadata(packageName = 'ZPACKAGE'): Record<string, unknown> {
  return {
    packageRef: { name: packageName },
    sourceUri: 'source/main',
    link: {
      rel: VERSIONS_RELATION,
      href: 'source/main/versions',
    },
  };
}

function mockResolution(
  objects: ReturnType<typeof transportObject>[],
  sourceTransports: string[],
  scopeTransportNumbers = ['DEVK900001', 'DEVK900002'],
): void {
  resolveTransportObjectsMock.mockResolvedValue({
    objects,
    sourceTransportMap: new Map(
      objects.map((object, index) => [
        object.key,
        sourceTransports[index] ?? 'DEVK900002',
      ]),
    ),
    scopeTransportNumbers,
  });
}

function contextWithVersions(
  listVersions: (versionsUri: string) => Promise<SourceVersionRef[]>,
  messageclassGet?: (name: string) => Promise<unknown>,
) {
  const readVersionSource = vi.fn();
  const quickSearch = vi.fn();
  const fetch = vi.fn();
  const ctx = {
    client: {
      adt: {
        repository: { informationsystem: { search: { quickSearch } } },
        ...(messageclassGet ? { messageclass: { get: messageclassGet } } : {}),
      },
      services: {
        sourceHistory: { listVersions, readVersionSource },
      },
      fetch,
    },
  } as unknown as AdkContext;

  return { ctx, readVersionSource, quickSearch, fetch };
}

describe('selectTransportSourceVersions', () => {
  it('selects an in-scope modification and its immediate predecessor', () => {
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);

    expect(
      selectTransportSourceVersions([base, head], ['DEVK900002'], false),
    ).toEqual({
      changeKind: 'modified',
      exact: true,
      base,
      head,
    });
  });

  it('marks the oldest source version as an exact addition', () => {
    const head = version('00001', 0, ['DEVK900002']);

    expect(
      selectTransportSourceVersions([head], ['DEVK900002'], false),
    ).toEqual({
      changeKind: 'added',
      exact: true,
      head,
    });
  });

  it('fails closed when an unrelated transport intervenes', () => {
    const newest = version('00004', 0, ['DEVK900002']);
    const intervening = version('00003', 1, ['DEVK800001']);
    const oldest = version('00002', 2, ['DEVK900002']);
    const base = version('00001', 3, ['DEVK700001']);

    expect(
      selectTransportSourceVersions(
        [oldest, base, newest, intervening],
        ['DEVK900002'],
        false,
      ),
    ).toEqual({
      changeKind: 'ambiguous',
      exact: false,
      base,
      head: newest,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message:
          'An unrelated source version occurs between in-scope versions.',
      },
    });
  });

  it('distinguishes missing provenance in the selected history range', () => {
    const newest = version('00003', 0, ['DEVK900002']);
    const missing = version('00002', 1, []);
    const oldest = version('00001', 2, ['DEVK900002']);

    expect(
      selectTransportSourceVersions(
        [newest, missing, oldest],
        ['DEVK900002'],
        false,
      ),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_PROVENANCE_MISSING' },
    });
  });

  it('fails a deletion closed when no source version carries requested-scope provenance', () => {
    const base = version('00002', 0, ['DEVK800001']);
    const older = version('00001', 1, ['DEVK700001']);

    expect(
      selectTransportSourceVersions([older, base], ['DEVK900002'], true),
    ).toEqual({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message:
          'No source version is attributed to the requested transport scope.',
      },
    });
  });

  it('uses the predecessor of an in-scope source change as the deletion base', () => {
    const inScope = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);

    expect(
      selectTransportSourceVersions([base, inScope], ['DEVK900002'], true),
    ).toEqual({
      changeKind: 'deleted',
      exact: true,
      base,
    });
  });

  it('fails a deletion closed across an unrelated intervening source version', () => {
    const newest = version('00004', 0, ['DEVK900002']);
    const intervening = version('00003', 1, ['DEVK800001']);
    const oldest = version('00002', 2, ['DEVK900002']);
    const base = version('00001', 3, ['DEVK700001']);

    expect(
      selectTransportSourceVersions(
        [newest, intervening, oldest, base],
        ['DEVK900002'],
        true,
      ),
    ).toEqual({
      changeKind: 'ambiguous',
      exact: false,
      base,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message:
          'An unrelated source version occurs between in-scope versions.',
      },
    });
  });

  it('fails a deletion closed when selected history lacks provenance', () => {
    const newest = version('00004', 0, ['DEVK900002']);
    const missing = version('00003', 1, []);
    const oldest = version('00002', 2, ['DEVK900002']);
    const base = version('00001', 3, ['DEVK700001']);

    expect(
      selectTransportSourceVersions(
        [newest, missing, oldest, base],
        ['DEVK900002'],
        true,
      ),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      base,
      diagnostic: { code: 'SOURCE_HISTORY_PROVENANCE_MISSING' },
    });
  });

  it('does not claim a deletion when no historical base is recoverable', () => {
    expect(
      selectTransportSourceVersions([], ['DEVK900002'], true),
    ).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
  });

  it('fails closed when feed ordinals cannot establish a unique order', () => {
    const first = version('00002', 0, ['DEVK900002']);
    const duplicate = version('00001', 0, ['DEVK800001']);

    expect(
      selectTransportSourceVersions([first, duplicate], ['DEVK900002'], false),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_ORDER_INVALID' },
    });
  });
});

describe('public manifest API', () => {
  it('exports manifest construction and deterministic selection', () => {
    expect(publicBuildTransportSourceManifest).toBe(
      buildTransportSourceManifest,
    );
    expect(publicSelectTransportSourceVersions).toBe(
      selectTransportSourceVersions,
    );
    expect(publicListObjectSourceVersions).toBe(listObjectSourceVersions);
  });
});

describe('listObjectSourceVersions', () => {
  beforeEach(() => {
    createAdkFactoryMock.mockReset();
    factoryGet.mockReset();
    factoryObjects.clear();
    // Factory resolution is type-aware with a bare-name fallback: models
    // registered under `${type}/${name}` win for that exact type (letting a
    // test provide distinct PROG and PROG/I models for one name), and the
    // bare-name registration models the registry's main-type fallback.
    factoryGet.mockImplementation((name: string, type?: string) => {
      if (type !== undefined) {
        const typed = factoryObjects.get(`${type}/${name}`);
        if (typed !== undefined) return typed;
      }
      return factoryObjects.get(name);
    });
    createAdkFactoryMock.mockReturnValue({
      get: factoryGet,
    });
  });

  it('lists normalized metadata-only versions for a single-source object', async () => {
    transportObject({
      name: 'ZREPORT',
      metadata: rootSourceMetadata(),
    });
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx, readVersionSource } = contextWithVersions(listVersions);

    await expect(
      listObjectSourceVersions('zreport', 'prog', {}, ctx),
    ).resolves.toEqual({
      object: {
        name: 'ZREPORT',
        type: 'PROG',
        packageName: 'ZPACKAGE',
      },
      components: [
        {
          id: 'main',
          sourceUri: '/sap/bc/adt/programs/programs/zreport/source/main',
          versionsUri:
            '/sap/bc/adt/programs/programs/zreport/source/main/versions',
          versions: [head, base],
        },
      ],
    });

    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/programs/programs/zreport/source/main/versions',
    );
    expect(readVersionSource).not.toHaveBeenCalled();
  });

  it('lists every metadata-discovered component of a composite object', async () => {
    transportObject({
      name: 'ZCL_SAMPLE',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_sample',
      metadata: {
        packageRef: { name: 'ZCOMPOSITE' },
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
          {
            includeType: 'definitions',
            sourceUri: 'includes/definitions',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/definitions/versions',
            },
          },
        ],
      },
    });
    const listVersions = vi.fn(async (uri: string) => [
      version(uri.includes('definitions') ? 'D1' : 'I1', 0, ['DEVK900002']),
    ]);
    const { ctx, readVersionSource } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'ZCL_SAMPLE',
      'CLAS',
      {},
      ctx,
    );

    expect(result.components.map((component) => component.id)).toEqual([
      'definitions',
      'implementations',
    ]);
    expect(
      result.components.map((component) => component.versions?.[0]?.id),
    ).toEqual(['D1', 'I1']);
    expect(listVersions).toHaveBeenCalledTimes(2);
    expect(readVersionSource).not.toHaveBeenCalled();
  });

  it('filters a composite object by case-insensitive exact component id', async () => {
    transportObject({
      name: 'ZCL_FILTER',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_filter',
      metadata: {
        include: [
          {
            includeType: 'definitions',
            sourceUri: 'includes/definitions',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/definitions/versions',
            },
          },
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
        ],
      },
    });
    const listVersions = vi
      .fn()
      .mockResolvedValue([version('D1', 0, ['DEVK900002'])]);
    const { ctx } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'ZCL_FILTER',
      'CLAS',
      { component: 'DeFiNiTiOnS' },
      ctx,
    );

    expect(result.components.map((component) => component.id)).toEqual([
      'definitions',
    ]);
    expect(listVersions).toHaveBeenCalledOnce();
    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/oo/classes/zcl_filter/includes/definitions/versions',
    );
  });

  it('rejects an unknown exact component filter with a stable public error', async () => {
    transportObject({
      name: 'ZCL_FILTER_MISS',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_filter_miss',
      metadata: {
        include: {
          includeType: 'definitions',
          sourceUri: 'includes/definitions',
          link: {
            rel: VERSIONS_RELATION,
            href: 'includes/definitions/versions',
          },
        },
      },
    });
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const operation = listObjectSourceVersions(
      'ZCL_FILTER_MISS',
      'CLAS',
      { component: 'definition' },
      ctx,
    );

    await expect(operation).rejects.toBeInstanceOf(ObjectSourceHistoryError);
    await expect(operation).rejects.toMatchObject({
      code: 'SOURCE_COMPONENT_NOT_FOUND',
      object: { name: 'ZCL_FILTER_MISS', type: 'CLAS' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps the root component id "main" for a FUGR/FF function module', async () => {
    transportObject({
      name: 'ZFM_KEEP_MAIN',
      type: 'FUGR/FF',
      objectUri:
        '/sap/bc/adt/functions/groups/zfg_keep_main/fmodules/zfm_keep_main',
      metadata: rootSourceMetadata(),
    });
    const head = version('00001', 0, ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([head]);
    const { ctx } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'ZFM_KEEP_MAIN',
      'FUGR/FF',
      { component: 'main' },
      ctx,
    );

    expect(result.components.map((component) => component.id)).toEqual([
      'main',
    ]);
    expect(result.components[0]?.versions).toEqual([head]);
  });

  it('keeps the root component id "main" for a FUGR/I function-group include', async () => {
    transportObject({
      name: 'LZFG_DEMOF01',
      type: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01',
      metadata: rootSourceMetadata(),
    });
    const head = version('00001', 0, ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([head]);
    const { ctx } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'LZFG_DEMOF01',
      'FUGR/I',
      { component: 'main' },
      ctx,
    );

    expect(result.components.map((component) => component.id)).toEqual([
      'main',
    ]);
    expect(result.components[0]?.versions).toEqual([head]);
    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01/source/main/versions',
    );
  });

  it('returns a stable diagnostic for a component without version history', async () => {
    transportObject({
      name: 'ZNO_HISTORY',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
      },
    });
    const listVersions = vi.fn();
    const { ctx, readVersionSource } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'ZNO_HISTORY',
      'PROG',
      {},
      ctx,
    );

    expect(result.components).toEqual([
      {
        id: 'main',
        sourceUri: '/sap/bc/adt/programs/programs/zno_history/source/main',
        diagnostic: {
          code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
          message: 'The source component has no exact versions relation.',
        },
      },
    ]);
    expect(listVersions).not.toHaveBeenCalled();
    expect(readVersionSource).not.toHaveBeenCalled();
  });

  it('sanitizes a component version-feed retrieval failure', async () => {
    transportObject({
      name: 'ZFAILED_HISTORY',
      metadata: rootSourceMetadata(),
    });
    const listVersions = vi
      .fn()
      .mockRejectedValue(new Error('sensitive raw adapter response'));
    const { ctx, readVersionSource } = contextWithVersions(listVersions);

    const result = await listObjectSourceVersions(
      'ZFAILED_HISTORY',
      'PROG',
      {},
      ctx,
    );

    expect(result.components).toEqual([
      {
        id: 'main',
        sourceUri: '/sap/bc/adt/programs/programs/zfailed_history/source/main',
        versionsUri:
          '/sap/bc/adt/programs/programs/zfailed_history/source/main/versions',
        diagnostic: {
          code: 'SOURCE_HISTORY_RETRIEVAL_FAILED',
          message: 'SAP ADT rejected source-history metadata retrieval.',
        },
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('sensitive');
    expect(readVersionSource).not.toHaveBeenCalled();
  });
});

describe('relative source link resolution', () => {
  beforeEach(() => {
    createAdkFactoryMock.mockReset();
    factoryGet.mockReset();
    factoryObjects.clear();
    factoryGet.mockImplementation((name: string, type?: string) => {
      if (type !== undefined) {
        const typed = factoryObjects.get(`${type}/${name}`);
        if (typed !== undefined) return typed;
      }
      return factoryObjects.get(name);
    });
    createAdkFactoryMock.mockReturnValue({
      get: factoryGet,
    });
  });

  function sourceMetadataWithLinks(
    sourceHref: string,
    versionsHref: string,
  ): Record<string, unknown> {
    return {
      packageRef: { name: 'ZPACKAGE' },
      sourceUri: sourceHref,
      link: { rel: VERSIONS_RELATION, href: versionsHref },
    };
  }

  it('resolves the sibling-self form of a DDLX source link without doubling the object segment', async () => {
    transportObject({
      name: 'Z_DEMO_DDLX',
      type: 'DDLX',
      objectUri: '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx',
      metadata: sourceMetadataWithLinks(
        './z_demo_ddlx/source/main',
        './z_demo_ddlx/source/main/versions',
      ),
    });
    const head = version('00001', 0, ['DEVK900001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await listObjectSourceVersions(
      'Z_DEMO_DDLX',
      'DDLX',
      {},
      ctx,
    );

    expect(result.components[0]).toMatchObject({
      id: 'main',
      sourceUri: '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx/source/main',
      versionsUri:
        '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx/source/main/versions',
    });
    expect(result.components[0]).not.toHaveProperty('diagnostic');
  });

  it('resolves the sibling-self form of a TABL structure source link without doubling', async () => {
    transportObject({
      name: 'Z_DEMO_STRUCT',
      type: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/z_demo_struct',
      metadata: sourceMetadataWithLinks(
        './z_demo_struct/source/main',
        './z_demo_struct/source/main/versions',
      ),
    });
    const head = version('00001', 0, ['DEVK900001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await listObjectSourceVersions(
      'Z_DEMO_STRUCT',
      'TABL/DS',
      {},
      ctx,
    );

    expect(result.components[0]).toMatchObject({
      id: 'main',
      sourceUri: '/sap/bc/adt/ddic/structures/z_demo_struct/source/main',
      versionsUri:
        '/sap/bc/adt/ddic/structures/z_demo_struct/source/main/versions',
    });
  });

  it('resolves the dot-prefixed child-subpath form against the object collection', async () => {
    transportObject({
      name: 'ZDEMO_DOT_CHILD',
      metadata: sourceMetadataWithLinks(
        './source/main',
        './source/main/versions',
      ),
    });
    const head = version('00001', 0, ['DEVK900001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await listObjectSourceVersions(
      'ZDEMO_DOT_CHILD',
      'PROG',
      {},
      ctx,
    );

    expect(result.components[0]).toMatchObject({
      id: 'main',
      sourceUri: '/sap/bc/adt/programs/programs/zdemo_dot_child/source/main',
      versionsUri:
        '/sap/bc/adt/programs/programs/zdemo_dot_child/source/main/versions',
    });
  });

  it('matches the sibling-self segment case-insensitively after percent-decoding', async () => {
    transportObject({
      name: 'Z_DEMO_DDLX',
      type: 'DDLX',
      objectUri: '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx',
      metadata: sourceMetadataWithLinks(
        './Z_DEMO_DDLX/source/main',
        './Z_DEMO_DDLX/source/main/versions',
      ),
    });
    const head = version('00001', 0, ['DEVK900001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await listObjectSourceVersions(
      'Z_DEMO_DDLX',
      'DDLX',
      {},
      ctx,
    );

    expect(result.components[0]).toMatchObject({
      id: 'main',
      sourceUri: '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx/source/main',
    });
  });

  it.each([
    '../source/main',
    '..%2fsource/main',
    '%2e%2e/source/main',
    '.%2e/source/main',
    '%2e./source/main',
    'source/../../source/main',
  ])(
    'rejects dot-dot traversal in a relative source link (%s)',
    async (href) => {
      transportObject({
        name: 'ZDEMO_TRAVERSAL',
        metadata: sourceMetadataWithLinks(href, 'source/main/versions'),
      });
      const { ctx } = contextWithVersions(vi.fn());

      const result = await listObjectSourceVersions(
        'ZDEMO_TRAVERSAL',
        'PROG',
        {},
        ctx,
      );

      expect(result.components[0]?.diagnostic).toMatchObject({
        code: 'SOURCE_COMPONENT_URI_UNSAFE',
      });
    },
  );

  it.each([
    'https://attacker.example/source/main',
    'mailto:attacker@example.com',
    '//attacker.example/source/main',
    '\\source/main',
    'source/main ',
  ])(
    'rejects scheme, protocol-relative, backslash, and raw-whitespace links (%s)',
    async (href) => {
      transportObject({
        name: 'ZDEMO_UNSAFE_LINK',
        metadata: sourceMetadataWithLinks(href, 'source/main/versions'),
      });
      const { ctx } = contextWithVersions(vi.fn());

      const result = await listObjectSourceVersions(
        'ZDEMO_UNSAFE_LINK',
        'PROG',
        {},
        ctx,
      );

      expect(result.components[0]?.diagnostic).toMatchObject({
        code: 'SOURCE_COMPONENT_URI_UNSAFE',
      });
    },
  );

  it.each([
    '.',
    './',
    '?x=1',
    './z_demo_ddlx',
    './z_demo_ddlx?x=1',
    '#fragment',
    'javascript:alert(1)',
    './../source/main',
    '%2e%2e%2fsource/main',
  ])('rejects degenerate relative hrefs (%s)', async (href) => {
    transportObject({
      name: 'Z_DEMO_DDLX',
      type: 'DDLX',
      objectUri: '/sap/bc/adt/ddic/ddlx/sources/z_demo_ddlx',
      metadata: sourceMetadataWithLinks(href, 'source/main/versions'),
    });
    const { ctx } = contextWithVersions(vi.fn());

    const result = await listObjectSourceVersions(
      'Z_DEMO_DDLX',
      'DDLX',
      {},
      ctx,
    );

    expect(result.components[0]?.diagnostic).toMatchObject({
      code: 'SOURCE_COMPONENT_URI_UNSAFE',
    });
  });

  it.each(['source/main', './source/main', './source/source/main'])(
    'resolves an object named SOURCE without dropping its sub-resource (%s)',
    async (href) => {
      // An object literally named SOURCE makes `./source/...` ambiguous: the
      // subpath `main` is not a sub-resource root, so the href is the
      // child-subpath form and resolves beneath the object itself.
      transportObject({
        name: 'SOURCE',
        type: 'TABL',
        objectUri: '/sap/bc/adt/ddic/tables/source',
        metadata: sourceMetadataWithLinks(href, 'source/main/versions'),
      });
      const head = version('00001', 0, ['DEVK900001']);
      const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

      const result = await listObjectSourceVersions('SOURCE', 'TABL', {}, ctx);

      expect(result.components[0]).toMatchObject({
        id: 'main',
        sourceUri: '/sap/bc/adt/ddic/tables/source/source/main',
        versionsUri: '/sap/bc/adt/ddic/tables/source/source/main/versions',
      });
    },
  );

  it('resolves links against a query-bearing objectUri inside the object path', async () => {
    // Stripping the base query keeps the appended `/` a path separator:
    // resolution must stay inside z_demo and never reach a sibling table
    // named SOURCE.
    transportObject({
      name: 'Z_DEMO',
      type: 'TABL',
      objectUri: '/sap/bc/adt/ddic/tables/z_demo?version=active',
      metadata: sourceMetadataWithLinks(
        'source/main',
        './z_demo/source/main/versions',
      ),
    });
    const head = version('00001', 0, ['DEVK900001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await listObjectSourceVersions('Z_DEMO', 'TABL', {}, ctx);

    expect(result.components[0]).toMatchObject({
      id: 'main',
      sourceUri: '/sap/bc/adt/ddic/tables/z_demo/source/main',
      versionsUri: '/sap/bc/adt/ddic/tables/z_demo/source/main/versions',
    });
  });
});

describe('buildTransportSourceManifest', () => {
  beforeEach(() => {
    resolveTransportObjectsMock.mockReset();
    createAdkFactoryMock.mockReset();
    factoryGet.mockReset();
    factoryObjects.clear();
    // Factory resolution is type-aware with a bare-name fallback: models
    // registered under `${type}/${name}` win for that exact type (letting a
    // test provide distinct PROG and PROG/I models for one name), and the
    // bare-name registration models the registry's main-type fallback.
    factoryGet.mockImplementation((name: string, type?: string) => {
      if (type !== undefined) {
        const typed = factoryObjects.get(`${type}/${name}`);
        if (typed !== undefined) return typed;
      }
      return factoryObjects.get(name);
    });
    createAdkFactoryMock.mockReturnValue({
      get: factoryGet,
    });
    functionModuleObjects.clear();
    functionModuleGetMock.mockReset();
    functionModuleGetMock.mockImplementation(
      async (groupName: string, name: string) =>
        functionModuleObjects.get(`${groupName}/${name}`),
    );
    functionIncludeObjects.clear();
    functionIncludeGetMock.mockReset();
    functionIncludeGetMock.mockImplementation(
      async (ref: { groupName: string; name: string }) =>
        functionIncludeObjects.get(`${ref.groupName}/${ref.name}`),
    );
  });

  it('builds an exact metadata-only manifest with concrete task provenance', async () => {
    const object = transportObject({
      name: 'ZREPORT',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);

    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx, readVersionSource } = contextWithVersions(listVersions);

    await expect(
      buildTransportSourceManifest(['DEVK900001'], {}, ctx),
    ).resolves.toEqual({
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001', 'DEVK900002'],
      inventoryResolutions: [
        {
          outcome: 'resolved',
          object: { pgmid: 'R3TR', type: 'PROG', name: 'ZREPORT' },
          sourceTransport: 'DEVK900002',
          repositoryObject: { pgmid: 'R3TR', type: 'PROG', name: 'ZREPORT' },
        },
      ],
      inventory: [
        {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZREPORT',
          wbtype: 'PROG',
          uri: '/sap/bc/adt/programs/programs/zreport',
          objFunc: '',
          sourceTransport: 'DEVK900002',
        },
      ],
      entries: [
        {
          object: {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'ZREPORT',
            packageName: 'ZPACKAGE',
          },
          component: {
            id: 'main',
            sourceUri: '/sap/bc/adt/programs/programs/zreport/source/main',
            versionsUri:
              '/sap/bc/adt/programs/programs/zreport/source/main/versions',
          },
          sourceTransport: 'DEVK900002',
          changeKind: 'modified',
          exact: true,
          base,
          head,
        },
      ],
    });

    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/programs/programs/zreport/source/main/versions',
    );
    expect(readVersionSource).not.toHaveBeenCalled();
  });

  it('matches parent-attributed source history for a directly requested task', async () => {
    const object = transportObject({
      name: 'ZTASK_CREATED_CLASS',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/ztask_created_class',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK901021'], ['DEVK901021', 'DEVK901020']);
    const head = version('00001', 0, ['DEVK901020']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const result = await buildTransportSourceManifest(['DEVK901021'], {}, ctx);

    expect(result.scopeTransports).toEqual(['DEVK901021', 'DEVK901020']);
    expect(result.entries[0]).toMatchObject({
      sourceTransport: 'DEVK901021',
      changeKind: 'added',
      exact: true,
      head,
    });
    expect(result.entries[0]?.base).toBeUndefined();
  });

  it('resolves a LIMU REPS transport leaf through the PROG source-history model', async () => {
    const object = transportObject({
      name: 'ZTEST_GCTS_PROGRAM',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/P',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['TRLK900236'], ['TRLK900103', 'TRLK900236']);
    const head = version('00002', 0, ['TRLK900236']);
    const base = version('00001', 1, ['TRLK900100']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['TRLK900103'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZTEST_GCTS_PROGRAM', 'PROG/P');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZTEST_GCTS_PROGRAM',
          packageName: 'ZPACKAGE',
        },
        sourceTransport: 'TRLK900236',
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('resolves explicit same-name LIMU REPT rows exactly when a part exposes versions', async () => {
    const object = transportObject({
      name: 'ZTEXTPOOL_SAMPLE',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_sample',
      // Synthetic in-memory metadata for the conditional versions path. The
      // faithful public program fixture does not evidence versions links, so
      // this harness must not be read as external SAP evidence; it only tests
      // exact materialization if such links are present at runtime.
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            type: 'REPT',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: '/sap/bc/adt/textelements/programs/ztextpool_sample/source/symbols',
                type: 'text/html',
              },
              { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
            ],
          },
          {
            name: 'selections',
            type: 'REPT',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/selections',
                type: 'application/vnd.sap.adt.textelements.selections.v1',
              },
              { rel: VERSIONS_RELATION, href: 'source/selections/versions' },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const symbolsHead = version('00012', 0, ['DEVK900002']);
    const symbolsBase = version('00011', 1, ['DEVK800001']);
    const selectionsHead = version('00022', 0, ['DEVK900002']);
    const selectionsBase = version('00021', 1, ['DEVK800001']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('selections')
        ? [selectionsHead, selectionsBase]
        : [symbolsHead, symbolsBase],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZTEXTPOOL_SAMPLE', 'PROG/PX');
    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({ type: 'REPT' }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG/PX',
          name: 'ZTEXTPOOL_SAMPLE',
          packageName: 'ZPACKAGE',
        },
        component: expect.objectContaining({
          id: 'selections',
          sourceUri:
            '/sap/bc/adt/textelements/programs/ztextpool_sample/source/selections',
        }),
        exact: true,
        base: selectionsBase,
        head: selectionsHead,
      }),
      expect.objectContaining({
        component: expect.objectContaining({ id: 'symbols' }),
        exact: true,
        base: symbolsBase,
        head: symbolsHead,
      }),
    ]);
    expect(listVersions).toHaveBeenCalledTimes(2);
  });

  it('accepts equivalent percent-encoding case in exact namespaced part paths', async () => {
    const objectUri = '/sap/bc/adt/textelements/programs/%2ffix%2fztextpool';
    const absoluteRoot = '/sap/bc/adt/textelements/programs/%2Ffix%2Fztextpool';
    const object = transportObject({
      name: '/FIX/ZTEXTPOOL',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri,
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: `${absoluteRoot}/source/symbols`,
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              {
                rel: VERSIONS_RELATION,
                href: `${absoluteRoot}/source/symbols/versions`,
              },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const head = version('00012', 0, ['DEVK900002']);
    const base = version('00011', 1, ['DEVK800001']);
    const listVersions = vi.fn(async () => [head, base]);
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      exact: true,
      base,
      head,
      component: { id: 'symbols' },
    });
    expect(listVersions).toHaveBeenCalledWith(
      `${absoluteRoot}/source/symbols/versions`,
    );
  });

  it('rejects text-pool source and versions links outside the exact part resource paths', async () => {
    const object = transportObject({
      name: 'ZTEXTPOOL_ESCAPE',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_escape',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: '/sap/bc/adt/cts/transportrequests',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
            ],
          },
          {
            name: 'selections',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/selections',
                type: 'application/vnd.sap.adt.textelements.selections.v1',
              },
              { rel: VERSIONS_RELATION, href: '/sap/bc/adt/ctf' },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(2);
    expect(
      manifest.entries.every(
        (entry) =>
          entry.changeKind === 'unsupported' &&
          entry.diagnostic?.code === 'SOURCE_COMPONENT_URI_UNSAFE',
      ),
    ).toBe(true);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('rejects distinct resolved text-pool source targets as conflicting evidence', async () => {
    const object = transportObject({
      name: 'ZTEXTPOOL_SRC_CONFLICT',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_src_conflict',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: '/sap/bc/adt/textelements/programs/ztextpool_src_conflict/source/selections',
                type: 'text/html',
              },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        changeKind: 'unsupported',
        diagnostic: expect.objectContaining({
          code: 'SOURCE_COMPONENT_CONFLICT',
        }),
      }),
    ]);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('rejects conflicting text-pool versions links instead of first-wins selection', async () => {
    const object = transportObject({
      name: 'ZTEXTPOOL_CONFLICT',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_conflict',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
              {
                rel: VERSIONS_RELATION,
                href: '/sap/bc/adt/textelements/programs/ztextpool_conflict/source/selections/versions',
              },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
        }),
      }),
    ]);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps diagnostic-only text-pool parts distinct during component dedupe', async () => {
    const object = transportObject({
      name: 'ZTEXTPOOL_DEDUPE',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_dedupe',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [{ name: 'symbols' }, { name: 'selections' }],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries.map((entry) => entry.component.id)).toEqual([
      'selections',
      'symbols',
    ]);
    expect(
      manifest.entries.every(
        (entry) => entry.diagnostic?.code === 'SOURCE_COMPONENT_NOT_FOUND',
      ),
    ).toBe(true);
  });

  it.each([
    'ZTEXTPOOL_SAMPLE_WITH_COMPOSITE_SUFFIX',
    'ZTEXTPOOL=COMPOSITE',
    '/BADLYFORMED',
  ])('rejects composite or invalid LIMU REPT leaf name %s', async (name) => {
    const object = transportObject({
      name,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      includeReferenceUri: false,
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'REPT_SOURCE_OWNER_UNRESOLVED' },
    });
  });

  it('accepts a valid namespaced program text-pool leaf name', async () => {
    const object = transportObject({
      name: '/FIX/ZTEXTPOOL',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      includeReferenceUri: false,
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    await buildTransportSourceManifest(['DEVK900001'], {}, ctx);

    expect(factoryGet).toHaveBeenCalledWith('/FIX/ZTEXTPOOL', 'PROG/PX');
  });

  it('does not derive PROG/PX text-pool boundaries across sibling parts', async () => {
    // Synthetic conditional-versions metadata; not external SAP evidence.
    const metadata = {
      packageRef: { name: 'ZPACKAGE' },
      subobject: [
        {
          name: 'symbols',
          type: 'REPT',
          link: [
            {
              rel: 'http://www.sap.com/adt/relations/source',
              href: 'source/symbols',
              type: 'application/vnd.sap.adt.textelements.symbols.v1',
            },
            { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
          ],
        },
        {
          name: 'selections',
          type: 'REPT',
          link: [
            {
              rel: 'http://www.sap.com/adt/relations/source',
              href: 'source/selections',
              type: 'application/vnd.sap.adt.textelements.selections.v1',
            },
            { rel: VERSIONS_RELATION, href: 'source/selections/versions' },
          ],
        },
      ],
    };
    const object = transportObject({
      name: 'ZTEXTPOOL_DERIVED',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_derived',
      metadata,
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('selections')
        ? [version('00012', 0, []), version('00010', 1, [])]
        : [
            version('00012', 0, ['DEVK900002']),
            version('00011', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );
    const selections = manifest.entries.find(
      (entry) => entry.component.id === 'selections',
    );

    expect(selections).toMatchObject({
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
    expect(selections?.diagnostic?.code).not.toBe(
      'SOURCE_COMPONENT_SCOPE_DERIVED',
    );
  });

  it('resolves a padded LIMU REPT class-pool leaf via class textelements URI exactly', async () => {
    const object = transportObject({
      name: `${'ZCL_DEMO_TEXT'.padEnd(30, '=')}CP`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_text',
      factoryName: 'ZCL_DEMO_TEXT',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            type: 'REPT',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
            ],
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);
    const head = version('00012', 0, ['DEVK900002']);
    const base = version('00011', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(vi.fn(async () => [head, base]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZCL_DEMO_TEXT', 'CLAS/PX');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({ type: 'REPT' }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'CLAS/PX',
          name: 'ZCL_DEMO_TEXT',
          packageName: 'ZPACKAGE',
        },
        component: expect.objectContaining({
          id: 'symbols',
          sourceUri:
            '/sap/bc/adt/textelements/classes/zcl_demo_text/source/symbols',
        }),
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('resolves LIMU REPT class pools from CLAS/PX wbtype evidence alone', async () => {
    const direct = transportObject({
      name: 'ZCL_DEMO_DIRECT',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_direct',
      includeReferenceUri: false,
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [],
      },
    });
    const padded = transportObject({
      name: `${'ZCL_DEMO_PADDED'.padEnd(30, '=')}CP`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_padded',
      includeReferenceUri: false,
      factoryName: 'ZCL_DEMO_PADDED',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [],
      },
    });
    mockResolution([direct, padded], ['DEVK900002', 'DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    await buildTransportSourceManifest(['DEVK900001'], {}, ctx);

    expect(factoryGet).toHaveBeenCalledWith('ZCL_DEMO_DIRECT', 'CLAS/PX');
    expect(factoryGet).toHaveBeenCalledWith('ZCL_DEMO_PADDED', 'CLAS/PX');
  });

  it('strips CP from a full-width 30-char namespaced class-pool leaf instead of treating it as a direct name', async () => {
    // 30 characters including the namespace; the CTS leaf appends `CP`,
    // yielding a 32-character leaf the namespaced direct-name pattern would
    // otherwise accept verbatim (wrong owner, `CP` still attached).
    const className = '/ABC/ZABCDEFGHIJKLMNOPQRSTUVWX';
    expect(className).toHaveLength(30);
    const leaf = transportObject({
      name: `${className}CP`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri:
        '/sap/bc/adt/textelements/classes/%2Fabc%2Fzabcdefghijklmnopqrstuvwx',
      includeReferenceUri: false,
      factoryName: className,
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [],
      },
    });
    mockResolution([leaf], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    await buildTransportSourceManifest(['DEVK900001'], {}, ctx);

    expect(factoryGet).toHaveBeenCalledWith(className, 'CLAS/PX');
    expect(factoryGet).not.toHaveBeenCalledWith(`${className}CP`, 'CLAS/PX');
  });

  it('fails deleted and contradictory LIMU REPT class-pool rows closed', async () => {
    const deleted = transportObject({
      name: `${'ZCL_DEMO_DELETED'.padEnd(30, '=')}CP`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      deleted: true,
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_deleted',
      factoryName: 'ZCL_DEMO_DELETED',
    });
    const programUriContradiction = transportObject({
      name: 'ZCL_DEMO_WRONGURI',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/programs/zcl_demo_wronguri',
    });
    const classUriMismatch = transportObject({
      name: 'ZCL_DEMO_MISMATCH',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: '',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_other_class',
    });
    const functionGroupPool = transportObject({
      name: 'ZFG_DEMO_POOL',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'FUGR/PX',
      includeReferenceUri: false,
    });
    mockResolution(
      [deleted, programUriContradiction, classUriMismatch, functionGroupPool],
      ['DEVK900002', 'DEVK900002', 'DEVK900002', 'DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(4);
    expect(
      manifest.entries.every(
        (entry) =>
          entry.changeKind === 'unsupported' &&
          entry.diagnostic?.code === 'REPT_SOURCE_OWNER_UNRESOLVED',
      ),
    ).toBe(true);
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('rejects non-CP suffixes on padded LIMU REPT class-pool leaves', async () => {
    const methodInclude = transportObject({
      name: `${'ZCL_DEMO_METHOD'.padEnd(30, '=')}CM001`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_method',
      factoryName: 'ZCL_DEMO_METHOD',
    });
    const classDefinition = transportObject({
      name: `${'ZCL_DEMO_CCDEF'.padEnd(30, '=')}CCDEF`,
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_ccdef',
      factoryName: 'ZCL_DEMO_CCDEF',
    });
    const trailingPadding = transportObject({
      name: 'ZCL_DEMO_PADDED'.padEnd(30, '='),
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'CLAS/PX',
      objectUri: '/sap/bc/adt/textelements/classes/zcl_demo_padded',
      factoryName: 'ZCL_DEMO_PADDED',
    });
    mockResolution(
      [methodInclude, classDefinition, trailingPadding],
      ['DEVK900002', 'DEVK900002', 'DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(3);
    expect(
      manifest.entries.every(
        (entry) =>
          entry.changeKind === 'unsupported' &&
          entry.diagnostic?.code === 'REPT_SOURCE_OWNER_UNRESOLVED',
      ),
    ).toBe(true);
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('fails bare and deleted LIMU REPT rows closed with ownership diagnostics', async () => {
    const bare = transportObject({
      name: 'ZBARE_TEXTPOOL',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: '',
      includeReferenceUri: false,
    });
    const deleted = transportObject({
      name: 'ZDELETED_TEXTPOOL',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      deleted: true,
      objectUri: '/sap/bc/adt/textelements/programs/zdeleted_textpool',
    });
    mockResolution([bare, deleted], ['DEVK900002', 'DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPT_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
      expect.objectContaining({
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPT_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('keeps a standalone REPS include with a contextRef as its own repository owner', async () => {
    const object = transportObject({
      name: 'ZPROG_TOP',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zprog_top',
      includeReferenceUri: false,
      metadata: {
        ...rootSourceMetadata(),
        contextRef: {
          name: 'ZPROG',
          type: 'PROG/P',
          uri: '/sap/bc/adt/programs/programs/zprog',
        },
      },
    });
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZPROG_TOP', 'PROG/I');
    expect(factoryGet).not.toHaveBeenCalledWith('ZPROG_TOP', 'PROG');
    expect(factoryGet).not.toHaveBeenCalledWith('ZPROG', 'PROG');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZPROG_TOP',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZPROG_TOP',
        }),
        component: expect.objectContaining({
          id: 'main',
          sourceUri: '/sap/bc/adt/programs/includes/zprog_top/source/main',
          versionsUri:
            '/sap/bc/adt/programs/includes/zprog_top/source/main/versions',
        }),
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('keeps a main program and its standalone include as two independent owners in one transport', async () => {
    const mainProgram = transportObject({
      name: 'ZDEMO_MAIN_PROG',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/P',
      objectUri: '/sap/bc/adt/programs/programs/zdemo_main_prog',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    const standaloneInclude = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      includeReferenceUri: false,
      metadata: {
        ...rootSourceMetadata(),
        contextRef: {
          name: 'ZDEMO_MAIN_PROG',
          type: 'PROG/P',
          uri: '/sap/bc/adt/programs/programs/zdemo_main_prog',
        },
      },
    });
    mockResolution(
      [mainProgram, standaloneInclude],
      ['DEVK900101', 'DEVK900101'],
    );
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // The main program is discovered through its own PROG resource; the
    // include stays its own R3TR PROG/I owner even though its metadata
    // carries a contextRef pointing at that same main program.
    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MAIN_PROG', 'PROG/P');
    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
    expect(manifest.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          object: expect.objectContaining({
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZDEMO_MAIN_PROG',
          }),
          repositoryObject: expect.objectContaining({
            pgmid: 'R3TR',
            type: 'PROG/P',
            name: 'ZDEMO_MAIN_PROG',
          }),
          component: expect.objectContaining({
            id: 'main',
            sourceUri:
              '/sap/bc/adt/programs/programs/zdemo_main_prog/source/main',
          }),
          changeKind: 'modified',
          exact: true,
          base,
          head,
        }),
        expect.objectContaining({
          object: expect.objectContaining({
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZDEMO_INCL_01',
          }),
          repositoryObject: expect.objectContaining({
            pgmid: 'R3TR',
            type: 'PROG/I',
            name: 'ZDEMO_INCL_01',
          }),
          component: expect.objectContaining({
            id: 'main',
            sourceUri:
              '/sap/bc/adt/programs/includes/zdemo_incl_01/source/main',
          }),
          changeKind: 'modified',
          exact: true,
          base,
          head,
        }),
      ]),
    );
    // Each of the two entries owns exactly one 'main' component: the include
    // is never folded under the main program as a sub-component.
    expect(manifest.entries).toHaveLength(2);
  });

  it.each([true, false])(
    'fails closed on conflicting PROG/P and PROG/I evidence regardless of row order (main first: %s)',
    async (mainFirst) => {
      const mainProgram = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'PROG',
        pgmid: 'R3TR',
        wbtype: 'PROG/P',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
        metadata: rootSourceMetadata(),
      });
      const includeLeaf = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'REPS',
        pgmid: 'LIMU',
        wbtype: 'PROG/I',
        objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
        includeReferenceUri: false,
        factoryName: 'PROG/I/ZDEMO_INCL_01',
        metadata: rootSourceMetadata(),
      });
      const rows = mainFirst
        ? [mainProgram, includeLeaf]
        : [includeLeaf, mainProgram];
      mockResolution(
        rows,
        rows.map(() => 'DEVK900101'),
      );
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_INCL_01',
        },
        component: { id: 'object' },
        changeKind: 'ambiguous',
        exact: false,
      });
      const diagnostic = manifest.entries[0]?.diagnostic;
      if (!isRepositoryObjectSubtypeConflictDiagnostic(diagnostic)) {
        throw new Error(
          'Expected a public repository subtype-conflict diagnostic.',
        );
      }
      expect(diagnostic).toMatchObject({
        code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
      });
      expect(diagnostic.details).toEqual({
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
          sourceTransport: 'DEVK900101',
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/I',
            name: 'ZDEMO_INCL_01',
          },
        },
        {
          outcome: 'resolved',
          object: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_INCL_01' },
          sourceTransport: 'DEVK900101',
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/P',
            name: 'ZDEMO_INCL_01',
          },
        },
      ]);
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'fails closed when explicit REPS PROG/P evidence conflicts with PROG/I evidence regardless of row order (leaf first: %s)',
    async (leafFirst) => {
      const programLeaf = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'REPS',
        pgmid: 'LIMU',
        wbtype: 'PROG/P',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
        metadata: rootSourceMetadata(),
      });
      const include = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'PROG',
        pgmid: 'R3TR',
        wbtype: 'PROG/I',
        objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
        metadata: rootSourceMetadata(),
      });
      const rows = leafFirst ? [programLeaf, include] : [include, programLeaf];
      mockResolution(
        rows,
        rows.map(() => 'DEVK900101'),
      );
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      const diagnostic = manifest.entries[0]?.diagnostic;
      if (!isRepositoryObjectSubtypeConflictDiagnostic(diagnostic)) {
        throw new Error(
          'Expected a public repository subtype-conflict diagnostic.',
        );
      }
      expect(diagnostic.details).toEqual({
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
      expect(manifest.entries[0]).toMatchObject({
        changeKind: 'ambiguous',
        exact: false,
      });
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'fails closed when missing include metadata cannot hide contradictory subtype evidence (main first: %s)',
    async (mainFirst) => {
      const mainProgram = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'PROG',
        pgmid: 'R3TR',
        wbtype: 'PROG/P',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
        metadata: rootSourceMetadata(),
      });
      const missingIncludeLeaf = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'REPS',
        pgmid: 'LIMU',
        wbtype: 'PROG/I',
        objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
        includeReferenceUri: false,
        metadata: rootSourceMetadata(),
        load: vi.fn().mockRejectedValue({ status: 404 }),
      });
      const rows = mainFirst
        ? [mainProgram, missingIncludeLeaf]
        : [missingIncludeLeaf, mainProgram];
      mockResolution(
        rows,
        rows.map(() => 'DEVK900101'),
      );
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      const diagnostic = manifest.entries[0]?.diagnostic;
      if (!isRepositoryObjectSubtypeConflictDiagnostic(diagnostic)) {
        throw new Error(
          'Expected a public repository subtype-conflict diagnostic.',
        );
      }
      expect(diagnostic.details).toEqual({
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
      expect(manifest.entries[0]).toMatchObject({
        changeKind: 'ambiguous',
        exact: false,
      });
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('resolves a function-group embedded REPS include to FUGR/I under its group', async () => {
    const object = transportObject({
      name: 'LZFGT01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg/includes/lzfgt01',
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('ZFG', 'LZFGT01');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx, fetch } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).toHaveBeenCalledWith({
      groupName: 'ZFG',
      name: 'LZFGT01',
      ctx: expect.anything(),
    });
    expect(functionModuleGetMock).not.toHaveBeenCalled();
    expect(factoryGet).not.toHaveBeenCalledWith('LZFGT01', 'PROG');
    expect(factoryGet).not.toHaveBeenCalledWith('LZFGT01', 'PROG/I');
    expect(fetch).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'LZFGT01',
        }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'include:lzfgt01',
          sourceUri:
            '/sap/bc/adt/functions/groups/zfg/includes/lzfgt01/source/main',
          versionsUri:
            '/sap/bc/adt/functions/groups/zfg/includes/lzfgt01/source/main/versions',
        },
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
    expect(manifest.inventoryResolutions).toEqual([
      expect.objectContaining({
        outcome: 'resolved',
        object: { pgmid: 'LIMU', type: 'REPS', name: 'LZFGT01' },
        repositoryObject: { pgmid: 'R3TR', type: 'FUGR', name: 'ZFG' },
      }),
    ]);
  });

  it('resolves a FUGR/I leaf with a group-level URI under that group', async () => {
    const object = transportObject({
      name: 'LZFGT01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg',
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('ZFG', 'LZFGT01');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx, fetch } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).toHaveBeenCalledWith({
      groupName: 'ZFG',
      name: 'LZFGT01',
      ctx: expect.anything(),
    });
    expect(functionModuleGetMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'LZFGT01',
        }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG',
          packageName: 'ZPACKAGE',
        },
        component: expect.objectContaining({ id: 'include:lzfgt01' }),
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('resolves a namespaced embedded REPS include to FUGR/I under its namespaced group', async () => {
    const object = transportObject({
      name: '/DEMO/LFGF01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri:
        '/sap/bc/adt/functions/groups/%2FDEMO%2FFG_DEMO/includes/%2FDEMO%2FLFGF01',
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('/DEMO/FG_DEMO', '/DEMO/LFGF01');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).toHaveBeenCalledWith({
      groupName: '/DEMO/FG_DEMO',
      name: '/DEMO/LFGF01',
      ctx: expect.anything(),
    });
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: '/DEMO/LFGF01',
        }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: '/DEMO/FG_DEMO',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'include:/demo/lfgf01',
          sourceUri:
            '/sap/bc/adt/functions/groups/%2Fdemo%2Ffg_demo/includes/%2Fdemo%2Flfgf01/source/main',
          versionsUri:
            '/sap/bc/adt/functions/groups/%2Fdemo%2Ffg_demo/includes/%2Fdemo%2Flfgf01/source/main/versions',
        },
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('keeps a REPS leaf with an fmodules URI fail-closed instead of resolving an include', async () => {
    const object = transportObject({
      name: 'LZFGT01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg/fmodules/zfm_demo_calc',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([]);
    const { ctx, quickSearch } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).not.toHaveBeenCalled();
    expect(functionModuleGetMock).not.toHaveBeenCalled();
    expect(quickSearch).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'LZFGT01',
        }),
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
    expect(manifest.entries[0]).not.toHaveProperty('repositoryObject');
  });

  it('keeps an embedded REPS include whose URI names a different include fail-closed', async () => {
    const object = transportObject({
      name: 'LZFGT01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg/includes/lother01',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([]);
    const { ctx, quickSearch } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).not.toHaveBeenCalled();
    expect(quickSearch).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
  });

  it('resolves a URI-less FUGR/I leaf corroborated by quick search', async () => {
    const object = transportObject({
      name: 'LZFG_DEMOF01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('ZFG_DEMO', 'LZFG_DEMOF01');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx, quickSearch } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'LZFG_DEMOF01',
            uri: '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01',
          },
        ],
      },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(quickSearch).toHaveBeenCalledWith({
      query: 'LZFG_DEMOF01',
      maxResults: 50,
    });
    expect(functionIncludeGetMock).toHaveBeenCalledWith({
      groupName: 'ZFG_DEMO',
      name: 'LZFG_DEMOF01',
      ctx: expect.anything(),
    });
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'LZFG_DEMOF01',
        }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG_DEMO',
          packageName: 'ZPACKAGE',
        },
        component: expect.objectContaining({ id: 'include:lzfg_demof01' }),
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('does not accept a bare group-URI search hit that names a different include', async () => {
    const object = transportObject({
      name: 'LZFG_DEMOF01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'LOTHERF01',
            uri: '/sap/bc/adt/functions/groups/zfg_demo',
          },
        ],
      },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
  });

  it('reports a statusless quick-search network failure as OBJECT_METADATA_HTTP_ERROR', async () => {
    const object = transportObject({
      name: 'LZFG_DEMOF01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());
    quickSearch.mockRejectedValue(new Error('ECONNRESET network unreachable'));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(functionIncludeGetMock).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'OBJECT_METADATA_HTTP_ERROR',
        }),
      }),
    ]);
  });

  it('propagates the CTS deletion flag of a FUGR/I leaf into deleted-version selection', async () => {
    const object = transportObject({
      name: 'LZFGT01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      deleted: true,
      objectUri: '/sap/bc/adt/functions/groups/zfg/includes/lzfgt01',
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('ZFG', 'LZFGT01');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        component: expect.objectContaining({ id: 'include:lzfgt01' }),
        changeKind: 'deleted',
        exact: true,
        base,
      }),
    ]);
    expect(manifest.entries[0]).not.toMatchObject({ changeKind: 'modified' });
  });

  it("keeps the 'main' component id for the group's system TOP include leaf", async () => {
    const object = transportObject({
      name: 'LZFGTOP',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg/includes/lzfgtop',
      metadata: rootSourceMetadata(),
    });
    functionIncludeObject('ZFG', 'LZFGTOP');
    mockResolution([object], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        component: expect.objectContaining({ id: 'main' }),
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('matches a standalone include with a contextRef against its PROG/I source type selector', async () => {
    const object = transportObject({
      name: 'ZPROG_TOP',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zprog_top',
      includeReferenceUri: false,
      metadata: {
        ...rootSourceMetadata(),
        contextRef: {
          name: 'ZPROG',
          type: 'PROG/P',
          uri: '/sap/bc/adt/programs/programs/zprog',
        },
      },
    });
    const mainProgram = transportObject({
      name: 'ZPROG',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/P',
      objectUri: '/sap/bc/adt/programs/programs/zprog',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object, mainProgram], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      { selector: { type: 'PROG/I' } },
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZPROG_TOP',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZPROG_TOP',
        }),
        exact: true,
        head,
      }),
    ]);
  });

  it('keeps same-name PROG/I include and PROG/PX text pool as separate manifest entries', async () => {
    const includeObj = transportObject({
      name: 'ZDEMO_INCL_TX',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_tx',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    const textPoolObj = transportObject({
      name: 'ZDEMO_INCL_TX',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/zdemo_incl_tx',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            type: 'REPT',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
            ],
          },
        ],
      },
    });
    mockResolution([includeObj, textPoolObj], ['DEVK900002']);
    const head = version('00002', 0, ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_INCL_TX',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZDEMO_INCL_TX',
        }),
      }),
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPT',
          name: 'ZDEMO_INCL_TX',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'PROG/PX',
          name: 'ZDEMO_INCL_TX',
        }),
      }),
    ]);
  });

  it('returns a typed diagnostic for a REPS leaf whose owner cannot be established', async () => {
    const object = transportObject({
      name: 'ZPROG_F01',
      type: 'REPS',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([]);
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZPROG_F01',
        }),
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
    expect(manifest.inventoryResolutions).toEqual([
      expect.objectContaining({
        outcome: 'unresolved',
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZPROG_F01' },
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
  });

  it('keeps the unresolved REPS inventory identity identical to the input reference', async () => {
    const object = transportObject({
      name: 'ZPROG_F02',
      type: 'REPS',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn().mockResolvedValue([]);
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZPROG_F02' },
        changeKind: 'unsupported',
        diagnostic: expect.objectContaining({
          code: 'REPS_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
    // The unresolved leaf must not gain a divergent repository identity:
    // its inventory identity is the input reference itself.
    expect(manifest.entries[0]).not.toHaveProperty('repositoryObject');
    expect(manifest.inventoryResolutions).toEqual([
      expect.objectContaining({
        outcome: 'unresolved',
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZPROG_F02' },
      }),
    ]);
  });

  it('resolves a URI-less LIMU REPS leaf with PROG/I workbench type to its include', async () => {
    const object = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      includeReferenceUri: false,
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZPACKAGE',
        },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'main',
          sourceUri: '/sap/bc/adt/programs/includes/zdemo_incl_01/source/main',
          versionsUri:
            '/sap/bc/adt/programs/includes/zdemo_incl_01/source/main/versions',
        },
        sourceTransport: 'DEVK900101',
        changeKind: 'modified',
        exact: true,
        base,
        head,
      }),
    ]);
  });

  it('resolves a URI-less LIMU REPS module-pool leaf to its owning program', async () => {
    const object = transportObject({
      name: 'ZDEMO_MODULE_POOL',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/M',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MODULE_POOL', 'PROG');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_MODULE_POOL',
      packageName: 'ZPACKAGE',
    });
  });

  it('resolves a URI-less LIMU REPS subroutine-pool leaf to its owning program', async () => {
    const object = transportObject({
      name: 'ZDEMO_SUBROUTINE_POOL',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/S',
      includeReferenceUri: false,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_SUBROUTINE_POOL', 'PROG');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_SUBROUTINE_POOL',
      packageName: 'ZPACKAGE',
    });
  });

  it('strips query parameters from a program URI when resolving the REPS owner', async () => {
    const object = transportObject({
      name: 'ZDEMO_MODULE_POOL',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/M',
      metadata: rootSourceMetadata(),
    });
    const withQuery = {
      ...object,
      uri: `${object.uri as string}?context=p-XYZ`,
    };
    mockResolution([withQuery], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MODULE_POOL', 'PROG');
    expect(manifest.entries[0]?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_MODULE_POOL',
      packageName: 'ZPACKAGE',
    });
  });

  it('strips query parameters from an include URI when resolving the REPS owner', async () => {
    const object = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    const withQuery = {
      ...object,
      uri: `${object.uri as string}?context=p-XYZ`,
    };
    mockResolution([withQuery], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
    expect(manifest.entries[0]?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'PROG/I',
      name: 'ZDEMO_INCL_01',
      packageName: 'ZPACKAGE',
    });
  });

  it('resolves an R3TR PROG entry with PROG/I workbench type to its include', async () => {
    const object = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'PROG',
      pgmid: 'R3TR',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'PROG/I',
      name: 'ZDEMO_INCL_01',
      packageName: 'ZPACKAGE',
    });
  });

  it('collapses a generic PROG entry and its PROG/I leaf into one include entry', async () => {
    const program = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'PROG',
      pgmid: 'R3TR',
      wbtype: 'PROG',
      objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    const leaf = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      includeReferenceUri: false,
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    mockResolution([program, leaf], ['DEVK900101', 'DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventory).toHaveLength(2);
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/I',
        name: 'ZDEMO_INCL_01',
      },
      sourceTransport: 'DEVK900101',
      changeKind: 'modified',
      exact: true,
    });
    // inventoryResolutions is sorted deterministically: LIMU sorts
    // before R3TR at equal source transports. The collapsed bare PROG
    // reference is reconciled to the winning PROG/I subtype so both audit
    // rows report the same resolved object identity.
    expect(
      manifest.inventoryResolutions?.map((resolution) =>
        resolution.outcome === 'resolved'
          ? resolution.repositoryObject.type
          : undefined,
      ),
    ).toEqual(['PROG/I', 'PROG/I']);
  });

  it.each([404, 400])(
    'falls back from a failed PROG load (HTTP %i) to the PROG/I include model',
    async (status) => {
      const object = transportObject({
        name: 'ZDEMO_INCL_01',
        type: 'REPS',
        pgmid: 'LIMU',
        wbtype: 'REPS',
        // The programs/programs URI resolves the leaf to a generic PROG
        // repository owner, whose metadata load then misses: the object is
        // really an ABAP include.
        objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
      });
      // Type-keyed models prove the endpoints: the generic PROG model is
      // registered under the programs endpoint and always rejects, while
      // the PROG/I retry loads the include model at the includes endpoint.
      const programLoad = vi.fn().mockRejectedValue({ status });
      const includeLoad = vi.fn().mockResolvedValue(undefined);
      factoryObjects.set('PROG/ZDEMO_INCL_01', {
        objectUri: '/sap/bc/adt/programs/programs/zdemo_incl_01',
        metadataSnapshot: () => ({}),
        load: programLoad,
      });
      factoryObjects.set('PROG/I/ZDEMO_INCL_01', {
        objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
        metadataSnapshot: () => rootSourceMetadata(),
        load: includeLoad,
      });
      mockResolution([object], ['DEVK900101']);
      const head = version('00002', 0, ['DEVK900101']);
      const base = version('00001', 1, ['DEVK800001']);
      const { ctx } = contextWithVersions(
        vi.fn().mockResolvedValue([head, base]),
      );

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG');
      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
      expect(programLoad).toHaveBeenCalledTimes(1);
      expect(includeLoad).toHaveBeenCalledTimes(1);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'main',
          sourceUri: '/sap/bc/adt/programs/includes/zdemo_incl_01/source/main',
          versionsUri:
            '/sap/bc/adt/programs/includes/zdemo_incl_01/source/main/versions',
        },
        changeKind: 'modified',
        exact: true,
        base,
        head,
      });
      expect(manifest.inventoryResolutions?.[0]).toMatchObject({
        outcome: 'resolved',
        repositoryObject: { type: 'PROG/I' },
      });
    },
  );

  it('keeps a FUGR/I include leaf off the program and include endpoints', async () => {
    const object = transportObject({
      name: 'ZDEMO_FUGR_INCL',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'FUGR/I',
      includeReferenceUri: false,
      // No factory model under this name and no group evidence: the leaf
      // stays fail-closed instead of being routed to a program or
      // program-include model, even with the FUGR/I workbench type.
      factoryName: 'ZDEMO_FUGR_INCL_UNREGISTERED',
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx, quickSearch } = contextWithVersions(
      vi.fn().mockResolvedValue([head]),
    );
    // An answered search without a corroborating hit keeps the leaf
    // fail-closed as unresolved (a failed search would instead surface
    // as OBJECT_METADATA_HTTP_ERROR).
    quickSearch.mockResolvedValue({
      objectReferences: { objectReference: [] },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // The uncorroborated FUGR/I leaf is probed through quick search only:
    // no factory model is loaded and no program endpoint is consulted.
    expect(quickSearch).toHaveBeenCalledWith({
      query: 'ZDEMO_FUGR_INCL',
      maxResults: 50,
    });
    expect(functionIncludeGetMock).not.toHaveBeenCalled();
    expect(factoryGet).not.toHaveBeenCalled();
    expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_FUGR_INCL', 'PROG');
    expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_FUGR_INCL', 'PROG/I');
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_FUGR_INCL' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'REPS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]).not.toHaveProperty('repositoryObject');
  });

  it.each([404, 400])(
    'keeps repositoryObject on the entry when a generic R3TR PROG falls back to PROG/I (HTTP %i)',
    async (status) => {
      const object = transportObject({
        name: 'ZDEMO_FALLBACK_PROG',
        type: 'PROG',
        pgmid: 'R3TR',
        wbtype: 'PROG',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_fallback_prog',
      });
      // Type-keyed models prove the endpoints: the generic PROG model is
      // registered under the programs endpoint and always rejects, while
      // the PROG/I retry loads the include model at the includes endpoint.
      const programLoad = vi.fn().mockRejectedValue({ status });
      const includeLoad = vi.fn().mockResolvedValue(undefined);
      factoryObjects.set('PROG/ZDEMO_FALLBACK_PROG', {
        objectUri: '/sap/bc/adt/programs/programs/zdemo_fallback_prog',
        metadataSnapshot: () => ({}),
        load: programLoad,
      });
      factoryObjects.set('PROG/I/ZDEMO_FALLBACK_PROG', {
        objectUri: '/sap/bc/adt/programs/includes/zdemo_fallback_prog',
        metadataSnapshot: () => rootSourceMetadata(),
        load: includeLoad,
      });
      mockResolution([object], ['DEVK900101']);
      const head = version('00002', 0, ['DEVK900101']);
      const base = version('00001', 1, ['DEVK800001']);
      const { ctx } = contextWithVersions(
        vi.fn().mockResolvedValue([head, base]),
      );

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_FALLBACK_PROG', 'PROG');
      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_FALLBACK_PROG', 'PROG/I');
      expect(programLoad).toHaveBeenCalledTimes(1);
      expect(includeLoad).toHaveBeenCalledTimes(1);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]?.repositoryObject).toEqual({
        pgmid: 'R3TR',
        type: 'PROG/I',
        name: 'ZDEMO_FALLBACK_PROG',
        packageName: 'ZPACKAGE',
      });
      expect(manifest.entries[0]?.component).toMatchObject({
        sourceUri:
          '/sap/bc/adt/programs/includes/zdemo_fallback_prog/source/main',
        versionsUri:
          '/sap/bc/adt/programs/includes/zdemo_fallback_prog/source/main/versions',
      });
    },
  );

  it('keeps deletion evidence when a deleted REPS leaf follows a live R3TR PROG/I row', async () => {
    const directRow = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'PROG',
      pgmid: 'R3TR',
      wbtype: 'PROG/I',
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    const deletedLeaf = transportObject({
      name: 'ZDEMO_INCL_01',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'PROG/I',
      deleted: true,
      includeReferenceUri: false,
      objectUri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
      metadata: rootSourceMetadata(),
    });
    mockResolution([directRow, deletedLeaf], ['DEVK900101', 'DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // The live R3TR PROG/I row is retained as the entry identity, but the
    // deleted REPS leaf collapsed into the same repository object keeps its
    // deletion evidence: the entry selects versions through the
    // deleted-source path, which reports the deletion base without a head.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/I',
        name: 'ZDEMO_INCL_01',
      },
      changeKind: 'deleted',
      exact: true,
      base,
    });
  });

  it('loads an explicit R3TR PROG/P main program through the registered program model', async () => {
    const object = transportObject({
      name: 'ZDEMO_MAIN_PROG',
      type: 'PROG',
      pgmid: 'R3TR',
      wbtype: 'PROG/P',
      objectUri: '/sap/bc/adt/programs/programs/zdemo_main_prog',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // The ADK registry registers the program model under PROG; PROG/P
    // resolves through the registry's main-type fallback, so the explicit
    // main-program subtype must not surface as unsupported.
    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MAIN_PROG', 'PROG/P');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/P',
        name: 'ZDEMO_MAIN_PROG',
        packageName: 'ZPACKAGE',
      },
      changeKind: 'added',
      exact: true,
    });
  });

  it('preserves an explicit TABL/DS workbench subtype and loads the structure model', async () => {
    const object = transportObject({
      name: 'Z_DEMO_STRUCT',
      type: 'TABL',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/z_demo_struct',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // The CTS wbtype already names the DDIC structure subtype, so the
    // discovery must go straight to the structures endpoint model without
    // probing the tables endpoint first.
    expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_STRUCT', 'TABL/DS');
    expect(factoryGet).not.toHaveBeenCalledWith('Z_DEMO_STRUCT', 'TABL');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'TABL/DS',
        name: 'Z_DEMO_STRUCT',
        packageName: 'ZPACKAGE',
      },
      changeKind: 'added',
      exact: true,
    });
    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: { type: 'TABL/DS' },
    });
  });

  it('preserves an explicit TABL/DT workbench subtype on the tables endpoint', async () => {
    const object = transportObject({
      name: 'Z_DEMO_TABL',
      type: 'TABL',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/z_demo_tabl',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // An explicit table subtype resolves through the registry's main-type
    // fallback and must never retry against the structures endpoint.
    expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_TABL', 'TABL/DT');
    expect(factoryGet).not.toHaveBeenCalledWith('Z_DEMO_TABL', 'TABL/DS');
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: { pgmid: 'R3TR', type: 'TABL/DT', name: 'Z_DEMO_TABL' },
      changeKind: 'added',
      exact: true,
    });
  });

  it.each([404, 400])(
    'does not fall back to TABL/DS when an explicit TABL/DT load fails with HTTP %i',
    async (status) => {
      const object = transportObject({
        name: 'Z_DEMO_TABLE_GONE',
        type: 'TABL',
        wbtype: 'TABL/DT',
        objectUri: '/sap/bc/adt/ddic/tables/z_demo_table_gone',
        load: vi.fn().mockRejectedValue({ status }),
        metadata: rootSourceMetadata(),
      });
      mockResolution([object], ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      // An explicit TABL/DT row names the table subtype: the missing table
      // is a real metadata failure, not an omitted subtype, so the
      // structure retry must not fire.
      expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_TABLE_GONE', 'TABL/DT');
      expect(factoryGet).not.toHaveBeenCalledWith(
        'Z_DEMO_TABLE_GONE',
        'TABL/DS',
      );
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEMO_TABLE_GONE' },
        changeKind: 'unsupported',
        exact: false,
      });
      expect(manifest.entries[0]?.diagnostic?.code).toBeDefined();
    },
  );

  it.each([404, 400])(
    'falls back from a failed bare TABL load (HTTP %i) to the TABL/DS structure model',
    async (status) => {
      const bareRow = transportObject({
        name: 'Z_DEMO_STRUCT_TBL',
        type: 'TABL',
        wbtype: 'TABL',
        objectUri: '/sap/bc/adt/ddic/tables/z_demo_struct_tbl',
      });
      // A real CTS row may omit the workbench subtype entirely.
      const object = { ...bareRow, wbtype: undefined };
      // Type-keyed models prove the endpoints: the bare TABL model is
      // registered under the tables endpoint and always rejects, while
      // the TABL/DS retry loads the structure model at the structures
      // endpoint.
      const tableLoad = vi.fn().mockRejectedValue({ status });
      const structureLoad = vi.fn().mockResolvedValue(undefined);
      factoryObjects.set('TABL/Z_DEMO_STRUCT_TBL', {
        objectUri: '/sap/bc/adt/ddic/tables/z_demo_struct_tbl',
        metadataSnapshot: () => ({}),
        load: tableLoad,
      });
      factoryObjects.set('TABL/DS/Z_DEMO_STRUCT_TBL', {
        objectUri: '/sap/bc/adt/ddic/structures/z_demo_struct_tbl',
        metadataSnapshot: () => rootSourceMetadata(),
        load: structureLoad,
      });
      mockResolution([object], ['DEVK900101']);
      const head = version('00002', 0, ['DEVK900101']);
      const base = version('00001', 1, ['DEVK800001']);
      const { ctx } = contextWithVersions(
        vi.fn().mockResolvedValue([head, base]),
      );

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_STRUCT_TBL', 'TABL');
      expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_STRUCT_TBL', 'TABL/DS');
      expect(tableLoad).toHaveBeenCalledTimes(1);
      expect(structureLoad).toHaveBeenCalledTimes(1);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEMO_STRUCT_TBL' },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'TABL/DS',
          name: 'Z_DEMO_STRUCT_TBL',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'main',
          sourceUri:
            '/sap/bc/adt/ddic/structures/z_demo_struct_tbl/source/main',
          versionsUri:
            '/sap/bc/adt/ddic/structures/z_demo_struct_tbl/source/main/versions',
        },
        changeKind: 'modified',
        exact: true,
        base,
        head,
      });
      expect(manifest.inventoryResolutions?.[0]).toMatchObject({
        outcome: 'resolved',
        repositoryObject: { type: 'TABL/DS' },
      });
    },
  );

  it('does not fall back to TABL/DS when the bare TABL load succeeds', async () => {
    const object = transportObject({
      name: 'Z_DEMO_TABLE',
      type: 'TABL',
      wbtype: 'TABL',
      objectUri: '/sap/bc/adt/ddic/tables/z_demo_table',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledTimes(1);
    expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_TABLE', 'TABL');
    // A successful bare-TABL discovery is its own repository owner: no
    // subtype reconciliation happens and no repositoryObject is emitted.
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEMO_TABLE' },
      changeKind: 'added',
      exact: true,
    });
    expect(manifest.entries[0]).not.toHaveProperty('repositoryObject');
  });

  it.each([401, 403, 500])(
    'does not fall back to TABL/DS when the bare TABL load fails with HTTP %i',
    async (status) => {
      const object = transportObject({
        name: 'Z_DEMO_TABLE_DOWN',
        type: 'TABL',
        wbtype: 'TABL',
        objectUri: '/sap/bc/adt/ddic/tables/z_demo_table_down',
        load: vi.fn().mockRejectedValue({ status }),
        metadata: rootSourceMetadata(),
      });
      mockResolution([object], ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('Z_DEMO_TABLE_DOWN', 'TABL');
      expect(factoryGet).not.toHaveBeenCalledWith(
        'Z_DEMO_TABLE_DOWN',
        'TABL/DS',
      );
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEMO_TABLE_DOWN' },
        changeKind: 'unsupported',
        exact: false,
      });
      expect(manifest.entries[0]?.diagnostic?.code).toBeDefined();
    },
  );

  it('defers a bare TABL row to discovery and emits it under an exact TABL/DS selector', async () => {
    const object = transportObject({
      name: 'Z_DEFERRED_STRUCT',
      type: 'TABL',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/ddic/tables/z_deferred_struct',
    });
    // The bare TABL model (tables endpoint) rejects recoverably while the
    // TABL/DS retry loads the structure model: the CTS row omitted the
    // workbench subtype, so only discovery can prove the structure.
    const tableLoad = vi.fn().mockRejectedValue({ status: 404 });
    const structureLoad = vi.fn().mockResolvedValue(undefined);
    factoryObjects.set('TABL/Z_DEFERRED_STRUCT', {
      objectUri: '/sap/bc/adt/ddic/tables/z_deferred_struct',
      metadataSnapshot: () => ({}),
      load: tableLoad,
    });
    factoryObjects.set('TABL/DS/Z_DEFERRED_STRUCT', {
      objectUri: '/sap/bc/adt/ddic/structures/z_deferred_struct',
      metadataSnapshot: () => rootSourceMetadata(),
      load: structureLoad,
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['TABL/DS'] } },
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('Z_DEFERRED_STRUCT', 'TABL');
    expect(factoryGet).toHaveBeenCalledWith('Z_DEFERRED_STRUCT', 'TABL/DS');
    expect(tableLoad).toHaveBeenCalledTimes(1);
    expect(structureLoad).toHaveBeenCalledTimes(1);
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEFERRED_STRUCT' },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'TABL/DS',
        name: 'Z_DEFERRED_STRUCT',
        packageName: 'ZPACKAGE',
      },
      changeKind: 'added',
      exact: true,
    });
    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: { type: 'TABL/DS' },
    });
  });

  it('excludes a generic-endpoint TABL table from an exact TABL/DS selector', async () => {
    const object = transportObject({
      name: 'Z_PLAIN_TABLE',
      type: 'TABL',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/ddic/tables/z_plain_table',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['TABL/DS'] } },
      ctx,
    );

    // The bare row was deferred to discovery, the generic load succeeded,
    // and the resolved type is still the bare table: the exact structure
    // selector excludes it instead of emitting a mistyped entry.
    expect(factoryGet).toHaveBeenCalledTimes(1);
    expect(factoryGet).toHaveBeenCalledWith('Z_PLAIN_TABLE', 'TABL');
    expect(factoryGet).not.toHaveBeenCalledWith('Z_PLAIN_TABLE', 'TABL/DS');
    expect(manifest.entries).toEqual([]);
    // Inventory completeness is selector-independent: the row stays
    // reported as resolved on the bare table owner.
    expect(manifest.inventoryResolutions).toEqual([
      {
        outcome: 'resolved',
        object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_PLAIN_TABLE' },
        sourceTransport: 'DEVK900101',
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'TABL',
          name: 'Z_PLAIN_TABLE',
        },
      },
    ]);
  });

  it('excludes a deferred bare TABL row whose discovery fails under an exact TABL/DS selector', async () => {
    const object = transportObject({
      name: 'Z_STRUCT_GONE',
      type: 'TABL',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/ddic/tables/z_struct_gone',
    });
    const tableLoad = vi.fn().mockRejectedValue({ status: 404 });
    const structureLoad = vi.fn().mockRejectedValue({ status: 404 });
    factoryObjects.set('TABL/Z_STRUCT_GONE', {
      objectUri: '/sap/bc/adt/ddic/tables/z_struct_gone',
      metadataSnapshot: () => ({}),
      load: tableLoad,
    });
    factoryObjects.set('TABL/DS/Z_STRUCT_GONE', {
      objectUri: '/sap/bc/adt/ddic/structures/z_struct_gone',
      metadataSnapshot: () => ({}),
      load: structureLoad,
    });
    mockResolution([object], ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['TABL/DS'] } },
      ctx,
    );

    // Neither endpoint could prove the subtype, so no resolved type exists
    // and the exact selector emits no entry — not even an untyped failure
    // entry that would violate the TABL/DS contract.
    expect(tableLoad).toHaveBeenCalledTimes(1);
    expect(structureLoad).toHaveBeenCalledTimes(1);
    expect(manifest.entries).toEqual([]);
    expect(manifest.inventoryResolutions).toHaveLength(1);
    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: { type: 'TABL' },
    });
  });

  it('drops an explicit TABL/DT row under an exact TABL/DS selector without discovery', async () => {
    const object = transportObject({
      name: 'Z_KNOWN_TABLE',
      type: 'TABL',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/z_known_table',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['TABL/DS'] } },
      ctx,
    );

    // A bare TABL can never be proven to be TABL/DT, so only the
    // fallback-provable TABL/DS subtype defers: the explicitly typed table
    // row is dropped before discovery without any endpoint load.
    expect(factoryGet).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([]);
  });

  it('defers a bare PROG row to discovery and emits it under an exact PROG/I selector', async () => {
    const object = transportObject({
      name: 'Z_DEFERRED_INCLUDE',
      type: 'PROG',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/programs/programs/z_deferred_include',
    });
    const programLoad = vi.fn().mockRejectedValue({ status: 400 });
    const includeLoad = vi.fn().mockResolvedValue(undefined);
    factoryObjects.set('PROG/Z_DEFERRED_INCLUDE', {
      objectUri: '/sap/bc/adt/programs/programs/z_deferred_include',
      metadataSnapshot: () => ({}),
      load: programLoad,
    });
    factoryObjects.set('PROG/I/Z_DEFERRED_INCLUDE', {
      objectUri: '/sap/bc/adt/programs/includes/z_deferred_include',
      metadataSnapshot: () => rootSourceMetadata(),
      load: includeLoad,
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['PROG/I'] } },
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('Z_DEFERRED_INCLUDE', 'PROG');
    expect(factoryGet).toHaveBeenCalledWith('Z_DEFERRED_INCLUDE', 'PROG/I');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'PROG', name: 'Z_DEFERRED_INCLUDE' },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/I',
        name: 'Z_DEFERRED_INCLUDE',
        packageName: 'ZPACKAGE',
      },
      changeKind: 'added',
      exact: true,
    });
  });

  it('excludes a generic-endpoint PROG main program from an exact PROG/I selector', async () => {
    const object = transportObject({
      name: 'Z_PLAIN_PROGRAM',
      type: 'PROG',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/programs/programs/z_plain_program',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['PROG/I'] } },
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledTimes(1);
    expect(factoryGet).toHaveBeenCalledWith('Z_PLAIN_PROGRAM', 'PROG');
    expect(factoryGet).not.toHaveBeenCalledWith('Z_PLAIN_PROGRAM', 'PROG/I');
    expect(manifest.entries).toEqual([]);
  });

  it('emits the explicit TABL/DS sibling row when a bare TABL row is also deferred', async () => {
    const bareRow = transportObject({
      name: 'Z_BOTH_EVIDENCE',
      type: 'TABL',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/ddic/tables/z_both_evidence',
    });
    const explicitRow = transportObject({
      name: 'Z_BOTH_EVIDENCE',
      type: 'TABL/DS',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/z_both_evidence',
      metadata: rootSourceMetadata(),
    });
    mockResolution([bareRow, explicitRow], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['TABL/DS'] } },
      ctx,
    );

    // Distinct CTS types keep the two rows on separate object keys (the
    // transport collector dedupes identical pgmid/type/name keys), so the
    // deferral flags stay independent: only the bare row is deferred. The
    // explicit subtype row wins the repository collapse, so the deferred
    // bare row never gates the entry: the structure model loads directly
    // and exactly one entry is emitted.
    expect(factoryGet).toHaveBeenCalledWith('Z_BOTH_EVIDENCE', 'TABL/DS');
    expect(factoryGet).not.toHaveBeenCalledWith('Z_BOTH_EVIDENCE', 'TABL');
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'TABL/DS', name: 'Z_BOTH_EVIDENCE' },
      changeKind: 'added',
      exact: true,
    });
    // The CTS row already names the subtype, so the entry identity matches
    // the repository owner and no separate repositoryObject is emitted.
    expect(manifest.entries[0]).not.toHaveProperty('repositoryObject');
  });

  it.each([
    ['bare row first', true],
    ['TABD row first', false],
  ])(
    'keeps an ordinary selector match collapsed under a deferred bare TABL owner (%s)',
    async (_label, bareFirst) => {
      const bareRow = transportObject({
        name: 'Z_OWNER_EVIDENCE',
        type: 'TABL',
        wbtype: undefined,
        objectUri: '/sap/bc/adt/ddic/tables/z_owner_evidence',
        metadata: rootSourceMetadata(),
      });
      const tabdRow = transportObject({
        name: 'Z_OWNER_EVIDENCE',
        type: 'TABD',
        pgmid: 'LIMU',
        wbtype: 'TABL/DT',
        objectUri: '/sap/bc/adt/ddic/tables/z_owner_evidence',
        metadata: rootSourceMetadata(),
      });
      const rows = bareFirst ? [bareRow, tabdRow] : [tabdRow, bareRow];
      mockResolution(rows, ['DEVK900101']);
      const head = version('00001', 0, ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        { selector: { type: ['TABL/DS', 'TABD'] } },
        ctx,
      );

      // The LIMU/TABD row ordinarily matches the 'TABD' selector dimension
      // and collapses under the direct-owner bare TABL row, which the
      // exact 'TABL/DS' dimension merely deferred: the ordinary evidence
      // must bypass the deferred winner's subtype-proof gate, or the
      // reconciled TABL/DT owner would silently lose its entry.
      expect(factoryGet).toHaveBeenCalledWith('Z_OWNER_EVIDENCE', 'TABL/DT');
      expect(factoryGet).not.toHaveBeenCalledWith('Z_OWNER_EVIDENCE', 'TABL');
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_OWNER_EVIDENCE' },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'TABL/DT',
          name: 'Z_OWNER_EVIDENCE',
        },
        changeKind: 'added',
        exact: true,
      });
    },
  );

  it('keeps a deferred main program gated when a same-name PROG/PX text pool ordinarily matches', async () => {
    const programRow = transportObject({
      name: 'ZTEXTPOOL_PROG',
      type: 'PROG',
      wbtype: undefined,
      objectUri: '/sap/bc/adt/programs/programs/ztextpool_prog',
      metadata: rootSourceMetadata(),
    });
    const textPoolRow = transportObject({
      name: 'ZTEXTPOOL_PROG',
      type: 'REPT',
      pgmid: 'LIMU',
      wbtype: 'PROG/PX',
      objectUri: '/sap/bc/adt/textelements/programs/ztextpool_prog',
      // Registered under the text pool's own discovery type: PROG/PX does
      // not share the program's dedupe namespace, so the two rows stay
      // separate repository owners with separate models.
      factoryName: 'PROG/PX/ZTEXTPOOL_PROG',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        subobject: [
          {
            name: 'symbols',
            type: 'REPT',
            link: [
              {
                rel: 'http://www.sap.com/adt/relations/source',
                href: 'source/symbols',
                type: 'application/vnd.sap.adt.textelements.symbols.v1',
              },
              { rel: VERSIONS_RELATION, href: 'source/symbols/versions' },
            ],
          },
        ],
      },
    });
    mockResolution([programRow, textPoolRow], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      { selector: { type: ['PROG/I', 'REPT'] } },
      ctx,
    );

    // The text pool ordinarily matches the 'REPT' dimension, but PROG/PX
    // does not share the bare program's dedupe namespace: its ordinary
    // match must NOT clear the deferred program's subtype-proof gate, so
    // the generic-endpoint main program (resolved type 'PROG') stays
    // excluded and only the text pool entry is emitted.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'LIMU', type: 'REPT', name: 'ZTEXTPOOL_PROG' },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name: 'ZTEXTPOOL_PROG',
      },
      changeKind: 'added',
      exact: true,
    });
  });

  it('discovers a DDLX source through its sibling-self relative links without doubling', async () => {
    const object = transportObject({
      name: 'Z_AFF_DDLX',
      type: 'DDLX',
      wbtype: 'DDLX/EX',
      objectUri: '/sap/bc/adt/ddic/ddlx/sources/z_aff_ddlx',
      metadata: {
        packageRef: { name: 'Z_AFF' },
        // SAP ADT emits DDLX links in the RFC 3986 sibling-self form; the
        // literal resolution would double the object segment.
        sourceUri: './z_aff_ddlx/source/main',
        link: {
          rel: VERSIONS_RELATION,
          href: './z_aff_ddlx/source/main/versions',
        },
      },
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'DDLX', name: 'Z_AFF_DDLX' },
      component: {
        id: 'main',
        sourceUri: '/sap/bc/adt/ddic/ddlx/sources/z_aff_ddlx/source/main',
        versionsUri:
          '/sap/bc/adt/ddic/ddlx/sources/z_aff_ddlx/source/main/versions',
      },
      changeKind: 'added',
      exact: true,
    });
  });

  it('keeps a function group and its same-named function module as distinct entries', async () => {
    const group = transportObject({
      name: 'ZDEMO_NAME',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zdemo_name',
      metadata: rootSourceMetadata(),
    });
    const func = transportObject({
      name: 'ZDEMO_NAME',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUGR',
      includeReferenceUri: false,
      // A distinct factory key keeps the group's own model intact: a
      // same-named FUNC model would overwrite it and let the group entry
      // read module history from a program-shaped URI vacuously.
      factoryName: 'ZDEMO_FUNC',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZDEMO_NAME', 'ZDEMO_NAME');
    mockResolution([group, func], ['DEVK900101', 'DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx, quickSearch } = contextWithVersions(listVersions);
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'ZDEMO_NAME',
            uri: '/sap/bc/adt/functions/groups/zdemo_name/fmodules/zdemo_name',
          },
        ],
      },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventory).toHaveLength(2);
    expect(manifest.entries).toHaveLength(2);
    const groupEntry = manifest.entries.find(
      (entry) => entry.object.type === 'FUGR',
    );
    const funcEntry = manifest.entries.find(
      (entry) => entry.object.type === 'FUNC',
    );
    // The group entry is its own repository owner; the function module
    // resolves through FUGR/FF and reports the owning group. A main-type
    // dedup key must not collapse the two into a single entry.
    expect(groupEntry?.repositoryObject).toBeUndefined();
    expect(funcEntry?.repositoryObject).toEqual({
      pgmid: 'R3TR',
      type: 'FUGR',
      name: 'ZDEMO_NAME',
      packageName: 'ZPACKAGE',
    });
    // The group entry reads the group's own source history; the function
    // module reads its /fmodules/ module history — both must reach the
    // versions feed reader instead of one shape masking the other.
    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/functions/groups/zdemo_name/source/main/versions',
    );
    expect(listVersions).toHaveBeenCalledWith(
      '/sap/bc/adt/functions/groups/zdemo_name/fmodules/zdemo_name/source/main/versions',
    );
  });

  it.each([401, 403, 500])(
    'does not fall back to PROG/I when the PROG load fails with HTTP %i',
    async (status) => {
      const object = transportObject({
        name: 'ZDEMO_NEG_PROG',
        type: 'REPS',
        pgmid: 'LIMU',
        wbtype: 'REPS',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_neg_prog',
        load: vi.fn().mockRejectedValue({ status }),
        metadata: rootSourceMetadata(),
      });
      mockResolution([object], ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_NEG_PROG', 'PROG');
      expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_NEG_PROG', 'PROG/I');
      expect(manifest.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_NEG_PROG',
        },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'OBJECT_METADATA_HTTP_ERROR' },
      });
    },
  );

  it('does not fall back to PROG/I when the PROG load fails with a generic error', async () => {
    const object = transportObject({
      name: 'ZDEMO_NEG_PROG',
      type: 'REPS',
      pgmid: 'LIMU',
      wbtype: 'REPS',
      objectUri: '/sap/bc/adt/programs/programs/zdemo_neg_prog',
      load: vi.fn().mockRejectedValue(new Error('network interrupted')),
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_NEG_PROG', 'PROG');
    expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_NEG_PROG', 'PROG/I');
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_METADATA_LOAD_FAILED' },
    });
  });

  it.each([404, 400])(
    'does not fall back to PROG/I for an explicit PROG/P main program (HTTP %i)',
    async (status) => {
      const object = transportObject({
        name: 'ZDEMO_MAIN_PROG',
        type: 'PROG',
        pgmid: 'R3TR',
        wbtype: 'PROG/P',
        objectUri: '/sap/bc/adt/programs/programs/zdemo_main_prog',
        load: vi.fn().mockRejectedValue({ status }),
        metadata: rootSourceMetadata(),
      });
      mockResolution([object], ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MAIN_PROG', 'PROG/P');
      expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_MAIN_PROG', 'PROG');
      expect(factoryGet).not.toHaveBeenCalledWith('ZDEMO_MAIN_PROG', 'PROG/I');
      expect(manifest.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG/P',
          name: 'ZDEMO_MAIN_PROG',
        },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: {
          code:
            status === 404
              ? 'OBJECT_METADATA_NOT_FOUND'
              : 'OBJECT_METADATA_HTTP_ERROR',
        },
      });
    },
  );

  it('retains every CTS object and resolves supported LIMU leaves through their repository owner', async () => {
    const method = transportObject({
      name: 'ZCL_REVIEWED                  APPLY_CHANGE',
      type: 'METH',
      pgmid: 'LIMU',
      wbtype: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_reviewed/source/main',
      factoryName: 'ZCL_REVIEWED',
      metadata: rootSourceMetadata(),
    });
    const unsupported = transportObject({
      name: 'ZUNSUPPORTED',
      type: 'ZZZZ',
      pgmid: 'LIMU',
      wbtype: 'ZZZZ',
      objectUri:
        '/sap/bc/adt/repository/informationsystem/objectproperties/values',
    });
    mockResolution(
      [method, unsupported],
      ['DEVK900002', 'DEVK900002'],
      ['DEVK900001', 'DEVK900002'],
    );
    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900002'],
      { selector: { type: ['CLAS'] } },
      ctx,
    );

    expect(resolveTransportObjectsMock).toHaveBeenCalledWith(
      ['DEVK900002'],
      {},
      ctx,
    );
    expect(manifest.inventory).toEqual([
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'ZCL_REVIEWED                  APPLY_CHANGE',
        wbtype: 'CLAS',
        uri: '/sap/bc/adt/oo/classes/zcl_reviewed/source/main',
        objFunc: '',
        sourceTransport: 'DEVK900002',
      },
      {
        pgmid: 'LIMU',
        type: 'ZZZZ',
        name: 'ZUNSUPPORTED',
        wbtype: 'ZZZZ',
        uri: '/sap/bc/adt/repository/informationsystem/objectproperties/values',
        objFunc: '',
        sourceTransport: 'DEVK900002',
      },
    ]);
    expect(factoryGet).toHaveBeenCalledWith('ZCL_REVIEWED', 'CLAS');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'LIMU',
          type: 'METH',
          name: 'ZCL_REVIEWED                  APPLY_CHANGE',
          packageName: 'ZPACKAGE',
        },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_REVIEWED',
          packageName: 'ZPACKAGE',
        },
        sourceTransport: 'DEVK900002',
        changeKind: 'modified',
        exact: true,
      }),
    ]);
  });

  it.each([
    { ctsUriMode: 'with CTS URI', includeReferenceUri: true },
    { ctsUriMode: 'without CTS URI', includeReferenceUri: false },
  ])(
    'resolves URI-less class leaves to one immutable CLAS owner $ctsUriMode',
    async ({ includeReferenceUri }) => {
      const name = 'ZCL_VIM_DI3_UTILS';
      const objects = [
        ['CLSD', 'CLAS/OC'],
        ['CPUB', 'CLAS/OSU'],
        ['METH', 'CLAS/OM'],
        ['CPRO', 'CLAS/OSP'],
        ['CPRO', 'CLAS/OSO'],
      ].map(([type, wbtype]) =>
        transportObject({
          name:
            type === 'METH' ? `${name.padEnd(30)}GET_PO_ITEMS_FOR_DOCID` : name,
          type,
          wbtype,
          pgmid: 'LIMU',
          factoryName: name,
          objectUri: '/sap/bc/adt/oo/classes/zcl_vim_di3_utils',
          includeReferenceUri,
          metadata: rootSourceMetadata(),
        }),
      );
      mockResolution(
        objects,
        objects.map(() => 'DEVK958193'),
        ['DEVK958193'],
      );
      const head = version('00002', 0, ['DEVK958193']);
      const base = version('00001', 1, ['DEVK958000']);
      const { ctx, readVersionSource } = contextWithVersions(
        vi.fn().mockResolvedValue([head, base]),
      );

      const manifest = await buildTransportSourceManifest(
        ['DEVK958193'],
        {},
        ctx,
      );

      expect(manifest.inventory).toHaveLength(5);
      expect(manifest.inventoryResolutions).toHaveLength(5);
      expect(
        manifest.inventoryResolutions?.every(
          (resolution) =>
            resolution.outcome === 'resolved' &&
            resolution.repositoryObject.type === 'CLAS',
        ),
      ).toBe(true);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toEqual(
        expect.objectContaining({
          object: {
            pgmid: 'LIMU',
            type: 'CLSD',
            name,
            packageName: 'ZPACKAGE',
          },
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'CLAS',
            name,
            packageName: 'ZPACKAGE',
          },
          sourceTransport: 'DEVK958193',
          changeKind: 'modified',
          exact: true,
          base,
          head,
        }),
      );
      expect(readVersionSource).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['CLSD', 'CLAS/OC'],
    ['CPUB', 'CLAS/OSU'],
    ['METH', 'CLAS/OM'],
    ['CPRO', 'CLAS/OSP'],
    ['CPRO', 'CLAS/OSO'],
  ])(
    'canonicalizes %s with its actual ADT subtype to R3TR CLAS',
    async (type, wbtype) => {
      const name = 'ZCL_VIM_DI3_UTILS';
      const leaf = transportObject({
        name:
          type === 'METH' ? `${name.padEnd(30)}GET_PO_ITEMS_FOR_DOCID` : name,
        type,
        pgmid: 'LIMU',
        wbtype,
        objectUri: '/sap/bc/adt/oo/classes/zcl_vim_di3_utils/source/main',
        factoryName: name,
        metadata: rootSourceMetadata(),
      });
      mockResolution([leaf], ['DEVK900002']);
      const { ctx } = contextWithVersions(
        vi
          .fn()
          .mockResolvedValue([
            version('00002', 0, ['DEVK900002']),
            version('00001', 1, ['DEVK800001']),
          ]),
      );
      const manifest = await buildTransportSourceManifest(
        ['DEVK900002'],
        {},
        ctx,
      );
      expect(manifest.entries[0]?.repositoryObject).toEqual({
        pgmid: 'R3TR',
        type: 'CLAS',
        name,
        packageName: 'ZPACKAGE',
      });
      expect(factoryGet).toHaveBeenCalledWith(name, 'CLAS');
      expect(manifest.entries[0]?.exact).toBe(true);
    },
  );

  it('canonicalizes function and namespaced class leaves without losing their CTS identities', async () => {
    const functionModule = transportObject({
      name: '/ESOURC/SVIM_IVALUA_SEND_DP',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUGR',
      objectUri:
        '/sap/bc/adt/functions/groups/%2FESOURC%2FSVIM_IVALUA/source/main',
      factoryName: '/ESOURC/SVIM_IVALUA',
      metadata: rootSourceMetadata(),
    });
    const classDefinition = transportObject({
      name: '/ESOURC/CL_SVIM_IVALUA',
      type: 'CLSD',
      pgmid: 'LIMU',
      wbtype: 'CLAS',
      objectUri:
        '/sap/bc/adt/oo/classes/%2FESOURC%2FCL_SVIM_IVALUA/source/main',
      factoryName: '/ESOURC/CL_SVIM_IVALUA',
      metadata: rootSourceMetadata(),
    });
    const classPublicSection = transportObject({
      name: '/ESOURC/CL_SVIM_IVALUA',
      type: 'CPUB',
      pgmid: 'LIMU',
      wbtype: 'CLAS',
      objectUri:
        '/sap/bc/adt/oo/classes/%2FESOURC%2FCL_SVIM_IVALUA/source/main',
      factoryName: '/ESOURC/CL_SVIM_IVALUA',
      metadata: rootSourceMetadata(),
    });
    mockResolution(
      [functionModule, classDefinition, classPublicSection],
      ['DEVK900003', 'DEVK900003', 'DEVK900003'],
      ['DEVK900003'],
    );
    const { ctx } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    expect(manifest.inventory).toHaveLength(3);
    expect(manifest.inventory.map(({ type }) => type).sort()).toEqual([
      'CLSD',
      'CPUB',
      'FUNC',
    ]);
    // The group-only FUNC URI supplies the owning group; the module leaf
    // itself is resolved under it (module history), so the function group
    // is never loaded as a stand-in repository object — while the public
    // manifest keeps reporting the owning group as the repository object.
    expect(factoryGet).not.toHaveBeenCalledWith('/ESOURC/SVIM_IVALUA', 'FUGR');
    expect(factoryGet).toHaveBeenCalledWith('/ESOURC/CL_SVIM_IVALUA', 'CLAS');
    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries.map((entry) => entry.repositoryObject)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'FUGR',
          name: '/ESOURC/SVIM_IVALUA',
        }),
        expect.objectContaining({
          type: 'CLAS',
          name: '/ESOURC/CL_SVIM_IVALUA',
        }),
      ]),
    );
  });

  it('canonicalizes an R3TR function module to its owning function group', async () => {
    const functionModule = transportObject({
      name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
      type: 'FUNC',
      objectUri:
        '/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/zfm_py_lean_paymedium_event_21',
      factoryName: 'ZFG_PY_LEAN',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZFG_PY_LEAN', 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21');
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    expect(factoryGet).toHaveBeenCalledWith('ZFG_PY_LEAN', 'FUGR');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'R3TR',
          type: 'FUNC',
          name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
          packageName: 'ZPACKAGE',
        },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG_PY_LEAN',
          packageName: 'ZPACKAGE',
        },
        exact: true,
      }),
    ]);
  });

  it('resolves real LIMU FUNC FUGR/FF inventory through its searched group URI', async () => {
    const functionModule = transportObject({
      name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      objectUri: '',
      factoryName: 'ZFG_PY_LEAN',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZFG_PY_LEAN', 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21');
    mockResolution([functionModule], ['DEVK955760'], ['DEVK955760']);
    const { ctx, quickSearch } = contextWithVersions(
      vi.fn().mockResolvedValue([version('00001', 0, ['DEVK955760'])]),
    );
    // A same-named non-FUGR result (e.g. a program) appears before the
    // valid function-module result. The resolver must skip the non-FUGR
    // URI and select the function-module URI whose path resolves to the
    // owning function group.
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
            uri: '/sap/bc/adt/programs/zfm_py_lean_paymedium_event_21',
          },
          {
            name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
            uri: '/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/zfm_py_lean_paymedium_event_21',
          },
        ],
      },
    });
    const manifest = await buildTransportSourceManifest(
      ['DEVK955760'],
      {},
      ctx,
    );
    expect(quickSearch).toHaveBeenCalledWith({
      query: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
      maxResults: 50,
    });
    expect(functionModuleGetMock).toHaveBeenCalledWith(
      'ZFG_PY_LEAN',
      'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
      ctx,
    );
    expect(factoryGet).toHaveBeenCalledWith('ZFG_PY_LEAN', 'FUGR');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
          packageName: 'ZPACKAGE',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG_PY_LEAN',
          packageName: 'ZPACKAGE',
        }),
      }),
    ]);
  });

  it('keeps separate source components for two function modules in one group', async () => {
    const functionNames = [
      'ZFM_PY_LEAN_PAYMEDIUM_EVENT_21',
      'ZFM_PY_LEAN_PAYMEDIUM_EVENT_41',
    ];
    const functionModules = functionNames.map((name) => {
      const functionModule = transportObject({
        name,
        pgmid: 'LIMU',
        type: 'FUNC',
        wbtype: 'FUGR/FF',
        objectUri: '',
        factoryName: 'ZFG_PY_LEAN',
        metadata: rootSourceMetadata(),
      });
      functionModuleObject('ZFG_PY_LEAN', name);
      return functionModule;
    });
    mockResolution(
      functionModules,
      ['DEVK955760', 'DEVK955760'],
      ['DEVK955760'],
    );
    const { ctx, quickSearch } = contextWithVersions(
      vi.fn().mockResolvedValue([version('00001', 0, ['DEVK955760'])]),
    );
    quickSearch.mockImplementation(async ({ query }: { query: string }) => ({
      objectReferences: {
        objectReference: [
          {
            name: query,
            uri: `/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/${query.toLowerCase()}`,
          },
        ],
      },
    }));

    const manifest = await buildTransportSourceManifest(
      ['DEVK955760'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries.map((entry) => entry.component.id)).toEqual(
      functionNames.map((name) => name.toLowerCase()),
    );
    expect(manifest.entries.map((entry) => entry.component.sourceUri)).toEqual(
      functionNames.map(
        (name) =>
          `/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/${name.toLowerCase()}/source/main`,
      ),
    );
  });

  it('resolves a FUNC row with a function-module URI to its own version feed', async () => {
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUNC',
      objectUri:
        '/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/zfm_clean_core_calc',
      factoryName: 'ZFG_PY_LEAN',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZFG_PY_LEAN', 'ZFM_CLEAN_CORE_CALC');
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    // The function-module URI carries both identities, so no search is
    // needed and the module's own feed — not the group main program — is
    // inspected for source history.
    expect(quickSearch).not.toHaveBeenCalled();
    expect(functionModuleGetMock).toHaveBeenCalledWith(
      'ZFG_PY_LEAN',
      'ZFM_CLEAN_CORE_CALC',
      ctx,
    );
    expect(factoryGet).toHaveBeenCalledWith('ZFG_PY_LEAN', 'FUGR');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'ZFM_CLEAN_CORE_CALC',
          packageName: 'ZPACKAGE',
        }),
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG_PY_LEAN',
          packageName: 'ZPACKAGE',
        },
        component: expect.objectContaining({
          id: 'zfm_clean_core_calc',
          sourceUri:
            '/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/zfm_clean_core_calc/source/main',
        }),
        exact: true,
      }),
    ]);
  });

  it('resolves FUNC rows without a wbtype through quick search', async () => {
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: '',
      objectUri: '',
      factoryName: 'ZFG_PY_LEAN',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZFG_PY_LEAN', 'ZFM_CLEAN_CORE_CALC');
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'ZFM_CLEAN_CORE_CALC',
            uri: '/sap/bc/adt/functions/groups/zfg_py_lean/fmodules/zfm_clean_core_calc',
          },
        ],
      },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    expect(quickSearch).toHaveBeenCalledWith({
      query: 'ZFM_CLEAN_CORE_CALC',
      maxResults: 50,
    });
    expect(functionModuleGetMock).toHaveBeenCalledWith(
      'ZFG_PY_LEAN',
      'ZFM_CLEAN_CORE_CALC',
      ctx,
    );
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'ZFM_CLEAN_CORE_CALC',
        }),
        repositoryObject: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'FUGR',
          name: 'ZFG_PY_LEAN',
        }),
        component: expect.objectContaining({
          id: 'zfm_clean_core_calc',
        }),
        exact: true,
      }),
    ]);
  });

  it('fails a FUNC row closed when quick search resolves no function-group owner', async () => {
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUNC',
      objectUri: '',
      factoryName: 'ZFM_CLEAN_CORE_CALC',
      metadata: rootSourceMetadata(),
    });
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'ZFM_CLEAN_CORE_CALC',
            uri: '/sap/bc/adt/programs/zfm_clean_core_calc',
          },
        ],
      },
    });

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    // Without a function-group owner the row is typed as unresolvable
    // instead of degrading to a generic FUNC model.
    expect(factoryGet).not.toHaveBeenCalled();
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'ZFM_CLEAN_CORE_CALC',
        }),
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'FUNC_SOURCE_OWNER_UNRESOLVED',
        }),
      }),
    ]);
  });

  it('rethrows cancellation from the function-group quick search', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: '',
      objectUri: '',
      factoryName: 'ZFM_CLEAN_CORE_CALC',
      metadata: rootSourceMetadata(),
    });
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());
    quickSearch.mockRejectedValue(abortError);

    const failure = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    ).then(
      () => null,
      (error: unknown) => error,
    );

    // Cancellation propagates unwrapped, not as an unresolvable-owner row.
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).name).toBe('AbortError');
    expect((failure as { cause?: unknown }).cause).toBeUndefined();
  });

  it('does not search for FUNC rows with an unrelated wbtype', async () => {
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'MSAG',
      objectUri: '',
      factoryName: 'ZFM_CLEAN_CORE_CALC',
      metadata: rootSourceMetadata(),
    });
    factoryObjects.set('ZFM_CLEAN_CORE_CALC', {
      objectUri: '/sap/bc/adt/unknown/object',
    });
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    expect(quickSearch).not.toHaveBeenCalled();
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_TYPE_UNSUPPORTED' },
    });
  });

  it('resolves namespaced function-module URIs with their namespace intact', async () => {
    const functionModule = transportObject({
      name: '/NS/FM',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUNC',
      objectUri: '/sap/bc/adt/functions/groups/%2fns%2fgrp/fmodules/%2fns%2ffm',
      factoryName: '/NS/GRP',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('/NS/GRP', '/NS/FM');
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    expect(quickSearch).not.toHaveBeenCalled();
    expect(functionModuleGetMock).toHaveBeenCalledWith(
      '/NS/GRP',
      '/NS/FM',
      ctx,
    );
    expect(manifest.entries[0]).toMatchObject({
      object: expect.objectContaining({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: '/NS/FM',
      }),
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'FUGR',
        name: '/NS/GRP',
        packageName: 'ZPACKAGE',
      },
      exact: true,
    });
  });

  it.each([
    '/sap/bc/adt/functions/groups/zfg/../evil',
    '/sap/bc/adt/functions/groups/%2e%2e/evil',
    '/sap/bc/adt/functions/groups/.',
    '/sap/bc/adt/functions/groups/zfg#frag',
    '/sap/bc/adt/functions/groups/zfg\\evil',
    '/sap/bc/adt/functions/groups/zfg/fmodules/zfm/../../evil',
  ])(
    'fails a FUNC row closed on the unsafe URI %s instead of weaker evidence',
    async (unsafeUri) => {
      const functionModule = transportObject({
        name: 'ZFM_CLEAN_CORE_CALC',
        type: 'FUNC',
        pgmid: 'LIMU',
        wbtype: 'FUNC',
        objectUri: unsafeUri,
        factoryName: 'ZFM_CLEAN_CORE_CALC',
        metadata: rootSourceMetadata(),
      });
      mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
      const { ctx, quickSearch } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900003'],
        {},
        ctx,
      );

      // An unsafe explicit URI is contradictory evidence: neither the group
      // main program nor a quick search may be consulted for it.
      expect(quickSearch).not.toHaveBeenCalled();
      expect(factoryGet).not.toHaveBeenCalled();
      expect(manifest.entries[0]).toMatchObject({
        object: expect.objectContaining({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'ZFM_CLEAN_CORE_CALC',
        }),
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'FUNC_SOURCE_OWNER_UNRESOLVED',
        }),
      });
    },
  );

  it('fails a FUNC row closed when its URI module name contradicts the leaf name', async () => {
    const functionModule = transportObject({
      name: 'ZFM_A',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUNC',
      objectUri: '/sap/bc/adt/functions/groups/zfg/fmodules/zfm_b',
      factoryName: 'ZFM_A',
      metadata: rootSourceMetadata(),
    });
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    // The /fmodules/ URI is authoritative: a contradicting module name must
    // never fall back to the group main program (SAPLZFG) or a quick search.
    expect(quickSearch).not.toHaveBeenCalled();
    expect(factoryGet).not.toHaveBeenCalled();
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: expect.objectContaining({
        code: 'FUNC_SOURCE_OWNER_UNRESOLVED',
      }),
    });
  });

  it('keeps a deleted LIMU FUNC leaf from tombstoning its living function group', async () => {
    const functionModule = transportObject({
      name: 'ZFM_CLEAN_CORE_CALC',
      type: 'FUNC',
      pgmid: 'LIMU',
      wbtype: 'FUNC',
      deleted: true,
      objectUri:
        '/sap/bc/adt/functions/groups/zfg_clean_core/fmodules/zfm_clean_core_calc',
      factoryName: 'ZFG_CLEAN_CORE',
      metadata: rootSourceMetadata(),
    });
    functionModuleObject('ZFG_CLEAN_CORE', 'ZFM_CLEAN_CORE_CALC');
    mockResolution([functionModule], ['DEVK900003'], ['DEVK900003']);
    const { ctx } = contextWithVersions(
      vi
        .fn()
        .mockResolvedValue([
          version('00002', 0, ['DEVK900003']),
          version('00001', 1, ['DEVK800001']),
        ]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900003'],
      {},
      ctx,
    );

    // The function group stays alive: the leaf's deletion flag never reaches
    // the resolved owner, and the entry selects living source versions.
    expect(manifest.entries[0]).toMatchObject({
      object: expect.objectContaining({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'ZFM_CLEAN_CORE_CALC',
      }),
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'FUGR',
        name: 'ZFG_CLEAN_CORE',
      },
      changeKind: 'modified',
      exact: true,
    });
  });

  it('ignores R3TR SUSK authorization-maintenance assignments as non-source entries', async () => {
    const authorizationAssignment = transportObject({
      name: 'Z_CONCUR_RECON',
      type: 'SUSK',
    });
    const program = transportObject({
      name: 'ZREVIEWED_PROGRAM',
      metadata: rootSourceMetadata(),
    });
    mockResolution(
      [authorizationAssignment, program],
      ['DEVK900002', 'DEVK900002'],
    );
    const head = version('00001', 0, ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZREVIEWED_PROGRAM',
        }),
        exact: true,
        head,
      }),
    ]);
    expect(manifest.inventoryResolutions).toEqual(
      expect.arrayContaining([
        {
          outcome: 'non-source',
          object: {
            pgmid: 'R3TR',
            type: 'SUSK',
            name: 'Z_CONCUR_RECON',
          },
          sourceTransport: 'DEVK900002',
        },
        expect.objectContaining({
          outcome: 'resolved',
          object: {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'ZREVIEWED_PROGRAM',
          },
        }),
      ]),
    );
    expect(factoryGet).not.toHaveBeenCalledWith('Z_CONCUR_RECON', 'SUSK');
  });

  it.each([
    { pgmid: 'R3TR', type: 'TABU', name: 'ZCUSTOMIZING_TABLE' },
    { pgmid: 'R3TR', type: 'CDAT', name: 'ZVIEW_CLUSTER' },
    { pgmid: 'R3TR', type: 'VDAT', name: 'ZVIEW_MAINTENANCE_DATA' },
    { pgmid: 'R3TR', type: 'TDAT', name: 'ZCUSTOMIZING_CONTENTS' },
    { pgmid: 'LIMU', type: 'VARX', name: 'ZREPORT_VARIANT' },
    { pgmid: 'LIMU', type: 'ADIR', name: 'R3TRPROGZPROGRAM' },
    { pgmid: 'CORR', type: 'RELE', name: 'DEVK900001' },
    { pgmid: 'CORR', type: 'MERG', name: 'DEVK900001' },
  ] as const)(
    'excludes evidence-backed non-source $pgmid/$type rows before source discovery',
    async ({ pgmid, type, name }) => {
      const row = transportObject({ pgmid, type, name });
      mockResolution([row], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toEqual([]);
      expect(manifest.inventory).toEqual([
        expect.objectContaining({ pgmid, type, name }),
      ]);
      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'non-source',
          object: { pgmid, type, name },
          sourceTransport: 'DEVK900002',
        },
      ]);
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('fails SVIM closed on the repository unresolved path, not as non-source', async () => {
    const row = transportObject({
      name: 'ZSVIM_MAINTENANCE',
      type: 'SVIM',
    });
    mockResolution([row], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
    expect(manifest.inventoryResolutions).toEqual([
      expect.objectContaining({
        outcome: 'unresolved',
        object: {
          pgmid: 'R3TR',
          type: 'SVIM',
          name: 'ZSVIM_MAINTENANCE',
        },
        diagnostic: expect.objectContaining({
          code: 'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED',
        }),
      }),
    ]);
    // SVIM is a repository object, not transport data: it must stay on the
    // unresolved path rather than being silently classified as non-source.
    expect(manifest.inventoryResolutions[0]?.outcome).not.toBe('non-source');
    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: expect.objectContaining({
          pgmid: 'R3TR',
          type: 'SVIM',
          name: 'ZSVIM_MAINTENANCE',
        }),
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED',
        }),
      }),
    ]);
  });

  it.each([
    {
      type: 'TEXT',
      name: 'ZSAPSCRIPT_TEXT',
      code: 'SAPSCRIPT_TEXT_OBJECT_UNSUPPORTED',
    },
    {
      type: 'SUCU',
      name: 'ZAUTH_GROUP',
      code: 'AUTH_GROUP_OBJECT_UNSUPPORTED',
    },
    {
      type: 'PDWS',
      name: 'ZWORKFLOW_OBJECT',
      code: 'WORKFLOW_OBJECT_UNSUPPORTED',
    },
  ] as const)(
    'fails R3TR $type closed on the repository unresolved path',
    async ({ type, name, code }) => {
      const row = transportObject({ name, type });
      mockResolution([row], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
      expect(manifest.inventoryResolutions).toEqual([
        expect.objectContaining({
          outcome: 'unresolved',
          object: { pgmid: 'R3TR', type, name },
          diagnostic: expect.objectContaining({ code }),
        }),
      ]);
      // Repository objects stay on the unresolved path, never non-source.
      expect(manifest.inventoryResolutions[0]?.outcome).not.toBe('non-source');
      expect(manifest.entries).toEqual([
        expect.objectContaining({
          object: expect.objectContaining({ pgmid: 'R3TR', type, name }),
          changeKind: 'unsupported',
          exact: false,
          diagnostic: expect.objectContaining({ code }),
        }),
      ]);
    },
  );

  it('discovers and selects composite components independently', async () => {
    const object = transportObject({
      name: 'ZCL_SAMPLE',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_sample',
      metadata: {
        packageRef: { name: 'ZCOMPOSITE' },
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            links: [
              {
                rel: VERSIONS_RELATION,
                href: 'includes/implementations/versions',
              },
            ],
          },
          {
            includeType: 'definitions',
            sourceUri: 'includes/definitions',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/definitions/versions',
            },
          },
        ],
      },
    });
    mockResolution([object], ['DEVK900002']);

    const listVersions = vi.fn(async (uri: string) => [
      version(uri.includes('definitions') ? 'D2' : 'I2', 0, ['DEVK900002']),
      version(uri.includes('definitions') ? 'D1' : 'I1', 1, ['DEVK800001']),
    ]);
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries.map((entry) => entry.component.id)).toEqual([
      'definitions',
      'implementations',
    ]);
    expect(manifest.entries).toHaveLength(2);
    expect(manifest.entries.every((entry) => entry.exact)).toBe(true);
    expect(listVersions).toHaveBeenCalledTimes(2);
  });

  it('represents an object created in scope as added', async () => {
    const object = transportObject({
      name: 'ZNEW_REPORT',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const head = version('00001', 0, ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'added',
      exact: true,
      head,
    });
    expect(manifest.entries[0]?.base).toBeUndefined();
  });

  it('keeps a deletion ambiguous when no source version proves the requested scope', async () => {
    const object = transportObject({
      name: 'ZDELETED_REPORT',
      deleted: true,
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const base = version('00002', 0, ['DEVK800001']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([base]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
    expect(manifest.entries[0]?.base).toBeUndefined();
    expect(manifest.entries[0]?.head).toBeUndefined();
  });

  it('marks a source component without a versions relation unsupported', async () => {
    const object = transportObject({
      name: 'ZNO_HISTORY',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      component: { id: 'main' },
      diagnostic: { code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('marks a rejected version-feed request failed without exposing its error', async () => {
    const object = transportObject({
      name: 'ZFAILED_HISTORY',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(
      vi.fn().mockRejectedValue(new Error('sensitive adapter response')),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'failed',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_RETRIEVAL_FAILED' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).not.toContain('sensitive');
  });

  it('marks a concrete ADK metadata load rejection unsupported', async () => {
    const object = transportObject({
      name: 'ZLOAD_FAILURE',
      metadata: rootSourceMetadata(),
      load: vi.fn().mockRejectedValue(new Error('sensitive SAP response')),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_METADATA_LOAD_FAILED' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).not.toContain('sensitive');
  });

  it('marks an ADK generic object without a loader unsupported', async () => {
    const object = transportObject({
      name: 'ZUNSUPPORTED',
      type: 'ZZZZ',
    });
    factoryObjects.set(object.name, {
      objectUri: '/sap/bc/adt/unknown/object',
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_TYPE_UNSUPPORTED' },
    });
  });

  it.each(['DOMA', 'DTEL', 'TTYP'] as const)(
    'represents metadata-only %s as an explicit inexact active-head snapshot',
    async (type) => {
      const object = transportObject({
        name: `Z${type}_SNAPSHOT`,
        type,
        objectUri: `/sap/bc/adt/ddic/${type.toLowerCase()}/${`z${type}_snapshot`.toLowerCase()}`,
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type,
          name: `Z${type}_SNAPSHOT`,
          packageName: 'ZPACKAGE',
        },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(manifest.entries[0]?.base).toBeUndefined();
      expect(manifest.entries[0]?.head).toBeUndefined();
      expect(manifest.entries[0]?.component.sourceUri).toBeUndefined();
      expect(manifest.entries[0]?.component.versionsUri).toBeUndefined();
      const model = factoryObjects.get(object.name) as { load: unknown };
      expect(model.load).toHaveBeenCalledTimes(1);
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('represents a metadata-only object with a versionless source component as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZDOMA_VERSIONLESS',
      type: 'DOMA',
      objectUri: '/sap/bc/adt/ddic/doma/zdoma_versionless',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_VERSIONLESS',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('represents direct R3TR PARA as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZPARA_SNAPSHOT',
      type: 'PARA',
      objectUri: '/sap/bc/adt/discovered/parameters/zpara_snapshot',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'PARA',
        name: 'ZPARA_SNAPSHOT',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(manifest.entries[0]?.base).toBeUndefined();
    expect(manifest.entries[0]?.head).toBeUndefined();
    expect(factoryGet).toHaveBeenCalledWith('ZPARA_SNAPSHOT', 'PARA');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('fails direct PARA closed with typed unsupported evidence when discovery resolution is unsupported', async () => {
    const discoveryFailure = Object.assign(
      new Error('discovery collection missing'),
      { code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING' },
    );
    const object = transportObject({
      name: 'ZPARA_NO_DISCOVERY',
      type: 'PARA',
      objectUri: '/sap/bc/adt/discovered/parameters/zpara_no_discovery',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(discoveryFailure),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'PARA', name: 'ZPARA_NO_DISCOVERY' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_TYPE_UNSUPPORTED' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain(
      'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
    );
    expect(manifest.entries[0]?.changeKind).not.toBe('metadata-snapshot');
  });

  it('fails direct SUSH closed with typed unsupported evidence when discovery resolution is unsupported', async () => {
    const discoveryFailure = Object.assign(
      new Error('discovery collection missing'),
      {
        code: 'SUSH_DISCOVERY_COLLECTION_MISSING',
      },
    );
    const object = transportObject({
      name: 'ZSUSH_NO_DISCOVERY',
      type: 'SUSH',
      objectUri: '/sap/bc/adt/discovered/sush/zsush_no_discovery',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(discoveryFailure),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SUSH', name: 'ZSUSH_NO_DISCOVERY' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'AUTH_DEFAULT_OBJECT_UNSUPPORTED' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain(
      'SUSH_DISCOVERY_COLLECTION_MISSING',
    );
    expect(manifest.entries[0]?.changeKind).not.toBe('metadata-snapshot');
  });

  it('fails direct SUSH closed with typed unsupported evidence for invalid object names', async () => {
    const nameFailure = Object.assign(new Error('invalid object name'), {
      code: 'SUSH_OBJECT_NAME_INVALID',
    });
    const object = transportObject({
      name: 'ZSUSH_BAD_NAME',
      type: 'SUSH',
      objectUri: '/sap/bc/adt/discovered/sush/zsush_bad_name',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(nameFailure),
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SUSH', name: 'ZSUSH_BAD_NAME' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'AUTH_DEFAULT_OBJECT_UNSUPPORTED' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain(
      'SUSH_OBJECT_NAME_INVALID',
    );
    expect(manifest.entries[0]?.changeKind).not.toBe('metadata-snapshot');
  });

  it.each([
    'SUSH_DISCOVERY_COLLECTION_MISSING',
    'SUSH_DISCOVERY_COLLECTION_AMBIGUOUS',
    'SUSH_DISCOVERY_HREF_UNSAFE',
    'SUSH_OBJECT_NAME_INVALID',
  ] as const)(
    'classifies %s as AUTH_DEFAULT_OBJECT_UNSUPPORTED before snapshot classification',
    async (code) => {
      const failure = Object.assign(new Error('unsupported sush'), { code });
      mockResolution(
        [
          transportObject({
            name: 'ZSUSH_NO_DISCOVERY',
            type: 'SUSH',
            objectUri: '/sap/bc/adt/discovered/sush/zsush_no_discovery',
            metadata: { packageRef: { name: 'ZPACKAGE' } },
            load: vi.fn().mockRejectedValue(failure),
          }),
        ],
        ['DEVK900002'],
      );
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries[0]).toMatchObject({
        object: { type: 'SUSH', name: 'ZSUSH_NO_DISCOVERY' },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'AUTH_DEFAULT_OBJECT_UNSUPPORTED',
        }),
      });
      expect(manifest.entries[0]?.diagnostic?.message).toContain(code);
    },
  );

  it('represents direct PARA with a versionless source-like component as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZPARA_VERSIONLESS',
      type: 'PARA',
      objectUri: '/sap/bc/adt/discovered/parameters/zpara_versionless',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('does not materialize a deleted direct PARA object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZPARA_DELETED',
      type: 'PARA',
      deleted: true,
      objectUri: '/sap/bc/adt/discovered/parameters/zpara_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'PARA',
        name: 'ZPARA_DELETED',
      },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each(['SRVB', 'SKTD'] as const)(
    'represents direct R3TR %s as an explicit inexact active-head snapshot',
    async (type) => {
      const objectUri =
        type === 'SRVB'
          ? '/sap/bc/adt/businessservices/bindings/zdemo_snapshot'
          : '/sap/bc/adt/discovered/ktd/documents/zdemo_snapshot';
      const object = transportObject({
        name: 'ZDEMO_SNAPSHOT',
        type,
        objectUri,
        metadata: {
          packageRef: { name: 'ZPACKAGE' },
          ...(type === 'SRVB'
            ? { binding: { type: 'odataV4', version: '4', category: 'ui' } }
            : {
                refObject: {
                  uri: '/sap/bc/adt/oo/classes/zcl_demo_subject',
                },
              }),
        },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type,
          name: 'ZDEMO_SNAPSHOT',
          packageName: 'ZPACKAGE',
        },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(manifest.entries[0]?.base).toBeUndefined();
      expect(manifest.entries[0]?.head).toBeUndefined();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each(['SRVB', 'SKTD'] as const)(
    'does not materialize a deleted direct %s object as an active-head snapshot',
    async (type) => {
      const objectUri =
        type === 'SRVB'
          ? '/sap/bc/adt/businessservices/bindings/zdemo_deleted'
          : '/sap/bc/adt/discovered/ktd/documents/zdemo_deleted';
      const object = transportObject({
        name: 'ZDEMO_DELETED',
        type,
        deleted: true,
        objectUri,
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type,
          name: 'ZDEMO_DELETED',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
      });
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each(['SRVB', 'SKTD'] as const)(
    'keeps non-direct %s rows outside the metadata snapshot policy',
    async (type) => {
      const objectUri =
        type === 'SRVB'
          ? '/sap/bc/adt/businessservices/bindings/zdemo_indirect'
          : '/sap/bc/adt/discovered/ktd/documents/zdemo_indirect';
      const object = transportObject({
        name: 'ZDEMO_INDIRECT',
        type,
        pgmid: 'LIMU',
        objectUri,
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]?.changeKind).toBe('unsupported');
      expect(manifest.entries[0]?.component.id).toBe('object');
      expect(manifest.entries[0]?.diagnostic?.code).toBe(
        'SOURCE_COMPONENTS_UNAVAILABLE',
      );
      expect(manifest.entries[0]?.diagnostic?.code).not.toBe(
        'METADATA_SNAPSHOT_ACTIVE_HEAD',
      );
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('keeps non-direct PARA rows outside the metadata snapshot policy', async () => {
    const object = transportObject({
      name: 'ZPARA_INDIRECT',
      type: 'PARA',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/discovered/parameters/zpara_indirect',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.changeKind).toBe('unsupported');
    expect(manifest.entries[0]?.component.id).toBe('object');
    expect(manifest.entries[0]?.diagnostic?.code).toBe(
      'SOURCE_COMPONENTS_UNAVAILABLE',
    );
    expect(manifest.entries[0]?.diagnostic?.code).not.toBe(
      'METADATA_SNAPSHOT_ACTIVE_HEAD',
    );
  });

  it('represents direct R3TR SUSO as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZSUSO_SNAPSHOT',
      type: 'SUSO',
      objectUri: '/sap/bc/adt/discovered/authobjects/zsuso_snapshot',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'SUSO',
        name: 'ZSUSO_SNAPSHOT',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZSUSO_SNAPSHOT', 'SUSO');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps non-direct SUSO rows outside the metadata snapshot policy', async () => {
    const object = transportObject({
      name: 'ZSUSO_INDIRECT',
      type: 'SUSO',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/discovered/authobjects/zsuso_indirect',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.changeKind).toBe('unsupported');
    expect(manifest.entries[0]?.component.id).toBe('object');
    expect(manifest.entries[0]?.diagnostic?.code).toBe(
      'SOURCE_COMPONENTS_UNAVAILABLE',
    );
  });

  it('does not materialize a deleted direct SUSO object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZSUSO_DELETED',
      type: 'SUSO',
      deleted: true,
      objectUri: '/sap/bc/adt/discovered/authobjects/zsuso_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SUSO', name: 'ZSUSO_DELETED' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
  });

  it('represents direct R3TR SUSH as an explicit inexact active-head snapshot', async () => {
    // Classic SUSH CTS keys pad the service name to 30 characters with
    // internal ASCII spaces before the two-character type suffix.
    const paddedName = 'ZFM_DEMO_AUTH                 RF';
    const object = transportObject({
      name: paddedName,
      type: 'SUSH',
      objectUri: '/sap/bc/adt/discovered/sush/zfm_demo_auth%20rf',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'SUSH',
        name: paddedName,
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(manifest.entries[0]?.object.name).toContain('  ');
    expect(factoryGet).toHaveBeenCalledWith(paddedName, 'SUSH');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps non-direct SUSH rows outside the metadata snapshot policy', async () => {
    const object = transportObject({
      name: 'ZSUSH_INDIRECT',
      type: 'SUSH',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/discovered/sush/zsush_indirect',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.changeKind).toBe('unsupported');
    expect(manifest.entries[0]?.component.id).toBe('object');
    expect(manifest.entries[0]?.diagnostic?.code).toBe(
      'SOURCE_COMPONENTS_UNAVAILABLE',
    );
    expect(manifest.entries[0]?.diagnostic?.code).not.toBe(
      'METADATA_SNAPSHOT_ACTIVE_HEAD',
    );
  });

  it('does not materialize a deleted direct SUSH object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZSUSH_DELETED',
      type: 'SUSH',
      deleted: true,
      objectUri: '/sap/bc/adt/discovered/sush/zsush_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SUSH', name: 'ZSUSH_DELETED' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
  });

  it('represents direct R3TR SICF as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZSICF000000000000000000',
      type: 'SICF',
      objectUri: '/sap/bc/adt/ucon/httpservices/zsicf000000000000000000',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'SICF',
        name: 'ZSICF000000000000000000',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZSICF000000000000000000', 'SICF');
    const model = factoryObjects.get(object.name) as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('represents direct R3TR HTTP as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZHTTP_DEMO',
      type: 'HTTP',
      objectUri: '/sap/bc/adt/ucon/httpservices/zhttp_demo',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'HTTP',
        name: 'ZHTTP_DEMO',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZHTTP_DEMO', 'HTTP');
    const model = factoryObjects.get(object.name) as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps non-direct SICF rows outside the metadata snapshot policy', async () => {
    const object = transportObject({
      name: 'ZSICF_INDIRECT',
      type: 'SICF',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/ucon/httpservices/zsicf_indirect',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]?.changeKind).toBe('unsupported');
    expect(manifest.entries[0]?.component.id).toBe('object');
    expect(manifest.entries[0]?.diagnostic?.code).toBe(
      'SOURCE_COMPONENTS_UNAVAILABLE',
    );
  });

  it('does not materialize a deleted direct SICF object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZSICF_DELETED',
      type: 'SICF',
      deleted: true,
      objectUri: '/sap/bc/adt/ucon/httpservices/zsicf_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SICF', name: 'ZSICF_DELETED' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
  });

  it('keeps SICF discovery-resolution failures typed unsupported before snapshot classification', async () => {
    const failure = Object.assign(new Error('missing discovery'), {
      code: 'SICF_DISCOVERY_COLLECTION_MISSING',
    });
    mockResolution(
      [
        transportObject({
          name: 'ZSICF_NO_DISCOVERY',
          type: 'SICF',
          objectUri: '/sap/bc/adt/ucon/httpservices/zsicf_no_discovery',
          metadata: { packageRef: { name: 'ZPACKAGE' } },
          load: vi.fn().mockRejectedValue(failure),
        }),
      ],
      ['DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'SICF', name: 'ZSICF_NO_DISCOVERY' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'OBJECT_TYPE_UNSUPPORTED' },
    });
  });

  it('keeps TRAN discovery-resolution failures typed unsupported before snapshot classification', async () => {
    const failure = Object.assign(new Error('missing discovery'), {
      code: 'TRAN_DISCOVERY_COLLECTION_MISSING',
    });
    mockResolution(
      [
        transportObject({
          name: 'ZTRAN_NO_DISCOVERY',
          type: 'TRAN',
          objectUri: '/sap/bc/adt/discovered/transactions/ztran_no_discovery',
          metadata: { packageRef: { name: 'ZPACKAGE' } },
          load: vi.fn().mockRejectedValue(failure),
        }),
      ],
      ['DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'TRAN', name: 'ZTRAN_NO_DISCOVERY' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'TRANSACTION_OBJECT_UNSUPPORTED' },
    });
  });

  it.each([
    'TRAN_DISCOVERY_COLLECTION_MISSING',
    'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS',
    'TRAN_DISCOVERY_HREF_UNSAFE',
    'TRAN_OBJECT_NAME_INVALID',
    'TRANSACTION_TYPE_UNSUPPORTED',
  ] as const)(
    'classifies %s as TRANSACTION_OBJECT_UNSUPPORTED before snapshot classification',
    async (code) => {
      const failure = Object.assign(new Error('unsupported transaction'), {
        code,
      });
      mockResolution(
        [
          transportObject({
            name: 'ZTRAN_NO_DISCOVERY',
            type: 'TRAN',
            objectUri: '/sap/bc/adt/discovered/transactions/ztran_no_discovery',
            metadata: { packageRef: { name: 'ZPACKAGE' } },
            load: vi.fn().mockRejectedValue(failure),
          }),
        ],
        ['DEVK900002'],
      );
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries[0]).toMatchObject({
        object: { type: 'TRAN', name: 'ZTRAN_NO_DISCOVERY' },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'TRANSACTION_OBJECT_UNSUPPORTED',
        }),
      });
      expect(manifest.entries[0]?.diagnostic?.message).toContain(code);
    },
  );

  it('represents direct R3TR MSAG as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZMSAG_SNAPSHOT',
      type: 'MSAG',
      objectUri: '/sap/bc/adt/messageclass/zmsag_snapshot',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_SNAPSHOT',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(manifest.entries[0]?.base).toBeUndefined();
    expect(manifest.entries[0]?.head).toBeUndefined();
    expect(manifest.entries[0]?.component.sourceUri).toBeUndefined();
    expect(manifest.entries[0]?.component.versionsUri).toBeUndefined();
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_SNAPSHOT', 'MSAG');
    const model = factoryObjects.get(object.name) as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('represents direct MSAG with a versionless source-like component as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZMSAG_VERSIONLESS',
      type: 'MSAG',
      objectUri: '/sap/bc/adt/messageclass/zmsag_versionless',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
      },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_VERSIONLESS',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(manifest.entries[0]?.base).toBeUndefined();
    expect(manifest.entries[0]?.head).toBeUndefined();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('does not materialize a deleted direct MSAG object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZMSAG_DELETED',
      type: 'MSAG',
      deleted: true,
      objectUri: '/sap/bc/adt/messageclass/zmsag_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_DELETED',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('resolves an explicit-evidence LIMU MESS row to its MSAG owner snapshot', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MSAG',
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'LIMU',
        type: 'MESS',
        name: 'ZMSAG_MESSAGES001',
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
    expect(factoryGet).not.toHaveBeenCalledWith('ZMSAG_MESSAGES001', 'MESS');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('does not propagate deletion from an explicit-evidence MESS leaf to its MSAG owner', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MSAG',
      deleted: true,
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // A deleted message leaf does not delete its owning message class. If the
    // leaf deletion flag propagated, this would fail closed as
    // DELETED_SOURCE_BASE_UNAVAILABLE instead of producing the owner snapshot.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'LIMU',
        type: 'MESS',
        name: 'ZMSAG_MESSAGES001',
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('deduplicates multiple explicit-evidence MESS rows onto one MSAG owner snapshot', async () => {
    const first = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MSAG/MS',
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    const second = transportObject({
      name: 'ZMSAG_MESSAGES002',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MSAG',
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
    });
    mockResolution([first, second], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // MSAG/MS subtype wbtype evidence is accepted; both rows collapse onto
    // the single owning message-class snapshot.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledTimes(1);
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([
    { order: 'MESS first', messFirst: true },
    { order: 'direct MSAG first', messFirst: false },
  ] as const)(
    'gives a direct deleted MSAG row deterministic precedence over a same-owner MESS row ($order)',
    async ({ messFirst }) => {
      const metadata = { packageRef: { name: 'ZPACKAGE' } };
      const mess = transportObject({
        name: 'ZMSAG_COLLISION001',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MSAG',
        objectUri: '/sap/bc/adt/messageclass/zmsag_collision',
        factoryName: 'ZMSAG_COLLISION',
        metadata,
      });
      const direct = transportObject({
        name: 'ZMSAG_COLLISION',
        type: 'MSAG',
        deleted: true,
        objectUri: '/sap/bc/adt/messageclass/zmsag_collision',
        metadata,
      });
      const objects = messFirst ? [mess, direct] : [direct, mess];
      mockResolution(
        objects,
        objects.map(() => 'DEVK900002'),
      );
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: 'ZMSAG_COLLISION',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
      });
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(factoryGet).toHaveBeenCalledTimes(1);
      expect(factoryGet).toHaveBeenCalledWith('ZMSAG_COLLISION', 'MSAG');
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([
    { order: 'MESS first', messFirst: true },
    { order: 'direct MSAG first', messFirst: false },
  ] as const)(
    'gives a direct non-deleted MSAG row deterministic precedence over a same-owner MESS row ($order)',
    async ({ messFirst }) => {
      const metadata = { packageRef: { name: 'ZPACKAGE' } };
      const mess = transportObject({
        name: 'ZMSAG_ACTIVE001',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MSAG',
        objectUri: '/sap/bc/adt/messageclass/zmsag_active',
        factoryName: 'ZMSAG_ACTIVE',
        metadata,
      });
      const direct = transportObject({
        name: 'ZMSAG_ACTIVE',
        type: 'MSAG',
        objectUri: '/sap/bc/adt/messageclass/zmsag_active',
        metadata,
      });
      const objects = messFirst ? [mess, direct] : [direct, mess];
      mockResolution(
        objects,
        objects.map(() => 'DEVK900002'),
      );
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: 'ZMSAG_ACTIVE',
        },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(factoryGet).toHaveBeenCalledTimes(1);
      expect(factoryGet).toHaveBeenCalledWith('ZMSAG_ACTIVE', 'MSAG');
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('keeps LIMU DOCU rows typed unsupported without inferring owner documentation coverage', async () => {
    const object = transportObject({
      name: 'REZPROGRAM',
      type: 'DOCU',
      pgmid: 'LIMU',
      wbtype: 'PROG/P',
      objectUri: '/sap/bc/adt/programs/programs/zprogram',
      factoryName: 'ZPROGRAM',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'LIMU',
          type: 'DOCU',
          name: 'REZPROGRAM',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'DOCU_SUBOBJECT_UNSUPPORTED',
        }),
      }),
    ]);
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(manifest.inventoryResolutions).toEqual([
      {
        outcome: 'unresolved',
        object: {
          pgmid: 'LIMU',
          type: 'DOCU',
          name: 'REZPROGRAM',
        },
        sourceTransport: 'DEVK900002',
        diagnostic: expect.objectContaining({
          code: 'DOCU_SUBOBJECT_UNSUPPORTED',
        }),
      },
    ]);
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps unevidenced R3TR DOCU rows typed unsupported like LIMU DOCU subobjects', async () => {
    const object = transportObject({
      name: 'ZDOCU_DIRECT',
      type: 'DOCU',
      pgmid: 'R3TR',
    });
    factoryObjects.delete('ZDOCU_DIRECT');
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'R3TR',
          type: 'DOCU',
          name: 'ZDOCU_DIRECT',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'DOCU_SUBOBJECT_UNSUPPORTED',
        }),
      }),
    ]);
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(manifest.inventoryResolutions).toEqual([
      {
        outcome: 'unresolved',
        object: {
          pgmid: 'R3TR',
          type: 'DOCU',
          name: 'ZDOCU_DIRECT',
        },
        sourceTransport: 'DEVK900002',
        diagnostic: expect.objectContaining({
          code: 'DOCU_SUBOBJECT_UNSUPPORTED',
        }),
      },
    ]);
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([
    {
      type: 'RULE',
      name: 'Z_MIG_RULE',
      description: 'DMC migration rule',
    },
    {
      type: 'TROB',
      name: 'Z_MIG_TROBJ',
      description: 'DMC translation object',
    },
    {
      type: 'VRBL',
      name: 'Z_MIG_VAR',
      description: 'DMC migration variable',
    },
    {
      type: 'CNTN',
      name: 'Z_MIG_CONTAINER',
      description: 'DMC sender/recipient container',
    },
    {
      type: 'MC02',
      name: 'Z_MIG_MC_OBJECT',
      description: 'CNV_MC_TPM master entry',
    },
    {
      type: 'RCAL',
      name: 'Z_MIG_RCAL',
      description: 'DMC runtime calibration object',
    },
    {
      type: 'COBJ',
      name: 'Z_MIG_COBJ',
      description: 'DMC connector object',
    },
    {
      type: 'SREL',
      name: 'Z_MIG_SREL',
      description: 'DMC sender/recipient relation',
    },
    {
      type: 'CNPA',
      name: 'Z_MIG_CNPA',
      description: 'DMC package access plan',
    },
    {
      type: 'MC01',
      name: 'Z_MIG_MC_MASTER',
      description: 'CNV_MC_TPM header entry',
    },
    {
      type: 'PROJ',
      name: 'Z_MIG_PROJECT',
      description: 'DMC migration project container',
    },
    {
      type: 'SPRJ',
      name: 'Z_MIG_SUBPROJECT',
      description: 'DMC migration subproject container',
    },
    {
      type: 'RULC',
      name: 'Z_MIG_RULE_SETTINGS',
      description: 'DMC: Migration Settings of a Rule',
    },
    {
      type: 'TROC',
      name: 'Z_MIG_TROB_SETTINGS',
      description: 'DMC: Migration Settings of a Translation Object',
    },
    {
      type: 'FVAC',
      name: 'Z_MIG_FVAC_SETTINGS',
      description: 'DMC: Migration Settings of a Fixed Value',
    },
    {
      type: 'FVAL',
      name: 'Z_MIG_FVAL_DEF',
      description: 'DMC: Definition and Standard Variant of a Fixed Value',
    },
    {
      type: 'CNPC',
      name: 'Z_MIG_CNPC_SETTINGS',
      description: 'DMC: Migration Settings of a Control Parameter',
    },
  ] as const)(
    'reports R3TR $type migration cockpit rows with the dedicated DMC diagnostic without discovery',
    async ({ type, name }) => {
      const object = transportObject({ name, type });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toEqual([
        expect.objectContaining({
          object: {
            pgmid: 'R3TR',
            type,
            name,
          },
          component: { id: 'object' },
          changeKind: 'unsupported',
          exact: false,
          diagnostic: expect.objectContaining({
            code: 'DMC_MIGRATION_OBJECT_UNSUPPORTED',
          }),
        }),
      ]);
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'unresolved',
          object: {
            pgmid: 'R3TR',
            type,
            name,
          },
          sourceTransport: 'DEVK900002',
          diagnostic: expect.objectContaining({
            code: 'DMC_MIGRATION_OBJECT_UNSUPPORTED',
          }),
        },
      ]);
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('keeps LIMU WAPP BSP subobjects typed unsupported without owner inference', async () => {
    const object = transportObject({
      name: 'Z_UI5_APP                     MANIFEST.JSON',
      type: 'WAPP',
      pgmid: 'LIMU',
      wbtype: 'WAPA',
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: {
          pgmid: 'LIMU',
          type: 'WAPP',
          name: 'Z_UI5_APP                     MANIFEST.JSON',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
        }),
      }),
    ]);
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(manifest.inventoryResolutions).toEqual([
      {
        outcome: 'unresolved',
        object: {
          pgmid: 'LIMU',
          type: 'WAPP',
          name: 'Z_UI5_APP                     MANIFEST.JSON',
        },
        sourceTransport: 'DEVK900002',
        diagnostic: expect.objectContaining({
          code: 'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
        }),
      },
    ]);
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([
    {
      type: 'DOMD',
      wbtype: 'DOMA',
      objectUri: '/sap/bc/adt/ddic/domains/zdom_status',
      repositoryType: 'DOMA',
      name: 'ZDOM_STATUS',
    },
    {
      type: 'DTED',
      wbtype: 'DTEL',
      objectUri: '/sap/bc/adt/ddic/dataelements/zdom_status',
      repositoryType: 'DTEL',
      name: 'ZDOM_STATUS',
    },
    {
      type: 'TABD',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      repositoryType: 'TABL/DT',
      name: 'ZTAB_ITEMS',
    },
    {
      type: 'TABD',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      repositoryType: 'TABL/DS',
      name: 'ZTAB_ITEMS',
    },
    {
      type: 'TABD',
      wbtype: undefined,
      objectUri: undefined,
      repositoryType: 'TABL',
      name: 'ZTAB_ITEMS',
    },
    {
      type: 'TABT',
      wbtype: 'TABT',
      objectUri: '/sap/bc/adt/ddic/db/settings/ztab_items',
      repositoryType: 'TABL',
      name: 'ZTAB_ITEMS',
    },
    {
      type: 'TABT',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      repositoryType: 'TABL/DT',
      name: 'ZTAB_ITEMS',
    },
    {
      type: 'TABT',
      wbtype: undefined,
      objectUri: undefined,
      repositoryType: 'TABL',
      name: 'ZTAB_ITEMS',
    },
  ] as const)(
    'resolves LIMU $type to R3TR $repositoryType without owner guesswork',
    async ({ type, wbtype, objectUri, repositoryType, name }) => {
      const object = transportObject({
        name,
        type,
        pgmid: 'LIMU',
        wbtype,
        ...(objectUri !== undefined
          ? { objectUri }
          : { includeReferenceUri: false }),
        factoryName: name,
        metadata: rootSourceMetadata(),
      });
      mockResolution([object], ['DEVK900101']);
      const head = version('00001', 0, ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type, name },
          sourceTransport: 'DEVK900101',
          repositoryObject: { pgmid: 'R3TR', type: repositoryType, name },
        },
      ]);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]?.repositoryObject).toMatchObject({
        pgmid: 'R3TR',
        type: repositoryType,
        name,
      });
    },
  );

  it('resolves a namespaced LIMU DOMD row through its encoded domain URI', async () => {
    const object = transportObject({
      name: '/NS/ZDOM_STATUS',
      type: 'DOMD',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/ddic/domains/%2fns%2fzdom_status',
      factoryName: '/NS/ZDOM_STATUS',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'DOMA',
        name: '/NS/ZDOM_STATUS',
      },
    });
  });

  it('never lets a deleted LIMU TABT leaf delete the whole R3TR TABL owner', async () => {
    const object = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABT',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      deleted: true,
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    mockResolution([object], ['DEVK900102'], ['DEVK900102']);
    const head = version('00002', 0, ['DEVK900102']);
    const base = version('00001', 1, ['DEVK900001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900102'],
      {},
      ctx,
    );

    // The technical-settings leaf resolves with isDeleted: false: deleting
    // the settings row must not map a whole-table deletion onto R3TR TABL.
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: { pgmid: 'R3TR', type: 'TABL', name: 'ZTAB_ITEMS' },
      changeKind: 'modified',
      exact: true,
    });
  });

  it('deduplicates an R3TR TABL/DT row and its LIMU TABT leaf into one TABL/DT entry', async () => {
    const table = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const settings = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABT',
      pgmid: 'LIMU',
      wbtype: 'TABT',
      objectUri: '/sap/bc/adt/ddic/db/settings/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const head = version('00001', 0, ['DEVK900101']);

    for (const rows of [
      [table, settings],
      [settings, table],
    ]) {
      mockResolution([...rows], ['DEVK900101']);
      const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.inventoryResolutions).toHaveLength(2);
      // Subtype reconciliation keeps the audit list on one resolved identity
      // in both encounter orders: the bare TABT leaf adopts TABL/DT.
      expect(
        manifest.inventoryResolutions?.map((resolution) =>
          resolution.outcome === 'resolved'
            ? resolution.repositoryObject.type
            : resolution.object.type,
        ),
      ).toEqual(['TABL/DT', 'TABL/DT']);
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'TABL/DT',
          name: 'ZTAB_ITEMS',
        },
      });
    }
  });

  it('fails closed when a direct TABL row URI contradicts a same-name TABD TABL/DS leaf in both orders', async () => {
    const direct = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      deleted: true,
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const leaf = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABD',
      pgmid: 'LIMU',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });

    for (const rows of [
      [direct, leaf],
      [leaf, direct],
    ]) {
      mockResolution([...rows], ['DEVK900101'], ['DEVK900101']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      // The direct row's URI names the table model while the leaf names the
      // structure model: the contradiction is reported fail-closed instead
      // of silently retyping the direct row to TABL/DS. Discovery never
      // asks for the wrong model because it never runs at all.
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'R3TR', type: 'TABL', name: 'ZTAB_ITEMS' },
        component: { id: 'object' },
        changeKind: 'ambiguous',
        exact: false,
      });
      const diagnostic = manifest.entries[0]?.diagnostic;
      if (!isRepositoryObjectSubtypeConflictDiagnostic(diagnostic)) {
        throw new Error(
          'Expected a public repository subtype-conflict diagnostic.',
        );
      }
      expect(diagnostic.details).toEqual({
        object: 'R3TR/TABL/ZTAB_ITEMS',
        subtypes: ['TABL/DS', 'TABL/DT'],
      });
      // Deletion evidence stays attached to the direct row through the
      // conflict representative.
      expect(manifest.entries[0]?.changeKind).toBe('ambiguous');
      // The audit list keeps each row's own resolved type — the two
      // contradicting subtypes stay visible for triage, in encounter order.
      expect(
        manifest.inventoryResolutions
          ?.map((resolution) =>
            resolution.outcome === 'resolved'
              ? resolution.repositoryObject.type
              : resolution.object.type,
          )
          .sort(),
      ).toEqual(['TABL', 'TABL/DS']);
      // No discovery, no version feed fetch: the contradiction resolves
      // before any endpoint is asked for a model.
      expect(listVersions).not.toHaveBeenCalled();
    }
  });

  it('keeps subtype adoption when the direct TABL row carries no URI subtype evidence', async () => {
    const direct = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      deleted: true,
      includeReferenceUri: false,
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const leaf = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABD',
      pgmid: 'LIMU',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    mockResolution([direct, leaf], ['DEVK900101'], ['DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // Without URI evidence on the direct row there is no contradiction: the
    // leaf's explicit subtype is adopted as before, deletion evidence stays
    // on the direct row, and the audit list reports one resolved identity.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'TABL', name: 'ZTAB_ITEMS' },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'TABL/DS',
        name: 'ZTAB_ITEMS',
      },
      changeKind: 'deleted',
      exact: true,
    });
    expect(
      manifest.inventoryResolutions?.map((resolution) =>
        resolution.outcome === 'resolved'
          ? resolution.repositoryObject.type
          : resolution.object.type,
      ),
    ).toEqual(['TABL/DS', 'TABL/DS']);
  });

  it('keeps subtype adoption when the direct TABL row URI agrees with the leaf subtype', async () => {
    const direct = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      deleted: true,
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const leaf = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABD',
      pgmid: 'LIMU',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    mockResolution([direct, leaf], ['DEVK900101'], ['DEVK900101']);
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // URI and leaf agree on the structure model: the explicit subtype is
    // adopted without a conflict, deletion evidence stays on the direct row.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: { pgmid: 'R3TR', type: 'TABL/DS', name: 'ZTAB_ITEMS' },
      changeKind: 'deleted',
      exact: true,
    });
  });

  it('keeps an agreeing TABT adoption authoritative when a contradicting TABD leaf follows it', async () => {
    // An agreeing merge consumes the URI evidence into the adopted subtype
    // (TABL/DT); a later contradicting TABL/DS leaf then lands in the
    // pre-existing explicit-vs-explicit TABL same-specificity rule, which
    // deliberately keeps the first resolved subtype instead of retyping it.
    // The direct row stays authoritative with its deletion evidence.
    const direct = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      deleted: true,
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const technicalSettings = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABT',
      pgmid: 'LIMU',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const structureLeaf = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABD',
      pgmid: 'LIMU',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    mockResolution(
      [direct, technicalSettings, structureLeaf],
      ['DEVK900101'],
      ['DEVK900101'],
    );
    const head = version('00002', 0, ['DEVK900101']);
    const base = version('00001', 1, ['DEVK800001']);
    const { ctx } = contextWithVersions(
      vi.fn().mockResolvedValue([head, base]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'TABL', name: 'ZTAB_ITEMS' },
      repositoryObject: { pgmid: 'R3TR', type: 'TABL/DT', name: 'ZTAB_ITEMS' },
      changeKind: 'deleted',
      exact: true,
    });
  });

  it('keeps two conflicting TABL subtypes deterministic instead of overwriting one with the other', async () => {
    const table = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      wbtype: 'TABL/DT',
      objectUri: '/sap/bc/adt/ddic/tables/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    const structure = transportObject({
      name: 'ZTAB_ITEMS',
      type: 'TABL',
      wbtype: 'TABL/DS',
      objectUri: '/sap/bc/adt/ddic/structures/ztab_items',
      factoryName: 'ZTAB_ITEMS',
      metadata: rootSourceMetadata(),
    });
    mockResolution([table, structure], ['DEVK900101']);
    const head = version('00001', 0, ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([head]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    // TABL/DT and TABL/DS cannot silently overwrite each other: the first
    // row wins deterministically and the contradiction stays visible.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: { pgmid: 'R3TR', type: 'TABL/DT', name: 'ZTAB_ITEMS' },
    });
  });

  it.each([
    {
      type: 'DOMD',
      repositoryType: 'DOMA',
      objectUri: '/sap/bc/adt/ddic/domains/zddic_status',
    },
    {
      type: 'DTED',
      repositoryType: 'DTEL',
      objectUri: '/sap/bc/adt/ddic/dataelements/zddic_status',
    },
  ] as const)(
    'materializes a metadata-only LIMU $type leaf as an active-head snapshot of its R3TR $repositoryType owner',
    async ({ type, repositoryType, objectUri }) => {
      const object = transportObject({
        name: 'ZDDIC_STATUS',
        type,
        pgmid: 'LIMU',
        objectUri,
        factoryName: 'ZDDIC_STATUS',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900101']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        object: { pgmid: 'LIMU', type, name: 'ZDDIC_STATUS' },
        repositoryObject: {
          pgmid: 'R3TR',
          type: repositoryType,
          name: 'ZDDIC_STATUS',
        },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(manifest.entries[0]?.base).toBeUndefined();
      expect(manifest.entries[0]?.head).toBeUndefined();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      leafType: 'DOMD',
      directType: 'DOMA',
      directUri: '/sap/bc/adt/ddic/domains/zddic_status',
      metadataOnly: true,
    },
    {
      leafType: 'DTED',
      directType: 'DTEL',
      directUri: '/sap/bc/adt/ddic/dataelements/zddic_status',
      metadataOnly: true,
    },
    {
      leafType: 'TABD',
      directType: 'TABL',
      directUri: '/sap/bc/adt/ddic/tables/zddic_status',
      metadataOnly: false,
    },
    {
      leafType: 'TABT',
      directType: 'TABL',
      directUri: '/sap/bc/adt/ddic/db/settings/zddic_status',
      metadataOnly: false,
    },
  ] as const)(
    'supersedes the LIMU $leafType leaf with its deleted direct R3TR $directType row in both encounter orders',
    async ({ leafType, directType, directUri, metadataOnly }) => {
      const leaf = transportObject({
        name: 'ZDDIC_STATUS',
        type: leafType,
        pgmid: 'LIMU',
        includeReferenceUri: false,
      });
      const direct = transportObject({
        name: 'ZDDIC_STATUS',
        type: directType,
        deleted: true,
        objectUri: directUri,
        factoryName: 'ZDDIC_STATUS',
        metadata: metadataOnly
          ? { packageRef: { name: 'ZPACKAGE' } }
          : rootSourceMetadata(),
      });

      for (const rows of [
        [leaf, direct],
        [direct, leaf],
      ]) {
        mockResolution([...rows], ['DEVK900101'], ['DEVK900101']);
        const head = version('00002', 0, ['DEVK900101']);
        const base = version('00001', 1, ['DEVK800001']);
        const { ctx } = contextWithVersions(
          vi.fn().mockResolvedValue([head, base]),
        );

        const manifest = await buildTransportSourceManifest(
          ['DEVK900101'],
          {},
          ctx,
        );

        expect(manifest.entries).toHaveLength(1);
        // The direct row IS the owner row: its own identity carries the
        // repository ownership, so no separate repositoryObject is attached,
        // and its deletion evidence stays fail-closed in both orders.
        expect(manifest.entries[0]).toMatchObject({
          object: { pgmid: 'R3TR', type: directType, name: 'ZDDIC_STATUS' },
          ...(metadataOnly
            ? {
                component: { id: 'object' },
                changeKind: 'unsupported',
                exact: false,
                diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
              }
            : { changeKind: 'deleted', exact: true }),
        });
      }
    },
  );

  it.each([
    {
      leafType: 'DOMD',
      directType: 'DOMA',
      directUri: '/sap/bc/adt/ddic/domains/zddic_status',
      metadataOnly: true,
    },
    {
      leafType: 'DTED',
      directType: 'DTEL',
      directUri: '/sap/bc/adt/ddic/dataelements/zddic_status',
      metadataOnly: true,
    },
    {
      leafType: 'TABD',
      directType: 'TABL',
      directUri: '/sap/bc/adt/ddic/tables/zddic_status',
      metadataOnly: false,
    },
    {
      leafType: 'TABT',
      directType: 'TABL',
      directUri: '/sap/bc/adt/ddic/db/settings/zddic_status',
      metadataOnly: false,
    },
  ] as const)(
    'supersedes the LIMU $leafType leaf with its active direct R3TR $directType row in both encounter orders',
    async ({ leafType, directType, directUri, metadataOnly }) => {
      const leaf = transportObject({
        name: 'ZDDIC_STATUS',
        type: leafType,
        pgmid: 'LIMU',
        includeReferenceUri: false,
      });
      const direct = transportObject({
        name: 'ZDDIC_STATUS',
        type: directType,
        objectUri: directUri,
        factoryName: 'ZDDIC_STATUS',
        metadata: metadataOnly
          ? { packageRef: { name: 'ZPACKAGE' } }
          : rootSourceMetadata(),
      });

      for (const rows of [
        [leaf, direct],
        [direct, leaf],
      ]) {
        mockResolution([...rows], ['DEVK900101'], ['DEVK900101']);
        const head = version('00002', 0, ['DEVK900101']);
        const base = version('00001', 1, ['DEVK800001']);
        const { ctx } = contextWithVersions(
          vi.fn().mockResolvedValue([head, base]),
        );

        const manifest = await buildTransportSourceManifest(
          ['DEVK900101'],
          {},
          ctx,
        );

        expect(manifest.entries).toHaveLength(1);
        // The direct row IS the owner row: its own identity carries the
        // repository ownership, so no separate repositoryObject is attached,
        // and the leaf row never masks the direct owner in either order.
        expect(manifest.entries[0]).toMatchObject({
          object: { pgmid: 'R3TR', type: directType, name: 'ZDDIC_STATUS' },
          ...(metadataOnly
            ? {
                component: { id: 'metadata' },
                changeKind: 'metadata-snapshot',
                exact: false,
                diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
              }
            : { changeKind: 'modified', exact: true }),
        });
      }
    },
  );

  it.each([
    {
      title: 'an unsafe explicit URI',
      options: {
        objectUri: 'https://evil.example/sap/bc/adt/ddic/domains/zdom_status',
      },
    },
    {
      title: 'a URI naming a different object',
      options: {
        objectUri: '/sap/bc/adt/ddic/domains/zdom_other',
      },
    },
    {
      title: 'a URI outside the DDIC domain collection',
      options: {
        objectUri: '/sap/bc/adt/programs/programs/zdom_status',
      },
    },
    {
      title: 'a URI with a fragment',
      options: {
        objectUri: '/sap/bc/adt/ddic/domains/zdom_status#fragment',
      },
    },
    {
      title: 'a URI with dot-dot traversal',
      options: {
        objectUri: '/sap/bc/adt/ddic/domains/../domains/zdom_status',
      },
    },
    {
      title: 'a query URI naming a different object',
      options: {
        objectUri: '/sap/bc/adt/ddic/domains/zdom_other?version=active',
      },
    },
  ])(
    'fails closed for a LIMU DOMD row with $title instead of trusting the bare name',
    async ({ options }) => {
      const object = transportObject({
        name: 'ZDOM_STATUS',
        type: 'DOMD',
        pgmid: 'LIMU',
        factoryName: 'ZDOM_STATUS',
        metadata: rootSourceMetadata(),
        ...options,
      });
      mockResolution([object], ['DEVK900101']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'unresolved',
          object: { pgmid: 'LIMU', type: 'DOMD', name: 'ZDOM_STATUS' },
          sourceTransport: 'DEVK900101',
          diagnostic: expect.objectContaining({
            code: 'OBJECT_TYPE_UNSUPPORTED',
          }),
        },
      ]);
      expect(manifest.entries[0]).toMatchObject({
        changeKind: 'unsupported',
        component: { id: 'object' },
        diagnostic: expect.objectContaining({
          code: 'OBJECT_TYPE_UNSUPPORTED',
        }),
      });
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([
    { type: 'TABD', wbtype: 'TABT', name: 'ZTAB_ITEMS' },
    { type: 'TABT', wbtype: 'TABL/DS', name: 'ZTAB_ITEMS' },
    { type: 'DOMD', wbtype: 'DTEL', name: 'ZDOM_STATUS' },
    { type: 'DOMD', wbtype: undefined, name: 'ZDOM INVALID!' },
  ])(
    'fails closed for LIMU $type with contradictory wbtype $wbtype',
    async ({ type, wbtype, name }) => {
      const object = transportObject({
        name,
        type,
        pgmid: 'LIMU',
        wbtype,
        includeReferenceUri: false,
      });
      mockResolution([object], ['DEVK900101']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900101'],
        {},
        ctx,
      );

      expect(manifest.inventoryResolutions?.[0]).toMatchObject({
        outcome: 'unresolved',
        diagnostic: expect.objectContaining({
          code: 'OBJECT_TYPE_UNSUPPORTED',
        }),
      });
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('resolves a LIMU DOMD row whose URI carries a ?version=active query when the names agree', async () => {
    const object = transportObject({
      name: 'ZDOM_STATUS',
      type: 'DOMD',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/ddic/domains/zdom_status?version=active',
      factoryName: 'ZDOM_STATUS',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: { pgmid: 'R3TR', type: 'DOMA', name: 'ZDOM_STATUS' },
    });
  });

  it.each([
    {
      title: 'a plain name beyond the 30-character DDIC limit',
      name: 'Z'.repeat(31),
    },
    {
      title:
        'a namespaced name whose total length exceeds the 30-character limit',
      name: `/NS/${'Z'.repeat(27)}`,
    },
    { title: 'an empty leaf name', name: '' },
    { title: 'a whitespace-only leaf name', name: '   ' },
    { title: 'a name with a control character', name: 'ZDOM\nSTATUS' },
  ])('fails closed for a LIMU DOMD row with $title', async ({ name }) => {
    const object = transportObject({
      name,
      type: 'DOMD',
      pgmid: 'LIMU',
    });
    mockResolution([object], ['DEVK900101']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'unresolved',
      diagnostic: expect.objectContaining({
        code: 'OBJECT_TYPE_UNSUPPORTED',
      }),
    });
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([
    { title: 'a 30-character plain name', name: 'Z'.repeat(30) },
    {
      title: 'a namespaced name at the 30-character total limit',
      name: `/NS/${'Z'.repeat(26)}`,
    },
  ])('resolves a LIMU DOMD row with $title', async ({ name }) => {
    const object = transportObject({
      name,
      type: 'DOMD',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      factoryName: name,
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900101']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900101'],
      {},
      ctx,
    );

    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: { pgmid: 'R3TR', type: 'DOMA', name },
    });
  });

  it.each([
    { type: 'WAPA', name: 'ZBSP_DEMO_APP', code: 'BSP_OBJECT_UNSUPPORTED' },
    {
      type: 'IWSV',
      name: 'Z_ODATA_V2_SERVICE',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'IWSG',
      name: 'Z_ODATA_V2_GROUP',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'IWMO',
      name: 'Z_ODATA_MODEL',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'IWOM',
      name: 'Z_ODATA_MODEL_MAP',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'IWVB',
      name: 'Z_ODATA_VOCAB',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'IWPR',
      name: 'Z_ODATA_PROJECT',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'G4BA',
      name: 'Z_ODATA_V4_SERVICE',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'G4BS',
      name: 'Z_ODATA_V4_GROUP',
      code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    },
    {
      type: 'SMIM',
      name: 'ZMIME_ASSET_OBJECT',
      code: 'MIME_OBJECT_UNSUPPORTED',
    },
    {
      type: 'SOTR',
      name: 'Z_OTR_CONCEPT',
      code: 'OTR_TEXT_OBJECT_UNSUPPORTED',
    },
    {
      type: 'SOTS',
      name: 'Z_OTR_CONCEPT_SHORT',
      code: 'OTR_TEXT_OBJECT_UNSUPPORTED',
    },
    {
      type: 'TOBJ',
      name: 'Z_TOBJ_DEFINITION',
      code: 'TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED',
    },
  ] as const)(
    'pre-resolves R3TR $type rows with $code without any HTTP call',
    async ({ type, name, code }) => {
      const object = transportObject({ name, type });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toEqual([
        expect.objectContaining({
          object: { pgmid: 'R3TR', type, name },
          component: { id: 'object' },
          changeKind: 'unsupported',
          exact: false,
          diagnostic: expect.objectContaining({ code }),
        }),
      ]);
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(manifest.inventoryResolutions).toEqual([
        {
          outcome: 'unresolved',
          object: { pgmid: 'R3TR', type, name },
          sourceTransport: 'DEVK900002',
          diagnostic: expect.objectContaining({ code }),
        },
      ]);
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('resolves a valid R3TR DMEE name as an active-head xml snapshot without any HTTP call', async () => {
    const object = transportObject({
      name: 'PAYMZ_DEMO_XML_CT',
      type: 'DMEE',
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toEqual([
      expect.objectContaining({
        object: { pgmid: 'R3TR', type: 'DMEE', name: 'PAYMZ_DEMO_XML_CT' },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        }),
      }),
    ]);
    expect(manifest.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'DMEE',
        name: 'PAYMZ_DEMO_XML_CT',
      },
    });
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
    expect(METADATA_SNAPSHOT_OBJECT_TYPES.has('DMEE')).toBe(true);
  });

  it.each([
    { title: 'a name shorter than the tree type plus id', name: 'PAYM' },
    {
      title: 'an overlong tree id',
      name: `PAYM${'Z'.repeat(31)}`,
    },
  ])(
    'fails closed on a malformed R3TR DMEE name ($title) without any HTTP call',
    async ({ name }) => {
      const object = transportObject({ name, type: 'DMEE' });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toEqual([
        expect.objectContaining({
          object: { pgmid: 'R3TR', type: 'DMEE', name },
          component: { id: 'object' },
          changeKind: 'unsupported',
          exact: false,
          diagnostic: expect.objectContaining({
            code: 'DMEE_FORMAT_TREE_UNSUPPORTED',
          }),
        }),
      ]);
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('pre-resolves LIMU SOTT long-text rows with the OTR diagnostic without any HTTP call', async () => {
    const object = transportObject({
      name: 'Z_OTR_LONG_TEXT',
      type: 'SOTT',
      pgmid: 'LIMU',
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.inventoryResolutions).toEqual([
      {
        outcome: 'unresolved',
        object: { pgmid: 'LIMU', type: 'SOTT', name: 'Z_OTR_LONG_TEXT' },
        sourceTransport: 'DEVK900002',
        diagnostic: expect.objectContaining({
          code: 'OTR_TEXT_OBJECT_UNSUPPORTED',
        }),
      },
    ]);
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      diagnostic: expect.objectContaining({
        code: 'OTR_TEXT_OBJECT_UNSUPPORTED',
      }),
    });
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('treats a deleted pre-resolved R3TR WAPA row like the DMC and WAPP boundaries', async () => {
    const object = transportObject({
      name: 'ZBSP_DEMO_APP',
      type: 'WAPA',
      deleted: true,
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      diagnostic: expect.objectContaining({ code: 'BSP_OBJECT_UNSUPPORTED' }),
    });
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps unevidenced LIMU MESS rows typed unsupported without inferring MSAG ownership', async () => {
    const cases: Array<{
      title: string;
      options: Partial<FakeTransportObjectOptions>;
      stripWbtype?: boolean;
    }> = [
      {
        title: 'missing URI evidence',
        options: { wbtype: 'MSAG', includeReferenceUri: false },
      },
      {
        title: 'missing URI evidence without wbtype',
        options: { includeReferenceUri: false },
        stripWbtype: true,
      },
      {
        title: 'foreign URI evidence',
        options: {
          wbtype: 'MSAG',
          objectUri: '/sap/bc/adt/programs/programs/zmsag_messages',
        },
      },
    ];
    for (const { title, options, stripWbtype } of cases) {
      factoryObjects.clear();
      factoryGet.mockClear();
      const object = transportObject({
        name: 'ZMSAG_MESSAGES001',
        type: 'MESS',
        pgmid: 'LIMU',
        factoryName: 'ZMSAG_MESSAGES',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
        ...options,
      });
      if (stripWbtype) {
        delete (object as { wbtype?: string }).wbtype;
      }
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries, title).toHaveLength(1);
      // The composite message object name embeds the class name, yet parsing
      // it never resolves ownership on its own: without corroborating
      // evidence (a messageclass URI, or a client able to verify the parsed
      // class) the row fails closed as typed unsupported and no metadata
      // load is attempted.
      expect(manifest.entries[0], title).toMatchObject({
        object: {
          pgmid: 'LIMU',
          type: 'MESS',
          name: 'ZMSAG_MESSAGES001',
        },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
      });
      expect(manifest.entries[0]?.repositoryObject, title).toBeUndefined();
      expect(factoryGet, title).not.toHaveBeenCalled();
      expect(listVersions, title).not.toHaveBeenCalled();
    }
  });

  it('resolves a LIMU MESS row via a bare messageclass URI without wbtype evidence', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    delete (object as { wbtype?: string }).wbtype;
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // The messageclass URI itself names the owning class, so a missing wbtype
    // no longer rejects a row whose URI carries the ownership evidence.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'LIMU',
        type: 'MESS',
        name: 'ZMSAG_MESSAGES001',
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([
    { title: 'MSAG wbtype', wbtype: 'MSAG' },
    { title: 'MSAG/MS wbtype', wbtype: 'MSAG/MS' },
    { title: 'MESS wbtype', wbtype: 'MESS' },
    { title: 'no wbtype', wbtype: undefined },
  ] as const)(
    'resolves a message URI leaf number that matches the composite name ($title)',
    async ({ wbtype }) => {
      const object = transportObject({
        name: 'ZMSAG_MESSAGES010',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype,
        objectUri: '/sap/bc/adt/messageclass/zmsag_messages/messages/010',
        factoryName: 'ZMSAG_MESSAGES',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      if (wbtype === undefined) {
        delete (object as { wbtype?: string }).wbtype;
      }
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: 'ZMSAG_MESSAGES',
        },
        component: { id: 'metadata' },
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('fails closed when a message URI leaf number contradicts the composite name', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES011',
      type: 'MESS',
      pgmid: 'LIMU',
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages/messages/010',
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    delete (object as { wbtype?: string }).wbtype;
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it.each([
    {
      title: 'bare namespaced URI',
      objectUri: '/sap/bc/adt/messageclass/%2fns%2fzmsg',
      name: '/NS/ZMSG001',
    },
    {
      title: 'namespaced message URI',
      objectUri: '/sap/bc/adt/messageclass/%2fns%2fzmsg/messages/010',
      name: '/NS/ZMSG010',
    },
  ] as const)(
    'resolves URL-encoded namespaced messageclass URIs ($title)',
    async ({ objectUri, name }) => {
      const object = transportObject({
        name,
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MSAG',
        objectUri,
        factoryName: '/NS/ZMSG',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: '/NS/ZMSG',
        },
        changeKind: 'metadata-snapshot',
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(factoryGet).toHaveBeenCalledWith('/NS/ZMSG', 'MSAG');
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      title: 'message URI',
      objectUri: '/sap/bc/adt/messageclass/zmsg_b/messages/010',
    },
    {
      title: 'bare class URI',
      objectUri: '/sap/bc/adt/messageclass/zmsg_b',
    },
  ] as const)(
    'fails closed when the URI names a different message class than the leaf name ($title)',
    async ({ objectUri }) => {
      const object = transportObject({
        name: 'ZMSG_A010',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MSAG',
        objectUri,
        factoryName: 'ZMSG_A',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
      });
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      title: 'malformed message number',
      objectUri: '/sap/bc/adt/messageclass/zmsg_a/messages/abc',
    },
    {
      title: 'deep subresource spelling',
      objectUri: '/sap/bc/adt/messageclass/zmsg_a/messages/010/longtext',
    },
    {
      title: 'encoded dot-dot traversal',
      objectUri: '/sap/bc/adt/messageclass/%2e%2e',
    },
    {
      title: 'encoded slash traversal',
      objectUri: '/sap/bc/adt/messageclass/zmsg_a%2f..%2fzmsg_b',
    },
  ] as const)(
    'fails closed on malformed or unsafe messageclass URIs ($title)',
    async ({ objectUri }) => {
      const object = transportObject({
        name: 'ZMSG_A010',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MSAG',
        objectUri,
        factoryName: 'ZMSG_A',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
      });
      expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
      expect(factoryGet).not.toHaveBeenCalled();
      expect(listVersions).not.toHaveBeenCalled();
    },
  );

  it('fails closed on an invalid embedded space inside the composite ARBGB', async () => {
    const object = transportObject({
      name: 'ZDEMO MSG010',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZDEMO_MSG',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // A space inside the class name is not E071 right-padding: the parse
    // must reject it instead of stripping it away as noise.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('parses a full-width namespaced ARBGB with its message number', async () => {
    const owner = '/NS/ZMSGABCDEFGHIJKL';
    expect(owner).toHaveLength(20);
    const object = transportObject({
      name: `${owner}001`,
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: owner,
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: owner,
      },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith(owner, 'MSAG');
  });

  it('resolves an unevidenced LIMU MESS row through an ADT-verified message class lookup', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    delete (object as { wbtype?: string }).wbtype;
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'LIMU',
        type: 'MESS',
        name: 'ZMSAG_MESSAGES001',
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    // The verification load is the only message-class fetch: the attached
    // discovery must prevent a second identical load during materialization.
    expect(factoryGet).toHaveBeenCalledTimes(1);
    expect(factoryGet).toHaveBeenCalledWith('ZMSAG_MESSAGES', 'MSAG');
    const model = factoryObjects.get('ZMSAG_MESSAGES') as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('fails closed when the ADT message class lookup reports the owner missing', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue({ status: 404 }),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // A 404 proves the parsed owner does not exist, so the row stays typed
    // unsupported instead of surfacing an operational failure.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it.each([{ status: 401 }, { status: 500 }])(
    'surfaces an operational MSAG metadata failure (HTTP $status) without caching it',
    async ({ status }) => {
      const object = transportObject({
        name: 'ZMSAG_MESSAGES001',
        type: 'MESS',
        pgmid: 'LIMU',
        wbtype: 'MESS',
        includeReferenceUri: false,
        factoryName: 'ZMSAG_MESSAGES',
        metadata: { packageRef: { name: 'ZPACKAGE' } },
        load: vi.fn().mockRejectedValue({ status }),
      });
      mockResolution([object], ['DEVK900002']);
      const listVersions = vi.fn();
      const { ctx } = contextWithVersions(listVersions, vi.fn());

      const first = await buildTransportSourceManifest(['DEVK900001'], {}, ctx);
      expect(first.entries).toHaveLength(1);
      // An operational failure is never masked as an unresolvable owner.
      expect(first.entries[0]).toMatchObject({
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: {
          code: 'OBJECT_METADATA_HTTP_ERROR',
          message: `SAP ADT rejected repository object metadata retrieval (HTTP ${status}).`,
        },
      });

      // The rejected verification must not stay cached: repairing the client
      // side and rebuilding on the same context verifies the owner again.
      factoryObjects.set('ZMSAG_MESSAGES', {
        objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
        metadataSnapshot: () => ({ packageRef: { name: 'ZPACKAGE' } }),
        load: vi.fn().mockResolvedValue(undefined),
      });
      const second = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );
      expect(second.entries[0]).toMatchObject({
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: 'ZMSAG_MESSAGES',
        },
        changeKind: 'metadata-snapshot',
        diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
      });
      expect(factoryGet).toHaveBeenCalledTimes(2);
    },
  );

  it('aborts the manifest build when the MSAG verification is cancelled', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(abortError),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const failure = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    ).then(
      () => null,
      (error: unknown) => error,
    );
    // Cancellation propagates unwrapped, not as an unresolvable-owner row.
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).name).toBe('AbortError');
    expect((failure as { cause?: unknown }).cause).toBeUndefined();

    // The cancelled verification is evicted: a retry on the same context
    // verifies the owner instead of replaying the rejection.
    factoryObjects.set('ZMSAG_MESSAGES', {
      objectUri: '/sap/bc/adt/messageclass/zmsag_messages',
      metadataSnapshot: () => ({ packageRef: { name: 'ZPACKAGE' } }),
      load: vi.fn().mockResolvedValue(undefined),
    });
    const second = await buildTransportSourceManifest(['DEVK900001'], {}, ctx);
    expect(second.entries[0]).toMatchObject({
      repositoryObject: { pgmid: 'R3TR', type: 'MSAG', name: 'ZMSAG_MESSAGES' },
      changeKind: 'metadata-snapshot',
    });
    expect(factoryGet).toHaveBeenCalledTimes(2);
  });

  it('attributes MESS verification rejections to the transport resolution failure', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    // Two same-owner leaves: each row's resolution delegates through the
    // LIMU MESS branch, so the shared verification rejection must reach the
    // build from the resolver chain — not from a swallowed or replayed row.
    const first = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(abortError),
    });
    const second = transportObject({
      name: 'ZMSAG_MESSAGES002',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      load: vi.fn().mockRejectedValue(abortError),
    });
    mockResolution([first, second], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const failure = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    ).then(
      () => null,
      (error: unknown) => error,
    );

    // The rejected MESS delegation is attributed to the manifest build's
    // resolution stage: the exact AbortError raised by the verification
    // chain surfaces unwrapped and unswallowed — never converted into an
    // unsupported row, a fallback reference, or a wrapped cause. (The await
    // in resolveLimuReference's MESS delegation keeps the rejection
    // attributed to the resolver that awaited it; a bare `return promise`
    // there would let the rejection pass through unattributed and strip
    // the resolver's frame from async stack traces.)
    expect(failure).toBe(abortError);
    // The failure happens during object resolution, before any source
    // history is consulted.
    expect(listVersions).not.toHaveBeenCalled();
  });

  /**
   * Classify the LIMU MESS delegation return inside resolveLimuReference by
   * parsing the source with the TypeScript AST: 'await' when the MESS branch
   * returns `await resolveMessReference(...)`, 'bare' when it returns the
   * promise directly, 'absent' when no such return exists. Only executable
   * return statements are inspected, so comments and whitespace cannot
   * satisfy or break the guard.
   */
  function messDelegationReturnKind(
    source: string,
  ): 'await' | 'bare' | 'absent' {
    const parsed = ts.createSourceFile(
      'transport-source-manifest.ts',
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    let kind: 'await' | 'bare' | 'absent' = 'absent';
    const visit = (node: ts.Node): void => {
      if (
        ts.isFunctionDeclaration(node) &&
        node.name?.getText() === 'resolveLimuReference' &&
        node.body
      ) {
        node.body.forEachChild((statement) => {
          if (
            ts.isIfStatement(statement) &&
            statement.expression.getText().replace(/\s+/g, '') ===
              "rawType==='MESS'"
          ) {
            const thenStatement = statement.thenStatement;
            const returnStatement = ts.isBlock(thenStatement)
              ? thenStatement.statements.find(ts.isReturnStatement)
              : ts.isReturnStatement(thenStatement)
                ? thenStatement
                : undefined;
            if (returnStatement?.expression) {
              kind = ts.isAwaitExpression(returnStatement.expression)
                ? 'await'
                : 'bare';
            }
          }
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed);
    return kind;
  }

  it('delegates the LIMU MESS branch through an awaited resolveMessReference call', () => {
    // Structural regression guard (review PRRT_kwDOM80YYc7CG4tL / adt-g6gu).
    // The await here is behaviorally unobservable from the public surface:
    // inside an async function, `return promise` and `return await promise`
    // unwrap identically for callers, and every MESS rejection crosses the
    // catch-rewrap in loadObjectModel/verifyMessOwner, which strips async
    // stack frames in both shapes. A runtime mutation check therefore
    // cannot fail (verified: reverting the await keeps the behavioral
    // attribution test above green), so the reviewed hygiene property is
    // pinned structurally instead: the delegation must be awaited inside
    // the resolver, so the rejection is attributed to
    // resolveLimuReference's await point (and any future try/catch/finally
    // around the delegation observes the rejection).
    const source = readFileSync(
      new URL('../src/transport-source-manifest.ts', import.meta.url),
      'utf8',
    );
    expect(messDelegationReturnKind(source)).toBe('await');
  });

  it('rejects a bare MESS delegation even when awaited delegation text appears in a comment', () => {
    // Negative fixture for the structural guard above (round-1 review
    // finding): the guard inspects the executable return statement through
    // the AST, so a comment mentioning the awaited delegation cannot
    // satisfy it, and a bare delegation is reported as such.
    const synthetic = `
async function resolveLimuReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
  context: AdkContext,
  messOwnerMemo: MessOwnerVerificationMemo,
): Promise<RepositoryObjectReference | undefined> {
  if (pgmid !== 'LIMU') return undefined;
  if (rawType === 'MESS') {
    // return await resolveMessReference(reference, context, messOwnerMemo);
    return resolveMessReference(reference, context, messOwnerMemo);
  }
  return undefined;
}
`;
    expect(messDelegationReturnKind(synthetic)).toBe('bare');
  });

  it('fails closed when the loaded MSAG metadata names a different class', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { name: 'ZMSAG_OTHER', packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('treats a loader-rejected mismatched MSAG response as unverified ownership', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
      // The real AdkMessageClass loader rejects a response naming a
      // different class with its typed marker before any data is stored;
      // classification maps the marker to OBJECT_METADATA_INVALID, which
      // stays unverified ownership instead of an operational fault.
      load: vi
        .fn()
        .mockRejectedValue(
          Object.assign(
            new Error(
              'ADT message class returned incomplete or mismatched metadata',
            ),
            { code: 'MSAG_METADATA_MISMATCH' },
          ),
        ),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('shares one ADT message class verification across duplicate unevidenced MESS rows', async () => {
    const metadata = { packageRef: { name: 'ZPACKAGE' } };
    const first = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata,
    });
    const second = transportObject({
      name: 'ZMSAG_MESSAGES002',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
    });
    mockResolution([first, second], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
      },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledTimes(1);
    const model = factoryObjects.get('ZMSAG_MESSAGES') as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('parses a padded fixed-width MESS name through the ADT-verified lookup', async () => {
    const object = transportObject({
      name: `${'ZDEMO_MSG'.padEnd(20)}010`,
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZDEMO_MSG',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZDEMO_MSG',
      },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZDEMO_MSG', 'MSAG');
  });

  it('resolves a namespaced unevidenced LIMU MESS row via the ADT-verified lookup', async () => {
    const object = transportObject({
      name: '/NS/ZMSG001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: '/NS/ZMSG',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: '/NS/ZMSG',
      },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('/NS/ZMSG', 'MSAG');
  });

  it('keeps a deleted unevidenced MESS leaf resolving to a live MSAG owner', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES001',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      deleted: true,
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // Deleting a single message leaf never deletes the owning message class,
    // so the verified owner still materializes its metadata snapshot.
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
      },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
  });

  it('fails closed when the composite MESS name has no trailing message number', async () => {
    const object = transportObject({
      name: 'ZMSAG_MESSAGES',
      type: 'MESS',
      pgmid: 'LIMU',
      wbtype: 'MESS',
      includeReferenceUri: false,
      factoryName: 'ZMSAG_MESSAGES',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions, vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'MESS_SOURCE_OWNER_UNRESOLVED' },
    });
    expect(manifest.entries[0]?.repositoryObject).toBeUndefined();
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('represents direct subtype-proven R3TR ENHO as an explicit inexact active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_TEST',
      type: 'ENHO',
      wbtype: 'ENHO/XHH',
      objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_test',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'ENHO',
        name: 'ZE_ENHO_TEST',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      exact: false,
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
    expect(factoryGet).toHaveBeenCalledWith('ZE_ENHO_TEST', 'ENHO');
    const model = factoryObjects.get(object.name) as { load: unknown };
    expect(model.load).toHaveBeenCalledTimes(1);
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps direct ENHO rows without subtype evidence outside the metadata snapshot policy', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_UNKNOWN',
      type: 'ENHO',
      wbtype: 'ENHO',
      objectUri: '',
      includeReferenceUri: false,
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'ENHO', name: 'ZE_ENHO_UNKNOWN' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
    });
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('keeps hook implementations and contradictory ENHO evidence outside the metadata snapshot policy', async () => {
    for (const [name, wbtype, uri] of [
      [
        'ZE_ENHO_HOOK',
        'ENHO/XHB',
        '/sap/bc/adt/enhancements/enhoxhb/ze_enho_hook',
      ],
      [
        'ZE_ENHO_MISMATCH',
        'ENHO/XHH',
        '/sap/bc/adt/enhancements/enhoxhh/other_object',
      ],
    ] as const) {
      const object = transportObject({
        name,
        type: 'ENHO',
        wbtype,
        objectUri: uri,
        metadata: { packageRef: { name: 'ZPACKAGE' } },
      });
      mockResolution([object], ['DEVK900002']);
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries[0], name).toMatchObject({
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
      });
    }
  });

  it('accepts a direct ENHO object URI as XHH evidence when wbtype is absent', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_URI',
      type: 'ENHO',
      wbtype: '',
      objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_uri',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'ENHO', name: 'ZE_ENHO_URI' },
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
  });

  it('accepts bare ENHO wbtype when the object URI proves XHH', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_BARE',
      type: 'ENHO',
      wbtype: 'ENHO',
      objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_bare',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      component: { id: 'metadata' },
      changeKind: 'metadata-snapshot',
      diagnostic: { code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' },
    });
  });

  it('keeps exact ENHO version history outside the metadata snapshot slice', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_VERSIONED',
      type: 'ENHO',
      wbtype: 'ENHO/XHH',
      objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_versioned',
      metadata: rootSourceMetadata('ZPACKAGE'),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('does not materialize a deleted direct subtype-proven ENHO object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZE_ENHO_DELETED',
      type: 'ENHO',
      wbtype: 'ENHO/XHH',
      deleted: true,
      objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'ENHO', name: 'ZE_ENHO_DELETED' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
  });

  it('keeps ENHO discovery-resolution failures typed unsupported before snapshot classification', async () => {
    const failure = Object.assign(new Error('missing discovery'), {
      code: 'ENHO_DISCOVERY_COLLECTION_MISSING',
    });
    mockResolution(
      [
        transportObject({
          name: 'ZE_ENHO_NO_DISCOVERY',
          type: 'ENHO',
          wbtype: 'ENHO/XHH',
          objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_no_discovery',
          metadata: { packageRef: { name: 'ZPACKAGE' } },
          load: vi.fn().mockRejectedValue(failure),
        }),
      ],
      ['DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'ENHO', name: 'ZE_ENHO_NO_DISCOVERY' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
    });
  });

  it.each([
    'ENHO_DISCOVERY_COLLECTION_MISSING',
    'ENHO_DISCOVERY_COLLECTION_AMBIGUOUS',
    'ENHO_DISCOVERY_HREF_UNSAFE',
    'ENHO_OBJECT_NAME_INVALID',
  ] as const)(
    'classifies %s as ENHO_SUBTYPE_UNSUPPORTED before snapshot classification',
    async (code) => {
      const failure = Object.assign(new Error('unsupported enho'), { code });
      mockResolution(
        [
          transportObject({
            name: 'ZE_ENHO_NO_DISCOVERY',
            type: 'ENHO',
            wbtype: 'ENHO/XHH',
            objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_no_discovery',
            metadata: { packageRef: { name: 'ZPACKAGE' } },
            load: vi.fn().mockRejectedValue(failure),
          }),
        ],
        ['DEVK900002'],
      );
      const { ctx } = contextWithVersions(vi.fn());

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries[0]).toMatchObject({
        object: { type: 'ENHO', name: 'ZE_ENHO_NO_DISCOVERY' },
        component: { id: 'object' },
        changeKind: 'unsupported',
        exact: false,
        diagnostic: expect.objectContaining({
          code: 'ENHO_SUBTYPE_UNSUPPORTED',
        }),
      });
      expect(manifest.entries[0]?.diagnostic?.message).toContain(code);
    },
  );

  it('classifies a bounded ENHO subtype rejection from the model as ENHO_SUBTYPE_UNSUPPORTED', async () => {
    // Mirrors the ADK BAdI model: a present-but-non-XHH response subtype is
    // rejected with a typed code, not an untyped metadata-load failure.
    const failure = Object.assign(new Error('unsupported subtype'), {
      code: 'ENHO_SUBTYPE_UNSUPPORTED',
    });
    mockResolution(
      [
        transportObject({
          name: 'ZE_ENHO_WRONG_TYPE',
          type: 'ENHO',
          wbtype: 'ENHO/XHH',
          objectUri: '/sap/bc/adt/enhancements/enhoxhh/ze_enho_wrong_type',
          metadata: { packageRef: { name: 'ZPACKAGE' } },
          load: vi.fn().mockRejectedValue(failure),
        }),
      ],
      ['DEVK900002'],
    );
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries[0]).toMatchObject({
      object: { type: 'ENHO', name: 'ZE_ENHO_WRONG_TYPE' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
    });
  });

  it('does not allow consumers to mutate the exported snapshot object-type policy', () => {
    expect([...METADATA_SNAPSHOT_OBJECT_TYPES]).toEqual([
      'DMEE',
      'DOMA',
      'DTEL',
      'ENHO',
      'HTTP',
      'MSAG',
      'PARA',
      'SICF',
      'SKTD',
      'SRVB',
      'SUSH',
      'SUSO',
      'TRAN',
      'TTYP',
    ]);
    expect('add' in METADATA_SNAPSHOT_OBJECT_TYPES).toBe(false);
    expect('delete' in METADATA_SNAPSHOT_OBJECT_TYPES).toBe(false);
    expect('clear' in METADATA_SNAPSHOT_OBJECT_TYPES).toBe(false);
    expect(Object.isFrozen(METADATA_SNAPSHOT_OBJECT_TYPES)).toBe(true);
    expect(METADATA_SNAPSHOT_OBJECT_TYPES.has('DEVC')).toBe(false);
    expect(METADATA_SNAPSHOT_OBJECT_TYPES.has('HTTP')).toBe(true);
  });

  it('does not materialize a deleted metadata-only object as an active-head snapshot', async () => {
    const object = transportObject({
      name: 'ZDOMA_DELETED',
      type: 'DOMA',
      deleted: true,
      objectUri: '/sap/bc/adt/ddic/doma/zdoma_deleted',
      metadata: { packageRef: { name: 'ZPACKAGE' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_DELETED',
        packageName: 'ZPACKAGE',
      },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('classifies a deleted metadata-only object missing from ADT as deleted-source unavailable', async () => {
    const object = transportObject({
      name: 'ZDOMA_GONE',
      type: 'DOMA',
      deleted: true,
      objectUri: '/sap/bc/adt/ddic/doma/zdoma_gone',
      metadata: {},
      load: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('missing'), { status: 404 }),
        ),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'DOMA', name: 'ZDOMA_GONE' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'DELETED_SOURCE_BASE_UNAVAILABLE' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('excludes packages with a typed package-boundary diagnostic', async () => {
    const object = transportObject({
      name: 'ZPACKAGE',
      type: 'DEVC',
      objectUri: '/sap/bc/adt/packages/zpackage',
      metadata: { packageRef: { name: 'ZROOT' } },
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'DEVC',
        name: 'ZPACKAGE',
        packageName: 'ZROOT',
      },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'PACKAGE_BOUNDARY_UNSUPPORTED' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('keeps packages at the typed boundary even when source components are discoverable', async () => {
    const object = transportObject({
      name: 'ZPACKAGE_SOURCE',
      type: 'DEVC',
      objectUri: '/sap/bc/adt/packages/zpackage_source',
      metadata: rootSourceMetadata('ZROOT'),
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: {
        pgmid: 'R3TR',
        type: 'DEVC',
        name: 'ZPACKAGE_SOURCE',
        packageName: 'ZROOT',
      },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'PACKAGE_BOUNDARY_UNSUPPORTED' },
    });
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('reports R3TR CINS correction instructions with a dedicated diagnostic without discovery', async () => {
    const object = transportObject({
      name: '0001089198',
      type: 'CINS',
    });
    mockResolution([object], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn());

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.inventory).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'CINS', name: '0001089198' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'SNOTE_CORRECTION_INSTRUCTION' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain('R3TR NOTE');
    expect(factoryGet).not.toHaveBeenCalled();
  });

  it('reports R3TR NOTE SAP Notes with a dedicated diagnostic without discovery', async () => {
    const object = transportObject({
      name: '0001234567',
      type: 'NOTE',
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.inventory).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: 'R3TR', type: 'NOTE', name: '0001234567' },
      component: { id: 'object' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'SNOTE_SAP_NOTE' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain(
      'SNOTE tracking metadata',
    );
    expect(manifest.inventoryResolutions).toEqual([
      expect.objectContaining({
        outcome: 'resolved',
        object: { pgmid: 'R3TR', type: 'NOTE', name: '0001234567' },
      }),
    ]);
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('classifies lowercase and padded R3TR NOTE rows without discovery', async () => {
    const object = transportObject({
      name: '0001234567',
      pgmid: ' r3tr ',
      type: ' note ',
    });
    mockResolution([object], ['DEVK900002']);
    const listVersions = vi.fn();
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0]).toMatchObject({
      object: { pgmid: ' r3tr ', type: ' note ', name: '0001234567' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'SNOTE_SAP_NOTE' },
    });
    // The dedicated diagnostic must short-circuit before any discovery:
    // no ADK factory load and no versions feed call.
    expect(factoryGet).not.toHaveBeenCalled();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it('classifies R3TR NOTE alongside CINS and PROG entries in one transport', async () => {
    const note = transportObject({
      name: '0001234567',
      type: 'NOTE',
    });
    const cins = transportObject({
      name: '0001089198',
      type: 'CINS',
    });
    const prog = transportObject({
      name: 'ZSNOTE_REPORT',
      metadata: rootSourceMetadata(),
    });
    mockResolution(
      [note, cins, prog],
      ['DEVK900002', 'DEVK900002', 'DEVK900002'],
    );

    const head = version('00002', 0, ['DEVK900002']);
    const base = version('00001', 1, ['DEVK800001']);
    const listVersions = vi.fn().mockResolvedValue([head, base]);
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(3);
    const noteEntry = manifest.entries.find(
      (entry) => entry.object.type === 'NOTE',
    );
    const cinsEntry = manifest.entries.find(
      (entry) => entry.object.type === 'CINS',
    );
    const progEntry = manifest.entries.find(
      (entry) => entry.object.type === 'PROG',
    );
    expect(noteEntry).toMatchObject({
      object: { pgmid: 'R3TR', type: 'NOTE', name: '0001234567' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'SNOTE_SAP_NOTE' },
    });
    expect(cinsEntry).toMatchObject({
      object: { pgmid: 'R3TR', type: 'CINS', name: '0001089198' },
      changeKind: 'unsupported',
      exact: false,
      diagnostic: { code: 'SNOTE_CORRECTION_INSTRUCTION' },
    });
    expect(progEntry).toMatchObject({
      object: { pgmid: 'R3TR', type: 'PROG', name: 'ZSNOTE_REPORT' },
      changeKind: 'modified',
      exact: true,
    });
  });

  const classWithDefinitionsMetadata = () => ({
    ...rootSourceMetadata(),
    include: [
      {
        includeType: 'definitions',
        sourceUri: 'includes/definitions',
        link: {
          rel: VERSIONS_RELATION,
          href: 'includes/definitions/versions',
        },
      },
    ],
  });

  it('derives boundaries for scope-unchanged class components from sibling provenance', async () => {
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [version('00040', 0, ['DEVK800001'])]
        : [
            version('00050', 0, ['DEVK900002']),
            version('00048', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({
      changeKind: 'modified',
      exact: true,
      base: { id: '00048' },
      head: { id: '00050' },
    });
    expect(
      manifest.entries.find(({ component }) => component.id === 'definitions'),
    ).toMatchObject({
      object: { type: 'CLAS', name: 'ZCL_DERIVED' },
      changeKind: 'modified',
      exact: false,
      base: { id: '00040' },
      head: { id: '00040' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('excludes derived versions newer than the sibling in-scope head bound', async () => {
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [
            // Newest-first feed order: ordinal 0 is the newest version, so
            // the newer 00060 sits at ordinal 0 and the older 00040 at 1.
            version('00060', 0, ['DEVK800002']),
            version('00040', 1, ['DEVK800001']),
          ]
        : [
            version('00050', 0, ['DEVK900002']),
            version('00048', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'definitions'),
    ).toMatchObject({
      exact: false,
      base: { id: '00040' },
      head: { id: '00040' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('derives the newest version at or below the sibling head bound, not the oldest', async () => {
    // The feed is newest-first (ordinal 0 is the newest version). The
    // derivation must pick the NEWEST version <= headBound (00040), never
    // the oldest version ever created (00010).
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [
            version('00060', 0, ['DEVK800002']),
            version('00040', 1, ['DEVK800001']),
            version('00010', 2, ['DEVK800001']),
          ]
        : [
            version('00050', 0, ['DEVK900002']),
            version('00048', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    const definitions = manifest.entries.find(
      ({ component }) => component.id === 'definitions',
    );
    expect(definitions).toMatchObject({
      exact: false,
      base: { id: '00040' },
      head: { id: '00040' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
    expect(definitions?.head?.id).not.toBe('00010');
    expect(definitions?.base?.id).not.toBe('00010');
  });

  it('derives unchanged sibling bounds from updatedAt timestamps when every feed version carries one', async () => {
    // SAP keys VERSNO per include, so numeric ids are not comparable across
    // component feeds; the <atom:updated> timestamps are the primary
    // cross-component bound. The numeric fallback would wrongly pick 00030
    // (numericId <= 50); the timestamp window must pick 00055 instead.
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [
            version('00070', 0, ['DEVK800002'], '2026-04-01T10:00:00Z'),
            version('00055', 1, ['DEVK800002'], '2026-02-01T10:00:00Z'),
            version('00030', 2, ['DEVK800001'], '2025-12-01T10:00:00Z'),
          ]
        : [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK800001'], '2026-01-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'definitions'),
    ).toMatchObject({
      exact: false,
      base: { id: '00055' },
      head: { id: '00055' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('keeps the scope-missing omission when no feed version existed at or before the sibling timestamp bound', async () => {
    const classObject = transportObject({
      name: 'ZCL_LATE_MAIN',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_late_main',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK800001'], '2026-01-01T10:00:00Z'),
          ]
        : [
            // The whole main feed postdates the in-scope definitions
            // window: no version existed at/before oldestInScopeMs.
            version('00060', 0, ['DEVK800003'], '2026-04-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it('reports proven absence for a class companion include whose every version postdates the scope', async () => {
    const classObject = transportObject({
      name: 'ZCL_LATE_COMPANION',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_late_companion',
      metadata: {
        ...rootSourceMetadata(),
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
        ],
      },
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('implementations')
        ? [
            // The implementations include was first created in a later
            // transport: it did not exist during the requested scope.
            version('00060', 0, ['DEVK800003'], '2026-04-01T10:00:00Z'),
          ]
        : [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK800001'], '2026-01-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({ changeKind: 'modified', exact: true });
    // The companion is not silently dropped: proven absence is reported as
    // evidence so historical checkouts can drop its stale file and saved
    // selection instead of preserving it as an unselected companion.
    expect(
      manifest.entries.find(
        ({ component }) => component.id === 'implementations',
      ),
    ).toBeUndefined();
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.absentComponents).toEqual([
      {
        object: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_LATE_COMPANION',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'implementations',
          sourceUri:
            '/sap/bc/adt/oo/classes/zcl_late_companion/includes/implementations',
          versionsUri:
            '/sap/bc/adt/oo/classes/zcl_late_companion/includes/implementations/versions',
        },
        sourceTransport: 'DEVK900002',
        reason: 'created-after-scope',
      },
    ]);
  });

  it('carries proven absence for a class arriving through a method-level LIMU row', async () => {
    const methodRow = transportObject({
      name: `${'ZCL_LATE_METHOD'.padEnd(30)}APPLY_CHANGE`,
      type: 'METH',
      pgmid: 'LIMU',
      wbtype: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_late_method',
      factoryName: 'ZCL_LATE_METHOD',
      metadata: {
        ...rootSourceMetadata(),
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
        ],
      },
    });
    mockResolution([methodRow], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('implementations')
        ? [
            // The implementations include was first created in a later
            // transport: it did not exist during the requested scope.
            version('00060', 0, ['DEVK800003'], '2026-04-01T10:00:00Z'),
          ]
        : [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK800001'], '2026-01-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({
      object: {
        pgmid: 'LIMU',
        type: 'METH',
        name: `${'ZCL_LATE_METHOD'.padEnd(30)}APPLY_CHANGE`,
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_LATE_METHOD',
      },
      changeKind: 'modified',
      exact: true,
    });
    // The absence evidence names the raw method-level row and carries the
    // R3TR CLAS owner, mirroring the entry shape, so flow can attach it to
    // the owner group.
    expect(manifest.absentComponents).toEqual([
      {
        object: {
          pgmid: 'LIMU',
          type: 'METH',
          name: `${'ZCL_LATE_METHOD'.padEnd(30)}APPLY_CHANGE`,
          packageName: 'ZPACKAGE',
        },
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_LATE_METHOD',
          packageName: 'ZPACKAGE',
        },
        component: {
          id: 'implementations',
          sourceUri:
            '/sap/bc/adt/oo/classes/zcl_late_method/includes/implementations',
          versionsUri:
            '/sap/bc/adt/oo/classes/zcl_late_method/includes/implementations/versions',
        },
        sourceTransport: 'DEVK900002',
        reason: 'created-after-scope',
      },
    ]);
  });

  it('keeps an untouched empty companion include unselected without absence evidence', async () => {
    const classObject = transportObject({
      name: 'ZCL_NEVER_EDITED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_never_edited',
      metadata: {
        ...rootSourceMetadata(),
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
        ],
      },
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      // An empty feed proves the include was never edited — it cannot prove
      // the include did not exist at the scope boundary, so it stays a
      // plain "not selected" omission without absence evidence.
      uri.includes('implementations')
        ? []
        : [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK800001'], '2026-01-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({ changeKind: 'modified', exact: true });
    expect(
      manifest.entries.find(
        ({ component }) => component.id === 'implementations',
      ),
    ).toBeUndefined();
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.absentComponents).toBeUndefined();
  });

  it('derives a companion include created at version 00001 inside the scope onto the pre-scope sibling head', async () => {
    // The in-scope companion include was created at version 00001, which
    // pins the numeric base bound to 1; the unchanged testclasses include
    // pre-exists at 00001, so `numericId < 1` is unsatisfiable and the
    // pre-scope head doubles as the base instead of falsely failing.
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: {
        ...rootSourceMetadata(),
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
          {
            includeType: 'testclasses',
            sourceUri: 'includes/testclasses',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/testclasses/versions',
            },
          },
        ],
      },
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) => {
      if (uri.includes('implementations')) {
        return [version('00001', 0, ['DEVK900002'])];
      }
      if (uri.includes('testclasses')) {
        return [version('00001', 0, ['DEVK800001'])];
      }
      return [
        version('00015', 0, ['DEVK900002']),
        version('00010', 1, ['DEVK800001']),
      ];
    });
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'testclasses'),
    ).toMatchObject({
      exact: false,
      base: { id: '00001' },
      head: { id: '00001' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('derives the function-group main feed from co-imported FUGR/FF sibling bounds', async () => {
    // CTS edits function modules, never the group main program: the R3TR
    // FUGR main feed has no in-scope version of its own. The co-imported
    // LIMU FUNC sibling proves the in-scope bounds, so the group main is
    // derived instead of failing with SOURCE_HISTORY_SCOPE_VERSION_MISSING.
    const funcRow = transportObject({
      name: 'ZFM_DEMO_CALC',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/fmodules/zfm_demo_calc',
      factoryName: 'ZFG_DEMO',
      metadata: rootSourceMetadata(),
    });
    const fugrRow = transportObject({
      name: 'ZFG_DEMO',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    functionModuleObject('ZFG_DEMO', 'ZFM_DEMO_CALC');
    mockResolution([funcRow, fugrRow], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [version('00003', 0, ['DEVK900002'])],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUNC')
        ?.repositoryObject,
    ).toEqual({
      pgmid: 'R3TR',
      type: 'FUGR',
      name: 'ZFG_DEMO',
      packageName: 'ZPACKAGE',
    });
    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUGR'),
    ).toMatchObject({
      object: { pgmid: 'R3TR', type: 'FUGR', name: 'ZFG_DEMO' },
      component: { id: 'main' },
      exact: false,
      base: { id: '00001' },
      head: { id: '00001' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('derives the function-group main feed from a co-imported FUGR/I sibling bounds', async () => {
    // CTS edits embedded includes, never the group main program: the
    // co-imported LIMU REPS (FUGR/I) sibling proves the in-scope bounds
    // exactly like a co-imported FUGR/FF sibling.
    const includeRow = transportObject({
      name: 'LZFG_DEMOF01',
      pgmid: 'LIMU',
      type: 'REPS',
      wbtype: 'FUGR/I',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01',
      factoryName: 'ZFG_DEMO',
      metadata: rootSourceMetadata(),
    });
    const fugrRow = transportObject({
      name: 'ZFG_DEMO',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    functionIncludeObject('ZFG_DEMO', 'LZFG_DEMOF01');
    mockResolution([includeRow, fugrRow], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [version('00003', 0, ['DEVK900002'])],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find((entry) => entry.object.type === 'REPS')
        ?.repositoryObject,
    ).toEqual({
      pgmid: 'R3TR',
      type: 'FUGR',
      name: 'ZFG_DEMO',
      packageName: 'ZPACKAGE',
    });
    expect(
      manifest.entries.find(
        (entry) => entry.component.id === 'include:lzfg_demof01',
      ),
    ).toMatchObject({
      object: { pgmid: 'LIMU', type: 'REPS', name: 'LZFG_DEMOF01' },
      exact: true,
    });
    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUGR'),
    ).toMatchObject({
      object: { pgmid: 'R3TR', type: 'FUGR', name: 'ZFG_DEMO' },
      component: { id: 'main' },
      exact: false,
      base: { id: '00001' },
      head: { id: '00001' },
      diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
    });
  });

  it('keeps a function group without co-imported FUGR/FF siblings failing closed', async () => {
    const fugrRow = transportObject({
      name: 'ZFG_LONELY',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_lonely',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    mockResolution([fugrRow], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [version('00003', 0, ['DEVK900002'])],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUGR'),
    ).toMatchObject({
      component: { id: 'main' },
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it('fetches the co-imported FUGR/FF version feed only once per build', async () => {
    // The sibling collector and the per-object manifest builder share one
    // memoized version-feed cache per build: the FUGR/FF feed must be
    // fetched exactly once over HTTP, not once per consumer.
    const funcRow = transportObject({
      name: 'ZFM_DEMO_CALC',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/fmodules/zfm_demo_calc',
      factoryName: 'ZFG_DEMO',
      metadata: rootSourceMetadata(),
    });
    const fugrRow = transportObject({
      name: 'ZFG_DEMO',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    functionModuleObject('ZFG_DEMO', 'ZFM_DEMO_CALC');
    mockResolution([funcRow, fugrRow], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [version('00003', 0, ['DEVK900002'])],
    );
    const { ctx } = contextWithVersions(listVersions);

    await buildTransportSourceManifest(['DEVK900001'], {}, ctx);

    const functionModuleFeedCalls = listVersions.mock.calls.filter(
      ([uri]) => !String(uri).includes('group-main'),
    );
    expect(functionModuleFeedCalls).toHaveLength(1);
  });

  it('does not take bounds from an inexact FUGR/FF sibling with an intervening foreign version', async () => {
    // The function-module feed carries an out-of-scope version BETWEEN its
    // in-scope versions: its own selection is inexact, so it may not supply
    // provenance and the R3TR FUGR owner keeps failing closed.
    const funcRow = transportObject({
      name: 'ZFM_DEMO_CALC',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/fmodules/zfm_demo_calc',
      factoryName: 'ZFG_DEMO',
      metadata: rootSourceMetadata(),
    });
    const fugrRow = transportObject({
      name: 'ZFG_DEMO',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    functionModuleObject('ZFG_DEMO', 'ZFM_DEMO_CALC');
    mockResolution([funcRow, fugrRow], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [
            version('00005', 0, ['DEVK900002']),
            version('00004', 1, ['DEVK800009']),
            version('00003', 2, ['DEVK900002']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUGR'),
    ).toMatchObject({
      component: { id: 'main' },
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it('does not take bounds from a deleted FUGR/FF sibling', async () => {
    const funcRow = transportObject({
      name: 'ZFM_DEMO_CALC',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      deleted: true,
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo/fmodules/zfm_demo_calc',
      factoryName: 'ZFG_DEMO',
      metadata: rootSourceMetadata(),
    });
    const fugrRow = transportObject({
      name: 'ZFG_DEMO',
      type: 'FUGR',
      pgmid: 'R3TR',
      wbtype: 'FUGR',
      objectUri: '/sap/bc/adt/functions/groups/zfg_demo',
      metadata: {
        packageRef: { name: 'ZPACKAGE' },
        sourceUri: 'source/main',
        link: { rel: VERSIONS_RELATION, href: 'source/group-main/versions' },
      },
    });
    functionModuleObject('ZFG_DEMO', 'ZFM_DEMO_CALC');
    mockResolution([funcRow, fugrRow], ['DEVK900002', 'DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('group-main')
        ? [version('00001', 0, ['DEVK800001'])]
        : [version('00003', 0, ['DEVK900002'])],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find((entry) => entry.object.type === 'FUGR'),
    ).toMatchObject({
      component: { id: 'main' },
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it('fails closed when a foreign version sits inside the sibling timestamp window', async () => {
    // An untouched sibling (no in-scope version of its own) must resolve to
    // ONE pre-scope version on both boundaries. A foreign transport that
    // edited the component inside the sibling window makes head and base
    // differ — the derivation must fail closed instead of fabricating a
    // foreign diff.
    const classObject = transportObject({
      name: 'ZCL_FOREIGN_GAP',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_foreign_gap',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? [
            version('00070', 0, ['DEVK800003'], '2026-04-01T10:00:00Z'),
            // Foreign edit inside [Jan1 .. Mar1]: head !== base.
            version('00055', 1, ['DEVK800002'], '2026-02-01T10:00:00Z'),
            version('00030', 2, ['DEVK800001'], '2025-12-01T10:00:00Z'),
          ]
        : [
            version('00050', 0, ['DEVK900002'], '2026-03-01T10:00:00Z'),
            version('00048', 1, ['DEVK900002'], '2026-01-01T10:00:00Z'),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({ changeKind: 'added', exact: true });
    expect(
      manifest.entries.find(({ component }) => component.id === 'definitions'),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it.each([
    {
      name: 'keeps the explicit omission when no version satisfies the derived bounds',
      definitionsVersions: [version('00060', 0, ['DEVK800002'])],
    },
    {
      name: 'keeps the explicit omission when feed version ids are not comparable',
      definitionsVersions: [version('X1', 0, ['DEVK800001'])],
    },
  ])('$name', async ({ definitionsVersions }) => {
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithDefinitionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('definitions')
        ? definitionsVersions
        : [
            version('00050', 0, ['DEVK900002']),
            version('00048', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'definitions'),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
  });

  it.each([
    ['CINC', 'CLAS/OCN', 'ZCL_LEAVES=============CCIMP'],
    ['CLSD', 'CLAS/OC', 'ZCL_LEAVES'],
    ['CPRI', 'CLAS/OSI', 'ZCL_LEAVES'],
    ['METH', 'CLAS/OM', `${'ZCL_LEAVES'.padEnd(30)}DO_RUN`],
  ])(
    'derives scope-unchanged components for a %s leaf through its CLAS owner',
    async (type, wbtype, leafName) => {
      const leaf = transportObject({
        name: leafName,
        type,
        pgmid: 'LIMU',
        wbtype,
        objectUri: '/sap/bc/adt/oo/classes/zcl_leaves/source/main',
        factoryName: 'ZCL_LEAVES',
        metadata: classWithDefinitionsMetadata(),
      });
      mockResolution([leaf], ['DEVK900002']);
      const listVersions = vi.fn(async (uri: string) =>
        uri.includes('definitions')
          ? [version('00040', 0, ['DEVK800001'])]
          : [
              version('00050', 0, ['DEVK900002']),
              version('00048', 1, ['DEVK800001']),
            ],
      );
      const { ctx } = contextWithVersions(listVersions);

      const manifest = await buildTransportSourceManifest(
        ['DEVK900001'],
        {},
        ctx,
      );

      expect(manifest.entries).toHaveLength(2);
      expect(manifest.entries[0]).toMatchObject({
        object: { type, name: leafName },
        repositoryObject: { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_LEAVES' },
      });
      expect(
        manifest.entries.find(({ component }) => component.id === 'main'),
      ).toMatchObject({ changeKind: 'modified', exact: true });
      expect(
        manifest.entries.find(
          ({ component }) => component.id === 'definitions',
        ),
      ).toMatchObject({
        exact: false,
        diagnostic: { code: 'SOURCE_COMPONENT_SCOPE_DERIVED' },
      });
    },
  );

  const classWithEmptyCompanionsMetadata = () => ({
    ...rootSourceMetadata(),
    include: [
      {
        includeType: 'macros',
        sourceUri: 'includes/macros',
        link: {
          rel: VERSIONS_RELATION,
          href: 'includes/macros/versions',
        },
      },
      {
        includeType: 'testclasses',
        sourceUri: 'includes/testclasses',
        link: {
          rel: VERSIONS_RELATION,
          href: 'includes/testclasses/versions',
        },
      },
    ],
  });

  it('omits an untouched empty companion include when siblings prove scope bounds', async () => {
    const classObject = transportObject({
      name: 'ZCL_DERIVED',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_derived',
      metadata: classWithEmptyCompanionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('macros') || uri.includes('testclasses')
        ? []
        : [
            version('00050', 0, ['DEVK900002']),
            version('00048', 1, ['DEVK800001']),
          ],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({ changeKind: 'modified', exact: true });
    // A never-edited companion include exposes a versions link with an empty
    // feed — it carries no source and no history, so it must not surface as
    // a scope-missing omission.
    expect(
      manifest.entries.find(({ component }) => component.id === 'macros'),
    ).toBeUndefined();
    expect(
      manifest.entries.find(({ component }) => component.id === 'testclasses'),
    ).toBeUndefined();
    expect(manifest.entries).toHaveLength(1);
  });

  it('keeps the scope-missing omission for an empty feed without sibling in-scope provenance', async () => {
    const classObject = transportObject({
      name: 'ZCL_NO_SCOPE',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_no_scope',
      metadata: classWithEmptyCompanionsMetadata(),
    });
    mockResolution([classObject], ['DEVK900002']);
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([]));

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    expect(manifest.entries).toHaveLength(3);
    for (const entry of manifest.entries) {
      expect(entry).toMatchObject({
        changeKind: 'ambiguous',
        exact: false,
        diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
      });
    }
  });

  it('keeps the scope-missing omission for an empty main feed so the companion guard holds', async () => {
    const classObject = transportObject({
      name: 'ZCL_HEADLESS',
      type: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_headless',
      metadata: {
        ...rootSourceMetadata(),
        include: [
          {
            includeType: 'implementations',
            sourceUri: 'includes/implementations',
            link: {
              rel: VERSIONS_RELATION,
              href: 'includes/implementations/versions',
            },
          },
        ],
      },
    });
    mockResolution([classObject], ['DEVK900002']);
    const listVersions = vi.fn(async (uri: string) =>
      uri.includes('implementations')
        ? [version('00050', 0, ['DEVK900002'])]
        : [],
    );
    const { ctx } = contextWithVersions(listVersions);

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      {},
      ctx,
    );

    // `main` is never omitted on an empty feed: an unavailable main must stay
    // an explicit omission so the flow companion guard skips the whole class
    // instead of materializing a headless class without `.clas.abap`.
    expect(
      manifest.entries.find(({ component }) => component.id === 'main'),
    ).toMatchObject({
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: { code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING' },
    });
    expect(
      manifest.entries.find(
        ({ component }) => component.id === 'implementations',
      ),
    ).toMatchObject({ changeKind: 'added', exact: true });
  });

  it('returns deterministic ordering and bounds metadata/feed concurrency', async () => {
    let active = 0;
    let maximumActive = 0;
    const withActivity = async <T>(value: T): Promise<T> => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 3));
      active -= 1;
      return value;
    };

    const objects = ['ZREPORT_C', 'ZREPORT_A', 'ZREPORT_B'].map((name) =>
      transportObject({
        name,
        load: () => withActivity(undefined),
        objectUri: `/sap/bc/adt/programs/programs/${name.toLowerCase()}`,
        metadata: rootSourceMetadata(),
      }),
    );
    mockResolution(objects, ['DEVK900002', 'DEVK900002', 'DEVK900002']);
    const { ctx } = contextWithVersions(() =>
      withActivity([version('00001', 0, ['DEVK900002'])]),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK900001'],
      { concurrency: 2 },
      ctx,
    );

    expect(manifest.entries.map((entry) => entry.object.name)).toEqual([
      'ZREPORT_A',
      'ZREPORT_B',
      'ZREPORT_C',
    ]);
    expect(maximumActive).toBe(2);
  });
});

describe('metadata load failure classification', () => {
  beforeEach(() => {
    createAdkFactoryMock.mockReset();
    factoryGet.mockReset();
    factoryObjects.clear();
    // Factory resolution is type-aware with a bare-name fallback: models
    // registered under `${type}/${name}` win for that exact type (letting a
    // test provide distinct PROG and PROG/I models for one name), and the
    // bare-name registration models the registry's main-type fallback.
    factoryGet.mockImplementation((name: string, type?: string) => {
      if (type !== undefined) {
        const typed = factoryObjects.get(`${type}/${name}`);
        if (typed !== undefined) return typed;
      }
      return factoryObjects.get(name);
    });
    createAdkFactoryMock.mockReturnValue({
      get: factoryGet,
    });
  });

  type LoadErrorCase = [
    label: string,
    thrown: unknown,
    expectedCode: string,
    expectedDetail: string,
  ];

  it.each<LoadErrorCase>([
    [
      'a 404 becomes OBJECT_METADATA_NOT_FOUND',
      Object.assign(new Error('not found'), { status: 404 }),
      'OBJECT_METADATA_NOT_FOUND',
      'HTTP 404',
    ],
    [
      'another HTTP status becomes OBJECT_METADATA_HTTP_ERROR',
      Object.assign(new Error('server error'), { status: 503 }),
      'OBJECT_METADATA_HTTP_ERROR',
      'HTTP 503',
    ],
    [
      'a transport system code becomes OBJECT_METADATA_TRANSPORT_ERROR',
      Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' }),
      'OBJECT_METADATA_TRANSPORT_ERROR',
      'ECONNREFUSED',
    ],
    [
      'transaction AFF validation becomes OBJECT_METADATA_INVALID',
      Object.assign(new Error('invalid AFF'), { code: 'TRAN_AFF_INVALID' }),
      'OBJECT_METADATA_INVALID',
      'TRAN_AFF_INVALID',
    ],
    [
      'an untyped error stays OBJECT_METADATA_LOAD_FAILED',
      new Error('parser exploded'),
      'OBJECT_METADATA_LOAD_FAILED',
      'untyped failure',
    ],
    [
      'a fetch-wrapped transport code is found through the cause chain',
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect refused'), {
          code: 'ECONNREFUSED',
        }),
      }),
      'OBJECT_METADATA_TRANSPORT_ERROR',
      'ECONNREFUSED',
    ],
    [
      'an unknown uppercase code is not misread as a transport failure',
      Object.assign(new Error('custom gate'), { code: 'CUSTOM_GATE_CLOSED' }),
      'OBJECT_METADATA_LOAD_FAILED',
      'untyped failure',
    ],
  ])('%s', async (_label, thrown, expectedCode, expectedDetail) => {
    transportObject({
      name: 'ZREPORT',
      metadata: rootSourceMetadata(),
      load: vi.fn().mockRejectedValue(thrown),
    });
    const { ctx } = contextWithVersions(vi.fn().mockResolvedValue([]));

    await expect(
      listObjectSourceVersions('zreport', 'prog', {}, ctx),
    ).rejects.toMatchObject({
      name: 'ObjectSourceHistoryError',
      code: expectedCode,
      message: `SAP ADT rejected repository object metadata retrieval (${expectedDetail}).`,
    });

    await expect(
      listObjectSourceVersions('zreport', 'prog', {}, ctx),
    ).rejects.toSatisfy((error: Error) => {
      // The cause is preserved for programmatic consumers, but its text is
      // never rendered into the message.
      expect(error.cause).toBe(thrown);
      expect(error.message).not.toContain(String(thrown));
      return true;
    });
  });
});

describe('function group metadata failure attribution', () => {
  beforeEach(() => {
    resolveTransportObjectsMock.mockReset();
    createAdkFactoryMock.mockReset();
    factoryGet.mockReset();
    factoryObjects.clear();
    // Factory resolution is type-aware with a bare-name fallback: models
    // registered under `${type}/${name}` win for that exact type (letting a
    // test provide distinct PROG and PROG/I models for one name), and the
    // bare-name registration models the registry's main-type fallback.
    factoryGet.mockImplementation((name: string, type?: string) => {
      if (type !== undefined) {
        const typed = factoryObjects.get(`${type}/${name}`);
        if (typed !== undefined) return typed;
      }
      return factoryObjects.get(name);
    });
    createAdkFactoryMock.mockReturnValue({
      get: factoryGet,
    });
    functionModuleObjects.clear();
    functionModuleGetMock.mockReset();
    functionIncludeObjects.clear();
    functionIncludeGetMock.mockReset();
    functionIncludeGetMock.mockImplementation(
      async (ref: { groupName: string; name: string }) =>
        functionIncludeObjects.get(`${ref.groupName}/${ref.name}`),
    );
  });

  it('classifies a 404 from the function-module endpoint as OBJECT_METADATA_NOT_FOUND', async () => {
    const functionModule = transportObject({
      name: 'ZFM_MISSING_GROUP',
      pgmid: 'LIMU',
      type: 'FUNC',
      wbtype: 'FUGR/FF',
      objectUri: '',
      factoryName: 'ZFG_MISSING',
      metadata: rootSourceMetadata(),
    });
    mockResolution([functionModule], ['DEVK955760'], ['DEVK955760']);
    const { ctx, quickSearch } = contextWithVersions(vi.fn());
    quickSearch.mockResolvedValue({
      objectReferences: {
        objectReference: [
          {
            name: 'ZFM_MISSING_GROUP',
            uri: '/sap/bc/adt/functions/groups/zfg_missing/fmodules/zfm_missing_group',
          },
        ],
      },
    });
    functionModuleGetMock.mockRejectedValue(
      Object.assign(new Error('secret group payload'), { status: 404 }),
    );

    const manifest = await buildTransportSourceManifest(
      ['DEVK955760'],
      {},
      ctx,
    );

    // The GET targets the function module under its group, so the module's
    // own metadata status is what the diagnostic reports.
    expect(manifest.entries[0]).toMatchObject({
      diagnostic: { code: 'OBJECT_METADATA_NOT_FOUND' },
    });
    expect(manifest.entries[0]?.diagnostic?.message).toContain('(HTTP 404)');
    expect(manifest.entries[0]?.diagnostic?.message).not.toContain('secret');
  });
});
