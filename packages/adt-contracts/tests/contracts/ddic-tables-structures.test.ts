/**
 * DDIC Table/Structure Contract Scenarios
 *
 * TABL/DT (database tables) and TABL/DS (structures) contract definitions.
 * Focus: namespaced DDIC names (`/NS/Z_DEMO_TABL`) must be percent-encoded
 * as one path segment (`%2Fns%2Fz_demo_tabl`) — a raw leading slash would
 * be treated as a path separator by SAP ADT.
 */

import { describe, it } from 'vitest';
import { blueSource } from '../../src/schemas';
import { tablesContract } from '../../src/adt/ddic/tables';
import { structuresContract } from '../../src/adt/ddic/structures';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

const TABLES_BASE = '/sap/bc/adt/ddic/tables';
const STRUCTURES_BASE = '/sap/bc/adt/ddic/structures';

class DdicTableScenario extends ContractScenario {
  readonly name = 'DDIC Table (TABL/DT)';

  readonly operations: ContractOperation[] = [
    {
      name: 'percent-encodes a namespaced table name as one path segment',
      contract: () => tablesContract.get('/NS/Z_DEMO_TABL'),
      method: 'GET',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl`,
      headers: {
        Accept:
          'application/vnd.sap.adt.blues.v1+xml, application/vnd.sap.adt.tables.v2+xml',
      },
      response: { status: 200, schema: blueSource },
    },
    {
      name: 'keeps a plain table name lowercased without escaping',
      contract: () => tablesContract.get('Z_DEMO_TABL'),
      method: 'GET',
      path: `${TABLES_BASE}/z_demo_tabl`,
      response: { status: 200, schema: blueSource },
    },
    {
      name: 'percent-encodes the namespaced table name on the source endpoint',
      contract: () => tablesContract.source.main.get('/NS/Z_DEMO_TABL'),
      method: 'GET',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl/source/main`,
      headers: { Accept: 'text/plain' },
    },
    {
      name: 'percent-encodes the namespaced table name on the objectstructure endpoint',
      contract: () => tablesContract.objectstructure('/NS/Z_DEMO_TABL'),
      method: 'GET',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl/objectstructure`,
    },
    {
      name: 'percent-encodes the namespaced table name on PUT metadata',
      contract: () =>
        tablesContract.put('/NS/Z_DEMO_TABL', { corrNr: 'DEVK900001' }),
      method: 'PUT',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl`,
      query: { corrNr: 'DEVK900001' },
      body: { schema: blueSource },
    },
    {
      name: 'percent-encodes the namespaced table name on DELETE',
      contract: () =>
        tablesContract.delete('/NS/Z_DEMO_TABL', { corrNr: 'DEVK900001' }),
      method: 'DELETE',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl`,
      query: { corrNr: 'DEVK900001' },
    },
    {
      name: 'percent-encodes the namespaced table name on LOCK',
      contract: () => tablesContract.lock('/NS/Z_DEMO_TABL'),
      method: 'POST',
      path: `${TABLES_BASE}/%2Fns%2Fz_demo_tabl`,
      query: { _action: 'LOCK', accessMode: 'MODIFY' },
    },
  ];
}

class DdicStructureScenario extends ContractScenario {
  readonly name = 'DDIC Structure (TABL/DS)';

  readonly operations: ContractOperation[] = [
    {
      name: 'percent-encodes a namespaced structure name as one path segment',
      contract: () => structuresContract.get('/NS/Z_DEMO_STRUCT'),
      method: 'GET',
      path: `${STRUCTURES_BASE}/%2Fns%2Fz_demo_struct`,
      headers: {
        Accept:
          'application/vnd.sap.adt.structures.v2+xml, application/vnd.sap.adt.structures.v1+xml',
      },
      response: { status: 200, schema: blueSource },
    },
    {
      name: 'keeps a plain structure name lowercased without escaping',
      contract: () => structuresContract.get('Z_DEMO_STRUCT'),
      method: 'GET',
      path: `${STRUCTURES_BASE}/z_demo_struct`,
      response: { status: 200, schema: blueSource },
    },
    {
      name: 'percent-encodes the namespaced structure name on the source endpoint',
      contract: () => structuresContract.source.main.get('/NS/Z_DEMO_STRUCT'),
      method: 'GET',
      path: `${STRUCTURES_BASE}/%2Fns%2Fz_demo_struct/source/main`,
      headers: { Accept: 'text/plain' },
    },
    {
      name: 'percent-encodes the namespaced structure name on the objectstructure endpoint',
      contract: () => structuresContract.objectstructure('/NS/Z_DEMO_STRUCT'),
      method: 'GET',
      path: `${STRUCTURES_BASE}/%2Fns%2Fz_demo_struct/objectstructure`,
    },
    {
      name: 'percent-encodes the namespaced structure name on PUT metadata',
      contract: () =>
        structuresContract.put('/NS/Z_DEMO_STRUCT', { corrNr: 'DEVK900001' }),
      method: 'PUT',
      path: `${STRUCTURES_BASE}/%2Fns%2Fz_demo_struct`,
      query: { corrNr: 'DEVK900001' },
      body: { schema: blueSource },
    },
    {
      name: 'percent-encodes the namespaced structure name on LOCK',
      contract: () => structuresContract.lock('/NS/Z_DEMO_STRUCT'),
      method: 'POST',
      path: `${STRUCTURES_BASE}/%2Fns%2Fz_demo_struct`,
      query: { _action: 'LOCK', accessMode: 'MODIFY' },
    },
  ];
}

describe('DDIC Table Contract Scenarios', () => {
  const scenario = new DdicTableScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }
});

describe('DDIC Structure Contract Scenarios', () => {
  const scenario = new DdicStructureScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }
});
