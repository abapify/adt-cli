import { describe, expect, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { AdkTransportRequest, type AdkTransportTask } from '@abapify/adk';
import type { LockEntry, LockService, LockStore } from '@abapify/adt-locks';
import { CtsTransportLifecycleService } from './transport-lifecycle';

function transport(overrides: Partial<AdkTransportRequest> = {}) {
  const model = {
    number: 'DEVK900001',
    status: 'D',
    statusText: 'Modifiable',
    owner: 'OLDUSER',
    description: 'Lifecycle test',
    target: 'PRD',
    targetDescription: 'Production',
    tasks: [],
    objects: [],
    update: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue({ success: true }),
    releaseAll: vi.fn().mockResolvedValue({ success: true }),
    reassign: vi.fn().mockResolvedValue(undefined),
    addTask: vi.fn().mockImplementation((owner: string) => {
      const task = {
        number: 'DEVK900004',
        owner,
        status: 'D',
      } as AdkTransportTask;
      model.tasks.push(task);
      return Promise.resolve(task);
    }),
    ...overrides,
  } as unknown as AdkTransportRequest;
  return model;
}

describe('CtsTransportLifecycleService', () => {
  it('updates through ADK once and returns only supplied update fields', async () => {
    const model = transport();
    const getTransport = vi.fn().mockResolvedValue(model);
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport,
    });

    await expect(
      service.update({
        transport: ' devk900001 ',
        description: 'Updated text',
        project: 'CTS_PROJECT',
      }),
    ).resolves.toEqual({
      status: 'updated',
      transport: 'DEVK900001',
      description: 'Updated text',
      project: 'CTS_PROJECT',
    });
    expect(getTransport).toHaveBeenCalledWith('DEVK900001', expect.anything());
    expect(model.update).toHaveBeenCalledTimes(1);
    expect(model.update).toHaveBeenCalledWith({
      description: 'Updated text',
      project: 'CTS_PROJECT',
    });
  });

  it('wires a configured lock store into the default ADK lock service', async () => {
    const entries: LockEntry[] = [];
    const store: LockStore = {
      register: vi.fn((entry: LockEntry) => {
        entries.push(entry);
      }),
      deregister: vi.fn(),
      list: vi.fn(() => entries),
      clear: vi.fn(() => {
        entries.length = 0;
      }),
    };
    const client = {
      fetch: vi
        .fn()
        .mockResolvedValue(
          '<DATA><LOCK_HANDLE>HANDLE</LOCK_HANDLE><CORRNR>DEVK900001</CORRNR></DATA>',
        ),
    } as unknown as AdtClient;
    let lockService: LockService | undefined;
    const getSpy = vi
      .spyOn(AdkTransportRequest, 'get')
      .mockImplementation(async (_number, context) => {
        lockService = context?.lockService;
        return transport();
      });
    try {
      const service = new CtsTransportLifecycleService(client, undefined, {
        lockStore: store,
      });

      await service.getTransport('DEVK900001');
      expect(lockService).toBeDefined();
      await lockService!.lock('/sap/bc/adt/cts/transportrequests/DEVK900001');

      expect(store.register).toHaveBeenCalledWith(
        expect.objectContaining({
          objectUri: '/sap/bc/adt/cts/transportrequests/DEVK900001',
          lockHandle: 'HANDLE',
          transport: 'DEVK900001',
        }),
      );
    } finally {
      getSpy.mockRestore();
    }
  });

  it('rejects missing, blank, and whitespace-padded update input before loading', async () => {
    const getTransport = vi.fn();
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport,
    });

    await expect(service.update({ transport: 'DEVK900001' })).rejects.toThrow(
      'At least one of description, target, or project',
    );
    await expect(
      service.update({ transport: 'DEVK900001', description: '   ' }),
    ).rejects.toThrow('must not be blank or whitespace-padded');
    await expect(
      service.update({ transport: 'DEVK900001', target: ' QAS' }),
    ).rejects.toThrow('must not be blank or whitespace-padded');
    await expect(
      service.update({ transport: 'DEVK900001', project: 'PRJ ' }),
    ).rejects.toThrow('must not be blank or whitespace-padded');
    await expect(
      service.update({ transport: ' ', description: 'Updated text' }),
    ).rejects.toThrow('Transport identifier is required');
    expect(getTransport).not.toHaveBeenCalled();
  });

  it('normalizes delete identifiers, delegates once, and returns the shared result', async () => {
    const deleteTransport = vi.fn().mockResolvedValue(undefined);
    const client = {
      services: { transports: { delete: deleteTransport } },
    } as unknown as AdtClient;
    const service = new CtsTransportLifecycleService(client, {
      getTransport: vi.fn(),
    });

    await expect(
      service.delete({ transport: ' devk900001 ' }),
    ).resolves.toEqual({
      status: 'deleted',
      transport: 'DEVK900001',
    });
    expect(deleteTransport).toHaveBeenCalledTimes(1);
    expect(deleteTransport).toHaveBeenCalledWith('DEVK900001');
  });

  it('rejects blank delete identifiers before delegation', async () => {
    const deleteTransport = vi.fn().mockResolvedValue(undefined);
    const client = {
      services: { transports: { delete: deleteTransport } },
    } as unknown as AdtClient;
    const service = new CtsTransportLifecycleService(client, {
      getTransport: vi.fn(),
    });

    await expect(service.delete({ transport: '   ' })).rejects.toThrow(
      'Transport identifier is required',
    );
    expect(deleteTransport).not.toHaveBeenCalled();
  });

  it('propagates delete delegation errors', async () => {
    const failure = new Error('typed delete failed');
    const deleteTransport = vi.fn().mockRejectedValue(failure);
    const client = {
      services: { transports: { delete: deleteTransport } },
    } as unknown as AdtClient;
    const service = new CtsTransportLifecycleService(client, {
      getTransport: vi.fn(),
    });

    await expect(service.delete({ transport: 'DEVK900001' })).rejects.toBe(
      failure,
    );
  });

  it('surfaces release failures from ADK', async () => {
    const model = transport({
      release: vi.fn().mockResolvedValue({
        success: false,
        message: 'Release report failed',
      }),
    });
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport: vi.fn().mockResolvedValue(model),
    });

    await expect(service.release({ transport: 'DEVK900001' })).rejects.toThrow(
      'Release report failed',
    );
  });

  it('normalizes padded lowercase release identifiers', async () => {
    const model = transport();
    const getTransport = vi.fn().mockResolvedValue(model);
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport,
    });

    await expect(
      service.release({ transport: ' devk900001 ' }),
    ).resolves.toMatchObject({
      status: 'released',
      transport: 'DEVK900001',
    });
    expect(getTransport).toHaveBeenCalledWith('DEVK900001', expect.anything());
  });

  it('returns the same structured lifecycle results to delivery adapters', async () => {
    const model = transport();
    model.reassign = vi.fn().mockImplementation(async (newOwner: string) => {
      (model as unknown as { owner: string }).owner = newOwner;
    });
    const getTransport = vi.fn().mockResolvedValue(model);
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport,
    });

    await expect(
      service.createTask({
        transport: 'devk900001',
        owner: 'newuser',
      }),
    ).resolves.toEqual({
      status: 'created',
      transport: 'DEVK900001',
      task: 'DEVK900004',
      owner: 'NEWUSER',
    });
    expect(model.addTask).toHaveBeenCalledWith('NEWUSER');
    await expect(
      service.release({ transport: 'DEVK900001', releaseAll: false }),
    ).resolves.toMatchObject({
      status: 'released',
      transport: 'DEVK900001',
    });
    await expect(
      service.reassign({
        transport: ' devk900001 ',
        newOwner: ' newuser ',
        recursive: true,
      }),
    ).resolves.toEqual({
      status: 'reassigned',
      transport: 'DEVK900001',
      previousOwner: 'OLDUSER',
      newOwner: 'NEWUSER',
      recursive: true,
    });
    expect(getTransport).toHaveBeenLastCalledWith(
      'DEVK900001',
      expect.anything(),
    );
    expect(model.reassign).toHaveBeenCalledWith('NEWUSER', true);
  });

  it('rejects empty reassignment identity', async () => {
    const service = new CtsTransportLifecycleService({} as AdtClient, {
      getTransport: vi.fn(),
    });

    await expect(
      service.reassign({ transport: ' ', newOwner: 'NEWUSER' }),
    ).rejects.toThrow('Transport and new owner are required');
    await expect(
      service.reassign({ transport: 'DEVK900001', newOwner: ' ' }),
    ).rejects.toThrow('Transport and new owner are required');
  });
});
