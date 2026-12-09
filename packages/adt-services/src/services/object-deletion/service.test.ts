import { describe, expect, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  DELETE_OBJECT_TYPES,
  deleteAdtObjectByUri,
  deleteAdtObjectTyped,
  isDeleteObjectType,
} from './service';

interface DeleteCall {
  readonly endpoint: string;
  readonly name: string;
  readonly query: unknown;
}

function createClientDouble() {
  const deletes: DeleteCall[] = [];
  const fetches: Array<{ url: string; options: unknown }> = [];
  const del =
    (endpoint: string) =>
    async (name: string, query: unknown): Promise<void> => {
      deletes.push({ endpoint, name, query });
    };
  const client = {
    adt: {
      programs: {
        programs: { delete: del('programs/programs') },
        includes: { delete: del('programs/includes') },
      },
      oo: {
        classes: { delete: del('oo/classes') },
        interfaces: { delete: del('oo/interfaces') },
      },
      functions: { groups: { delete: del('functions/groups') } },
      packages: { delete: del('packages') },
      ddic: {
        domains: { delete: del('ddic/domains') },
        dataelements: { delete: del('ddic/dataelements') },
        tables: { delete: del('ddic/tables') },
        structures: { delete: del('ddic/structures') },
        ddl: { sources: { delete: del('ddic/ddl/sources') } },
        dcl: { sources: { delete: del('ddic/dcl/sources') } },
        srvd: { sources: { delete: del('ddic/srvd/sources') } },
      },
      bo: {
        behaviordefinitions: { delete: del('bo/behaviordefinitions') },
      },
      businessservices: {
        bindings: { delete: del('businessservices/bindings') },
      },
    },
    fetch: async (url: string, options: unknown): Promise<void> => {
      fetches.push({ url, options });
    },
  } as unknown as AdtClient;
  return { client, deletes, fetches };
}

describe('object deletion service', () => {
  it('keeps the exact supported type set stable', () => {
    expect([...DELETE_OBJECT_TYPES]).toEqual([
      'PROG',
      'INCL',
      'CLAS',
      'INTF',
      'FUGR',
      'DEVC',
      'DOMA',
      'DTEL',
      'TABL',
      'STRUCT',
      'DDLS',
      'DCLS',
      'BDEF',
      'SRVD',
      'SRVB',
    ]);
    for (const type of DELETE_OBJECT_TYPES) {
      expect(isDeleteObjectType(type)).toBe(true);
    }
    expect(isDeleteObjectType('clas')).toBe(false);
    expect(isDeleteObjectType('XXXX')).toBe(false);
    expect(isDeleteObjectType('FUNC')).toBe(false);
  });

  it('dispatches class deletion through the typed oo contract with lowercase name and corrNr', async () => {
    const { client, deletes } = createClientDouble();
    await deleteAdtObjectTyped(client, 'CLAS', 'ZCL_TEST', 'DEVK900001');
    expect(deletes).toEqual([
      {
        endpoint: 'oo/classes',
        name: 'zcl_test',
        query: { corrNr: 'DEVK900001' },
      },
    ]);
  });

  it('omits corrNr when no transport is given', async () => {
    const { client, deletes } = createClientDouble();
    await deleteAdtObjectTyped(client, 'CLAS', 'ZCL_TEST');
    expect(deletes).toEqual([
      { endpoint: 'oo/classes', name: 'zcl_test', query: {} },
    ]);
  });

  it('preserves DEVC verbatim casing while other types lowercase', async () => {
    const { client, deletes } = createClientDouble();
    await deleteAdtObjectTyped(client, 'DEVC', 'ZPKG');
    await deleteAdtObjectTyped(client, 'PROG', 'ZPROG');
    expect(deletes[0]?.name).toBe('ZPKG');
    expect(deletes[1]?.name).toBe('zprog');
  });

  it.each([
    ['PROG', 'programs/programs'],
    ['INCL', 'programs/includes'],
    ['INTF', 'oo/interfaces'],
    ['FUGR', 'functions/groups'],
    ['DOMA', 'ddic/domains'],
    ['DTEL', 'ddic/dataelements'],
    ['TABL', 'ddic/tables'],
    ['STRUCT', 'ddic/structures'],
    ['DDLS', 'ddic/ddl/sources'],
    ['DCLS', 'ddic/dcl/sources'],
    ['BDEF', 'bo/behaviordefinitions'],
    ['SRVD', 'ddic/srvd/sources'],
    ['SRVB', 'businessservices/bindings'],
  ] as const)('dispatches %s through %s', async (type, endpoint) => {
    const { client, deletes } = createClientDouble();
    await deleteAdtObjectTyped(client, type, 'ZTEST');
    expect(deletes[0]?.endpoint).toBe(endpoint);
  });

  it('issues a direct DELETE for the URI fallback without transport', async () => {
    const { client, fetches } = createClientDouble();
    await deleteAdtObjectByUri(client, '/sap/bc/adt/oo/classes/zcl_test');
    expect(fetches).toEqual([
      {
        url: '/sap/bc/adt/oo/classes/zcl_test',
        options: { method: 'DELETE' },
      },
    ]);
  });

  it('appends corrNr to the direct DELETE URI when transport is given', async () => {
    const { client, fetches } = createClientDouble();
    await deleteAdtObjectByUri(
      client,
      '/sap/bc/adt/oo/classes/zcl_test',
      'DEVK900001',
    );
    expect(fetches).toEqual([
      {
        url: '/sap/bc/adt/oo/classes/zcl_test?corrNr=DEVK900001',
        options: { method: 'DELETE' },
      },
    ]);
  });
});
