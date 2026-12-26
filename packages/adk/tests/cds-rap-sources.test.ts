import { describe, expect, it, vi } from 'vitest';
import type { AdkContext } from '../src/base/context';
import { AdkGenericObject, createAdkFactory } from '../src/factory';
import '../src/index';
import { AdkCdsAspect } from '../src/objects/cds/dras.model';
import { AdkCdsType } from '../src/objects/cds/drty.model';
import { AdkScalarFunctionDefinition } from '../src/objects/cds/dsfd.model';
import { AdkScalarFunctionImplementation } from '../src/objects/cds/dsfi.model';
import { AdkDdlSource } from '../src/objects/cds/ddl.model';
import { AdkEntityBuffer } from '../src/objects/cds/dteb.model';
import { AdkDdlExtension } from '../src/objects/cds/ddlx.model';
import { AdkDynamicCache } from '../src/objects/cds/dtdc.model';
import { AdkTuningIndex } from '../src/objects/cds/dtix.model';
import { AdkStaticCache } from '../src/objects/cds/dtsc.model';
import { AdkExternalSchema } from '../src/objects/cds/desd.model';
import { isAdkLoadedMetadataProvider } from '../src/base/loaded-metadata';

function sourceContract(
  source: unknown = 'define view entity Z_AFF as select from I_Any',
) {
  return {
    get: vi
      .fn()
      .mockResolvedValue({ blueSource: { description: 'Sanitized fixture' } }),
    source: { main: { get: vi.fn().mockResolvedValue(source) } },
  };
}

function createCtx() {
  const ddl = { sources: sourceContract() };
  const ddlx = { sources: sourceContract() };
  const dsfd = { sources: sourceContract() };
  const dteb = { sources: sourceContract() };
  const dsfi = sourceContract({
    formatVersion: '1',
    header: { description: 'Sanitized fixture', originalLanguage: 'en' },
    scalarFunctionName: 'Z_AFF_DSFD',
    engine: 'analyticalEngine',
  });
  const readTextBounded = vi.fn().mockResolvedValue('define type Z_AFF_TYPE');
  const ctx = {
    client: {
      adt: { ddic: { ddl, ddlx, dsfd, dsfi, dteb } },
      readTextBounded,
    },
  } as unknown as AdkContext;
  return { ctx, ddl, ddlx, dsfd, dsfi, dteb, readTextBounded };
}

describe('CDS/RAP source object loaders', () => {
  it.each([
    'BDEF',
    'DCLS',
    'DDLS',
    'DDLX',
    'DESD',
    'DRAS',
    'DRTY',
    'DSFD',
    'DSFI',
    'DTDC',
    'DTEB',
    'DTIX',
    'DTSC',
    'SRVD',
    'SRVB',
  ])('resolves %s through the public ADK factory', (objectType) => {
    const object = createAdkFactory(createCtx().ctx).get(
      'Z_AFF_OBJECT',
      objectType,
    );
    expect(object).not.toBeInstanceOf(AdkGenericObject);
  });

  it.each([
    ['BDEF', 'blueSource', 'BDEF/BDO'],
    ['DCLS', 'dclSource', 'DCLS/DL'],
    ['SRVD', 'srvdSource', 'SRVD/SRV'],
    ['DDLX', 'ddlxSource', 'DDLX/EX'],
    ['DSFD', 'blueSource', 'DSFD/SCF'],
    ['DSFI', 'blueSource', 'DSFI/DF'],
    ['DTEB', 'dtebSource', 'DTEB/DF'],
  ] as const)(
    'hydrates %s only from its validated ADT envelope, never a flat projection',
    (objectType, envelopeKey, adtType) => {
      const factory = createAdkFactory(createCtx().ctx);
      const inner = {
        name: 'Z_AFF_OBJECT',
        type: adtType,
        description: 'Validated metadata',
        packageRef: { name: 'ZPACKAGE' },
      };

      const preloaded = factory.getWithData(
        { [envelopeKey]: inner },
        objectType,
      );
      if (!isAdkLoadedMetadataProvider(preloaded)) {
        throw new Error(`${objectType} did not produce a metadata provider`);
      }
      expect(preloaded.metadataSnapshot()).toEqual(inner);

      const blankOuterName = factory.getWithData(
        { name: '  ', [envelopeKey]: inner },
        objectType,
      ) as { name: string };
      expect(blankOuterName.name).toBe('Z_AFF_OBJECT');

      const flat = factory.getWithData(
        {
          name: 'Z_AFF_OBJECT',
          type: adtType,
          description: 'Partial projection',
          packageRef: { name: 'ZPACKAGE' },
        },
        objectType,
      );
      if (!isAdkLoadedMetadataProvider(flat)) {
        throw new Error(`${objectType} did not produce a metadata provider`);
      }
      expect(flat.metadataSnapshot()).toBeUndefined();
    },
  );

  it('rejects an ADT envelope whose type belongs to a different lightweight family', () => {
    const factory = createAdkFactory(createCtx().ctx);
    expect(() =>
      factory.getWithData(
        {
          blueSource: {
            name: 'Z_AFF_OBJECT',
            type: 'DSFD/SCF',
            description: 'Wrong family evidence',
          },
        },
        'BDEF',
      ),
    ).toThrow("mismatched preloaded ADT metadata type 'DSFD/SCF'");
  });

  it.each([
    ['DDLX', AdkDdlExtension, 'ddlx'],
    ['DSFD', AdkScalarFunctionDefinition, 'dsfd'],
    ['DTEB', AdkEntityBuffer, 'dteb'],
  ] as const)(
    'loads %s metadata and source/main',
    async (_type, Constructor, key) => {
      const setup = createCtx();
      const object = new Constructor(setup.ctx, 'Z_AFF_OBJECT');
      await object.load();
      expect(setup[key].sources.get).toHaveBeenCalledWith('Z_AFF_OBJECT');
      expect(setup[key].sources.source.main.get).toHaveBeenCalledWith(
        'Z_AFF_OBJECT',
      );
    },
  );

  it('loads DSFI JSON from source/main without inventing source text', async () => {
    const setup = createCtx();
    const object = new AdkScalarFunctionImplementation(setup.ctx, 'Z_AFF_DSFI');
    await object.load();
    await expect(object.getSource()).resolves.toMatchObject({
      scalarFunctionName: 'Z_AFF_DSFD',
      engine: 'analyticalEngine',
    });
    expect(setup.dsfi.get).toHaveBeenCalledWith('Z_AFF_DSFI');
    expect(setup.dsfi.source.main.get).toHaveBeenCalledWith('Z_AFF_DSFI');
  });

  it.each(['DDLS', 'DDLX', 'DSFD', 'DTEB', 'DSFI'] as const)(
    'keeps %s source/main 404 distinguishable from metadata 404',
    async (objectType) => {
      const setup = createCtx();
      const sourceError = Object.assign(new Error('source endpoint missing'), {
        status: 404,
      });
      const contracts = {
        DDLS: setup.ddl.sources,
        DDLX: setup.ddlx.sources,
        DSFD: setup.dsfd.sources,
        DTEB: setup.dteb.sources,
        DSFI: setup.dsfi,
      };
      const objects = {
        DDLS: new AdkDdlSource(setup.ctx, 'Z_AFF_OBJECT'),
        DDLX: new AdkDdlExtension(setup.ctx, 'Z_AFF_OBJECT'),
        DSFD: new AdkScalarFunctionDefinition(setup.ctx, 'Z_AFF_OBJECT'),
        DTEB: new AdkEntityBuffer(setup.ctx, 'Z_AFF_OBJECT'),
        DSFI: new AdkScalarFunctionImplementation(setup.ctx, 'Z_AFF_OBJECT'),
      };
      const contract = contracts[objectType];
      contract.source.main.get.mockRejectedValue(sourceError);

      const object = objects[objectType];
      const readError = await object.load().then(
        () => undefined,
        (error: unknown) => error,
      );

      expect(readError).toMatchObject({
        message: 'CDS source/main read failed: source endpoint missing',
        phase: 'source',
        cause: sourceError,
      });
      expect(readError).not.toHaveProperty('status');
      expect(contract.get).toHaveBeenCalledTimes(1);
      expect(contract.source.main.get).toHaveBeenCalledTimes(1);
    },
  );

  it('includes a string source-read reason in the failure message', async () => {
    const setup = createCtx();
    const reason = 'source endpoint unavailable';
    setup.ddl.sources.source.main.get.mockRejectedValue(reason);
    const object = new AdkDdlSource(setup.ctx, 'Z_AFF_OBJECT');

    await expect(object.load()).rejects.toMatchObject({
      message: 'CDS source/main read failed: source endpoint unavailable',
      phase: 'source',
      cause: reason,
    });
  });

  it.each([
    ['DRAS', AdkCdsAspect, 'ddic/dras/sources'],
    ['DRTY', AdkCdsType, 'ddic/drty/sources'],
    ['DTDC', AdkDynamicCache, 'ddic/dtdc/sources'],
    ['DTIX', AdkTuningIndex, 'ddic/dtix/sources'],
    ['DTSC', AdkStaticCache, 'ddic/dtsc/sources'],
  ] as const)(
    'loads %s through its source/main endpoint',
    async (_type, Constructor, endpoint) => {
      const setup = createCtx();
      const object = new Constructor(setup.ctx, 'Z_AFF_OBJECT');
      await expect(object.load()).resolves.toBe(object);
      expect(setup.readTextBounded).toHaveBeenCalledWith(
        `/sap/bc/adt/${endpoint}/z_aff_object/source/main`,
        5 * 1024 * 1024,
        { headers: { Accept: 'text/plain' } },
      );
    },
  );

  it('loads DESD metadata before materializing its JSON-only AFF layout', async () => {
    const setup = createCtx();
    const object = new AdkExternalSchema(setup.ctx, 'Z_AFF_DESD');
    await expect(object.load()).resolves.toBe(object);
    expect(setup.readTextBounded).toHaveBeenCalledWith(
      '/sap/bc/adt/ddic/desd/z_aff_desd',
      5 * 1024 * 1024,
      { headers: { Accept: 'application/xml' } },
    );
  });

  describe('DDLS metadata envelope root spellings', () => {
    type DdlInner = {
      description?: string;
      masterLanguage?: string;
      abapLanguageVersion?: string;
      packageRef?: { name?: string };
      source_origin?: string;
      source_type?: string;
    };

    function ddlContext(envelope: Record<string, unknown>) {
      const sources = {
        get: vi.fn().mockResolvedValue(envelope),
        source: { main: { get: vi.fn().mockResolvedValue('source') } },
      };
      const ctx = {
        client: { adt: { ddic: { ddl: { sources } } } },
      } as unknown as AdkContext;
      return { ctx, sources };
    }

    const inner: DdlInner = {
      description: 'Sanitized fixture',
      masterLanguage: 'EN',
      abapLanguageVersion: 'standard',
      packageRef: { name: 'ZPACKAGE' },
      source_origin: 'abapDevelopmentTools',
      source_type: 'viewEntity',
    };

    it.each([
      ['classic ddlSource root', { ddlSource: inner }],
      ['alternate source root', { source: inner }],
    ] as const)(
      'recognizes metadata under the %s',
      async (_label, envelope) => {
        const { ctx } = ddlContext(envelope);
        const object = new AdkDdlSource(ctx, 'Z_AFF_OBJECT');

        await object.load();

        expect(object.metadataSnapshot()).toBe(inner);
        expect(object.dataSync).toBe(inner);
        expect(object.description).toBe('Sanitized fixture');
        expect(object.originalLanguage).toBe('EN');
        expect(object.abapLanguageVersion).toBe('standard');
        expect(object.package).toBe('ZPACKAGE');
        expect(object.sourceOrigin).toBe('abapDevelopmentTools');
        expect(object.sourceType).toBe('viewEntity');
      },
    );

    it('exposes loadMetadata() without touching source/main', async () => {
      const { ctx, sources } = ddlContext({ source: inner });
      const object = new AdkDdlSource(ctx, 'Z_AFF_OBJECT');

      await expect(object.loadMetadata()).resolves.toBe(object);

      expect(sources.get).toHaveBeenCalledTimes(1);
      expect(sources.source.main.get).not.toHaveBeenCalled();
      expect(object.sourceOrigin).toBe('abapDevelopmentTools');
    });
  });

  describe('DDLS metadata envelope hydration', () => {
    type DdlInner = {
      name?: string;
      type?: string;
      description?: string;
      masterLanguage?: string;
      abapLanguageVersion?: string;
      packageRef?: { name?: string };
      source_origin?: string;
      source_type?: string;
    };

    function ddlHydrationContext() {
      const sources = {
        get: vi.fn(),
        source: { main: { get: vi.fn() } },
      };
      const ctx = {
        client: { adt: { ddic: { ddl: { sources } } } },
      } as unknown as AdkContext;
      return { ctx, sources };
    }

    const inner: DdlInner = {
      name: 'Z_DEMO_DDL',
      type: 'DDLS/DF',
      description: 'Sanitized fixture',
      masterLanguage: 'EN',
      abapLanguageVersion: 'standard',
      packageRef: { name: 'ZPKG' },
      source_origin: '0',
      source_type: 'V',
    };

    function hydrate(
      path: 'getWithData' | 'constructor',
      data: Record<string, unknown>,
    ): AdkDdlSource {
      const { ctx } = ddlHydrationContext();
      if (path === 'getWithData') {
        return createAdkFactory(ctx).getWithData(
          data,
          'DDLS',
        ) as unknown as AdkDdlSource;
      }
      return new AdkDdlSource(ctx, data);
    }

    function expectEnvelopeRecognized(object: AdkDdlSource): void {
      expect(object.metadataSnapshot()).toBe(inner);
      expect(object.dataSync).toBe(inner);
      expect(object.description).toBe('Sanitized fixture');
      expect(object.originalLanguage).toBe('EN');
      expect(object.abapLanguageVersion).toBe('standard');
      expect(object.package).toBe('ZPKG');
      expect(object.sourceOrigin).toBe('0');
      expect(object.sourceType).toBe('V');
    }

    it.each([
      ['getWithData', 'ddlSource'],
      ['getWithData', 'source'],
      ['constructor', 'ddlSource'],
      ['constructor', 'source'],
    ] as const)(
      'hydrates via %s from the %s envelope with and without a top-level name',
      (path, envelopeKey) => {
        const envelope = { [envelopeKey]: inner };

        const withoutTopLevelName = hydrate(path, envelope);
        expect(withoutTopLevelName.name).toBe('Z_DEMO_DDL');
        expectEnvelopeRecognized(withoutTopLevelName);

        const withTopLevelName = hydrate(path, {
          ...envelope,
          name: 'Z_DEMO_DDL',
        });
        expect(withTopLevelName.name).toBe('Z_DEMO_DDL');
        expectEnvelopeRecognized(withTopLevelName);
      },
    );

    it('keeps flat abapGit/AFF projections out of typed loaded metadata', () => {
      const flat = {
        name: 'Z_DEMO_DDL',
        description: 'Flat projection',
        originalLanguage: 'EN',
        abapLanguageVersion: 'standard',
        sourceOrigin: 'abapDevelopmentTools',
        sourceType: 'viewEntity',
        source: 'define view entity Z_DEMO_DDL as select from I_Any',
      };

      const hydrated = [
        hydrate('getWithData', flat),
        hydrate('constructor', flat),
      ];
      for (const object of hydrated) {
        expect(object.name).toBe('Z_DEMO_DDL');
        // Flat projections remain available to the deserialization-facing
        // metadata getters, but they are not validated loaded ADT metadata.
        expect(object.description).toBe('Flat projection');
        expect(object.originalLanguage).toBe('EN');
        expect(object.abapLanguageVersion).toBe('standard');
        expect(object.sourceOrigin).toBe('abapDevelopmentTools');
        expect(object.sourceType).toBe('viewEntity');
        expect(object.metadataSnapshot()).toBeUndefined();
        expect(() => object.dataSync).toThrow('not loaded');
      }
    });

    it.each(['getWithData', 'constructor'] as const)(
      'rejects contradictory or incomplete envelope evidence via %s',
      (path) => {
        expect(() =>
          hydrate(path, {
            name: 'Z_TOP_NAME',
            ddlSource: inner,
          }),
        ).toThrow('mismatched preloaded ADT metadata object names');

        expect(() =>
          hydrate(path, {
            ddlSource: { ...inner, type: undefined },
          }),
        ).toThrow('missing required adtcore name/type evidence');

        expect(() =>
          hydrate(path, {
            ddlSource: inner,
            source: inner,
          }),
        ).toThrow('ambiguous preloaded ADT metadata envelopes');
      },
    );
  });
});
