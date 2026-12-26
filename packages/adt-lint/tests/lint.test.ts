import { describe, expect, it } from 'vitest';
import {
  buildPreset,
  detectMethodBoundary,
  extractDependencies,
  lintAndFix,
  lintArtifactFilename,
  lintSource,
  listRules,
  stripToPublicApi,
} from '../src';

describe('adt-lint', () => {
  it('lintSource reports diagnostics', () => {
    const diagnostics = lintSource('report zfoo.');
    expect(diagnostics.some((d) => d.key === 'keyword_case')).toBe(true);
  });

  it('lintArtifactFilename maps object types to abaplint artifact names', () => {
    expect(
      lintArtifactFilename({ objectName: 'ZCL_X', objectType: 'CLAS' }),
    ).toBe('zcl_x.clas.abap');
    expect(
      lintArtifactFilename({ objectName: 'ZIF_X', objectType: 'INTF' }),
    ).toBe('zif_x.intf.abap');
    expect(
      lintArtifactFilename({ objectName: 'ZREP', objectType: 'PROG' }),
    ).toBe('zrep.prog.abap');
    // Unknown types fall back to a program artifact so parser gates still fire.
    expect(
      lintArtifactFilename({ objectName: 'ZTAB', objectType: 'TABL' }),
    ).toBe('ztab.prog.abap');
    // Namespaces are encoded the way abaplint expects in artifact filenames.
    expect(
      lintArtifactFilename({ objectName: '/FOO/BAR', objectType: 'CLAS' }),
    ).toBe('#foo#bar.clas.abap');
  });

  it('lintArtifactFilename infers the type from the resolved object URI', () => {
    expect(
      lintArtifactFilename({
        objectName: 'ZCL_X',
        objectUri: '/sap/bc/adt/oo/classes/zcl_x',
      }),
    ).toBe('zcl_x.clas.abap');
    expect(
      lintArtifactFilename({
        objectName: 'ZIF_X',
        objectUri: '/sap/bc/adt/oo/interfaces/zif_x',
      }),
    ).toBe('zif_x.intf.abap');
    expect(
      lintArtifactFilename({
        objectName: 'ZREP',
        objectUri: '/sap/bc/adt/programs/programs/zrep',
      }),
    ).toBe('zrep.prog.abap');
  });

  it('lintSource fires parser_error for artifact filenames but not bare <name>.abap', () => {
    const broken = 'CLASS zcl_x DEFINITION.\nENDCLASS.\n@@@garbage###\n';
    const blocking = (filename: string) =>
      lintSource(broken, { filename }).filter((d) =>
        ['parser_error', 'cloud_types', 'strict_sql'].includes(d.key),
      );
    // Pre-fix behavior evidence: a bare <objectName>.abap input is not parsed
    // as an object artifact, so no blocking diagnostic can fire.
    expect(blocking('zcl_x.abap')).toHaveLength(0);
    // The mapped artifact filename parses the source and exposes parser errors.
    expect(
      blocking(
        lintArtifactFilename({ objectName: 'ZCL_X', objectType: 'CLAS' }),
      ).some((d) => d.key === 'parser_error'),
    ).toBe(true);
    expect(
      blocking(
        lintArtifactFilename({ objectName: 'ZREP', objectType: 'PROG' }),
      ).some((d) => d.key === 'parser_error'),
    ).toBe(true);
  });

  it('lintAndFix applies auto-fixes', () => {
    const result = lintAndFix('report zfoo.');
    expect(result.source).toContain('REPORT zfoo.');
  });

  it('listRules returns cloud_types with enabled flag', () => {
    const rules = listRules({ systemType: 'btp' });
    const cloud = rules.find((r) => r.key === 'cloud_types');
    expect(cloud?.enabled).toBe(true);
  });

  it('buildPreset disables cloud_types for onpremise', () => {
    const preset = buildPreset('onpremise') as {
      rules?: Record<string, unknown>;
    };
    expect(preset.rules?.cloud_types).toBeUndefined();
  });

  it('stripToPublicApi strips class implementation and private sections', () => {
    const source = `
CLASS zcl_demo DEFINITION PUBLIC CREATE PUBLIC.
  PUBLIC SECTION.
    METHODS m.
  PRIVATE SECTION.
    DATA mv_i TYPE i.
ENDCLASS.

CLASS zcl_demo IMPLEMENTATION.
  METHOD m.
    mv_i = 1.
  ENDMETHOD.
ENDCLASS.
`;

    const result = stripToPublicApi(source, 'CLAS');
    expect(result.fallback).toBe(false);
    expect(result.source).toContain('PUBLIC SECTION.');
    expect(result.source).not.toContain('PRIVATE SECTION.');
    expect(result.source).not.toContain('CLASS zcl_demo IMPLEMENTATION');
  });

  it('extractDependencies finds custom symbols', () => {
    const source = `
CLASS zcl_demo DEFINITION PUBLIC CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES zif_contract.
ENDCLASS.
CLASS zcl_demo IMPLEMENTATION.
  METHOD run.
    DATA lo_dep TYPE REF TO zcl_dep.
    lo_dep = NEW zcl_dep( ).
    lo_dep->do( ).
    zcl_static=>call( ).
  ENDMETHOD.
ENDCLASS.
`;
    const deps = extractDependencies(source);
    expect(deps).toEqual(
      expect.arrayContaining(['ZCL_DEP', 'ZCL_STATIC', 'ZIF_CONTRACT']),
    );
  });

  it('detectMethodBoundary finds method boundaries', () => {
    const source = `
CLASS zcl_demo IMPLEMENTATION.
  METHOD run.
    WRITE 'X'.
  ENDMETHOD.
ENDCLASS.
`;
    const boundary = detectMethodBoundary(source, 'run');
    expect(boundary).toEqual({ startLine: 3, endLine: 5 });
  });

  it('detectMethodBoundary handles inline comments', () => {
    const source = `
CLASS zcl_demo IMPLEMENTATION.
  METHOD run. " entry point
    WRITE 'X'.
  ENDMETHOD. " run
ENDCLASS.
`;
    const boundary = detectMethodBoundary(source, 'run');
    expect(boundary).toEqual({ startLine: 3, endLine: 5 });
  });

  it('detectMethodBoundary returns null for ambiguous matches', () => {
    const source = `
CLASS zcl_demo IMPLEMENTATION.
  METHOD run.
    WRITE 'X'.
  ENDMETHOD.
ENDCLASS.
CLASS lcl_test IMPLEMENTATION.
  METHOD run.
    WRITE 'Y'.
  ENDMETHOD.
ENDCLASS.
`;
    const boundary = detectMethodBoundary(source, 'run');
    expect(boundary).toBeNull();
  });
});
