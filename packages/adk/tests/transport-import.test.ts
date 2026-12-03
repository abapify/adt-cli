/**
 * AdkTransport Integration Tests
 *
 * Tests the new simplified transport import functionality:
 * - AdkTransport.get() - Load transport by number
 * - transport.objects - Iterate transport objects
 * - objRef.load() - Load individual ADK objects
 * - objRef.objFunc / objRef.isDeleted - Deletion detection
 * - transport.getObjectsBySelector() - Selector-based filtering
 * - AdkTransport.merge() / MergedTransportView - Multi-TR support
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const factoryGet = vi.fn();

vi.mock('../src/factory', () => ({
  createAdk: vi.fn(() => ({ get: factoryGet })),
}));

// Mock the ADT client
// Response must have 'root' wrapper to match TransportmanagementSingleSchema
const mockTransportResponse = {
  root: {
    object_type: 'K',
    name: 'DEVK900001',
    type: 'RQRQ',
    request: {
      number: 'DEVK900001',
      parent: '',
      owner: 'DEVELOPER',
      desc: 'Test workbench request',
      type: 'K',
      status: 'D',
      status_text: 'Modifiable',
      target: 'PRD',
      target_desc: 'Production System',
      source_client: '100',
      uri: '/sap/bc/adt/cts/transportrequests/DEVK900001',
      task: [
        {
          number: 'DEVK900002',
          parent: 'DEVK900001',
          owner: 'DEVELOPER',
          desc: 'Development task',
          type: 'S',
          status: 'D',
          status_text: 'Modifiable',
          abap_object: [
            {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_TEST_CLASS',
              wbtype: 'CLAS',
              uri: '/sap/bc/adt/oo/classes/zcl_test_class',
              obj_desc: 'Test Class',
            },
            {
              pgmid: 'R3TR',
              type: 'FUGR',
              name: 'ZTEST_FUNCTION_GROUP',
              wbtype: 'FUGR',
              uri: '/sap/bc/adt/functions/groups/ztest_function_group',
              obj_desc: 'Test Function Group',
            },
          ],
        },
        {
          number: 'DEVK900003',
          parent: 'DEVK900001',
          owner: 'DEVELOPER2',
          desc: 'Second developer task',
          type: 'S',
          status: 'R',
          status_text: 'Released',
          abap_object: {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'ZTEST_REPORT',
            wbtype: 'PROG',
            uri: '/sap/bc/adt/programs/programs/ztest_report',
            obj_desc: 'Test Report',
          },
        },
      ],
    },
  }, // close root
};

/** Transport with obj_func entries (deletions + key entries) */
const mockTransportWithObjFunc = {
  root: {
    object_type: 'K',
    name: 'DEVK900010',
    type: 'RQRQ',
    request: {
      number: 'DEVK900010',
      owner: 'DEVELOPER',
      desc: 'Transport with deletions',
      status: 'D',
      task: [
        {
          number: 'DEVK900011',
          abap_object: [
            {
              pgmid: 'R3TR',
              type: 'TABL',
              name: 'ZEXAMPLE_TABL',
              obj_func: 'D', // deletion
            },
            {
              pgmid: 'R3TR',
              type: 'DOMA',
              name: 'ZEXAMPLE_DOMA',
              obj_func: 'D', // deletion
            },
            {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_ACTIVE',
              obj_func: '', // normal modification
            },
            {
              pgmid: 'R3TR',
              type: 'PROG',
              name: 'ZKEY_ENTRY',
              obj_func: 'K', // key entry – NOT a deletion
            },
            {
              pgmid: 'LIMU',
              type: 'REPS',
              name: 'ZSOME_INCLUDE',
              obj_func: 'D', // deletion but LIMU
            },
          ],
        },
      ],
    },
  },
};

function createTwoTrMockClient(tr1Response: unknown, tr2Response: unknown) {
  let callCount = 0;
  return {
    adt: {
      cts: {
        transportrequests: {
          get: vi.fn().mockImplementation(() => {
            callCount++;
            return Promise.resolve(callCount === 1 ? tr1Response : tr2Response);
          }),
        },
      },
    },
  };
}

// Create mock client
function createMockClient() {
  return {
    adt: {
      cts: {
        transportrequests: {
          get: vi.fn().mockResolvedValue(mockTransportResponse),
        },
      },
    },
  };
}

function createObjFuncMockClient() {
  return {
    adt: {
      cts: {
        transportrequests: {
          get: vi.fn().mockResolvedValue(mockTransportWithObjFunc),
        },
      },
    },
  };
}

function createTransportClientByNumber(responses: Record<string, unknown>) {
  return {
    adt: {
      cts: {
        transportrequests: {
          get: vi.fn().mockImplementation((number: string) => {
            const response = responses[number];
            if (!response) {
              throw new Error(`Unexpected transport request: ${number}`);
            }
            return Promise.resolve(response);
          }),
        },
      },
    },
  };
}

describe('AdkTransport', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  describe('AdkTransport.get()', () => {
    it('should load transport by number', async () => {
      const mockClient = createMockClient();

      // Import and initialize ADK with mock client
      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');

      expect(transport).toBeDefined();
      expect(transport.number).toBe('DEVK900001');
      expect(transport.description).toBe('Test workbench request');
      expect(transport.owner).toBe('DEVELOPER');
      expect(transport.status).toBe('D');
      expect(transport.statusText).toBe('Modifiable');
    }, 10_000);

    it('should expose transport properties', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');

      expect(transport.target).toBe('PRD');
      expect(transport.objectType).toBe('K');
    });
  });

  describe('transport.objects', () => {
    it('should collect all objects from all tasks', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');
      const objects = transport.objects;

      // Should have 3 objects total (2 from task 1, 1 from task 2)
      expect(objects).toHaveLength(3);
    });

    it('should expose object properties', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');
      const objects = transport.objects;

      const classObj = objects.find((o) => o.type === 'CLAS');
      expect(classObj).toBeDefined();
      expect(classObj?.name).toBe('ZCL_TEST_CLASS');
      expect(classObj?.pgmid).toBe('R3TR');
      expect(classObj?.uri).toBe('/sap/bc/adt/oo/classes/zcl_test_class');
    });
  });

  describe('transport.tasks', () => {
    it('should expose tasks with their objects', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');
      const tasks = transport.tasks;

      expect(tasks).toHaveLength(2);

      const task1 = tasks.find((t) => t.number === 'DEVK900002');
      expect(task1).toBeDefined();
      expect(task1?.owner).toBe('DEVELOPER');
      expect(task1?.objects).toHaveLength(2);

      const task2 = tasks.find((t) => t.number === 'DEVK900003');
      expect(task2).toBeDefined();
      expect(task2?.owner).toBe('DEVELOPER2');
      expect(task2?.objects).toHaveLength(1);
    });
  });

  describe('transport.getObjectsByType()', () => {
    it('should filter objects by type', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');

      const classes = transport.getObjectsByType('CLAS');
      expect(classes).toHaveLength(1);
      expect(classes[0].name).toBe('ZCL_TEST_CLASS');

      const programs = transport.getObjectsByType('PROG');
      expect(programs).toHaveLength(1);
      expect(programs[0].name).toBe('ZTEST_REPORT');
    });

    it('should filter by multiple types', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');

      const classesAndPrograms = transport.getObjectsByType('CLAS', 'PROG');
      expect(classesAndPrograms).toHaveLength(2);
    });
  });

  describe('transport.getObjectCountByType()', () => {
    it('should return object counts by type', async () => {
      const mockClient = createMockClient();

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');
      const counts = transport.getObjectCountByType();

      expect(counts).toEqual({
        CLAS: 1,
        FUGR: 1,
        PROG: 1,
      });
    });
  });

  describe('object deduplication', () => {
    it('should deduplicate objects across tasks', async () => {
      // Create mock with duplicate object
      const mockWithDuplicates = {
        root: {
          ...mockTransportResponse.root,
          request: {
            ...mockTransportResponse.root.request,
            task: [
              {
                number: 'DEVK900002',
                abap_object: [
                  { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_SHARED' },
                ],
              },
              {
                number: 'DEVK900003',
                abap_object: [
                  { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_SHARED' }, // Duplicate
                  { pgmid: 'R3TR', type: 'PROG', name: 'ZTEST' },
                ],
              },
            ],
          },
        },
      };

      const mockClient = {
        adt: {
          cts: {
            transportrequests: {
              get: vi.fn().mockResolvedValue(mockWithDuplicates),
            },
          },
        },
      };

      const { initializeAdk, AdkTransport } = await import('../src/index');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      initializeAdk(mockClient as any);

      const transport = await AdkTransport.get('DEVK900001');
      const objects = transport.objects;

      // Should have 2 unique objects, not 3 (deduplication happens in collectObjects)
      expect(objects).toHaveLength(2);
    });
  });
});

describe('AdkTransportObjectRef - obj_func', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('should expose objFunc property', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const tabl = transport.objects.find((o) => o.name === 'ZEXAMPLE_TABL');

    expect(tabl).toBeDefined();
    expect(tabl!.objFunc).toBe('D');
    expect(tabl!.isDeleted).toBe(true);
  });

  it('should identify active objects (empty obj_func) as not deleted', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const activeObj = transport.objects.find((o) => o.name === 'ZCL_ACTIVE');

    expect(activeObj).toBeDefined();
    expect(activeObj!.objFunc).toBe('');
    expect(activeObj!.isDeleted).toBe(false);
  });

  it('should NOT mark obj_func=K as deleted', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const keyEntry = transport.objects.find((o) => o.name === 'ZKEY_ENTRY');

    expect(keyEntry).toBeDefined();
    expect(keyEntry!.objFunc).toBe('K');
    expect(keyEntry!.isDeleted).toBe(false);
  });

  it('deletionObjects returns only obj_func=D entries', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const deletions = transport.deletionObjects;

    expect(deletions).toHaveLength(3); // TABL, DOMA, REPS
    expect(deletions.every((o) => o.objFunc === 'D')).toBe(true);
    expect(deletions.map((o) => o.name).sort()).toEqual([
      'ZEXAMPLE_DOMA',
      'ZEXAMPLE_TABL',
      'ZSOME_INCLUDE',
    ]);
  });
});

describe('AdkTransport.getObjectsBySelector()', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('should filter by objFunc=D and pgmid=R3TR', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const r3trDeletions = transport.getObjectsBySelector({
      objFunc: 'D',
      pgmid: 'R3TR',
    });

    // Only R3TR deletions (TABL + DOMA), not LIMU/REPS
    expect(r3trDeletions).toHaveLength(2);
    expect(r3trDeletions.map((o) => o.type).sort()).toEqual(['DOMA', 'TABL']);
  });

  it('should filter by multiple objFunc values', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const dAndK = transport.getObjectsBySelector({ objFunc: ['D', 'K'] });

    // All D entries (3) + K entry (1)
    expect(dAndK).toHaveLength(4);
  });

  it('wildcard * matches any non-empty objFunc', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const withAnyFunc = transport.getObjectsBySelector({ objFunc: '*' });

    // D (3) + K (1) = 4 entries with a non-empty obj_func
    expect(withAnyFunc).toHaveLength(4);
  });

  it('empty selector returns all objects', async () => {
    const mockClient = createObjFuncMockClient();
    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900010');
    const all = transport.getObjectsBySelector({});

    expect(all).toHaveLength(transport.objects.length);
  });
});

describe('matchesSelector()', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('excludes CORR/RELE metadata while matching R3TR and LIMU repository pgmids', async () => {
    const { matchesSelector, AdkTransportObjectRef } =
      await import('../src/index');

    const r3tr = new AdkTransportObjectRef({} as any, {
      pgmid: 'R3TR',
      type: 'CLAS',
      name: 'ZCL_TEST',
    });
    const limu = new AdkTransportObjectRef({} as any, {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZREPS',
    });
    const corrRele = new AdkTransportObjectRef({} as any, {
      pgmid: 'CORR',
      type: 'RELE',
      name: 'DEVK954871',
    });

    const selector = { pgmid: ['R3TR', 'LIMU'] };

    expect(matchesSelector(r3tr, selector)).toBe(true);
    expect(matchesSelector(limu, selector)).toBe(true);
    expect(matchesSelector(corrRele, selector)).toBe(false);
  });
});

describe('MergedTransportView', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('should merge objects from two transports and deduplicate', async () => {
    const tr1Response = {
      root: {
        object_type: 'K',
        name: 'DEVK900020',
        type: 'RQRQ',
        request: {
          number: 'DEVK900020',
          desc: 'TR1',
          task: [
            {
              number: 'DEVK900021',
              abap_object: [
                {
                  pgmid: 'R3TR',
                  type: 'CLAS',
                  name: 'ZCL_SHARED',
                  obj_func: '',
                },
                {
                  pgmid: 'R3TR',
                  type: 'TABL',
                  name: 'ZTABL_DEL',
                  obj_func: 'D',
                },
              ],
            },
          ],
        },
      },
    };

    const tr2Response = {
      root: {
        object_type: 'K',
        name: 'DEVK900022',
        type: 'RQRQ',
        request: {
          number: 'DEVK900022',
          desc: 'TR2',
          task: [
            {
              number: 'DEVK900023',
              abap_object: [
                {
                  pgmid: 'R3TR',
                  type: 'CLAS',
                  name: 'ZCL_SHARED',
                  obj_func: '',
                }, // duplicate
                {
                  pgmid: 'R3TR',
                  type: 'PROG',
                  name: 'ZPROG_NEW',
                  obj_func: '',
                },
              ],
            },
          ],
        },
      },
    };

    const { initializeAdk, MergedTransportView } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(createTwoTrMockClient(tr1Response, tr2Response) as any);

    const merged = await MergedTransportView.create([
      'DEVK900020',
      'DEVK900022',
    ]);

    // ZCL_SHARED (deduplicated), ZTABL_DEL, ZPROG_NEW = 3 unique objects
    expect(merged.objects).toHaveLength(3);
  });

  it('should filter deletion objects across merged transports', async () => {
    const tr1Response = {
      root: {
        object_type: 'K',
        name: 'DEVK900030',
        type: 'RQRQ',
        request: {
          number: 'DEVK900030',
          desc: 'TR1',
          task: [
            {
              number: 'DEVK900031',
              abap_object: [
                { pgmid: 'R3TR', type: 'TABL', name: 'ZTABL1', obj_func: 'D' },
              ],
            },
          ],
        },
      },
    };

    const tr2Response = {
      root: {
        object_type: 'K',
        name: 'DEVK900032',
        type: 'RQRQ',
        request: {
          number: 'DEVK900032',
          desc: 'TR2',
          task: [
            {
              number: 'DEVK900033',
              abap_object: [
                { pgmid: 'R3TR', type: 'TABL', name: 'ZTABL2', obj_func: 'D' },
                {
                  pgmid: 'R3TR',
                  type: 'CLAS',
                  name: 'ZCL_ACTIVE',
                  obj_func: '',
                },
              ],
            },
          ],
        },
      },
    };

    const { initializeAdk, MergedTransportView } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(createTwoTrMockClient(tr1Response, tr2Response) as any);

    const merged = await MergedTransportView.create([
      'DEVK900030',
      'DEVK900032',
    ]);
    const deletions = merged.deletionObjects;

    expect(deletions).toHaveLength(2);
    expect(deletions.map((o) => o.name).sort()).toEqual(['ZTABL1', 'ZTABL2']);
  });
});

describe('AdkTransportObjectRef', () => {
  beforeEach(() => {
    factoryGet.mockReset();
    factoryGet.mockReturnValue({ load: vi.fn(async () => undefined) });
  });

  it('should have correct type and name', async () => {
    const mockClient = createMockClient();

    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900001');
    const objRef = transport.objects[0];

    expect(objRef.type).toBe('CLAS');
    expect(objRef.name).toBe('ZCL_TEST_CLASS');
    expect(objRef.pgmid).toBe('R3TR');
  });

  it('should default objFunc to empty string when not set', async () => {
    const mockClient = createMockClient();

    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900001');
    const objRef = transport.objects[0];

    expect(objRef.objFunc).toBe('');
    expect(objRef.isDeleted).toBe(false);
  });

  it('uses a registered workbench subtype to select the factory object', async () => {
    const { AdkTransportObjectRef } = await import('../src/index');
    const objRef = new AdkTransportObjectRef({} as any, {
      pgmid: 'R3TR',
      type: 'TABL',
      wbtype: 'TABL/DS',
      name: 'ZAPI_STRUCTURE',
    });

    await objRef.load();

    expect(factoryGet).toHaveBeenCalledWith('ZAPI_STRUCTURE', 'TABL/DS');
  });

  it.each([
    { pgmid: 'LIMU', wbtype: 'PROG/I', expected: 'PROG/I' },
    { pgmid: 'LIMU', wbtype: 'INCL', expected: 'PROG/I' },
    { pgmid: 'LIMU', wbtype: 'PROG/P', expected: 'PROG' },
    { pgmid: 'LIMU', wbtype: undefined, expected: 'PROG' },
    { pgmid: 'LIMU', wbtype: 'FUGR/I', expected: 'REPS' },
    { pgmid: 'LIMU', wbtype: 'TABL/DS', expected: 'REPS' },
    { pgmid: 'R3TR', wbtype: 'PROG/I', expected: 'PROG/I' },
  ])(
    'resolves $pgmid REPS with wbtype $wbtype to $expected',
    async ({ pgmid, wbtype, expected }) => {
      const { AdkTransportObjectRef } = await import('../src/index');
      const objRef = new AdkTransportObjectRef({} as any, {
        pgmid,
        type: pgmid === 'R3TR' ? 'PROG' : 'REPS',
        wbtype,
        name: 'ZDEMO_INCL_01',
      });

      await objRef.load();

      expect(factoryGet).toHaveBeenCalledWith('ZDEMO_INCL_01', expected);
    },
  );

  it('keeps URI-only function-group REPS out of program factory routing', async () => {
    const { AdkTransportObjectRef } = await import('../src/index');
    const objRef = new AdkTransportObjectRef({} as any, {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZFG_INCLUDE',
      uri: '/sap/bc/adt/functions/groups/zfg/includes/zfg_include',
    });

    await objRef.load();

    expect(factoryGet).toHaveBeenCalledWith('ZFG_INCLUDE', 'REPS');
  });

  it('loads class-owned REPS through its class URI owner', async () => {
    const { AdkTransportObjectRef } = await import('../src/index');
    const objRef = new AdkTransportObjectRef({} as any, {
      pgmid: 'LIMU',
      type: 'REPS',
      wbtype: 'CLAS/INC',
      name: 'ZCL_OWNER======CCDEF',
      uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
    });

    await objRef.load();

    expect(factoryGet).toHaveBeenCalledWith('ZCL_OWNER', 'CLAS');
  });

  it.each([
    {
      type: 'CLSD',
      wbtype: 'CLAS/OC',
      name: 'ZCL_VIM_DI3_UTILS',
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'CLSD',
      wbtype: 'CLAS',
      name: 'ZCL_VIM_DI3_UTILS',
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'CPUB',
      wbtype: 'CLAS/OSU',
      name: 'ZCL_VIM_DI3_UTILS',
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'CPUB',
      wbtype: 'CLAS',
      name: 'ZCL_VIM_DI3_UTILS',
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: `${'ZCL_VIM_DI3_UTILS'.padEnd(30)}GET_PO_ITEMS_FOR_DOCID`,
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'METH',
      wbtype: 'CLAS',
      name: `${'ZCL_VIM_DI3_UTILS'.padEnd(30)}GET_PO_ITEMS_FOR_DOCID`,
      owner: 'ZCL_VIM_DI3_UTILS',
    },
    {
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: `${'Z'.repeat(30)}GET_PO_ITEMS_FOR_DOCID`,
      owner: 'Z'.repeat(30),
    },
  ])(
    'loads $type/$wbtype through its CLAS repository owner without a CTS URI',
    async ({ type, wbtype, name, owner }) => {
      const { AdkTransportObjectRef } = await import('../src/index');
      const objRef = new AdkTransportObjectRef({} as any, {
        pgmid: 'LIMU',
        type,
        wbtype,
        name,
      });

      await objRef.load();

      expect(factoryGet).toHaveBeenCalledWith(owner, 'CLAS');
    },
  );

  it('uses the class URI when a METH name occupies the full fixed-width owner field', async () => {
    const { AdkTransportObjectRef } = await import('../src/index');
    const owner = `Z${'C'.repeat(29)}`;
    const objRef = new AdkTransportObjectRef({} as any, {
      pgmid: 'LIMU',
      type: 'METH',
      wbtype: 'CLAS/OM',
      name: `${'X'.repeat(30)}GET_PO_ITEMS_FOR_DOCID`,
      uri: `/sap/bc/adt/oo/classes/${owner.toLowerCase()}/source/main`,
    });

    await objRef.load();

    expect(factoryGet).toHaveBeenCalledWith(owner, 'CLAS');
  });

  it('falls back to the normalized CTS type when the workbench subtype is absent or unregistered', async () => {
    const { AdkTransportObjectRef } = await import('../src/index');
    const absentSubtype = new AdkTransportObjectRef({} as any, {
      pgmid: 'R3TR',
      type: ' tabl ',
      name: 'ZAPI_TABLE',
    });
    const unregisteredSubtype = new AdkTransportObjectRef({} as any, {
      pgmid: 'R3TR',
      type: ' tabl ',
      wbtype: ' tabl/unknown ',
      name: 'ZAPI_UNKNOWN',
    });

    await absentSubtype.load();
    await unregisteredSubtype.load();

    expect(factoryGet).toHaveBeenNthCalledWith(1, 'ZAPI_TABLE', 'TABL');
    expect(factoryGet).toHaveBeenNthCalledWith(2, 'ZAPI_UNKNOWN', 'TABL');
  });
});

describe('AdkTransportTaskRef', () => {
  it('should expose task properties', async () => {
    const mockClient = createMockClient();

    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900001');
    const task = transport.tasks[0];

    expect(task.number).toBe('DEVK900002');
    expect(task.owner).toBe('DEVELOPER');
    expect(task.description).toBe('Development task');
    expect(task.status).toBe('D');
    expect(task.statusText).toBe('Modifiable');
  });

  it('should provide access to task objects', async () => {
    const mockClient = createMockClient();

    const { initializeAdk, AdkTransport } = await import('../src/index');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get('DEVK900001');
    const task = transport.tasks[0];

    expect(task.objects).toHaveLength(2);
    expect(task.objects[0].type).toBe('CLAS');
    expect(task.objects[1].type).toBe('FUGR');
  });
});

describe('resolveTransportObjects()', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('attributes task-owned objects to the concrete child task', async () => {
    const response = {
      root: {
        object_type: 'K',
        name: 'DEVK901000',
        type: 'RQRQ',
        request: {
          number: 'DEVK901000',
          all_objects: {
            abap_object: [
              { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_FROM_TASK' },
            ],
          },
          task: [
            {
              number: 'DEVK901001',
              abap_object: [
                { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_FROM_TASK' },
              ],
            },
          ],
        },
      },
    };
    const mockClient = createTransportClientByNumber({
      DEVK901000: response,
    });
    const { initializeAdk, resolveTransportObjects } =
      await import('../src/index');
    initializeAdk(mockClient as any);

    const result = await resolveTransportObjects(['DEVK901000'], {});

    expect(result.sourceTransportMap.get('R3TR/CLAS/ZCL_FROM_TASK')).toBe(
      'DEVK901001',
    );
  });

  it('attributes request-owned objects to the concrete root request', async () => {
    const response = {
      root: {
        object_type: 'K',
        name: 'DEVK901010',
        type: 'RQRQ',
        request: {
          number: 'DEVK901010',
          abap_object: [{ pgmid: 'R3TR', type: 'PROG', name: 'ZROOT_PROGRAM' }],
          task: [
            {
              number: 'DEVK901011',
              abap_object: [
                { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_TASK_CLASS' },
              ],
            },
          ],
        },
      },
    };
    const mockClient = createTransportClientByNumber({
      DEVK901010: response,
    });
    const { initializeAdk, resolveTransportObjects } =
      await import('../src/index');
    initializeAdk(mockClient as any);

    const result = await resolveTransportObjects(['DEVK901010'], {});

    expect(result.sourceTransportMap.get('R3TR/PROG/ZROOT_PROGRAM')).toBe(
      'DEVK901010',
    );
  });

  it('resolves a directly requested task with task provenance', async () => {
    const response = {
      root: {
        object_type: 'T',
        // Some SAP/parser combinations expose the parent request here even
        // though the GET was issued for the child task.
        name: 'DEVK901020',
        type: 'RQTQ',
        request: {
          number: 'DEVK901020',
          abap_object: [
            { pgmid: 'R3TR', type: 'TABL', name: 'ZTASK_TABLE' },
            { pgmid: 'R3TR', type: 'PROG', name: 'ZPARENT_ONLY' },
          ],
        },
        task: [
          {
            number: 'DEVK901022',
            parent: 'DEVK901020',
            abap_object: [
              { pgmid: 'R3TR', type: 'PROG', name: 'ZSIBLING_ONLY' },
            ],
          },
          {
            number: 'DEVK901021',
            parent: 'DEVK901020',
            owner: 'TASKOWNER',
            desc: 'Direct task',
            status: 'D',
            status_text: 'Modifiable',
            target: 'QAS',
            abap_object: [{ pgmid: 'R3TR', type: 'TABL', name: 'ZTASK_TABLE' }],
          },
        ],
      },
    };
    const mockClient = createTransportClientByNumber({
      DEVK901021: response,
      DEVK901023: response,
    });
    const { initializeAdk, AdkTransport, resolveTransportObjects } =
      await import('../src/index');
    initializeAdk(mockClient as any);

    const transport = await AdkTransport.get(' devk901021 ');
    expect(transport.number).toBe('DEVK901021');
    expect(transport.description).toBe('Direct task');
    expect(transport.owner).toBe('TASKOWNER');
    expect(transport.status).toBe('D');
    expect(transport.statusText).toBe('Modifiable');
    expect(transport.target).toBe('QAS');

    const result = await resolveTransportObjects([' devk901021 '], {});

    expect(result.objects.map((object) => object.key)).toEqual([
      'R3TR/TABL/ZTASK_TABLE',
    ]);
    expect(result.sourceTransportMap.get('R3TR/TABL/ZTASK_TABLE')).toBe(
      'DEVK901021',
    );
    expect(result.scopeTransportNumbers).toEqual(['DEVK901021', 'DEVK901020']);
    const selected = await resolveTransportObjects(['DEVK901021'], {
      type: 'PROG',
    });
    expect(selected.objects).toEqual([]);
    await expect(resolveTransportObjects(['DEVK901023'], {})).rejects.toThrow(
      'CTS response did not identify requested task DEVK901023',
    );
  });

  it('preserves ordered first-win provenance across multiple roots', async () => {
    const firstResponse = {
      root: {
        object_type: 'K',
        name: 'DEVK901030',
        type: 'RQRQ',
        request: {
          number: 'DEVK901030',
          task: [
            {
              number: 'DEVK901031',
              abap_object: [
                { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_SHARED' },
              ],
            },
          ],
        },
      },
    };
    const secondResponse = {
      root: {
        object_type: 'K',
        name: 'DEVK901040',
        type: 'RQRQ',
        request: {
          number: 'DEVK901040',
          task: [
            {
              number: 'DEVK901041',
              abap_object: [
                { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_SHARED' },
                { pgmid: 'R3TR', type: 'PROG', name: 'ZSECOND_ONLY' },
              ],
            },
          ],
        },
      },
    };
    const mockClient = createTransportClientByNumber({
      DEVK901030: firstResponse,
      DEVK901040: secondResponse,
    });
    const { initializeAdk, resolveTransportObjects } =
      await import('../src/index');
    initializeAdk(mockClient as any);

    const result = await resolveTransportObjects(
      ['DEVK901030', 'DEVK901040'],
      {},
    );

    expect(result.objects.map((object) => object.key)).toEqual([
      'R3TR/CLAS/ZCL_SHARED',
      'R3TR/PROG/ZSECOND_ONLY',
    ]);
    expect(result.sourceTransportMap.get('R3TR/CLAS/ZCL_SHARED')).toBe(
      'DEVK901031',
    );
    expect(result.sourceTransportMap.get('R3TR/PROG/ZSECOND_ONLY')).toBe(
      'DEVK901041',
    );
  });

  it('returns a stable de-duplicated root-plus-task scope', async () => {
    const firstResponse = {
      root: {
        object_type: 'K',
        name: 'DEVK901050',
        type: 'RQRQ',
        request: {
          number: 'DEVK901050',
          task: [{ number: 'DEVK901051' }, { number: 'DEVK901052' }],
        },
        task: [{ number: 'DEVK901051' }],
      },
    };
    const secondResponse = {
      root: {
        object_type: 'K',
        name: 'DEVK901060',
        type: 'RQRQ',
        request: {
          number: 'DEVK901060',
          task: [{ number: 'DEVK901052' }, { number: 'DEVK901061' }],
        },
      },
    };
    const mockClient = createTransportClientByNumber({
      DEVK901050: firstResponse,
      DEVK901060: secondResponse,
    });
    const { initializeAdk, resolveTransportObjects } =
      await import('../src/index');
    initializeAdk(mockClient as any);

    const result = await resolveTransportObjects(
      ['DEVK901050', 'DEVK901060'],
      {},
    );

    expect(result.scopeTransportNumbers).toEqual([
      'DEVK901050',
      'DEVK901051',
      'DEVK901052',
      'DEVK901060',
      'DEVK901061',
    ]);
  });
});
