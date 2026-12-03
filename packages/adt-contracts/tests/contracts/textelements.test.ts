/**
 * Read-only program textelements contract scenarios.
 */

import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { adtContract } from '../../src/adt';
import {
  programTextElementsContract,
  textElementPartMediaTypes,
  textelementsContract,
} from '../../src/adt/textelements';
import { textelements } from '../../src/schemas';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

class ProgramTextElementsScenario extends ContractScenario {
  readonly name = 'Program text elements';

  readonly operations: ContractOperation[] = [
    {
      name: 'get program text elements by lowercase encoded name',
      contract: () => programTextElementsContract.get('/FIX/ZTEXTPOOL'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/programs/%2Ffix%2Fztextpool',
      headers: {
        Accept: 'application/vnd.sap.adt.textelements.v1+xml',
      },
      response: {
        status: 200,
        schema: textelements,
        fixture: fixtures.textelements.program,
      },
    },
    {
      name: 'get symbols source with vendor media type',
      contract: () =>
        programTextElementsContract.source.symbols.get('ZTEXTPOOL'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/programs/ztextpool/source/symbols',
      headers: { Accept: textElementPartMediaTypes.symbols },
    },
    {
      name: 'get selections source with vendor media type',
      contract: () =>
        programTextElementsContract.source.selections.get('ZTEXTPOOL'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/programs/ztextpool/source/selections',
      headers: { Accept: textElementPartMediaTypes.selections },
    },
    {
      name: 'get headings source with vendor media type',
      contract: () =>
        programTextElementsContract.source.headings.get('ZTEXTPOOL'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/programs/ztextpool/source/headings',
      headers: { Accept: textElementPartMediaTypes.headings },
    },
  ];
}

describe('Program text elements contract scenarios', () => {
  const scenario = new ProgramTextElementsScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes the contract only as a read-only aggregate surface', () => {
    expect(textelementsContract.programs).toBe(programTextElementsContract);
    expect(adtContract.textelements.programs).toBe(programTextElementsContract);
    expect(Object.keys(programTextElementsContract).sort()).toEqual([
      'get',
      'source',
    ]);
    expect(programTextElementsContract).not.toHaveProperty('post');
    expect(programTextElementsContract).not.toHaveProperty('put');
    expect(programTextElementsContract).not.toHaveProperty('delete');
    expect(programTextElementsContract).not.toHaveProperty('lock');
    expect(programTextElementsContract).not.toHaveProperty('unlock');
  });
});
