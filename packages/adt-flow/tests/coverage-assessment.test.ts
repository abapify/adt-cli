import { describe, expect, it } from 'vitest';
import {
  assessFlowCheckoutCoverage,
  type FlowCheckoutReport,
  type ObjectDescriptor,
} from '../src';

const source = 'src/sample/zcl_sample.clas.abap';
const metadata = 'src/sample/zcl_sample.clas.xml';
const companion = 'src/sample/zcl_sample.clas.locals_imp.abap';
const hashA = 'a'.repeat(64);
const hashB = 'b'.repeat(64);

function descriptor(overrides?: Partial<ObjectDescriptor>): ObjectDescriptor {
  return {
    schemaVersion: 1,
    formatVersion: 1,
    identity: {
      canonical: 'R3TR/CLAS/ZCL_SAMPLE',
      pgmid: 'R3TR',
      type: 'CLAS',
      name: 'ZCL_SAMPLE',
    },
    state: 'present',
    packagePath: ['SAMPLE'],
    selections: [],
    ownedFiles: [
      { path: source, hash: hashA, role: 'source', sourceComponent: 'main' },
      { path: metadata, hash: hashA, role: 'metadata' },
      {
        path: companion,
        hash: hashA,
        role: 'source',
        sourceComponent: 'locals-imp',
      },
    ],
    configDigest: hashA,
    formatDigest: hashA,
    ...overrides,
  };
}

function report(overrides?: Partial<FlowCheckoutReport>): FlowCheckoutReport {
  return {
    schemaVersion: 1,
    coverageVersion: 1,
    mode: 'head',
    requestedTransports: ['DEVK900001'],
    scopeTransports: ['DEVK900001'],
    descriptors: ['.adt/objects/CLAS/zcl_sample.clas.adt.json'],
    indexedOnly: false,
    skipped: [],
    inventory: [
      {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
        objFunc: 'K',
        sourceTransport: 'DEVK900001',
      },
    ],
    ...overrides,
  };
}

function evidence(
  map: Record<string, string | null> = {
    [source]: hashA,
    [metadata]: hashA,
    [companion]: hashA,
  },
) {
  return new Map(Object.entries(map));
}

function assess(
  reportValue: unknown = report(),
  descriptors: readonly unknown[] = [descriptor()],
  files = evidence(),
) {
  const result = assessFlowCheckoutCoverage({
    report: reportValue,
    descriptors,
    fileEvidence: files,
  });
  if (result.status === 'unknown')
    throw new Error(`unexpected unknown assessment: ${result.reason}`);
  return result;
}

describe('flow checkout coverage assessment', () => {
  it('assesses complete coverage when every owned file is verified', () => {
    const assessment = assess();
    expect(assessment.status).toBe('complete');
    expect(assessment).toMatchObject({
      schemaVersion: 1,
      mode: 'head',
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      sourceExactness: 'verified',
      indexedOnly: false,
    });
    expect(assessment.files.acquired).toEqual([source, companion, metadata]);
    expect(assessment.files.deleted).toEqual([]);
    expect(assessment.files.unverified).toEqual([]);
    expect(assessment.omissions).toEqual([]);
    expect(assessment.derived).toEqual([]);
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
  });

  it('maps a TABL/DS structure resolution onto its R3TR/TABL descriptor identity', () => {
    // Unlike PROG/I (a separate repository owner), a DDIC structure IS the
    // R3TR TABL object: the resolved TABL/DS owner must normalize onto the
    // R3TR/TABL/<NAME> descriptor identity without an uncovered omission.
    const tablMetadata = 'src/z_demo_struct.tabl.xml';
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'TABL',
            name: 'Z_DEMO_STRUCT',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'R3TR', type: 'TABL', name: 'Z_DEMO_STRUCT' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'TABL/DS',
              name: 'Z_DEMO_STRUCT',
            },
          },
        ],
      }),
      [
        descriptor({
          identity: {
            canonical: 'R3TR/TABL/Z_DEMO_STRUCT',
            pgmid: 'R3TR',
            type: 'TABL',
            name: 'Z_DEMO_STRUCT',
          },
          ownedFiles: [{ path: tablMetadata, hash: hashA, role: 'metadata' }],
        }),
      ],
      evidence({ [tablMetadata]: hashA }),
    );

    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([]);
  });

  it('maps an owner-resolved LIMU MESS row onto its R3TR/MSAG descriptor identity', () => {
    // A LIMU MESS leaf resolved through inventoryResolutions to its R3TR MSAG
    // owner is covered as soon as the owner descriptor materializes: the
    // message leaf is not an independent repository object.
    const msagMetadata = 'src/z_demo_msg.msag.xml';
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'MESS',
            name: 'ZMSAG_MESSAGES001',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'MESS', name: 'ZMSAG_MESSAGES001' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'MSAG',
              name: 'ZMSAG_MESSAGES',
            },
          },
        ],
      }),
      [
        descriptor({
          identity: {
            canonical: 'R3TR/MSAG/ZMSAG_MESSAGES',
            pgmid: 'R3TR',
            type: 'MSAG',
            name: 'ZMSAG_MESSAGES',
          },
          ownedFiles: [{ path: msagMetadata, hash: hashA, role: 'metadata' }],
        }),
      ],
      evidence({ [msagMetadata]: hashA }),
    );

    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([]);
    expect(assessment.files.acquired).toEqual([msagMetadata]);
  });

  it('maps multiple owner-resolved LIMU MESS rows onto one R3TR/MSAG descriptor', () => {
    // Several message leaves of one class collapse onto the single owning
    // R3TR MSAG descriptor: every leaf row is covered, and the materialized
    // owner is not reported as an uninventoried descriptor.
    const msagMetadata = 'src/z_demo_msg.msag.xml';
    const messRow = (name: string) => ({
      pgmid: 'LIMU',
      type: 'MESS',
      name,
      objFunc: 'K',
      sourceTransport: 'DEVK900001',
    });
    const messResolution = (name: string) => ({
      outcome: 'resolved' as const,
      object: { pgmid: 'LIMU', type: 'MESS', name },
      sourceTransport: 'DEVK900001',
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
      },
    });
    const assessment = assess(
      report({
        inventory: [messRow('ZMSAG_MESSAGES001'), messRow('ZMSAG_MESSAGES002')],
        inventoryResolutions: [
          messResolution('ZMSAG_MESSAGES001'),
          messResolution('ZMSAG_MESSAGES002'),
        ],
      }),
      [
        descriptor({
          identity: {
            canonical: 'R3TR/MSAG/ZMSAG_MESSAGES',
            pgmid: 'R3TR',
            type: 'MSAG',
            name: 'ZMSAG_MESSAGES',
          },
          ownedFiles: [{ path: msagMetadata, hash: hashA, role: 'metadata' }],
        }),
      ],
      evidence({ [msagMetadata]: hashA }),
    );

    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 2, mapped: 2 });
    expect(assessment.omissions).toEqual([]);
    expect(assessment.files.acquired).toEqual([msagMetadata]);
  });

  it('assesses derived-only materialization as complete with visible caveats', () => {
    const caveat = {
      object: 'CLAS/ZCL_SAMPLE',
      component: 'locals-imp',
      diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
      sourceTransport: 'DEVK900001',
    };
    const assessment = assess(report({ derived: [caveat] }));
    expect(assessment.status).toBe('complete');
    expect(assessment.sourceExactness).toBe('verified');
    expect(assessment.omissions).toEqual([]);
    expect(assessment.derived).toEqual([caveat]);
  });

  it('rejects non-derived diagnostics in the derived caveat report channel', () => {
    const assessment = assessFlowCheckoutCoverage({
      report: report({
        derived: [
          {
            object: 'CLAS/ZCL_SAMPLE',
            component: 'locals-imp',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      descriptors: [descriptor()],
      fileEvidence: evidence(),
    });
    expect(assessment.status).toBe('unknown');
    if (assessment.status !== 'unknown') throw new Error('narrowing');
    expect(assessment.reason).toBe('unsupported-report');
  });

  it('does not let a derived caveat substitute for descriptor ownership', () => {
    const assessment = assess(
      report({
        derived: [
          {
            object: 'CLAS/ZCL_SAMPLE',
            component: 'locals-imp',
            diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      [],
      evidence({}),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.omissions).toEqual([
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('maps namespaced ownership through encoded abapGit paths', () => {
    const namespaced = descriptor({
      identity: {
        canonical: 'R3TR/CLAS//DEMO/ZCL_SAMPLE',
        pgmid: 'R3TR',
        type: 'CLAS',
        name: '/DEMO/ZCL_SAMPLE',
      },
      ownedFiles: [
        {
          path: 'src/#demo#zcl_sample.clas.abap',
          hash: hashA,
          role: 'source',
          sourceComponent: 'main',
        },
        {
          path: 'src/#demo#zcl_sample.clas.xml',
          hash: hashA,
          role: 'metadata',
        },
      ],
    });
    const namespacedReport = report({
      inventory: [
        {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: '/DEMO/ZCL_SAMPLE',
          objFunc: 'K',
          sourceTransport: 'DEVK900001',
        },
      ],
    });
    const assessment = assess(
      namespacedReport,
      [namespaced],
      evidence({
        'src/#demo#zcl_sample.clas.abap': hashA,
        'src/#demo#zcl_sample.clas.xml': hashA,
      }),
    );
    expect(assessment.status).toBe('complete');
    expect(assessment.files.acquired).toEqual([
      'src/#demo#zcl_sample.clas.abap',
      'src/#demo#zcl_sample.clas.xml',
    ]);
  });

  it('maps padded and URI-less components through repository ownership', () => {
    const padded = 'ZCL_SAMPLE'.padEnd(30, ' ') + 'METHOD';
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'CLAS',
            name: 'ZCL_SAMPLE',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'R3TR',
            type: 'METH',
            name: padded,
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved',
            object: {
              pgmid: 'R3TR',
              type: 'METH',
              name: padded,
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SAMPLE',
            },
          },
        ],
      }),
    );
    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 2, mapped: 2 });
  });

  it('maps a normalized PROG inventory owner to a materialized include descriptor', () => {
    const abap = 'src/zdemo_incl_01.prog.abap';
    const xml = 'src/zdemo_incl_01.prog.xml';
    const includeDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/PROG/ZDEMO_INCL_01',
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZDEMO_INCL_01',
      },
      ownedFiles: [
        { path: abap, hash: hashA, role: 'source', sourceComponent: 'main' },
        { path: xml, hash: hashA, role: 'metadata' },
      ],
    });
    const assessment = assess(
      report({
        requestedTransports: ['DEVK900101'],
        scopeTransports: ['DEVK900101'],
        descriptors: ['.adt/objects/PROG/zdemo_incl_01.prog.adt.json'],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZDEMO_INCL_01',
            objFunc: 'K',
            sourceTransport: 'DEVK900101',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved',
            object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
            sourceTransport: 'DEVK900101',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'PROG',
              name: 'ZDEMO_INCL_01',
            },
          },
        ],
      }),
      [includeDescriptor],
      evidence({ [abap]: hashA, [xml]: hashA }),
    );
    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([]);
  });

  it('maps a raw PROG/I inventory owner to the same materialized include descriptor', () => {
    const abap = 'src/zdemo_incl_01.prog.abap';
    const xml = 'src/zdemo_incl_01.prog.xml';
    const includeDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/PROG/ZDEMO_INCL_01',
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZDEMO_INCL_01',
      },
      ownedFiles: [
        { path: abap, hash: hashA, role: 'source', sourceComponent: 'main' },
        { path: xml, hash: hashA, role: 'metadata' },
      ],
    });
    const assessment = assess(
      report({
        requestedTransports: ['DEVK900101'],
        scopeTransports: ['DEVK900101'],
        descriptors: ['.adt/objects/PROG/zdemo_incl_01.prog.adt.json'],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZDEMO_INCL_01',
            objFunc: 'K',
            sourceTransport: 'DEVK900101',
          },
        ],
        inventoryResolutions: [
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
        ],
      }),
      [includeDescriptor],
      evidence({ [abap]: hashA, [xml]: hashA }),
    );
    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([]);
  });

  it('accepts unresolved inventory resolutions and classifies them as typed omissions', () => {
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZPROG_F01',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'unresolved',
            object: {
              pgmid: 'LIMU',
              type: 'REPS',
              name: 'ZPROG_F01',
            },
            sourceTransport: 'DEVK900001',
            diagnostic: {
              code: 'REPS_SOURCE_OWNER_UNRESOLVED',
              message: 'The source owner cannot be established.',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.status).toBe('partial');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([
      {
        object: 'LIMU/REPS/ZPROG_F01',
        component: 'object',
        diagnostic: 'REPS_SOURCE_OWNER_UNRESOLVED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('accepts unresolved FUNC owner resolutions and classifies them as typed omissions', () => {
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'FUNC',
            name: 'ZFM_CLEAN_CORE_CALC',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'unresolved',
            object: {
              pgmid: 'LIMU',
              type: 'FUNC',
              name: 'ZFM_CLEAN_CORE_CALC',
            },
            sourceTransport: 'DEVK900001',
            diagnostic: {
              code: 'FUNC_SOURCE_OWNER_UNRESOLVED',
              message:
                'Neither the function-module URI nor the ADT quick search identifies the owning function group for the FUNC row; the function module may be deleted from its group.',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.status).toBe('partial');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([
      {
        object: 'LIMU/FUNC/ZFM_CLEAN_CORE_CALC',
        component: 'object',
        diagnostic: 'FUNC_SOURCE_OWNER_UNRESOLVED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it.each([
    {
      pgmid: 'R3TR',
      type: 'RULE',
      name: 'Z_MIG_RULE',
      diagnostic: 'DMC_MIGRATION_OBJECT_UNSUPPORTED',
    },
    {
      pgmid: 'R3TR',
      type: 'MC02',
      name: 'Z_MIG_MC_OBJECT',
      diagnostic: 'DMC_MIGRATION_OBJECT_UNSUPPORTED',
    },
    {
      pgmid: 'LIMU',
      type: 'WAPP',
      name: 'Z_UI5_APP                     MANIFEST.JSON',
      diagnostic: 'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
    },
  ] as const)(
    'classifies an unresolved $pgmid/$type row as a typed $diagnostic omission',
    ({ pgmid, type, name, diagnostic }) => {
      const assessment = assess(
        report({
          inventory: [
            {
              pgmid,
              type,
              name,
              objFunc: 'K',
              sourceTransport: 'DEVK900001',
            },
          ],
          inventoryResolutions: [
            {
              outcome: 'unresolved',
              object: { pgmid, type, name },
              sourceTransport: 'DEVK900001',
              diagnostic: {
                code: diagnostic,
                message: 'The row has no evidenced source boundary.',
              },
            },
          ],
        }),
        [],
        evidence({}),
      );

      expect(assessment.status).toBe('partial');
      expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
      expect(assessment.omissions).toEqual([
        {
          object: `${pgmid}/${type}/${name}`,
          component: 'object',
          diagnostic,
          sourceTransport: 'DEVK900001',
        },
      ]);
    },
  );

  it('maps an owner-resolved LIMU FUNC row onto its R3TR/FUGR descriptor identity', () => {
    // A LIMU FUNC leaf resolved through inventoryResolutions to its R3TR FUGR
    // owner is covered as soon as the owner descriptor materializes: the
    // function-module leaf is not an independent repository object.
    const fugrMetadata = 'src/zfg_clean_core.fugr.xml';
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'FUNC',
            name: 'ZFM_CLEAN_CORE_CALC',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: {
              pgmid: 'LIMU',
              type: 'FUNC',
              name: 'ZFM_CLEAN_CORE_CALC',
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'FUGR',
              name: 'ZFG_CLEAN_CORE',
            },
          },
        ],
      }),
      [
        descriptor({
          identity: {
            canonical: 'R3TR/FUGR/ZFG_CLEAN_CORE',
            pgmid: 'R3TR',
            type: 'FUGR',
            name: 'ZFG_CLEAN_CORE',
          },
          ownedFiles: [{ path: fugrMetadata, hash: hashA, role: 'metadata' }],
        }),
      ],
      evidence({ [fugrMetadata]: hashA }),
    );

    expect(assessment.status).toBe('complete');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([]);
  });

  it.each([
    { pgmid: 'R3TR', type: 'TABU', name: 'ZCUSTOMIZING_TABLE' },
    { pgmid: 'R3TR', type: 'CDAT', name: 'ZVIEW_CLUSTER' },
    { pgmid: 'LIMU', type: 'ADIR', name: 'R3TRPROGZPROGRAM' },
  ] as const)(
    'excludes evidence-backed non-source $pgmid/$type inventory rows from source coverage gaps',
    ({ pgmid, type, name }) => {
      const assessment = assess(
        report({
          inventory: [
            {
              pgmid,
              type,
              name,
              objFunc: 'K',
              sourceTransport: 'DEVK900001',
            },
          ],
          inventoryResolutions: [
            {
              outcome: 'non-source',
              object: { pgmid, type, name },
              sourceTransport: 'DEVK900001',
            },
          ],
        }),
        [],
        evidence({}),
      );

      expect(assessment.status).toBe('complete');
      expect(assessment.inventory).toEqual({ entries: 0, mapped: 0 });
      expect(assessment.omissions).toEqual([]);
    },
  );

  it('keeps unresolved and ordinary unmapped rows as gaps beside non-source exclusions', () => {
    const nonSource = {
      pgmid: 'R3TR',
      type: 'TABU',
      name: 'ZCUSTOMIZING_TABLE',
    } as const;
    const assessment = assess(
      report({
        inventory: [
          {
            ...nonSource,
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZPROG_F01',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'Z_UNMAPPED',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'non-source',
            object: nonSource,
            sourceTransport: 'DEVK900001',
          },
          {
            outcome: 'unresolved',
            object: {
              pgmid: 'LIMU',
              type: 'REPS',
              name: 'ZPROG_F01',
            },
            sourceTransport: 'DEVK900001',
            diagnostic: {
              code: 'REPS_SOURCE_OWNER_UNRESOLVED',
              message: 'The source owner cannot be established.',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.status).toBe('partial');
    expect(assessment.inventory).toEqual({ entries: 2, mapped: 1 });
    expect(assessment.omissions).toEqual([
      {
        object: 'LIMU/REPS/ZPROG_F01',
        component: 'object',
        diagnostic: 'REPS_SOURCE_OWNER_UNRESOLVED',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'R3TR/PROG/Z_UNMAPPED',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('does not duplicate an unresolved omission already carried by the report', () => {
    const diagnostic = {
      code: 'REPS_SOURCE_OWNER_UNRESOLVED',
      message: 'The source owner cannot be established.',
    } as const;
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'REPS',
            name: 'ZPROG_F01',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'unresolved',
            object: {
              pgmid: 'LIMU',
              type: 'REPS',
              name: 'ZPROG_F01',
            },
            sourceTransport: 'DEVK900001',
            diagnostic,
          },
        ],
        skipped: [
          {
            object: 'REPS/ZPROG_F01',
            component: 'object',
            diagnostic: diagnostic.code,
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.status).toBe('partial');
    expect(assessment.inventory).toEqual({ entries: 1, mapped: 1 });
    expect(assessment.omissions).toEqual([
      {
        object: 'REPS/ZPROG_F01',
        component: 'object',
        diagnostic: diagnostic.code,
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('maps sibling leaves of a skipped owner as skipped instead of unmapped', () => {
    // In --base --partial mode no omitted descriptor is written to disk, and
    // only the winning CTS leaf carries the report skip row. Sibling leaves
    // that deduplicated onto the same repository owner (LIMU CLSD +
    // LIMU CINC of one class) must inherit the skip through their resolved
    // owner instead of emitting false COVERAGE_OWNERSHIP_UNMAPPED findings.
    const assessment = assess(
      report({
        mode: 'base',
        descriptors: [],
        skipped: [
          {
            object: 'CINC/ZCL_SCOPE_DEMO===CCIMP',
            component: 'object',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'CLSD',
            name: 'ZCL_SCOPE_DEMO',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'LIMU',
            type: 'CINC',
            name: 'ZCL_SCOPE_DEMO===CCIMP',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: {
              pgmid: 'LIMU',
              type: 'CLSD',
              name: 'ZCL_SCOPE_DEMO',
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SCOPE_DEMO',
            },
          },
          {
            outcome: 'resolved' as const,
            object: {
              pgmid: 'LIMU',
              type: 'CINC',
              name: 'ZCL_SCOPE_DEMO===CCIMP',
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SCOPE_DEMO',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.inventory).toEqual({ entries: 2, mapped: 2 });
    expect(assessment.omissions).toEqual([
      {
        object: 'CINC/ZCL_SCOPE_DEMO===CCIMP',
        component: 'object',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('keeps ambiguous skipped-owner matches unmapped instead of inventing coverage', () => {
    // A skipped row whose leaf keys match resolutions reporting two
    // different repository owners cannot inherit a skip: the leaves stay
    // unmapped rather than being covered by an ambiguous owner.
    const assessment = assess(
      report({
        mode: 'base',
        descriptors: [],
        skipped: [
          {
            object: 'CINC/ZCL_AMBIGUOUS',
            component: 'object',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'CINC',
            name: 'ZCL_AMBIGUOUS',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'CINC', name: 'ZCL_AMBIGUOUS' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_OWNER_ONE',
            },
          },
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'R3TR', type: 'CINC', name: 'ZCL_AMBIGUOUS' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_OWNER_TWO',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.inventory).toEqual({ entries: 1, mapped: 0 });
    expect(assessment.omissions).toEqual([
      {
        object: 'CINC/ZCL_AMBIGUOUS',
        component: 'object',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'LIMU/CINC/ZCL_AMBIGUOUS',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('does not let a skipped FUNC leaf mask sibling FUNC leaves or the group', () => {
    // LIMU FUNC leaves stay independent manifest entries even though their
    // resolution reports the owning R3TR FUGR group: a skipped FUNC/FM1
    // must not cover FUNC/FM2 or the R3TR FUGR row itself.
    const assessment = assess(
      report({
        mode: 'base',
        descriptors: [],
        skipped: [
          {
            object: 'FUNC/ZFM_DEMO_CALC_1',
            component: 'object',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'FUNC',
            name: 'ZFM_DEMO_CALC_2',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'R3TR',
            type: 'FUGR',
            name: 'ZFG_DEMO',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'FUNC', name: 'ZFM_DEMO_CALC_1' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'FUGR',
              name: 'ZFG_DEMO',
            },
          },
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'FUNC', name: 'ZFM_DEMO_CALC_2' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'FUGR',
              name: 'ZFG_DEMO',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.inventory).toEqual({ entries: 2, mapped: 0 });
    expect(assessment.omissions).toEqual([
      {
        object: 'FUNC/ZFM_DEMO_CALC_1',
        component: 'object',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'LIMU/FUNC/ZFM_DEMO_CALC_2',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'R3TR/FUGR/ZFG_DEMO',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('does not let a companion-only component skip mask a missing class descriptor', () => {
    // A `definitions`-component skip sits next to a materialized `main`:
    // it must not cover the repository owner, so a genuinely missing class
    // descriptor stays an unmapped finding.
    const assessment = assess(
      report({
        mode: 'base',
        descriptors: [],
        skipped: [
          {
            object: 'CLSD/ZCL_COMPANION',
            component: 'definitions',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'CLSD',
            name: 'ZCL_COMPANION',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'CLSD', name: 'ZCL_COMPANION' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_COMPANION',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.inventory).toEqual({ entries: 1, mapped: 0 });
    expect(assessment.omissions).toEqual([
      {
        object: 'CLSD/ZCL_COMPANION',
        component: 'definitions',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'LIMU/CLSD/ZCL_COMPANION',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('still covers sibling leaves through a main-component skip', () => {
    // `main` is a whole-object skip level: a `main` skip on the winning
    // CINC leaf covers the sibling LIMU CLSD leaf exactly like an `object`
    // skip does.
    const assessment = assess(
      report({
        mode: 'base',
        descriptors: [],
        skipped: [
          {
            object: 'CINC/ZCL_SCOPE_DEMO===CCIMP',
            component: 'main',
            diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'CLSD',
            name: 'ZCL_SCOPE_DEMO',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'LIMU',
            type: 'CINC',
            name: 'ZCL_SCOPE_DEMO===CCIMP',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved' as const,
            object: { pgmid: 'LIMU', type: 'CLSD', name: 'ZCL_SCOPE_DEMO' },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SCOPE_DEMO',
            },
          },
          {
            outcome: 'resolved' as const,
            object: {
              pgmid: 'LIMU',
              type: 'CINC',
              name: 'ZCL_SCOPE_DEMO===CCIMP',
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SCOPE_DEMO',
            },
          },
        ],
      }),
      [],
      evidence({}),
    );

    expect(assessment.inventory).toEqual({ entries: 2, mapped: 2 });
    expect(assessment.omissions).toEqual([
      {
        object: 'CINC/ZCL_SCOPE_DEMO===CCIMP',
        component: 'main',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('keeps true omissions partial while derived rows remain visible caveats', () => {
    const derived = [
      {
        object: 'CLAS/ZCL_OTHER',
        component: 'macros',
        diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
        sourceTransport: 'DEVK900001',
      },
    ];
    const assessment = assess(
      report({
        skipped: [
          {
            object: 'CLAS/Z_UNAVAILABLE',
            component: 'object',
            diagnostic: 'OBJECT_METADATA_LOAD_FAILED',
            sourceTransport: 'DEVK900001',
          },
        ],
        derived,
        absentObjects: ['R3TR/CLAS/Z_ABSENT'],
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'CLAS',
            name: 'ZCL_SAMPLE',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
          {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'Z_UNMAPPED',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      [descriptor()],
      evidence({
        [source]: hashA,
        [metadata]: hashA,
        [companion]: hashB,
      }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.omissions).toEqual([
      {
        object: 'R3TR/CLAS/Z_ABSENT',
        component: 'object',
        diagnostic: 'COVERAGE_ABSENT_OBJECT',
      },
      {
        object: 'CLAS/Z_UNAVAILABLE',
        component: 'object',
        diagnostic: 'OBJECT_METADATA_LOAD_FAILED',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'R3TR/PROG/Z_UNMAPPED',
        component: 'object',
        diagnostic: 'COVERAGE_OWNERSHIP_UNMAPPED',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'locals-imp',
        diagnostic: 'COVERAGE_FILE_DIVERGED',
      },
    ]);
    expect(assessment.derived).toEqual(derived);
  });

  it('exposes metadata snapshot caveats separately while preventing complete exact coverage', () => {
    const path = 'src/zdoma_snapshot.doma.xml';
    const caveat = {
      object: 'DOMA/ZDOMA_SNAPSHOT',
      component: 'metadata',
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      sourceTransport: 'DEVK900001',
    };
    const domaDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/DOMA/ZDOMA_SNAPSHOT',
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_SNAPSHOT',
      },
      ownedFiles: [{ path, hash: hashA, role: 'metadata' }],
    });
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'DOMA',
            name: 'ZDOMA_SNAPSHOT',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        caveats: [caveat],
      }),
      [domaDescriptor],
      evidence({ [path]: hashA }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.sourceExactness).toBe('inexact');
    expect(assessment.omissions).toEqual([]);
    expect(assessment.caveats).toEqual([caveat]);
    expect(assessment.files.unverified).toEqual([]);
  });

  it('prevents exact complete coverage from descriptor caveats even when a stale report has none', () => {
    const path = 'src/zdoma_snapshot.doma.xml';
    const descriptorCaveat = {
      component: 'metadata',
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      sourceTransport: 'DEVK900001',
    };
    const domaDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/DOMA/ZDOMA_SNAPSHOT',
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_SNAPSHOT',
      },
      ownedFiles: [{ path, hash: hashA, role: 'metadata' }],
      caveats: [descriptorCaveat],
    });
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'DOMA',
            name: 'ZDOMA_SNAPSHOT',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      [domaDescriptor],
      evidence({ [path]: hashA }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.sourceExactness).toBe('inexact');
    expect(assessment.caveats).toEqual([
      {
        object: 'DOMA/ZDOMA_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(assessment.files.acquired).toEqual([path]);
  });

  it('does not duplicate caveat rows already present as report-level evidence', () => {
    const path = 'src/zdoma_snapshot.doma.xml';
    const caveat = {
      object: 'DOMA/ZDOMA_SNAPSHOT',
      component: 'metadata',
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      sourceTransport: 'DEVK900001',
    };
    const domaDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/DOMA/ZDOMA_SNAPSHOT',
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_SNAPSHOT',
      },
      ownedFiles: [{ path, hash: hashA, role: 'metadata' }],
      caveats: [
        {
          component: 'metadata',
          diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
          sourceTransport: 'DEVK900001',
        },
      ],
    });
    const assessment = assess(
      report({
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'DOMA',
            name: 'ZDOMA_SNAPSHOT',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
        caveats: [caveat],
      }),
      [domaDescriptor],
      evidence({ [path]: hashA }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.sourceExactness).toBe('inexact');
    expect(assessment.caveats).toEqual([caveat]);
  });

  it('keeps indexed-only exactness but forces partial when descriptors carry caveats', () => {
    const path = 'src/zdoma_snapshot.doma.xml';
    const domaDescriptor = descriptor({
      identity: {
        canonical: 'R3TR/DOMA/ZDOMA_SNAPSHOT',
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_SNAPSHOT',
      },
      ownedFiles: [{ path, hash: hashA, role: 'metadata' }],
      caveats: [
        {
          component: 'metadata',
          diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
          sourceTransport: 'DEVK900001',
        },
      ],
    });
    const assessment = assess(
      report({
        indexedOnly: true,
        inventory: [
          {
            pgmid: 'R3TR',
            type: 'DOMA',
            name: 'ZDOMA_SNAPSHOT',
            objFunc: 'K',
            sourceTransport: 'DEVK900001',
          },
        ],
      }),
      [domaDescriptor],
      evidence({}),
    );
    expect(assessment.omissions).toEqual([]);
    expect(assessment.status).toBe('partial');
    expect(assessment.sourceExactness).toBe('indexed-only');
    expect(assessment.caveats).toEqual([
      {
        object: 'DOMA/ZDOMA_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('resolves unknown reports to explicit unknown instead of completeness', () => {
    for (const [reason, value] of [
      ['missing-report', undefined],
      ['unsupported-report', null],
      ['unsupported-report', {}],
      ['unsupported-report', { ...report(), schemaVersion: 2 }],
      ['unsupported-report', { ...report(), coverageVersion: 2 }],
      ['unsupported-report', 'report'],
    ] as const) {
      const assessment = assessFlowCheckoutCoverage({
        report: value,
        descriptors: [],
        fileEvidence: evidence(),
      });
      expect(assessment.status).toBe('unknown');
      if (assessment.status !== 'unknown') throw new Error('narrowing');
      expect(assessment.reason).toBe(reason);
    }
  });

  it('keeps verified absence partial as a typed file divergence omission', () => {
    const assessment = assess(
      report(),
      [descriptor()],
      evidence({
        [source]: hashA,
        [metadata]: null,
        [companion]: hashA,
      }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.files.deleted).toEqual([metadata]);
    expect(assessment.omissions).toEqual([
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'metadata',
        diagnostic: 'COVERAGE_FILE_DIVERGED',
      },
    ]);
  });

  it('classifies verified absence and divergence instead of failing the assessment', () => {
    const assessment = assess(
      report(),
      [descriptor()],
      evidence({
        [source]: hashA,
        [metadata]: null,
        [companion]: hashB,
      }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.files.acquired).toEqual([source]);
    expect(assessment.files.deleted).toEqual([metadata]);
    expect(assessment.files.diverged).toEqual([companion]);
    expect(assessment.files.unverified).toEqual([]);
    expect(assessment.omissions).toEqual([
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'locals-imp',
        diagnostic: 'COVERAGE_FILE_DIVERGED',
      },
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'metadata',
        diagnostic: 'COVERAGE_FILE_DIVERGED',
      },
    ]);
  });

  it('reports owned files without caller evidence as unverified', () => {
    const assessment = assess(
      report(),
      [descriptor()],
      evidence({ [source]: hashA }),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.files.unverified).toEqual([companion, metadata]);
    expect(assessment.sourceExactness).toBe('unverified');
  });

  it('keeps indexed-only assessments without demanding source evidence', () => {
    const assessment = assess(
      report({ indexedOnly: true, inventory: [] }),
      [descriptor()],
      evidence({}),
    );
    expect(assessment.status).toBe('partial');
    expect(assessment.sourceExactness).toBe('indexed-only');
    expect(assessment.files.unverified).toEqual([]);
  });

  it('keeps duplicate ownership and unsafe paths as validation failures', () => {
    const duplicate = descriptor();
    duplicate.ownedFiles.push({
      path: metadata.toUpperCase(),
      hash: hashA,
      role: 'metadata',
    });
    expect(() => assess(report(), [duplicate])).toThrow(/path/i);
    const outside = descriptor();
    (outside.ownedFiles[0] as { path: string }).path = '../outside';
    expect(() => assess(report(), [outside])).toThrow();
  });

  it('assesses the same inputs identically', () => {
    expect(assess()).toEqual(assess());
  });
});
