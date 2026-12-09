/**
 * CTS (Change and Transport System) Contract Scenarios
 *
 * NOTE: CTS contracts use plain objects with methods (not wrapped with contract()),
 * so client call tests are not applicable here. The contract definition tests
 * verify the structure is correct.
 */

import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  transportmanagmentSingle,
  transportmanagmentCreate,
  transportfind,
  transportmanagment,
} from '../../src/schemas';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';
import { transports, TransportFunction } from '../../src/adt/cts/transports';
import {
  transportrequests,
  transportUpdateBodySchema,
} from '../../src/adt/cts/transportrequests';

class TransportsScenario extends ContractScenario {
  readonly name = 'CTS Transports';

  readonly operations: ContractOperation[] = [
    {
      name: 'find transports',
      contract: () =>
        transports.find({
          _action: 'FIND',
          user: '*',
          trfunction: TransportFunction.ALL,
        }),
      method: 'GET',
      path: '/sap/bc/adt/cts/transports',
      headers: { Accept: '*/*' },
      query: { _action: 'FIND', user: '*', trfunction: '*' },
      response: {
        status: 200,
        schema: transportfind,
      },
    },
    {
      name: 'find workbench requests for user',
      contract: () =>
        transports.find({
          _action: 'FIND',
          user: 'DEVELOPER',
          trfunction: TransportFunction.WORKBENCH,
        }),
      method: 'GET',
      path: '/sap/bc/adt/cts/transports',
      query: { _action: 'FIND', user: 'DEVELOPER', trfunction: 'K' },
      response: { status: 200, schema: transportfind },
    },
  ];
}

class TransportRequestsScenario extends ContractScenario {
  readonly name = 'CTS Transport Requests';

  readonly operations: ContractOperation[] = [
    {
      name: 'list all transports',
      contract: () => transportrequests.list(),
      method: 'GET',
      path: '/sap/bc/adt/cts/transportrequests',
      headers: { Accept: '*/*' },
      response: { status: 200, schema: transportmanagment },
    },
    {
      name: 'list with target filter',
      contract: () => transportrequests.list({ targets: 'PRD' }),
      method: 'GET',
      path: '/sap/bc/adt/cts/transportrequests',
      query: { targets: 'PRD' },
      response: { status: 200, schema: transportmanagment },
    },
    {
      name: 'get single transport',
      contract: () => transportrequests.get('DEVK900001'),
      method: 'GET',
      path: '/sap/bc/adt/cts/transportrequests/DEVK900001',
      headers: { Accept: 'application/vnd.sap.adt.transportorganizer.v1+xml' },
      response: {
        status: 200,
        schema: transportmanagmentSingle,
        fixture: fixtures.transport.single,
      },
    },
    {
      name: 'create transport',
      contract: () => transportrequests.create(),
      method: 'POST',
      path: '/sap/bc/adt/cts/transportrequests',
      headers: {
        Accept: 'application/vnd.sap.adt.transportorganizer.v1+xml',
        'Content-Type': 'application/xml',
      },
      body: {
        schema: transportmanagmentCreate,
        fixture: fixtures.transport.create,
      },
      response: { status: 200, schema: transportmanagmentSingle },
    },
    {
      name: 'update transport',
      contract: () =>
        transportrequests.put('DEVK900001', { lockHandle: 'LOCK_HANDLE' }),
      method: 'PUT',
      path: '/sap/bc/adt/cts/transportrequests/DEVK900001',
      query: { lockHandle: 'LOCK_HANDLE' },
      headers: {
        Accept: 'application/vnd.sap.adt.transportorganizer.v1+xml',
        'Content-Type': 'application/xml',
      },
      body: { schema: transportUpdateBodySchema },
      response: { status: 200, schema: transportmanagmentSingle },
    },
    {
      name: 'release transport (POST action)',
      contract: () => transportrequests.post('DEVK900001'),
      method: 'POST',
      path: '/sap/bc/adt/cts/transportrequests/DEVK900001',
      headers: {
        Accept: 'application/vnd.sap.adt.transportorganizer.v1+xml',
        'Content-Type': 'application/xml',
      },
      body: { schema: transportmanagment },
      response: { status: 200, schema: transportmanagment },
    },
    {
      name: 'delete transport',
      contract: () => transportrequests.delete('DEVK900001'),
      method: 'DELETE',
      path: '/sap/bc/adt/cts/transportrequests/DEVK900001',
      response: { status: 204, schema: undefined },
    },
  ];
}

// Run scenarios
describe('CTS (Change and Transport System) Contract Scenarios', () => {
  it('declares non-default update options so speci treats the third runtime argument as the body', () => {
    // speci derives the body position from Function.length. A default-valued
    // second parameter would incorrectly make the options object the body.
    expect(transportrequests.put).toHaveLength(2);
  });

  it('serializes the typed transport update body without manual XML', () => {
    if (!transportUpdateBodySchema.build) {
      throw new Error('transportUpdateBodySchema must serialize update bodies');
    }
    const xml = transportUpdateBodySchema.build({
      root: {
        request: {
          desc: 'Updated description',
          target: 'QAS',
          cts_project: 'CTS_PROJECT',
        },
      },
    });
    expect(xml).toContain('<tm:root');
    expect(xml).toContain('<tm:request');
    expect(xml).toContain('tm:desc="Updated description"');
    expect(xml).toContain('tm:target="QAS"');
    expect(xml).toContain('tm:cts_project="CTS_PROJECT"');
  });

  it('encodes transport identifiers as exactly one path segment', () => {
    for (const transport of ['../systeminformation', '%2e%2e']) {
      const endpoints = [
        transportrequests.get(transport),
        transportrequests.post(transport),
        transportrequests.put(transport, {}),
        transportrequests.delete(transport),
        transportrequests.useraction.release(transport),
        transportrequests.useraction.reassign(transport, {
          targetUser: 'DEVELOPER',
        }),
        transportrequests.useraction.addTask(transport, { owner: 'DEVELOPER' }),
      ];

      for (const endpoint of endpoints) {
        expect(endpoint.path).toContain(encodeURIComponent(transport));
        expect(endpoint.path).not.toContain('../');
        expect(new URL(endpoint.path, 'https://example.com').pathname).toBe(
          endpoint.path,
        );
      }
    }
  });

  it('rejects blank and exact dot-only transport identifiers', () => {
    for (const transport of ['.', '..']) {
      expect(() => transportrequests.delete(transport)).toThrow(
        'Transport identifier must not be a dot path segment',
      );
    }
    expect(() => transportrequests.delete('')).toThrow(
      'Transport identifier is required',
    );
    expect(() => transportrequests.delete('   ')).toThrow(
      'Transport identifier is required',
    );
  });

  describe('CTS Transports', () => {
    const scenario = new TransportsScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });

  describe('CTS Transport Requests', () => {
    const scenario = new TransportRequestsScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });
});
