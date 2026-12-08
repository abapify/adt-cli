import { describe, expect, it } from 'vitest';
import type { AdtClient, Transport } from '@abapify/adt-client';
import type { CtsReqHeader, TransportFindParams } from '@abapify/adt-contracts';
import {
  CtsInspectCurrentError,
  inspectCurrentCtsTransport,
  validateCtsInspectCurrentInput,
} from './transport-inspect-current';

interface FakeClientState {
  client: AdtClient;
  findParams: TransportFindParams[];
  contractGets: string[];
  serviceGets: string[];
  systemInfoCalls: number;
}

function row(overrides: Partial<CtsReqHeader>): CtsReqHeader {
  return {
    TRKORR: 'DEVK900001',
    TRFUNCTION: 'K',
    TRSTATUS: 'D',
    TARSYSTEM: 'PRD',
    AS4USER: 'DEVELOPER',
    AS4DATE: '2025-01-01',
    AS4TIME: '12:00:00',
    AS4TEXT: 'Transport',
    CLIENT: '100',
    ...overrides,
  };
}

function transportResponse(transport: string): unknown {
  return {
    root: {
      object_type: 'K',
      request: {
        number: transport,
        owner: 'DEVELOPER',
        desc: 'Transport',
        status: 'D',
        type: 'K',
        abap_object: [
          {
            pgmid: 'R3TR',
            type: 'CLAS',
            name: 'ZCL_INSPECT_CURRENT',
            obj_func: '',
          },
        ],
      },
    },
  };
}

function fakeClient(options: {
  userName?: string;
  rows: CtsReqHeader[];
  header?: Transport;
}): FakeClientState {
  const findParams: TransportFindParams[] = [];
  const contractGets: string[] = [];
  const serviceGets: string[] = [];
  let systemInfoCalls = 0;
  const header: Transport = options.header ?? {
    number: 'DEVK900001',
    desc: 'Transport header',
    owner: 'DEVELOPER',
    status: 'D',
    type: 'K',
  };

  const client = {
    adt: {
      core: {
        http: {
          systeminformation: {
            getSystemInfo: async () => {
              systemInfoCalls += 1;
              return { userName: options.userName };
            },
          },
        },
      },
      cts: {
        transports: {
          find: async (params: TransportFindParams) => {
            findParams.push(params);
            return { values: { DATA: { CTS_REQ_HEADER: options.rows } } };
          },
        },
        transportrequests: {
          get: async (transport: string) => {
            contractGets.push(transport);
            return transportResponse(transport);
          },
        },
      },
    },
    services: {
      transports: {
        get: async (transport: string) => {
          serviceGets.push(transport);
          return { ...header, number: transport };
        },
      },
    },
  } as unknown as AdtClient;

  return {
    client,
    findParams,
    contractGets,
    serviceGets,
    get systemInfoCalls() {
      return systemInfoCalls;
    },
  };
}

describe('validateCtsInspectCurrentInput', () => {
  it('normalizes explicit overrides without SAP I/O', () => {
    expect(
      validateCtsInspectCurrentInput({
        owner: 'developer',
        trfunction: 'k',
        status: 'd',
      }),
    ).toEqual({ owner: 'DEVELOPER', trfunction: 'K', status: 'D' });
  });

  it('accepts explicit wildcards and dotted SAP user names', () => {
    expect(
      validateCtsInspectCurrentInput({
        owner: 'john.doe',
        trfunction: '*',
        status: '*',
      }),
    ).toEqual({ owner: 'JOHN.DOE', trfunction: '*', status: '*' });

    expect(
      validateCtsInspectCurrentInput({
        owner: '*',
        trfunction: '*',
        status: '*',
      }),
    ).toEqual({ owner: '*', trfunction: '*', status: '*' });
  });

  it('rejects ambiguous malformed values', () => {
    for (const input of [
      { owner: 'DEVELOPER,OTHER' },
      { owner: ' DEVELOPER' },
      { owner: '../USER' },
      { owner: '.USER' },
      { owner: 'USER.' },
      { owner: 'USER..NAME' },
      { owner: 'USER%2F' },
      { trfunction: 'K,W' },
      { trfunction: 'Z' },
      { status: 'D,R' },
      { status: '?' },
    ]) {
      expect(() => validateCtsInspectCurrentInput(input)).toThrow(
        CtsInspectCurrentError,
      );
    }
  });
});

describe('inspectCurrentCtsTransport', () => {
  it('resolves the default owner from typed systeminformation and uses default filters', async () => {
    const fake = fakeClient({
      userName: 'developer',
      rows: [row({})],
    });

    const result = await inspectCurrentCtsTransport(fake.client);

    expect(fake.systemInfoCalls).toBe(1);
    expect(fake.findParams).toEqual([
      { _action: 'FIND', user: 'DEVELOPER', trfunction: 'K' },
    ]);
    expect(result.selection).toEqual({
      owner: 'DEVELOPER',
      trfunction: 'K',
      status: 'D',
      ownerSource: 'current_user',
    });
    expect(result.transport).toBe('DEVK900001');
  });

  it('uses explicit overrides without resolving the current user', async () => {
    const fake = fakeClient({
      rows: [row({ AS4USER: 'POWERUSER', TRFUNCTION: 'W', TRSTATUS: 'R' })],
    });

    const result = await inspectCurrentCtsTransport(fake.client, {
      owner: 'poweruser',
      trfunction: 'w',
      status: 'r',
    });

    expect(fake.systemInfoCalls).toBe(0);
    expect(fake.findParams).toEqual([
      { _action: 'FIND', user: 'POWERUSER', trfunction: 'W' },
    ]);
    expect(result.selection).toEqual({
      owner: 'POWERUSER',
      trfunction: 'W',
      status: 'R',
      ownerSource: 'explicit',
    });
  });

  it('selects the first matching transport in SAP response order and counts all matches', async () => {
    const fake = fakeClient({
      userName: 'DEVELOPER',
      rows: [
        row({ TRKORR: 'DEVK900010' }),
        row({ TRKORR: 'DEVK900011' }),
        row({ TRKORR: 'DEVK900012', TRSTATUS: 'R' }),
      ],
      header: { number: 'DEVK900010', desc: 'First header' },
    });

    const result = await inspectCurrentCtsTransport(fake.client);

    expect(result.transport).toBe('DEVK900010');
    expect(result.matchCount).toBe(2);
    expect(fake.serviceGets).toEqual(['DEVK900010']);
    expect(fake.contractGets).toEqual(['DEVK900010']);
  });

  it('fails clearly when typed current-user evidence is unavailable', async () => {
    const fake = fakeClient({ rows: [row({})] });

    await expect(inspectCurrentCtsTransport(fake.client)).rejects.toMatchObject(
      {
        code: 'current_user_unavailable',
      },
    );
    expect(fake.findParams).toEqual([]);
  });

  it('fails with not-found before header or object retrieval when nothing matches', async () => {
    const fake = fakeClient({
      userName: 'DEVELOPER',
      rows: [row({ AS4USER: 'OTHER' }), row({ TRSTATUS: 'R' })],
    });

    await expect(inspectCurrentCtsTransport(fake.client)).rejects.toMatchObject(
      { code: 'not_found' },
    );
    expect(fake.serviceGets).toEqual([]);
    expect(fake.contractGets).toEqual([]);
  });

  it('composes deterministic selection, count, exact header, and unfiltered objects payload', async () => {
    const header: Transport = {
      number: 'DEVK900001',
      desc: 'Exact header payload',
      owner: 'DEVELOPER',
      status: 'D',
      type: 'K',
      target: 'PRD',
    };
    const fake = fakeClient({ userName: 'DEVELOPER', rows: [row({})], header });

    const result = await inspectCurrentCtsTransport(fake.client);

    expect(Object.keys(result)).toEqual([
      'selection',
      'matchCount',
      'transport',
      'header',
      'objects',
    ]);
    expect(result.matchCount).toBe(1);
    expect(result.header).toEqual(header);
    expect(result.objects).toEqual({
      transports: ['DEVK900001'],
      filter: { obj_func: '*', pgmid: '*', type: '*' },
      objects: [
        {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_INSPECT_CURRENT',
          obj_func: '',
          source_transport: 'DEVK900001',
        },
      ],
    });
  });
});
