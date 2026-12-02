import { describe, expect, it, vi } from 'vitest';
import type { AdkContext } from '../src/base/context';
import { createAdkFactory } from '../src/factory';
import '../src/index';
import {
  isAdkLoadedMetadataProvider,
  listObjectSourceVersions,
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
];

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
  it.each(['BDEF', 'DCLS', 'DDLS', 'DDLX', 'SRVD', 'SRVB'])(
    'exposes the typed metadata contract on %s models',
    (objectType) => {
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
    },
  );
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
  });

  it('keeps OBJECT_METADATA_UNAVAILABLE for models without loaded metadata', async () => {
    const family = SOURCE_BACKED_FAMILIES[0]!;
    // Metadata envelope without the inner object content — the snapshot
    // contract yields no usable document.
    const contract = {
      get: vi.fn().mockResolvedValue({}),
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
});
