/**
 * Message Class Contract Scenarios
 */

import { describe, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { messageClass } from '../../src/schemas';
import { messageclassContract } from '../../src/adt/messageclass';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

class MessageClassScenario extends ContractScenario {
  readonly name = 'Message Class';

  readonly operations: ContractOperation[] = [
    {
      name: 'get message class by lowercase encoded name',
      contract: () => messageclassContract.get('/FIX/TEST_MESSAGES'),
      method: 'GET',
      path: '/sap/bc/adt/messageclass/%2Ffix%2Ftest_messages',
      headers: {
        Accept: 'application/vnd.sap.adt.mc.messageclass+xml',
      },
      response: {
        status: 200,
        schema: messageClass,
        fixture: fixtures.messageclass.single,
      },
    },
  ];
}

describe('Message Class Contract Scenarios', () => {
  const scenario = new MessageClassScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }
});
