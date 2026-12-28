import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { AdkFactory, TransportSourceManifest } from '@abapify/adk';
import { SourceHistoryProtocolError } from '@abapify/adt-client';
import type { AdtClient, SourceVersionRef } from '@abapify/adt-client';
import type { FormatPlugin } from '@abapify/adt-plugin';
import {
  createAdtFlowDependencies,
  extractOwningClassName,
  normalizeAdtUriEncoding,
  summarizeSafeSapError,
  type AdtFlowAdapterOperations,
} from '../src/adt-client-adapter';
import { AdtFlowError, type FlowCheckoutDependencies } from '../src/types';

const format = {
  id: 'abapgit',
  description: 'test',
  supportedTypes: ['CLAS'],
  getHandler: vi.fn(),
} satisfies FormatPlugin;

const manifest: TransportSourceManifest = {
  requestedTransports: ['DEVK900001'],
  scopeTransports: ['DEVK900001'],
  inventory: [],
  entries: [],
};

function client(read = vi.fn(async () => 'source')): AdtClient {
  return {
    services: {
      sourceHistory: { readVersionSourceBounded: read },
    },
  } as unknown as AdtClient;
}

describe('ADT client adapter', () => {
  it('delegates the selector and performs bounded immutable source reads', async () => {
    const read = vi.fn(async () => 'source');
    const buildManifest = vi.fn(async () => manifest);
    const operations: AdtFlowAdapterOperations = {
      buildManifest,
      createFactory: vi.fn(() => ({ get: vi.fn() }) as unknown as AdkFactory),
    };
    const adtClient = client(read);
    const dependencies = createAdtFlowDependencies(
      adtClient,
      format,
      operations,
    );

    await expect(
      dependencies.buildManifest(['DEVK900001'], {
        objectTypes: ['CLAS'],
        concurrency: 3,
      }),
    ).resolves.toBe(manifest);
    const selected = {
      id: 'v1',
      sourceUri: '/sap/bc/adt/source/v1',
      transports: ['DEVK900001'],
      contentType: 'application/vnd.sap.adt.textelements.symbols.v1',
    } as SourceVersionRef;
    await expect(dependencies.readSource(selected, 1024)).resolves.toBe(
      'source',
    );

    expect(buildManifest).toHaveBeenCalledWith(
      ['DEVK900001'],
      {
        selector: { pgmid: ['R3TR', 'LIMU'], type: ['CLAS'] },
        concurrency: 3,
      },
      { client: adtClient },
    );
    expect(read).toHaveBeenCalledWith(
      '/sap/bc/adt/source/v1',
      1024,
      'application/vnd.sap.adt.textelements.symbols.v1',
    );
  });

  it('defaults the manifest selector to repository pgmids R3TR and LIMU', async () => {
    const buildManifest = vi.fn(async () => manifest);
    const adtClient = client();
    const dependencies = createAdtFlowDependencies(adtClient, format, {
      buildManifest,
      createFactory: vi.fn(() => ({ get: vi.fn() }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.buildManifest(['DEVK900001'], { concurrency: 3 }),
    ).resolves.toBe(manifest);

    expect(buildManifest).toHaveBeenCalledWith(
      ['DEVK900001'],
      {
        selector: { pgmid: ['R3TR', 'LIMU'] },
        concurrency: 3,
      },
      { client: adtClient },
    );
  });

  it('loads the object and resolves its package path and application component', async () => {
    const object = { load: vi.fn(), package: 'ZFEATURE' };
    const feature = {
      load: vi.fn(),
      superPackage: { name: 'ZROOT' },
      applicationComponent: { name: 'BC-TEST' },
    };
    const root = { load: vi.fn() };
    const get = vi.fn((name: string, type: string) => {
      if (type === 'CLAS') return object;
      return name === 'ZFEATURE' ? feature : root;
    });
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.loadObject({
        canonical: 'R3TR/CLAS/ZCL_SAMPLE',
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
      }),
    ).resolves.toEqual({
      object,
      packagePath: ['ZROOT', 'ZFEATURE'],
      applicationComponent: 'BC-TEST',
      metadataCalls: 3,
    });
    expect(get.mock.calls).toEqual([
      ['ZCL_SAMPLE', 'CLAS'],
      ['ZFEATURE', 'DEVC/K'],
      ['ZROOT', 'DEVC/K'],
    ]);
  });

  it('loads a packageless DMEE tree without inventing a package', async () => {
    const model = { load: vi.fn() };
    const get = vi.fn(() => model);
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.loadObject({
        canonical: 'R3TR/DMEE/PAYMZ_DEMO_XML_CT',
        pgmid: 'R3TR',
        type: 'DMEE',
        name: 'PAYMZ_DEMO_XML_CT',
      }),
    ).resolves.toEqual({ object: model, packagePath: [], metadataCalls: 1 });
    expect(get).toHaveBeenCalledWith('PAYMZ_DEMO_XML_CT', 'DMEE');
  });

  it('still rejects a packageless non-DMEE object as metadata-unavailable', async () => {
    const model = { load: vi.fn() };
    const get = vi.fn(() => model);
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.loadObject({
        canonical: 'R3TR/CLAS/ZCL_PACKLESS',
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_PACKLESS',
      }),
    ).rejects.toMatchObject({ code: 'object_metadata_unavailable' });
  });

  it('routes an ADT subtype to the factory so includes load as AdkInclude', async () => {
    const include = { load: vi.fn(), package: 'ZFEATURE' };
    const feature = { load: vi.fn(), superPackage: { name: 'ZROOT' } };
    const get = vi.fn((name: string, type: string) => {
      if (type === 'PROG/I') return include;
      return name === 'ZFEATURE' ? feature : { load: vi.fn() };
    });
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.loadObject({
        canonical: 'R3TR/PROG/ZDEMO_INCL_01',
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZDEMO_INCL_01',
        adtType: 'PROG/I',
      }),
    ).resolves.toMatchObject({
      object: include,
      packagePath: ['ZROOT', 'ZFEATURE'],
    });
    expect(get).toHaveBeenCalledWith('ZDEMO_INCL_01', 'PROG/I');
  });

  it('routes a TABL/DS structure subtype to the factory so structures load as AdkStructure', async () => {
    const structure = { load: vi.fn(), package: 'ZFEATURE' };
    const feature = { load: vi.fn(), superPackage: { name: 'ZROOT' } };
    const get = vi.fn((name: string, type: string) => {
      if (type === 'TABL/DS') return structure;
      return name === 'ZFEATURE' ? feature : { load: vi.fn() };
    });
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.loadObject({
        canonical: 'R3TR/TABL/Z_DEMO_STRUCT',
        pgmid: 'R3TR',
        type: 'TABL',
        name: 'Z_DEMO_STRUCT',
        adtType: 'TABL/DS',
      }),
    ).resolves.toMatchObject({
      object: structure,
      packagePath: ['ZROOT', 'ZFEATURE'],
    });
    expect(get).toHaveBeenCalledWith('Z_DEMO_STRUCT', 'TABL/DS');
  });

  it('falls back to the repository type when adtType is absent', async () => {
    const program = { load: vi.fn(), package: 'ZFEATURE' };
    const feature = { load: vi.fn(), superPackage: { name: 'ZROOT' } };
    const get = vi.fn((name: string, type: string) => {
      if (type === 'PROG') return program;
      return name === 'ZFEATURE' ? feature : { load: vi.fn() };
    });
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get }) as unknown as AdkFactory),
    });

    await dependencies.loadObject({
      canonical: 'R3TR/PROG/ZDEMO_PROG_01',
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_PROG_01',
    });
    expect(get).toHaveBeenCalledWith('ZDEMO_PROG_01', 'PROG');
  });

  it('sanitizes adapter failures', async () => {
    const dependencies = createAdtFlowDependencies(client(), format, {
      buildManifest: vi.fn(async () => {
        throw new Error('secret response body');
      }),
      createFactory: vi.fn(() => ({ get: vi.fn() }) as unknown as AdkFactory),
    });

    await expect(
      dependencies.buildManifest(['DEVK900001'], { concurrency: 1 }),
    ).rejects.toMatchObject({
      code: 'sap_operation_failed',
      message: 'SAP ADT transport source-manifest construction failed.',
    });
  });
});

describe('readSource diagnostics', () => {
  const selected = {
    id: 'v42',
    sourceUri: '/sap/bc/adt/source/v42',
    transports: ['DEVK900001'],
    contentType: 'text/plain',
  } as SourceVersionRef;

  function readDependencies(
    read: Mock<() => Promise<string>>,
  ): FlowCheckoutDependencies {
    return createAdtFlowDependencies(client(read), format, {
      buildManifest: vi.fn(async () => manifest),
      createFactory: vi.fn(() => ({ get: vi.fn() }) as unknown as AdkFactory),
    });
  }

  async function caughtOf(promise: Promise<unknown>): Promise<AdtFlowError> {
    return (await promise.catch((error: unknown) => error)) as AdtFlowError;
  }

  it('keeps passing only the bounded read triple to the client service', async () => {
    const read = vi.fn(async () => 'source');
    const dependencies = readDependencies(read);

    await expect(
      dependencies.readSource(selected, 1024, {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'main',
      }),
    ).resolves.toBe('source');

    expect(read).toHaveBeenCalledWith(
      '/sap/bc/adt/source/v42',
      1024,
      'text/plain',
    );
  });

  it('classifies too-large reads with structured safe details', async () => {
    const read = vi.fn(async () => {
      throw Object.assign(new Error('Source version exceeds the limit.'), {
        code: 'SOURCE_VERSION_TOO_LARGE',
      });
    });
    const failure = await caughtOf(
      readDependencies(read).readSource(selected, 1024, {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'main',
      }),
    );

    expect(failure).toBeInstanceOf(AdtFlowError);
    expect(failure.code).toBe('sap_operation_failed');
    expect(failure.message).toBe(
      'SAP ADT immutable source retrieval failed (code=SOURCE_VERSION_TOO_LARGE).',
    );
    expect(failure.details).toEqual({
      diagnostic: 'SOURCE_VERSION_TOO_LARGE',
      versionId: 'v42',
      object: 'R3TR/CLAS/ZCL_SAMPLE',
      component: 'main',
    });
  });

  it('classifies generic read failures and stays safe without a context', async () => {
    const read = vi.fn(async () => {
      throw new Error('secret host https://secret.example.internal down');
    });
    const failure = await caughtOf(
      readDependencies(read).readSource(selected, 1024),
    );

    expect(failure.message).toBe('SAP ADT immutable source retrieval failed.');
    expect(failure.details).toEqual({
      diagnostic: 'SOURCE_VERSION_READ_FAILED',
      versionId: 'v42',
    });
  });

  it('surfaces safe transport codes from the error cause chain', async () => {
    const read = vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('connection reset'), {
          code: 'ECONNRESET',
        }),
      });
    });
    const failure = await caughtOf(
      readDependencies(read).readSource(selected, 1024, {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
      }),
    );

    expect(failure.message).toBe(
      'SAP ADT immutable source retrieval failed (code=ECONNRESET).',
    );
    expect(failure.message).not.toContain('secret');
    expect(failure.details).toEqual({
      diagnostic: 'SOURCE_VERSION_READ_FAILED',
      versionId: 'v42',
      object: 'R3TR/CLAS/ZCL_SAMPLE',
    });
  });

  it('classifies the adapter-level response-too-large twin as too-large', async () => {
    const read = vi.fn(async () => {
      throw Object.assign(new Error('response too large'), {
        code: 'ADT_RESPONSE_TOO_LARGE',
      });
    });
    const failure = await caughtOf(
      readDependencies(read).readSource(selected, 1024),
    );

    expect(failure.details).toMatchObject({
      diagnostic: 'SOURCE_VERSION_TOO_LARGE',
    });
  });

  it('rethrows execution aborts unchanged instead of wrapping them', async () => {
    const read = vi.fn(async () => {
      throw Object.assign(new Error('operation aborted'), {
        name: 'AbortError',
      });
    });
    const failure = (await readDependencies(read)
      .readSource(selected, 1024, {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'main',
      })
      .catch((error: unknown) => error)) as Error;

    expect(failure).not.toBeInstanceOf(AdtFlowError);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe('AbortError');
    expect(failure.message).toBe('operation aborted');
  });

  it('rethrows unsafe-URI protocol errors unchanged', async () => {
    const read = vi.fn(async () => {
      throw new SourceHistoryProtocolError(
        'SOURCE_HISTORY_URI_UNSAFE',
        'Source URI escaped the ADT prefix.',
      );
    });
    const failure = (await readDependencies(read)
      .readSource(selected, 1024)
      .catch((error: unknown) => error)) as SourceHistoryProtocolError;

    expect(failure).not.toBeInstanceOf(AdtFlowError);
    expect(failure).toBeInstanceOf(SourceHistoryProtocolError);
    expect(failure.code).toBe('SOURCE_HISTORY_URI_UNSAFE');
    expect(failure.message).toBe('Source URI escaped the ADT prefix.');
  });

  it('rethrows RangeError invalid-argument bugs unchanged', async () => {
    const read = vi.fn(async () => {
      throw new RangeError('maxBytes must be a non-negative safe integer.');
    });
    const failure = (await readDependencies(read)
      .readSource(selected, 1024)
      .catch((error: unknown) => error)) as RangeError;

    expect(failure).not.toBeInstanceOf(AdtFlowError);
    expect(failure).toBeInstanceOf(RangeError);
    expect(failure.message).toBe(
      'maxBytes must be a non-negative safe integer.',
    );
  });
});

function impactClient(options: {
  quickSearch?: () => Promise<unknown> | unknown;
  findReferences?: () => Promise<unknown> | unknown;
}): AdtClient {
  return {
    adt: {
      repository: {
        informationsystem: {
          search: {
            quickSearch: vi.fn(options.quickSearch ?? (async () => ({}))),
          },
        },
      },
    },
    services: {
      sourceHistory: { readVersionSourceBounded: vi.fn(async () => 'source') },
      usageReferences: {
        findReferences: vi.fn(options.findReferences ?? (async () => ({}))),
      },
    },
  } as unknown as AdtClient;
}

function impactDependencies(
  options: Parameters<typeof impactClient>[0] = {},
): FlowCheckoutDependencies {
  return createAdtFlowDependencies(impactClient(options), format);
}

describe('note impact URI resolution', () => {
  it('extracts owning class names from padded and separated member names', () => {
    expect(extractOwningClassName('CL_DEMO_STD->CHECK')).toBe('CL_DEMO_STD');
    expect(extractOwningClassName(' CL_DEMO_STD        ->CHECK ')).toBe(
      'CL_DEMO_STD',
    );
    expect(extractOwningClassName('CL_DEMO_STD =CHECK')).toBe('CL_DEMO_STD');
    expect(extractOwningClassName('   ')).toBeUndefined();
    expect(extractOwningClassName('->CHECK')).toBeUndefined();
  });

  it('resolves non-namespaced class sub-objects with zero network calls', async () => {
    const quickSearch = vi.fn();
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STD->CHECK',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/cl_demo_std');
    expect(quickSearch).not.toHaveBeenCalled();
  });

  it('prefers the quickSearch canonical uri for namespaced class sub-objects', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: '/demo/cl_standard',
            type: 'CLAS/OC',
            uri: '/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'METH',
        name: '/DEMO/CL_STANDARD     DO_WORK',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard');
    expect(quickSearch).toHaveBeenCalledWith({
      query: '/DEMO/CL_STANDARD',
      maxResults: 10,
    });
  });

  it('falls back to a lowercase %2f registry uri when quickSearch is empty or fails for namespaced classes', async () => {
    const emptySearch = impactDependencies({ quickSearch: async () => ({}) });
    await expect(
      emptySearch.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'METH',
        name: ' /DEMO/CL_STD ->CHECK',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_std');

    const throwingSearch = impactDependencies({
      quickSearch: async () => {
        throw new Error('search backend down');
      },
    });
    await expect(
      throwingSearch.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'METH',
        name: ' /DEMO/CL_STD ->CHECK',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_std');
  });

  it('resolves namespaced R3TR objects via quickSearch with a lowercase %2f fallback', async () => {
    const canonical = impactDependencies({
      quickSearch: async () => ({
        objectReferences: {
          objectReference: [
            {
              name: '/demo/cl_standard',
              type: 'CLAS/OC',
              uri: '/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard',
            },
          ],
        },
      }),
    });
    await expect(
      canonical.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'CLAS',
        name: '/DEMO/CL_STANDARD',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard');

    const fallback = impactDependencies({ quickSearch: async () => ({}) });
    await expect(
      fallback.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'CLAS',
        name: '/DEMO/CL_STANDARD',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard');
  });

  it('lowercases percent-encoded slashes in ADT uris', () => {
    expect(
      normalizeAdtUriEncoding('/sap/bc/adt/oo/classes/%2Fdemo%2Fcl_std'),
    ).toBe('/sap/bc/adt/oo/classes/%2fdemo%2fcl_std');
    expect(normalizeAdtUriEncoding('/sap/bc/adt/oo/classes/cl_std')).toBe(
      '/sap/bc/adt/oo/classes/cl_std',
    );
  });

  it('rejects same-name references of a different type and typeless references', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'z_demo_object',
            type: 'PROG/P',
            uri: '/sap/bc/adt/programs/programs/z_demo_object',
          },
          {
            name: 'Z_DEMO_OBJECT',
            uri: '/sap/bc/adt/oo/classes/z_demo_object',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    // The PROG same-name hit is skipped (type mismatch) and the typeless hit
    // cannot prove its type, so the resolution falls back to the constructed
    // registry URI instead of either search hit.
    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'CLAS',
        name: '/DEMO/Z_DEMO_OBJECT',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/%2fdemo%2fz_demo_object');
  });

  it('resolves function modules only from FUGR-family search hits', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'Z_DEMO_FUNCTION',
            type: 'PROG/P',
            uri: '/sap/bc/adt/programs/programs/z_demo_function',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).resolves.toBeUndefined();
  });

  it('prefers the type-filtered search for source leaves with non-PROG ownership hints', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'zdemo_include',
            type: 'PROG/I',
            uri: '/sap/bc/adt/programs/includes/zdemo_include',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_INCLUDE',
        wbtype: 'CLAS/OC',
      }),
    ).resolves.toBe('/sap/bc/adt/programs/includes/zdemo_include');
    // The class ownership hint must not construct a class URI for the leaf.
  });

  it('uses a safe inventory uri directly and ignores unsafe ones', async () => {
    const quickSearch = vi.fn();
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'CL_DEMO_STD',
        uri: '/sap/bc/adt/oo/classes/cl_demo_std',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/cl_demo_std');
    expect(quickSearch).not.toHaveBeenCalled();

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'CL_DEMO_STD',
        uri: 'https://evil.example/sap/bc/adt/oo/classes/cl_demo_std',
      }),
    ).resolves.toBe('/sap/bc/adt/oo/classes/cl_demo_std');
    expect(quickSearch).not.toHaveBeenCalled();
  });

  it('resolves function modules through a quickSearch exact match', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'Z_OTHER_FUNCTION',
            type: 'FUGR/FF',
            uri: '/sap/bc/adt/functions/groups/zdemo_fugr/fmodules/z_other_function',
          },
          {
            name: 'z_demo_function',
            type: 'FUGR/FF',
            uri: '/sap/bc/adt/functions/groups/zdemo_fugr/fmodules/z_demo_function',
          },
          {
            name: 'Z_DEMO_FUNCTION',
            type: 'FUGR/FF',
            uri: 'https://evil.example/nope',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).resolves.toBe(
      '/sap/bc/adt/functions/groups/zdemo_fugr/fmodules/z_demo_function',
    );
    expect(quickSearch).toHaveBeenCalledWith({
      query: 'Z_DEMO_FUNCTION',
      maxResults: 10,
    });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'FUNC',
        name: 'Z_MISSING_FUNCTION',
      }),
    ).resolves.toBeUndefined();
  });

  it('accepts only function-group-area URIs for FUNC quick-search hits', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'Z_DEMO_FUNCTION',
            type: 'FUGR/FF',
            // A same-named FUGR-typed hit from another ADT area does not own
            // the function and must be skipped for the area URI below.
            uri: '/sap/bc/adt/oo/classes/z_demo_function',
          },
          {
            name: 'Z_DEMO_FUNCTION',
            type: 'FUGR/FF',
            uri: '/sap/bc/adt/functions/groups/zdemo_fugr/fmodules/z_demo_function',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).resolves.toBe(
      '/sap/bc/adt/functions/groups/zdemo_fugr/fmodules/z_demo_function',
    );
  });

  it('rejects FUGR-typed hits whose only URIs live outside /functions/groups/', async () => {
    const quickSearch = vi.fn(async () => ({
      objectReferences: {
        objectReference: [
          {
            name: 'Z_DEMO_FUNCTION',
            type: 'FUGR/FF',
            uri: '/sap/bc/adt/programs/programs/z_demo_function',
          },
        ],
      },
    }));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects malformed function-group-area URIs', async () => {
    const rejectsUri = async (uri: string) => {
      const dependencies = impactDependencies({
        quickSearch: async () => ({
          objectReferences: {
            objectReference: [
              { name: 'Z_DEMO_FUNCTION', type: 'FUGR/FF', uri },
            ],
          },
        }),
      });
      await expect(
        dependencies.resolveNoteObjectUri?.({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'Z_DEMO_FUNCTION',
        }),
      ).resolves.toBeUndefined();
    };

    // Missing group name after groups/.
    await rejectsUri('/sap/bc/adt/functions/groups/');
    // Empty group segment hiding a class path.
    await rejectsUri('/sap/bc/adt/functions/groups//oo/classes/x');
    // Bare collection paths name no leaf object.
    await rejectsUri('/sap/bc/adt/functions/groups/zdemo_fugr/fmodules');
    await rejectsUri('/sap/bc/adt/functions/groups/zdemo_fugr/includes');
  });

  it('accepts group-root and include sub-shapes of the function-group area', async () => {
    const groupDependencies = impactDependencies({
      quickSearch: async () => ({
        objectReferences: {
          objectReference: [
            {
              name: 'ZDEMO_FUGR',
              type: 'FUGR',
              uri: '/sap/bc/adt/functions/groups/zdemo_fugr',
            },
          ],
        },
      }),
    });
    await expect(
      groupDependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'ZDEMO_FUGR',
      }),
    ).resolves.toBe('/sap/bc/adt/functions/groups/zdemo_fugr');

    const includeDependencies = impactDependencies({
      quickSearch: async () => ({
        objectReferences: {
          objectReference: [
            {
              name: 'ZDEMO_INCLUDE',
              type: 'FUGR/FF',
              uri: '/sap/bc/adt/functions/groups/zdemo_fugr/includes/zdemo_include',
            },
          ],
        },
      }),
    });
    await expect(
      includeDependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'ZDEMO_INCLUDE',
      }),
    ).resolves.toBe(
      '/sap/bc/adt/functions/groups/zdemo_fugr/includes/zdemo_include',
    );
  });

  it('resolves includes via the PROG registry and falls back to search for unregistered types', async () => {
    const quickSearch = vi.fn(async () => ({}));
    const dependencies = impactDependencies({ quickSearch });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_PROG_01',
      }),
    ).resolves.toBe('/sap/bc/adt/programs/programs/zdemo_prog_01');
    expect(quickSearch).not.toHaveBeenCalled();

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'XXXX',
        name: 'Z_UNKNOWN_OBJECT',
      }),
    ).resolves.toBeUndefined();
    expect(quickSearch).toHaveBeenCalledWith({
      query: 'Z_UNKNOWN_OBJECT',
      maxResults: 10,
    });
  });

  it('sanitizes search and usage-reference failures', async () => {
    const dependencies = impactDependencies({
      quickSearch: async () => {
        throw new Error('secret host https://prod.sap.internal');
      },
      findReferences: async () => {
        throw new Error('secret session token');
      },
    });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).rejects.toMatchObject({
      code: 'sap_operation_failed',
      message: 'SAP ADT object search failed.',
    });
    await expect(
      dependencies.findUsageReferences?.({
        uri: '/sap/bc/adt/oo/classes/cl_demo_std',
        maxResults: 5,
      }),
    ).rejects.toMatchObject({
      code: 'sap_operation_failed',
      message: 'SAP ADT usage-references retrieval failed.',
    });
  });

  it('keeps safe sap status details in search failures', async () => {
    const dependencies = impactDependencies({
      quickSearch: async () => {
        throw Object.assign(new Error('raw response body'), {
          status: 500,
          statusText: 'Internal Server Error',
          url: 'https://secret.example.com/sap/bc/adt',
        });
      },
    });

    await expect(
      dependencies.resolveNoteObjectUri?.({
        pgmid: 'R3TR',
        type: 'FUNC',
        name: 'Z_DEMO_FUNCTION',
      }),
    ).rejects.toMatchObject({
      code: 'sap_operation_failed',
      message: 'SAP ADT object search failed: HTTP 500 Internal Server Error',
    });
  });

  it('delegates findUsageReferences to the shared usageReferences service', async () => {
    const result = {
      references: [{ name: 'ZDEMO_CALLER_A' }],
      numberOfResults: '1',
    };
    const findReferences = vi.fn(async () => result);
    const dependencies = impactDependencies({ findReferences });

    await expect(
      dependencies.findUsageReferences?.({
        uri: '/sap/bc/adt/oo/classes/cl_demo_std',
        maxResults: 500,
      }),
    ).resolves.toBe(result);
    expect(findReferences).toHaveBeenCalledWith({
      uri: '/sap/bc/adt/oo/classes/cl_demo_std',
      maxResults: 500,
    });
  });

  it('propagates safe sap error details in usage-reference failures', async () => {
    const dependencies = impactDependencies({
      findReferences: async () => {
        throw Object.assign(new Error('raw response body'), {
          status: 403,
          statusText: 'Forbidden',
          exception: { type: 'ExceptionResourceNoAccess' },
          url: 'https://secret.example.com/sap/bc/adt/oo/classes',
        });
      },
    });

    const caught: unknown = await dependencies
      .findUsageReferences?.({
        uri: '/sap/bc/adt/oo/classes/cl_demo_std',
        maxResults: 5,
      })
      .catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(AdtFlowError);
    const failure = caught as AdtFlowError;
    expect(failure.message).toBe(
      'SAP ADT usage-references retrieval failed: HTTP 403 Forbidden (ExceptionResourceNoAccess)',
    );
    expect(failure.message).not.toContain('secret.example.com');
    expect(failure.message).not.toContain('raw response body');
  });

  it('stays generic for plain errors without safe metadata', async () => {
    const dependencies = impactDependencies({
      findReferences: async () => {
        throw new Error('boom');
      },
    });

    await expect(
      dependencies.findUsageReferences?.({
        uri: '/sap/bc/adt/oo/classes/cl_demo_std',
        maxResults: 5,
      }),
    ).rejects.toMatchObject({
      code: 'sap_operation_failed',
      message: 'SAP ADT usage-references retrieval failed.',
    });
  });
});

describe('summarizeSafeSapError', () => {
  it('summarizes safe HTTP and ADT diagnostics without url or body leakage', () => {
    expect(
      summarizeSafeSapError({
        status: 403,
        statusText: 'Forbidden',
        exception: { type: 'ExceptionResourceNoAccess' },
        url: 'https://secret.example.com/sap/bc/adt',
        headers: { authorization: 'Basic cred' },
      }),
    ).toBe('HTTP 403 Forbidden (ExceptionResourceNoAccess)');
    expect(summarizeSafeSapError({ status: 404 })).toBe('HTTP 404');
    expect(summarizeSafeSapError({ code: 'ETIMEDOUT' })).toBe('code=ETIMEDOUT');
  });

  it('drops unsafe status text and non-integer statuses', () => {
    expect(
      summarizeSafeSapError({
        status: 403,
        statusText: 'https://evil.example/sap/bc/adt',
      }),
    ).toBe('HTTP 403');
    expect(summarizeSafeSapError({ status: 700 })).toBeUndefined();
    expect(summarizeSafeSapError({ status: 403.5 })).toBeUndefined();
    expect(summarizeSafeSapError({ status: '403' })).toBeUndefined();
    expect(
      summarizeSafeSapError({ exception: { type: 'Raw <xml> body' } }),
    ).toBeUndefined();
  });

  it('drops credential-like status text, hostnames, IPs, and mixed-case codes', () => {
    expect(
      summarizeSafeSapError({ status: 401, statusText: 'Bearer secret123' }),
    ).toBe('HTTP 401');
    expect(
      summarizeSafeSapError({ exception: { type: 'evil.example.com' } }),
    ).toBeUndefined();
    expect(
      summarizeSafeSapError({ exception: { type: '10.0.0.1' } }),
    ).toBeUndefined();
    expect(summarizeSafeSapError({ code: 'BearerSecret' })).toBeUndefined();
    expect(
      summarizeSafeSapError({
        status: 404,
        statusText: 'Not Found',
        exception: { type: 'ExceptionResourceNotFound' },
        code: 'ECONNREFUSED',
      }),
    ).toBe('HTTP 404 Not Found (ExceptionResourceNotFound) code=ECONNREFUSED');
  });

  it('returns undefined for plain errors without safe metadata', () => {
    expect(summarizeSafeSapError(new Error('boom'))).toBeUndefined();
    expect(summarizeSafeSapError('plain string failure')).toBeUndefined();
    expect(summarizeSafeSapError(null)).toBeUndefined();
  });

  it('walks the cause chain for transport codes without leaking unsafe text', () => {
    expect(
      summarizeSafeSapError({
        status: 500,
        statusText: 'Internal Server Error',
        cause: { code: 'UND_ERR_SOCKET' },
        url: 'https://secret.example.com/sap/bc/adt',
      }),
    ).toBe('HTTP 500 Internal Server Error code=UND_ERR_SOCKET');
    expect(
      summarizeSafeSapError(
        Object.assign(new TypeError('fetch failed'), {
          cause: Object.assign(new Error('dns'), { code: 'EAI_AGAIN' }),
        }),
      ),
    ).toBe('code=EAI_AGAIN');
    expect(
      summarizeSafeSapError({
        status: 503,
        statusText: 'Service Unavailable',
        cause: { statusText: 'Bearer secret123', code: 'ECONNRESET' },
      }),
    ).toBe('HTTP 503 Service Unavailable code=ECONNRESET');
  });

  it('bounds the cause walk at four levels and tolerates cycles', () => {
    const level4 = { code: 'EAI_AGAIN' };
    const level3 = { code: 'EPIPE', cause: level4 };
    const level2 = { code: 'ECONNREFUSED', cause: level3 };
    const level1 = { code: 'UND_ERR_SOCKET', cause: level2 };
    const level0 = { code: 'ECONNRESET', cause: level1 };
    expect(summarizeSafeSapError(level0)).toBe(
      'code=ECONNRESET code=UND_ERR_SOCKET code=ECONNREFUSED code=EPIPE',
    );

    const cyclic: Record<string, unknown> = { code: 'ECONNRESET' };
    cyclic['cause'] = cyclic;
    expect(summarizeSafeSapError(cyclic)).toBe('code=ECONNRESET');
  });

  it('drops duplicate parts repeated across cause levels', () => {
    expect(
      summarizeSafeSapError({
        code: 'UND_ERR_SOCKET',
        cause: { code: 'UND_ERR_SOCKET' },
      }),
    ).toBe('code=UND_ERR_SOCKET');
  });
});
