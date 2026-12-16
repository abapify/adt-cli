/**
 * Read-only program and class textelements contract scenarios.
 */

import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { adtContract } from '../../src/adt';
import {
  classTextElementsContract,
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

class ClassTextElementsScenario extends ContractScenario {
  readonly name = 'Class text elements';

  readonly operations: ContractOperation[] = [
    {
      name: 'get class text elements by lowercase encoded name',
      contract: () => classTextElementsContract.get('/FIX/ZCL_DEMO_TEXT'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/classes/%2Ffix%2Fzcl_demo_text',
      headers: {
        Accept: 'application/vnd.sap.adt.textelements.v1+xml',
      },
      response: {
        status: 200,
        schema: textelements,
      },
    },
    {
      name: 'get class text symbols source with vendor media type',
      contract: () =>
        classTextElementsContract.source.symbols.get('ZCL_DEMO_TEXT'),
      method: 'GET',
      path: '/sap/bc/adt/textelements/classes/zcl_demo_text/source/symbols',
      headers: { Accept: textElementPartMediaTypes.symbols },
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

describe('Class text elements contract scenarios', () => {
  const scenario = new ClassTextElementsScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes the classes contract only as a read-only aggregate surface', () => {
    expect(textelementsContract.classes).toBe(classTextElementsContract);
    expect(adtContract.textelements.classes).toBe(classTextElementsContract);
    expect(Object.keys(classTextElementsContract).sort()).toEqual([
      'get',
      'source',
    ]);
    expect(Object.keys(classTextElementsContract.source)).toEqual(['symbols']);
    expect(classTextElementsContract).not.toHaveProperty('post');
    expect(classTextElementsContract).not.toHaveProperty('put');
    expect(classTextElementsContract).not.toHaveProperty('delete');
    expect(classTextElementsContract).not.toHaveProperty('lock');
    expect(classTextElementsContract).not.toHaveProperty('unlock');
  });
});
