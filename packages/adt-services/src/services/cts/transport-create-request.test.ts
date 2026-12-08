import { describe, expect, it } from 'vitest';
import type { AdkTransportRequest } from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';
import { CtsTransportCreateRequestService } from './transport-create-request';

const client = {} as AdtClient;

function transportModel(
  overrides: Partial<{
    number: string;
    description: string;
    type: string;
    target: string;
    owner: string;
    statusText: string;
    tasks: Array<{ number: string; owner: string; reportedStatus?: string }>;
  }> = {},
): AdkTransportRequest {
  return {
    number: 'DEVK900099',
    description: 'Composite transport',
    type: 'RQRQ',
    target: 'LOCAL',
    owner: 'JOHN.DOE',
    statusText: 'Modifiable',
    tasks: [{ number: 'DEVK900100', owner: 'JOHN.DOE', reportedStatus: 'D' }],
    ...overrides,
  } as unknown as AdkTransportRequest;
}

function serviceWithModel(model: AdkTransportRequest) {
  const seen: unknown[] = [];
  const service = new CtsTransportCreateRequestService(client, {
    async create(input) {
      seen.push(input);
      return model;
    },
  });
  return { service, seen };
}

describe('CtsTransportCreateRequestService', () => {
  it('uses the ADK-created transport model and returns only the canonical CLI shape', async () => {
    const model = transportModel();
    const { service, seen } = serviceWithModel(model);

    await expect(
      service.createRequestWithTask({
        description: 'Composite transport',
        type: 'K',
        target: 'LOCAL',
        project: 'PROJ',
        owner: 'JOHN.DOE',
      }),
    ).resolves.toEqual({
      transport: 'DEVK900099',
      description: 'Composite transport',
      type: 'RQRQ',
      target: 'LOCAL',
      owner: 'JOHN.DOE',
      status: 'Modifiable',
      tasks: [{ number: 'DEVK900100', owner: 'JOHN.DOE' }],
    });
    expect(seen).toEqual([
      {
        description: 'Composite transport',
        type: 'K',
        target: 'LOCAL',
        project: 'PROJ',
        owner: 'JOHN.DOE',
      },
    ]);
  });

  it('rejects when the created model has no initial modifiable task', async () => {
    const { service } = serviceWithModel(
      transportModel({
        tasks: [
          { number: 'DEVK900100', owner: 'JOHN.DOE', reportedStatus: 'R' },
        ],
      }),
    );

    await expect(
      service.createRequestWithTask({ description: 'Composite transport' }),
    ).rejects.toThrow(/no initial modifiable task/u);
  });

  it('rejects when the initial modifiable task owner does not match an explicit owner', async () => {
    const { service } = serviceWithModel(
      transportModel({
        tasks: [{ number: 'DEVK900100', owner: 'OTHER', reportedStatus: 'D' }],
      }),
    );

    await expect(
      service.createRequestWithTask({
        description: 'Composite transport',
        owner: 'JOHN.DOE',
      }),
    ).rejects.toThrow(/owned by JOHN\.DOE/u);
  });

  it('rejects a blank description before delegating to ADK operations', async () => {
    const { service, seen } = serviceWithModel(transportModel());

    await expect(
      service.createRequestWithTask({ description: '   ' }),
    ).rejects.toThrow(/must not be blank/u);
    expect(seen).toEqual([]);
  });

  it('rejects blank optional target/project/owner instead of silently omitting them', async () => {
    const { service, seen } = serviceWithModel(transportModel());

    for (const input of [
      { description: 'Composite transport', target: '   ' },
      { description: 'Composite transport', project: '   ' },
      { description: 'Composite transport', owner: '   ' },
    ]) {
      await expect(service.createRequestWithTask(input)).rejects.toThrow(
        /must not be blank/u,
      );
    }
    expect(seen).toEqual([]);
  });

  it('rejects absent or empty reported task status instead of trusting ADK fallback', async () => {
    for (const reportedStatus of [undefined, '']) {
      const { service } = serviceWithModel(
        transportModel({
          tasks: [{ number: 'DEVK900100', owner: 'JOHN.DOE', reportedStatus }],
        }),
      );

      await expect(
        service.createRequestWithTask({ description: 'Composite transport' }),
      ).rejects.toThrow(/no initial modifiable task/u);
    }
  });

  it('rejects transport types outside the advertised K/W composite action', async () => {
    const { service, seen } = serviceWithModel(transportModel());

    for (const type of ['T', 'C'] as const) {
      await expect(
        service.createRequestWithTask({
          description: 'Composite transport',
          type,
        }),
      ).rejects.toThrow(/Transport type must be K or W/u);
    }
    expect(seen).toEqual([]);
  });

  it('rejects malformed explicit owner before delegating to ADK operations', async () => {
    const { service, seen } = serviceWithModel(transportModel());

    for (const owner of ['*', 'OWNER,OTHER', '.OWNER', 'OWNER.', 'A..B']) {
      await expect(
        service.createRequestWithTask({
          description: 'Composite transport',
          owner,
        }),
      ).rejects.toThrow(/valid SAP user name/u);
    }
    expect(seen).toEqual([]);
  });
});
