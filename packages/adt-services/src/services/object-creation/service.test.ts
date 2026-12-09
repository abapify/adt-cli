import { describe, expect, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  CREATE_OBJECT_TYPES,
  SOURCE_BACKED_OBJECT_TYPES,
  createAdtObject,
  isCreateObjectType,
  isSourceBackedObjectType,
} from './service';

interface PostedCall {
  readonly endpoint: string;
  readonly query: unknown;
  readonly body: unknown;
}

function createClientDouble() {
  const posts: PostedCall[] = [];
  const post =
    (endpoint: string) =>
    async (query: unknown, body: unknown): Promise<void> => {
      posts.push({ endpoint, query, body });
    };
  const client = {
    adt: {
      programs: {
        programs: { post: post('programs/programs') },
        includes: { post: post('programs/includes') },
      },
      oo: {
        classes: { post: post('oo/classes') },
        interfaces: { post: post('oo/interfaces') },
      },
      functions: { groups: { post: post('functions/groups') } },
      packages: { post: post('packages') },
      ddic: {
        domains: { post: post('ddic/domains') },
        dataelements: { post: post('ddic/dataelements') },
        tables: { post: post('ddic/tables') },
        structures: { post: post('ddic/structures') },
        ddl: { sources: { post: post('ddic/ddl/sources') } },
        dcl: { sources: { post: post('ddic/dcl/sources') } },
        srvd: { sources: { post: post('ddic/srvd/sources') } },
      },
      bo: {
        behaviordefinitions: { post: post('bo/behaviordefinitions') },
      },
      businessservices: {
        bindings: { post: post('businessservices/bindings') },
      },
    },
  } as unknown as AdtClient;
  return { client, posts };
}

describe('object creation service', () => {
  it('keeps the exact supported type sets stable', () => {
    expect([...CREATE_OBJECT_TYPES]).toEqual([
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
    expect([...SOURCE_BACKED_OBJECT_TYPES]).toEqual([
      'PROG',
      'INCL',
      'CLAS',
      'INTF',
      'DDLS',
      'DCLS',
      'BDEF',
      'SRVD',
    ]);
    for (const type of SOURCE_BACKED_OBJECT_TYPES) {
      expect(isCreateObjectType(type)).toBe(true);
      expect(isSourceBackedObjectType(type)).toBe(true);
    }
    expect(isCreateObjectType('clas')).toBe(false);
    expect(isSourceBackedObjectType('clas')).toBe(false);
    expect(isCreateObjectType('XXXX')).toBe(false);
    expect(isSourceBackedObjectType('DEVC')).toBe(false);
  });

  it('dispatches class creation through the typed oo contract', async () => {
    const { client, posts } = createClientDouble();
    await createAdtObject(client, {
      objectType: 'CLAS',
      objectName: 'zcl_test',
      description: 'Test class',
      packageName: 'zpkg',
      transport: 'DEVK900001',
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.endpoint).toBe('oo/classes');
    expect(posts[0]?.query).toEqual({ corrNr: 'DEVK900001' });
    const body = posts[0]?.body as {
      abapClass: {
        name: string;
        type: string;
        description: string;
        packageRef?: { uri: string };
      };
    };
    expect(body.abapClass.name).toBe('ZCL_TEST');
    expect(body.abapClass.type).toBe('CLAS/OC');
    expect(body.abapClass.description).toBe('Test class');
    expect(body.abapClass.packageRef?.uri).toBe('/sap/bc/adt/packages/ZPKG');
  });

  it.each([
    ['PROG', 'programs/programs'],
    ['INCL', 'programs/includes'],
    ['INTF', 'oo/interfaces'],
    ['FUGR', 'functions/groups'],
    ['DEVC', 'packages'],
    ['DOMA', 'ddic/domains'],
    ['DTEL', 'ddic/dataelements'],
    ['TABL', 'ddic/tables'],
    ['STRUCT', 'ddic/structures'],
    ['DDLS', 'ddic/ddl/sources'],
    ['DCLS', 'ddic/dcl/sources'],
    ['BDEF', 'bo/behaviordefinitions'],
    ['SRVD', 'ddic/srvd/sources'],
    ['SRVB', 'businessservices/bindings'],
  ] as const)('dispatches %s creation to %s', async (type, endpoint) => {
    const { client, posts } = createClientDouble();
    await createAdtObject(client, {
      objectType: type,
      objectName: 'ZTEST',
      description: 'Test object',
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.endpoint).toBe(endpoint);
    expect(posts[0]?.query).toEqual({});
  });

  it.each([
    ['DDLS', 'ddlSource'],
    ['DCLS', 'dclSource'],
    ['SRVD', 'srvdSource'],
  ] as const)(
    'uses the typed %s wrapper root expected by the schema',
    async (type, rootKey) => {
      const { client, posts } = createClientDouble();
      await createAdtObject(client, {
        objectType: type,
        objectName: 'ZTEST',
        description: 'Test object',
      });
      expect(posts).toHaveLength(1);
      expect(Object.keys(posts[0]?.body as object)).toEqual([rootKey]);
    },
  );

  it('propagates SAP creation failures to the caller', async () => {
    const { client, posts } = createClientDouble();
    const failure = new Error('creation rejected');
    (
      client.adt.oo.classes as unknown as {
        post: ReturnType<typeof vi.fn>;
      }
    ).post = vi.fn(async () => {
      throw failure;
    });
    await expect(
      createAdtObject(client, {
        objectType: 'CLAS',
        objectName: 'ZCL_FAIL',
        description: 'Failing class',
      }),
    ).rejects.toThrow('creation rejected');
    expect(posts).toHaveLength(0);
  });
});
