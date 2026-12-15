/**
 * Function-Group Includes Contract Scenarios
 *
 * Embedded includes (FUGR/I) CRUD operations on
 * `/sap/bc/adt/functions/groups/{groupName}/includes/{includeName}`.
 * The descriptor paths keep the speci `${...}` placeholders (mirroring
 * fmodules); the concrete URLs — including percent-encoding of namespaced
 * group and include names — are verified through a speci client below.
 */

import { describe, it, expect } from 'vitest';
import { createClient } from '@abapify/speci/rest';
import { fincludes as fincludesSchema } from '../../src/schemas';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';
import { createMockAdapter } from './base/mock-adapter';
import { functionsContract } from '../../src/adt/functions';
import { functionIncludesContract } from '../../src/adt/functions/fincludes';

const ACCEPT =
  'application/vnd.sap.adt.functions.fincludes.v2+xml, application/vnd.sap.adt.functions.fincludes.v1+xml';
const CONTENT_TYPE = 'application/vnd.sap.adt.functions.fincludes.v2+xml';
// eslint-disable-next-line no-template-curly-in-string
const GROUP_INCLUDES_PATH =
  '/sap/bc/adt/functions/groups/${groupName}/includes';
// eslint-disable-next-line no-template-curly-in-string
const INCLUDE_PATH = `${GROUP_INCLUDES_PATH}/\${includeName}`;

const INCLUDE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<finclude:abapFunctionGroupInclude xmlns:finclude="http://www.sap.com/adt/functions/fincludes" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="LZFG_DEMOF01" adtcore:type="FUGR/I"/>`;

class FunctionIncludesScenario extends ContractScenario {
  readonly name = 'Function-Group Includes';

  readonly operations: ContractOperation[] = [
    {
      name: 'get function-group include metadata',
      contract: () => functionIncludesContract.get('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'GET',
      path: INCLUDE_PATH,
      headers: { Accept: ACCEPT },
      response: { status: 200, schema: fincludesSchema },
    },
    {
      name: 'create function-group include',
      contract: () => functionIncludesContract.post('ZFG_DEMO'),
      method: 'POST',
      path: GROUP_INCLUDES_PATH,
      headers: { Accept: ACCEPT, 'Content-Type': CONTENT_TYPE },
      body: { schema: fincludesSchema },
      response: { status: 200, schema: fincludesSchema },
    },
    {
      name: 'update function-group include metadata',
      contract: () => functionIncludesContract.put('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'PUT',
      path: INCLUDE_PATH,
      headers: { Accept: ACCEPT, 'Content-Type': CONTENT_TYPE },
      body: { schema: fincludesSchema },
      response: { status: 200, schema: fincludesSchema },
    },
    {
      name: 'delete function-group include',
      contract: () =>
        functionIncludesContract.delete('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'DELETE',
      path: INCLUDE_PATH,
      response: { status: 204, schema: undefined },
    },
    {
      name: 'lock function-group include',
      contract: () => functionIncludesContract.lock('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'POST',
      path: INCLUDE_PATH,
      query: { _action: 'LOCK', accessMode: 'MODIFY' },
    },
    {
      name: 'unlock function-group include',
      contract: () =>
        functionIncludesContract.unlock('ZFG_DEMO', 'LZFG_DEMOF01', {
          lockHandle: 'LOCK123',
        }),
      method: 'POST',
      path: INCLUDE_PATH,
      query: { _action: 'UNLOCK', accessMode: 'MODIFY', lockHandle: 'LOCK123' },
    },
  ];
}

class FunctionIncludeSourceScenario extends ContractScenario {
  readonly name = 'Function-Group Include Source';

  readonly operations: ContractOperation[] = [
    {
      name: 'get main source',
      contract: () =>
        functionIncludesContract.source.main.get('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'GET',
      path: `${INCLUDE_PATH}/source/main`,
      headers: { Accept: 'text/plain' },
    },
    {
      name: 'update main source',
      contract: () =>
        functionIncludesContract.source.main.put('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'PUT',
      path: `${INCLUDE_PATH}/source/main`,
      headers: { Accept: 'text/plain', 'Content-Type': 'text/plain' },
    },
  ];
}

class FunctionIncludesModuleScenario extends ContractScenario {
  readonly name = 'Functions module – fincludes wiring';

  readonly operations: ContractOperation[] = [
    {
      name: 'groups.fincludes.get routed through functions module',
      contract: () =>
        functionsContract.groups.fincludes.get('ZFG_DEMO', 'LZFG_DEMOF01'),
      method: 'GET',
      path: INCLUDE_PATH,
      headers: { Accept: ACCEPT },
    },
  ];
}

describe('Function-Group Includes Contract Scenarios', () => {
  for (const scenario of [
    new FunctionIncludesScenario(),
    new FunctionIncludeSourceScenario(),
    new FunctionIncludesModuleScenario(),
  ]) {
    describe(scenario.name, () => {
      for (const op of scenario.operations) {
        it(op.name, async () => {
          await checkContractOperation(op);
        });
      }
    });
  }

  it('encodes plain group and include names as concrete client URLs', async () => {
    const adapter = createMockAdapter([
      {
        method: 'GET',
        path: '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01',
        response: { status: 200, body: INCLUDE_XML },
      },
    ]);
    const client = createClient(functionIncludesContract, {
      baseUrl: '',
      adapter,
    });

    const result = await client.get('zfg_demo', 'lzfg_demof01');

    expect(result.abapFunctionGroupInclude.name).toBe('LZFG_DEMOF01');
  });

  it('encodes namespaced group and include names as single client URL segments', async () => {
    const adapter = createMockAdapter([
      {
        method: 'GET',
        path: '/sap/bc/adt/functions/groups/%2FNS%2FFG_DEMO/includes/%2FNS%2FLFGF01/source/main',
        response: { status: 200, body: 'INCLUDE SOURCE' },
      },
      {
        method: 'GET',
        path: '/sap/bc/adt/functions/groups/%2FNS%2FFG_DEMO/includes/%2FNS%2FLFGF01',
        response: { status: 200, body: INCLUDE_XML },
      },
    ]);
    const client = createClient(functionIncludesContract, {
      baseUrl: '',
      adapter,
    });

    await client.get('/NS/FG_DEMO', '/NS/LFGF01');
    const source = await client.source.main.get('/NS/FG_DEMO', '/NS/LFGF01');

    expect(source).toBe('INCLUDE SOURCE');
  });
});
