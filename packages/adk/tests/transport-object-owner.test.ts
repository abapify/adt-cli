import { describe, expect, it } from 'vitest';
import {
  isFunctionGroupRepsReference,
  resolveClassComponentOwnerName,
  resolveProgramRepresentationType,
} from '../src/objects/cts/transport-object-owner';

describe('resolveClassComponentOwnerName', () => {
  it.each([
    {
      type: 'CPRI',
      wbtype: 'CLAS/OSI',
      name: 'ZCL_VIM_DI3_UTILS',
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'CINC',
      wbtype: 'CLAS/OCN',
      name: `${'ZCL_VIM_DI3_UTILS'.padEnd(30)}CCIMP`,
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'CINC',
      wbtype: 'CLAS/OCN',
      name: 'ZCL_VIM_DI3_WF_BO=============CCIMP',
      owner: 'ZCL_VIM_DI3_WF_BO',
    },
    {
      type: 'CINC',
      wbtype: 'CLAS/OCN',
      name: `${'Z'.repeat(30)}CCIMP`,
      owner: 'Z'.repeat(30),
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: 'ZCL_DEMO->DO_WORK',
      owner: 'ZCL_DEMO',
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: `${'ZCL_DEMO'.padEnd(30)}DO_WORK`,
      owner: 'ZCL_DEMO',
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: 'ZCL_DEMO'.padEnd(30),
      owner: 'ZCL_DEMO',
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: `${'Z'.repeat(29)}->DO_WORK`,
      owner: 'Z'.repeat(29),
    },
  ])(
    'resolves URI-less $type/$wbtype owner from CTS identity',
    ({ type, wbtype, name, owner }) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type,
          wbtype,
          name,
        }),
      ).toBe(owner);
    },
  );

  it('normalizes interleaved equals and JavaScript whitespace in the 30-character CINC owner field', () => {
    const owner = 'ZCL_VIM_DI3_WF_BO';
    const ownerField = `${owner}${'= \t=\u2003  '.repeat(3)}`.slice(0, 30);

    expect(ownerField).toHaveLength(30);
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'CINC',
        wbtype: 'CLAS/OCN',
        name: `${ownerField}CCIMP`,
      }),
    ).toBe(owner);
  });

  it.each(['', `${'= \t\u2003'.repeat(10)}CCIMP`])(
    'returns undefined for an empty or all-padding CINC owner field (%s)',
    (name) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type: 'CINC',
          wbtype: 'CLAS/OCN',
          name,
        }),
      ).toBeUndefined();
    },
  );

  it('rejects a CINC workbench subtype that conflicts with its CTS type', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'CINC',
        wbtype: 'CLAS/OSI',
        name: `${'ZCL_VIM_DI3_UTILS'.padEnd(30)}CCIMP`,
      }),
    ).toBeUndefined();
  });

  it('resolves class-owned REPS from a class URI', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      }),
    ).toBe('ZCL_OWNER');
  });

  it('resolves a namespaced class owner from an encoded URI segment', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/%2fns%2fcl_demo',
      }),
    ).toBe('/NS/CL_DEMO');
  });

  it('rejects a class URI nested under a foreign ADT prefix instead of extracting its name', () => {
    // `/oo/classes/` is owner evidence only directly under the ADT root:
    // a deeper path (another resource family embedding the same suffix)
    // attributes nothing rather than trusting the embedded name.
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/other/oo/classes/zcl_wrong',
      }),
    ).toBeUndefined();
  });

  it.each([
    'https://evil.example/sap/bc/adt/oo/classes/zcl_owner',
    '/sap/bc/adt/oo/classes/zcl_owner/../../../etc/passwd',
    '/sap/bc/adt/oo/classes/%2e%2e/zcl_owner',
  ])(
    'rejects the unsafe class URI %s instead of extracting an owner',
    (uri) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type: 'REPS',
          wbtype: 'CLAS/INC',
          uri,
        }),
      ).toBeUndefined();
    },
  );

  it.each([
    ['..', 'METH'],
    ['.', 'METH'],
    ['../evil->DO_WORK', 'METH'],
    ['..', 'CINC'],
    ['ZCL_A->B', 'CINC'],
    ['ZCL_A->B', 'CLSD'],
  ])(
    'rejects the malformed owner field %s on a %s class part',
    (name, type) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type,
          wbtype: type === 'METH' ? 'CLAS/OM' : 'CLAS/OCN',
          name,
        }),
      ).toBeUndefined();
    },
  );

  it('fails closed when an explicit class URI is unsafe instead of falling back to the name', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'METH',
        wbtype: 'CLAS/OM',
        name: `${'ZCL_SAFE'.padEnd(30)}DO_WORK`,
        uri: 'https://evil.example/sap/bc/adt/oo/classes/zcl_owner',
      }),
    ).toBeUndefined();
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'METH',
        wbtype: 'CLAS/OM',
        name: `${'ZCL_SAFE'.padEnd(30)}DO_WORK`,
        uri: '/sap/bc/adt/functions/groups/zfg/source/main',
      }),
    ).toBeUndefined();
  });

  it('rejects a decoded class identifier that is not a SAP object name', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/z%0Acl_owner',
      }),
    ).toBeUndefined();
  });

  it.each([
    { wbtype: 'CLAS/OSO' },
    { wbtype: 'CLAS/OSP' },
    { wbtype: 'CPRO' },
    { wbtype: 'CLAS' },
    { wbtype: 'CLAS/OC' },
    { wbtype: undefined },
  ])(
    'resolves LIMU CPRO with wbtype $wbtype to its class owner',
    ({ wbtype }) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type: 'CPRO',
          wbtype,
          name: 'ZCL_PROTECTED_DEMO',
        }),
      ).toBe('ZCL_PROTECTED_DEMO');
    },
  );

  it('resolves a namespaced LIMU CPRO row to its namespaced class owner', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'CPRO',
        wbtype: 'CLAS/OSO',
        name: '/NS/CL_PROTECTED_DEMO',
      }),
    ).toBe('/NS/CL_PROTECTED_DEMO');
  });

  it.each(['CLAS/OSU', 'CLAS/OSI', 'CLAS/OM', 'CLAS/OCN', 'PROG/I', 'FUGR/FF'])(
    'rejects the contradictory LIMU CPRO workbench subtype %s',
    (wbtype) => {
      expect(
        resolveClassComponentOwnerName({
          pgmid: 'LIMU',
          type: 'CPRO',
          wbtype,
          name: 'ZCL_PROTECTED_DEMO',
        }),
      ).toBeUndefined();
    },
  );

  it('fails closed when a LIMU CPRO URI names a different class than the CTS owner field', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'CPRO',
        wbtype: 'CLAS/OSO',
        name: 'ZCL_PROTECTED_DEMO',
        uri: '/sap/bc/adt/oo/classes/zcl_other_class',
      }),
    ).toBeUndefined();
  });

  it('fails closed when a LIMU CPRO URI is unsafe instead of falling back to the name', () => {
    expect(
      resolveClassComponentOwnerName({
        pgmid: 'LIMU',
        type: 'CPRO',
        wbtype: 'CLAS/OSO',
        name: 'ZCL_PROTECTED_DEMO',
        uri: 'https://evil.example/sap/bc/adt/oo/classes/zcl_protected_demo',
      }),
    ).toBeUndefined();
  });
});

describe('resolveProgramRepresentationType', () => {
  it.each([
    { wbtype: 'PROG/I', expected: 'PROG/I' },
    { wbtype: 'INCL', expected: 'PROG/I' },
    { wbtype: 'PROG/P', expected: 'PROG' },
    { wbtype: 'PROG', expected: 'PROG' },
    { wbtype: undefined, expected: 'PROG' },
  ])('classifies LIMU/REPS with wbtype $wbtype', ({ wbtype, expected }) => {
    expect(
      resolveProgramRepresentationType({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype,
      }),
    ).toBe(expected);
  });

  it('preserves function-group identity from either wbtype or URI', () => {
    expect(
      resolveProgramRepresentationType({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'FUGR/I',
      }),
    ).toBeUndefined();
    const uriOnly = {
      pgmid: 'LIMU',
      type: 'REPS',
      uri: '/sap/bc/adt/functions/groups/zfg/includes/zfgf01',
    };
    expect(isFunctionGroupRepsReference(uriOnly)).toBe(true);
    expect(resolveProgramRepresentationType(uriOnly)).toBeUndefined();
  });

  it('leaves class-owned and unrecognized REPS subtypes unclassified', () => {
    expect(
      resolveProgramRepresentationType({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      }),
    ).toBeUndefined();
    expect(
      resolveProgramRepresentationType({
        pgmid: 'LIMU',
        type: 'REPS',
        wbtype: 'TABL/DS',
      }),
    ).toBeUndefined();
  });
});
