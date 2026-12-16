import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { abapgitFormatPlugin } from '../src/lib/format-plugin.ts';

describe('abapGit format materialization', () => {
  it('materializes every supported CDS and RAP source type in its abapGit layout', async () => {
    const sourceTypes = [
      ['BDEF', 'abdl'],
      ['DCLS', 'acds'],
      ['DDLS', 'acds'],
      ['DDLX', 'acds'],
      ['DRAS', 'acds'],
      ['DRTY', 'acds'],
      ['DSFD', 'acds'],
      ['DTDC', 'acds'],
      ['DTEB', 'acds'],
      ['DTIX', 'acds'],
      ['DTSC', 'acds'],
      ['SRVD', 'acds'],
    ] as const;

    for (const [objectType, sourceExtension] of sourceTypes) {
      const objectName = `Z_FIXTURE_${objectType}`;
      const source = `define ${objectType.toLowerCase()} ${objectName}.`;
      const result = await abapgitFormatPlugin.materialize!({
        object: {
          name: objectName,
          description: `${objectType} fixture`,
          originalLanguage: 'EN',
        },
        objectType,
        packagePath: ['ZROOT'],
        sources: { main: source },
      });

      const suffix = objectType.toLowerCase();
      assert.deepStrictEqual(
        result.files.map((file) => file.path),
        [
          `src/z_fixture_${suffix}.${suffix}.${sourceExtension}`,
          `src/z_fixture_${suffix}.${suffix}.json`,
        ],
      );
      assert.strictEqual(result.files[0]?.content, source);
    }
  });

  it('materializes every supported CDS and RAP metadata-only type in its abapGit layout', async () => {
    const desd = await abapgitFormatPlugin.materialize!({
      object: {
        name: 'Z_FIXTURE_DESD',
        description: 'DESD fixture',
        originalLanguage: 'EN',
      },
      objectType: 'DESD',
      packagePath: ['ZROOT'],
    });
    assert.deepStrictEqual(
      desd.files.map((file) => file.path),
      ['src/z_fixture_desd.desd.json'],
    );

    const dsfiDefinition = {
      formatVersion: '1' as const,
      header: { description: 'DSFI fixture', originalLanguage: 'en' },
      scalarFunctionName: 'Z_FIXTURE_DSFI',
      engine: 'analyticalEngine' as const,
    };
    const dsfi = await abapgitFormatPlugin.materialize!({
      object: {
        name: 'Z_FIXTURE_DSFI',
        getSource: async () => dsfiDefinition,
      },
      objectType: 'DSFI',
      packagePath: ['ZROOT'],
    });
    assert.deepStrictEqual(
      dsfi.files.map((file) => file.path),
      ['src/z_fixture_dsfi.dsfi.json'],
    );
    assert.deepStrictEqual(JSON.parse(dsfi.files[0]!.content), dsfiDefinition);

    const srvb = await abapgitFormatPlugin.materialize!({
      object: { name: 'Z_FIXTURE_SRVB' },
      objectType: 'SRVB',
      packagePath: ['ZROOT'],
    });
    assert.deepStrictEqual(
      srvb.files.map((file) => file.path),
      ['src/z_fixture_srvb.srvb.xml'],
    );
  });

  it('materializes an explicit historical interface source without reading ADT', async () => {
    const object = {
      name: 'ZIF_FLOW_EXAMPLE',
      description: 'Flow example',
      dataSync: {
        name: 'ZIF_FLOW_EXAMPLE',
        description: 'Flow example',
        language: 'EN',
      },
      getSource: async () => {
        throw new Error('mutable source must not be read');
      },
    };

    const result = await abapgitFormatPlugin.materialize!({
      object,
      objectType: 'INTF',
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      sources: { main: 'interface zif_flow_example public.' },
      formatOptions: { folderLogic: 'prefix' },
    });

    assert.deepStrictEqual(
      result.files.map((file) => ({
        path: file.path,
        role: file.role,
        sourceComponent:
          file.role === 'source' ? file.sourceComponent : undefined,
      })),
      [
        {
          path: 'src/feature/zif_flow_example.intf.abap',
          role: 'source',
          sourceComponent: 'main',
        },
        {
          path: 'src/feature/zif_flow_example.intf.xml',
          role: 'metadata',
          sourceComponent: undefined,
        },
      ],
    );
    assert.strictEqual(
      result.files[0]?.content,
      'interface zif_flow_example public.',
    );
  });

  it('materializes separate function module sources in a function group', async () => {
    const fm21 = 'function zfm_py_lean_paymedium_event_21.';
    const fm41 = 'function zfm_py_lean_paymedium_event_41.';
    const result = await abapgitFormatPlugin.materialize!({
      object: {
        name: 'ZFG_PY_LEAN',
        description: 'Payment medium events',
        dataSync: {
          name: 'ZFG_PY_LEAN',
          description: 'Payment medium events',
          fixPointArithmetic: false,
        },
        getSource: async () => {
          throw new Error('TOP source must not be read');
        },
      },
      objectType: 'FUGR',
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      sources: {
        zfm_py_lean_paymedium_event_21: fm21,
        zfm_py_lean_paymedium_event_41: fm41,
      },
      formatOptions: { folderLogic: 'prefix' },
    });

    assert.deepStrictEqual(
      result.files
        .filter(({ path }) => path.includes('.fugr.zfm_'))
        .map((file) => ({
          path: file.path,
          sourceComponent:
            file.role === 'source' ? file.sourceComponent : undefined,
          content: file.content,
        })),
      [
        {
          path: 'src/feature/zfg_py_lean.fugr.zfm_py_lean_paymedium_event_21.abap',
          sourceComponent: 'zfm_py_lean_paymedium_event_21',
          content: fm21,
        },
        {
          path: 'src/feature/zfg_py_lean.fugr.zfm_py_lean_paymedium_event_41.abap',
          sourceComponent: 'zfm_py_lean_paymedium_event_41',
          content: fm41,
        },
      ],
    );
  });

  it('materializes only supplied class components with deterministic paths', async () => {
    const object = {
      name: 'ZCL_FLOW_EXAMPLE',
      description: 'Flow example',
      dataSync: {
        name: 'ZCL_FLOW_EXAMPLE',
        description: 'Flow example',
        language: 'EN',
        include: [
          { includeType: 'main' },
          { includeType: 'definitions' },
          { includeType: 'testclasses' },
        ],
      },
      getIncludeSource: async () => {
        throw new Error('mutable source must not be read');
      },
    };

    const result = await abapgitFormatPlugin.materialize!({
      object,
      objectType: 'CLAS',
      packagePath: ['ZROOT'],
      sources: {
        main: 'class zcl_flow_example definition.',
        definitions: 'class lcl_helper definition.',
      },
      formatOptions: { folderLogic: 'prefix' },
    });

    assert.deepStrictEqual(
      result.files.map((file) => ({
        path: file.path,
        role: file.role,
        sourceComponent:
          file.role === 'source' ? file.sourceComponent : undefined,
      })),
      [
        {
          path: 'src/zcl_flow_example.clas.abap',
          role: 'source',
          sourceComponent: 'main',
        },
        {
          path: 'src/zcl_flow_example.clas.locals_def.abap',
          role: 'source',
          sourceComponent: 'definitions',
        },
        {
          path: 'src/zcl_flow_example.clas.xml',
          role: 'metadata',
          sourceComponent: undefined,
        },
      ],
    );
    assert.ok(result.files.every(({ path }) => !path.includes('testclasses')));
  });

  it('materializes exact PROG/PX text-pool payloads byte-faithfully in AFF mode', async () => {
    const symbols = '@MaxLength:20\r\n001=Hello, sanitized world!';
    const selections = 'P_FLAG =?Sanitized flag\r\n\r\nS_DATE =?Sanitized date';
    const headings = 'listHeader=Sanitized header\r\n\r\ncolumnHeader_1=One';
    const result = await abapgitFormatPlugin.materialize!({
      object: { name: 'ZTEXTPOOL_AFF', textLanguage: 'EN' },
      objectType: 'PROG/PX',
      packagePath: ['ZROOT'],
      sources: { symbols, selections, headings },
      formatOptions: { folderLogic: 'prefix', format: 'aff' },
    });

    assert.deepStrictEqual(
      result.files.map((file) => ({
        path: file.path,
        role: file.role,
        sourceComponent:
          file.role === 'source' ? file.sourceComponent : undefined,
      })),
      [
        {
          path: 'src/ztextpool_aff.prog.headings.en.properties',
          role: 'source',
          sourceComponent: 'headings',
        },
        {
          path: 'src/ztextpool_aff.prog.selections.en.properties',
          role: 'source',
          sourceComponent: 'selections',
        },
        {
          path: 'src/ztextpool_aff.prog.texts.en.properties',
          role: 'source',
          sourceComponent: 'symbols',
        },
      ],
    );
    assert.deepStrictEqual(
      result.files.map((file) => file.content),
      [headings, selections, symbols],
    );
    assert.ok(result.files.every((file) => file.role === 'source'));
  });

  it('encodes namespaced PROG/PX object names in AFF filename form', async () => {
    const result = await abapgitFormatPlugin.materialize!({
      object: { name: '/NMSPC/ZTEXTPOOL', textLanguage: 'EN' },
      objectType: 'PROG/PX',
      packagePath: ['ZROOT'],
      sources: { symbols: '@MaxLength:1\r\n001=X' },
      formatOptions: { folderLogic: 'prefix', format: 'aff' },
    });

    assert.deepStrictEqual(
      result.files.map((file) => file.path),
      ['src/(nmspc)ztextpool.prog.texts.en.properties'],
    );
  });

  it('rejects metadata languages outside the validated AFF two-letter filename shape', async () => {
    await assert.rejects(
      abapgitFormatPlugin.materialize!({
        object: { name: 'ZTEXTPOOL_LANG', textLanguage: 'ENG' },
        objectType: 'PROG/PX',
        packagePath: ['ZROOT'],
        sources: { symbols: '@MaxLength:1\r\n001=X' },
        formatOptions: { folderLogic: 'prefix', format: 'aff' },
      }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });

  it('rejects PROG/PX text pools in legacy mode instead of guessing TPOOL', async () => {
    await assert.rejects(
      abapgitFormatPlugin.materialize!({
        object: { name: 'ZTEXTPOOL_LEGACY', textLanguage: 'EN' },
        objectType: 'PROG/PX',
        packagePath: ['ZROOT'],
        sources: { symbols: '@MaxLength:1\r\n001=X' },
        formatOptions: { format: 'legacy' },
      }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED' &&
        error.message.includes('legacy TPOOL'),
    );
  });

  it('rejects unsupported object types without producing a partial tree', async () => {
    await assert.rejects(
      abapgitFormatPlugin.materialize!({
        object: { name: 'ZUNKNOWN', dataSync: {} },
        objectType: 'UNKNOWN',
        packagePath: ['ZROOT'],
        sources: { main: 'source' },
      }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_OBJECT_TYPE_UNSUPPORTED',
    );
  });

  it('does not forward preserved clas xml when symbols is explicitly provided', async () => {
    const result = await abapgitFormatPlugin.materialize!({
      object: {
        name: 'ZCL_DEMO_TEXT',
        dataSync: {
          name: 'ZCL_DEMO_TEXT',
          language: 'EN',
          description: 'Demo class',
          include: [{ includeType: 'main' }],
        },
      },
      objectType: 'CLAS',
      packagePath: ['ZPACKAGE'],
      sources: {
        main: 'CLASS zcl_demo_text DEFINITION PUBLIC.\nENDCLASS.\n',
        symbols: '',
      },
      formatOptions: {
        preservedClasXml: '<abapGit version="v1.0.0"',
      },
    });
    const xml = result.files.find((file) => file.path.endsWith('.clas.xml'));
    assert.ok(xml, 'expected a .clas.xml file');
    assert.ok(!xml.content.includes('<TPOOL>'));
  });
});
