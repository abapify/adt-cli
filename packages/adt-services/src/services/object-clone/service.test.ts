import { describe, expect, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  CLONE_OBJECT_TYPES,
  cloneAdtObject,
  cloneObjectUri,
  isCloneObjectType,
} from './service';

interface CloneClientDoubleOptions {
  metadata?: unknown;
  metadataFails?: boolean;
  lockCorrelation?: string;
}

function createClientDouble(options: CloneClientDoubleOptions = {}) {
  const events: string[] = [];
  const creationPosts: Array<{ query: unknown; body: unknown }> = [];
  const sourceReads: string[] = [];
  const puts: Array<{ url: string; body: string }> = [];
  const metadataReads: string[] = [];

  const client = {
    adt: {
      programs: {
        programs: {
          post: async (query: unknown, body: unknown) => {
            events.push('create');
            creationPosts.push({ query, body });
          },
          source: {
            main: {
              get: async (name: string) => {
                events.push('read:PROG');
                sourceReads.push(`PROG:${name}`);
                return 'REPORT zsource.';
              },
            },
          },
        },
      },
      oo: {
        classes: {
          post: async (query: unknown, body: unknown) => {
            events.push('create');
            creationPosts.push({ query, body });
          },
          source: {
            main: {
              get: async (name: string) => {
                events.push('read');
                sourceReads.push(`CLAS:${name}`);
                return 'CLASS zcl_source DEFINITION.\nENDCLASS.\n';
              },
            },
          },
        },
        interfaces: {
          post: async (query: unknown, body: unknown) => {
            events.push('create');
            creationPosts.push({ query, body });
          },
          source: {
            main: {
              get: async (name: string) => {
                events.push('read:INTF');
                sourceReads.push(`INTF:${name}`);
                return 'INTERFACE zif_source PUBLIC.\nENDINTERFACE.\n';
              },
            },
          },
        },
      },
    },
    fetch: async (
      url: string,
      fetchOptions?: { method?: string; body?: string },
    ): Promise<unknown> => {
      const method = fetchOptions?.method ?? 'GET';
      if (method === 'GET' && !url.includes('/source/main')) {
        events.push('metadata');
        metadataReads.push(url);
        if (options.metadataFails) throw new Error('metadata unavailable');
        return options.metadata ?? {};
      }
      if (method === 'POST' && url.includes('_action=LOCK')) {
        events.push('lock');
        return `<DATA><LOCK_HANDLE>LOCK123</LOCK_HANDLE><CORRNR>${options.lockCorrelation ?? ''}</CORRNR></DATA>`;
      }
      if (method === 'PUT' && url.includes('/source/main')) {
        events.push('put');
        puts.push({ url, body: String(fetchOptions?.body ?? '') });
        return '';
      }
      if (method === 'POST' && url.includes('_action=UNLOCK')) {
        events.push('unlock');
        return '';
      }
      throw new Error(`unexpected fetch ${method} ${url}`);
    },
  } as unknown as AdtClient;

  return {
    client,
    events,
    creationPosts,
    sourceReads,
    puts,
    metadataReads,
  };
}

describe('object clone service', () => {
  it('keeps the exact supported type guard stable', () => {
    expect([...CLONE_OBJECT_TYPES]).toEqual(['PROG', 'CLAS', 'INTF']);
    for (const type of CLONE_OBJECT_TYPES) {
      expect(isCloneObjectType(type)).toBe(true);
    }
    expect(isCloneObjectType('clas')).toBe(false);
    expect(isCloneObjectType('CLAS/OC')).toBe(false);
    expect(isCloneObjectType('DDLS')).toBe(false);
  });

  it('constructs deterministic URIs exactly for supported types', () => {
    expect(cloneObjectUri('PROG', 'ZREP')).toBe(
      '/sap/bc/adt/programs/programs/zrep',
    );
    expect(cloneObjectUri('CLAS', 'ZCL_TEST')).toBe(
      '/sap/bc/adt/oo/classes/zcl_test',
    );
    expect(cloneObjectUri('INTF', 'ZIF_TEST')).toBe(
      '/sap/bc/adt/oo/interfaces/zif_test',
    );
  });

  it('uses the exact typed source reader and deterministic URI for every supported type', async () => {
    for (const testCase of [
      {
        type: 'PROG' as const,
        sourceObjectName: 'ZREP_SOURCE',
        targetObjectName: 'ZREP_TARGET',
        readEvent: 'read:PROG',
        sourceRead: 'PROG:zrep_source',
        targetUri: '/sap/bc/adt/programs/programs/zrep_target',
      },
      {
        type: 'CLAS' as const,
        sourceObjectName: 'ZCL_SOURCE',
        targetObjectName: 'ZCL_TARGET',
        readEvent: 'read',
        sourceRead: 'CLAS:zcl_source',
        targetUri: '/sap/bc/adt/oo/classes/zcl_target',
      },
      {
        type: 'INTF' as const,
        sourceObjectName: 'ZIF_SOURCE',
        targetObjectName: 'ZIF_TARGET',
        readEvent: 'read:INTF',
        sourceRead: 'INTF:zif_source',
        targetUri: '/sap/bc/adt/oo/interfaces/zif_target',
      },
    ]) {
      const double = createClientDouble();
      const result = await cloneAdtObject(double.client, {
        sourceObjectType: testCase.type,
        sourceObjectName: testCase.sourceObjectName,
        targetObjectName: testCase.targetObjectName,
        targetDescription: 'Explicit description',
      });

      expect(double.events).toEqual([
        testCase.readEvent,
        'create',
        'lock',
        'put',
        'unlock',
      ]);
      expect(double.sourceReads).toEqual([testCase.sourceRead]);
      expect(result.targetUri).toBe(testCase.targetUri);
    }
  });

  it('executes CLAS clone in metadata/read/create/lock/put/unlock order with corrNr correlation', async () => {
    const double = createClientDouble({
      metadata: { abapClass: { description: 'Original class' } },
      lockCorrelation: 'DEVK900002',
    });

    const result = await cloneAdtObject(double.client, {
      sourceObjectType: 'CLAS',
      sourceObjectName: 'ZCL_SOURCE',
      targetObjectName: 'ZCL_TARGET',
      targetPackage: 'ZPKG',
      transport: 'DEVK900001',
    });

    expect(double.events).toEqual([
      'metadata',
      'read',
      'create',
      'lock',
      'put',
      'unlock',
    ]);
    expect(double.metadataReads).toEqual(['/sap/bc/adt/oo/classes/zcl_source']);
    expect(double.sourceReads).toEqual(['CLAS:zcl_source']);
    expect(double.creationPosts).toHaveLength(1);
    expect(double.creationPosts[0]?.query).toEqual({
      corrNr: 'DEVK900001',
    });
    const creationBody = double.creationPosts[0]?.body as {
      abapClass: {
        name: string;
        description: string;
        packageRef?: { uri: string };
      };
    };
    expect(creationBody.abapClass.name).toBe('ZCL_TARGET');
    expect(creationBody.abapClass.description).toBe('Copy of Original class');
    expect(creationBody.abapClass.packageRef?.uri).toBe(
      '/sap/bc/adt/packages/ZPKG',
    );
    expect(double.puts).toEqual([
      {
        url: '/sap/bc/adt/oo/classes/zcl_target/source/main?lockHandle=LOCK123&corrNr=DEVK900002',
        body: 'CLASS zcl_source DEFINITION.\nENDCLASS.\n',
      },
    ]);
    expect(result).toEqual({
      description: 'Copy of Original class',
      targetUri: '/sap/bc/adt/oo/classes/zcl_target',
    });
  });

  it('uses explicit targetDescription without metadata fallback', async () => {
    const double = createClientDouble();
    const result = await cloneAdtObject(double.client, {
      sourceObjectType: 'CLAS',
      sourceObjectName: 'ZCL_SOURCE',
      targetObjectName: 'ZCL_TARGET',
      targetDescription: 'Explicit description',
    });
    expect(double.metadataReads).toEqual([]);
    expect(result.description).toBe('Explicit description');
  });

  it('preserves empty-description fallback and metadata failure fallback', async () => {
    for (const options of [
      { metadataFails: true },
      { metadata: {} },
    ] as const) {
      const double = createClientDouble(options);
      const result = await cloneAdtObject(double.client, {
        sourceObjectType: 'CLAS',
        sourceObjectName: 'ZCL_SOURCE',
        targetObjectName: 'ZCL_TARGET',
        targetDescription: '',
      });
      expect(result.description).toBe('Copy of ZCL_SOURCE');
    }
  });
});
