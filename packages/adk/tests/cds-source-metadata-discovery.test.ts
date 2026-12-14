import { describe, expect, it, vi } from 'vitest';
import type { AdkContext } from '../src/base/context';
import { createAdkFactory } from '../src/factory';
import '../src/index';
import {
  AdkObject,
  Class,
  isAdkLoadedMetadataProvider,
  listObjectSourceVersions,
  METADATA_SNAPSHOT_OBJECT_TYPES,
  ObjectSourceHistoryError,
} from '../src/index';

const VERSIONS_RELATION = 'http://www.sap.com/adt/relations/versions';

/**
 * Schema-shaped inner metadata document for source-backed CDS/RAP objects
 * (mirrors abapsource:AbapSourceMainObject: object identity attributes, a
 * package reference, the source component URI and the versions relation).
 */
function sourceMetadataInner() {
  return {
    name: 'Z_AFF_OBJECT',
    description: 'Sanitized fixture',
    masterLanguage: 'EN',
    packageRef: { name: 'ZPACKAGE' },
    sourceUri: 'source/main',
    link: {
      rel: VERSIONS_RELATION,
      href: 'source/main/versions',
    },
  };
}

function sourceContract(inner: Record<string, unknown>, envelopeKey: string) {
  return {
    get: vi.fn().mockResolvedValue({ [envelopeKey]: inner }),
    source: {
      main: {
        get: vi.fn().mockResolvedValue('define view entity Z_AFF_OBJECT'),
      },
    },
  };
}

interface FamilyFixture {
  objectType: string;
  envelopeKey: string;
  /** ADT endpoint path — also the objectUri base. */
  endpoint: string;
  /** Contract location inside client.adt (differs from the endpoint for DCLS). */
  clientPath: string;
}

const SOURCE_BACKED_FAMILIES: FamilyFixture[] = [
  {
    objectType: 'DDLS',
    envelopeKey: 'ddlSource',
    endpoint: 'ddic/ddl/sources',
    clientPath: 'ddic.ddl.sources',
  },
  {
    objectType: 'DCLS',
    envelopeKey: 'dclSource',
    endpoint: 'acm/dcl/sources',
    clientPath: 'ddic.dcl.sources',
  },
  {
    objectType: 'DDLX',
    envelopeKey: 'ddlxSource',
    endpoint: 'ddic/ddlx/sources',
    clientPath: 'ddic.ddlx.sources',
  },
  {
    objectType: 'BDEF',
    envelopeKey: 'blueSource',
    endpoint: 'bo/behaviordefinitions',
    clientPath: 'bo.behaviordefinitions',
  },
  {
    objectType: 'SRVD',
    envelopeKey: 'srvdSource',
    endpoint: 'ddic/srvd/sources',
    clientPath: 'ddic.srvd.sources',
  },
  {
    objectType: 'DSFD',
    envelopeKey: 'blueSource',
    endpoint: 'ddic/dsfd/sources',
    clientPath: 'ddic.dsfd.sources',
  },
  {
    objectType: 'DTEB',
    envelopeKey: 'dtebSource',
    endpoint: 'ddic/dteb/sources',
    clientPath: 'ddic.dteb.sources',
  },
  {
    objectType: 'DSFI',
    envelopeKey: 'blueSource',
    endpoint: 'ddic/dsfi',
    clientPath: 'ddic.dsfi',
  },
];

class SchemaDrivenFixtureObject extends AdkObject {
  readonly kind = Class;

  constructor(
    ctx: AdkContext,
    private readonly response: Record<string, unknown>,
  ) {
    super(ctx, 'Z_SCHEMA_OBJECT');
  }

  get objectUri(): string {
    return '/sap/bc/adt/programs/programs/z_schema_object';
  }

  protected override get wrapperKey(): string {
    return 'fixture';
  }

  protected override get crudContract(): unknown {
    return {
      get: vi.fn().mockResolvedValue({ fixture: this.response }),
    };
  }
}

/**
 * Builds the nested client tree for a dotted path (e.g. ddic.ddl.sources)
 * immutably. Computed keys in object literals create plain own properties,
 * so this avoids the dynamic-assignment prototype-pollution shape entirely.
 */
function nestPath(
  path: readonly string[],
  value: unknown,
): Record<string, unknown> {
  return path.reduceRight<unknown>(
    (acc, segment) => ({ [segment]: acc }),
    value,
  ) as Record<string, unknown>;
}

function createCtx(family: FamilyFixture, inner: Record<string, unknown>) {
  const contract = sourceContract(inner, family.envelopeKey);
  // The client tree mirrors the contract nesting (e.g. ddic.ddl.sources),
  // which is independent of the ADT endpoint path.
  const adt: Record<string, unknown> = {
    ddic: {},
    bo: {},
    ...nestPath(family.clientPath.split('.'), contract),
  };
  const listVersions = vi.fn().mockResolvedValue([
    {
      id: '00001',
      ordinal: 0,
      sourceUri: '/sap/bc/adt/repository/source/versions/00001/content',
      transports: ['DEVK900001'],
    },
  ]);
  const ctx = {
    client: {
      adt,
      services: { sourceHistory: { listVersions } },
    },
  } as unknown as AdkContext;
  return { ctx, contract, listVersions };
}

describe('CDS/RAP loaded-metadata contract', () => {
  it.each([
    'BDEF',
    'DCLS',
    'DDLS',
    'DDLX',
    'DSFD',
    'DSFI',
    'DTEB',
    'SRVD',
    'SRVB',
  ])('exposes the typed metadata contract on %s models', (objectType) => {
    const adt: Record<string, unknown> = { ddic: {}, bo: {} };
    const ctx = {
      client: { adt, services: { sourceHistory: {} } },
    } as unknown as AdkContext;
    const object = createAdkFactory(ctx).get('Z_AFF_OBJECT', objectType);
    expect(isAdkLoadedMetadataProvider(object)).toBe(true);
    // Before load() there is no metadata — the contract reports undefined
    // instead of throwing or leaking uninitialized state.
    expect(
      (object as { metadataSnapshot(): unknown }).metadataSnapshot(),
    ).toBeUndefined();
  });

  it('exposes schema-driven data through the same contract after load', async () => {
    const inner = {
      name: 'Z_SCHEMA_OBJECT',
      type: 'PROG/P',
      sourceUri: 'source/main',
    };
    const object = new SchemaDrivenFixtureObject(
      { client: {} } as unknown as AdkContext,
      inner,
    );

    expect(object.metadataSnapshot()).toBeUndefined();
    await object.load();

    expect(object.metadataSnapshot()).toBe(inner);
    expect(object.metadataSnapshot()).toBe(object.dataSync);
  });

  it('treats empty schema-driven data as no object content', async () => {
    const object = new SchemaDrivenFixtureObject(
      { client: {} } as unknown as AdkContext,
      {},
    );

    await object.load();

    expect(object.metadataSnapshot()).toBeUndefined();
  });
});

describe('source-backed CDS/RAP manifest discovery', () => {
  it.each(SOURCE_BACKED_FAMILIES)(
    'discovers sourceUri and the versions link for $objectType',
    async (family) => {
      const setup = createCtx(family, sourceMetadataInner());

      const result = await listObjectSourceVersions(
        'Z_AFF_OBJECT',
        family.objectType,
        {},
        setup.ctx,
      );

      expect(result.object).toMatchObject({
        name: 'Z_AFF_OBJECT',
        type: family.objectType,
        packageName: 'ZPACKAGE',
      });
      expect(result.components).toHaveLength(1);
      const component = result.components[0]!;
      const base = `/sap/bc/adt/${family.endpoint}/z_aff_object`;
      expect(component.sourceUri).toBe(`${base}/source/main`);
      expect(component.versionsUri).toBe(`${base}/source/main/versions`);
      expect(component).not.toHaveProperty('diagnostic');
      expect((component as { versions?: unknown[] }).versions).toHaveLength(1);
      expect(setup.listVersions).toHaveBeenCalledWith(
        `${base}/source/main/versions`,
      );
      // Both metadata and source were fetched through the family contract.
      expect(setup.contract.get).toHaveBeenCalledWith('Z_AFF_OBJECT');
    },
  );

  it('reports a precise no-source diagnostic for metadata-only SRVB', async () => {
    // SRVB is metadata-only by design: the binding document carries service
    // and protocol references but no source component.
    const bindings = {
      get: vi.fn().mockResolvedValue({
        serviceBinding: {
          name: 'Z_AFF_OBJECT',
          description: 'Sanitized fixture',
          packageRef: { name: 'ZPACKAGE' },
          serviceDefinition: { name: 'Z_AFF_SRVD' },
        },
      }),
    };
    const ctx = {
      client: {
        adt: { businessservices: { bindings } },
        services: { sourceHistory: {} },
      },
    } as unknown as AdkContext;

    const error = await listObjectSourceVersions(
      'Z_AFF_OBJECT',
      'SRVB',
      {},
      ctx,
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ObjectSourceHistoryError);
    expect((error as ObjectSourceHistoryError).code).toBe(
      'SOURCE_COMPONENTS_UNAVAILABLE',
    );
    expect(bindings.get).toHaveBeenCalledWith('Z_AFF_OBJECT');

    // Source version listing stays unavailable for the metadata-only binding,
    // while the transport manifest policy now materializes R3TR SRVB as an
    // inexact metadata snapshot (asserted end-to-end in
    // transport-source-manifest.test.ts).
    expect(METADATA_SNAPSHOT_OBJECT_TYPES.has('SRVB')).toBe(true);
    expect(METADATA_SNAPSHOT_OBJECT_TYPES.has('SKTD')).toBe(true);
  });

  it('keeps OBJECT_METADATA_UNAVAILABLE for models without loaded metadata', async () => {
    const family = SOURCE_BACKED_FAMILIES[0]!;
    // Metadata envelope with empty inner object content — the snapshot
    // contract yields no usable document.
    const contract = {
      get: vi.fn().mockResolvedValue({ [family.envelopeKey]: {} }),
      source: { main: { get: vi.fn().mockResolvedValue('source') } },
    };
    const adt: Record<string, unknown> = {
      ddic: {},
      bo: {},
      ...nestPath(family.clientPath.split('.'), contract),
    };
    const ctx = {
      client: { adt, services: { sourceHistory: {} } },
    } as unknown as AdkContext;

    const error = await listObjectSourceVersions(
      'Z_AFF_OBJECT',
      family.objectType,
      {},
      ctx,
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ObjectSourceHistoryError);
    expect((error as ObjectSourceHistoryError).code).toBe(
      'OBJECT_METADATA_UNAVAILABLE',
    );
  });

  it('discovers every source-backed family without reading source/main even when it fails', async () => {
    // Discovery is metadata-only: the loaded model must expose its metadata
    // document through loadMetadata() (or plain load() for schema-driven
    // models) and never touch the eager source/main read — a failing
    // source/main endpoint must not fail version-history discovery.
    const cases: Array<{ family: FamilyFixture; envelopeKey: string }> = [];
    for (const family of SOURCE_BACKED_FAMILIES) {
      cases.push({ family, envelopeKey: family.envelopeKey });
      // DDLS metadata answers additionally use the alternate <ddl:source> root.
      if (family.objectType === 'DDLS') {
        cases.push({ family, envelopeKey: 'source' });
      }
    }
    expect(cases.map(({ family }) => family.objectType)).toEqual([
      'DDLS',
      'DDLS',
      'DCLS',
      'DDLX',
      'BDEF',
      'SRVD',
      'DSFD',
      'DTEB',
      'DSFI',
    ]);

    for (const { family, envelopeKey } of cases) {
      const sourceError = Object.assign(new Error('source endpoint missing'), {
        status: 404,
      });
      const contract = {
        get: vi
          .fn()
          .mockResolvedValue({ [envelopeKey]: sourceMetadataInner() }),
        source: { main: { get: vi.fn().mockRejectedValue(sourceError) } },
      };
      const adt: Record<string, unknown> = {
        ddic: {},
        bo: {},
        ...nestPath(family.clientPath.split('.'), contract),
      };
      const listVersions = vi.fn().mockResolvedValue([
        {
          id: '00001',
          ordinal: 0,
          sourceUri: '/sap/bc/adt/repository/source/versions/00001/content',
          transports: ['DEVK900001'],
        },
      ]);
      const ctx = {
        client: {
          adt,
          services: { sourceHistory: { listVersions } },
        },
      } as unknown as AdkContext;

      const result = await listObjectSourceVersions(
        'Z_AFF_OBJECT',
        family.objectType,
        {},
        ctx,
      );

      const base = `/sap/bc/adt/${family.endpoint}/z_aff_object`;
      expect(result.components).toHaveLength(1);
      expect(result.components[0]!.versionsUri).toBe(
        `${base}/source/main/versions`,
      );
      expect(contract.get).toHaveBeenCalledTimes(1);
      expect(contract.source.main.get).not.toHaveBeenCalled();
    }
  });
});
