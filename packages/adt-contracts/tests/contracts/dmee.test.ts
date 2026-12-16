/**
 * DMEE format-tree contract scenarios.
 *
 * The surface is the standard OData V2 function import
 * `MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent` — not an `/sap/bc/adt/*`
 * endpoint. Keys travel as OData single-quoted string literals.
 */

import { describe, expect, it } from 'vitest';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';
import { treeContent } from '../../src/adt/dmee/tree-content';
import {
  dmeeXmlTreeContentSchema,
  normalizeDmeeXmlTreeContent,
  odataStringLiteral,
} from '../../src/adt/dmee/schema';

const BASE = '/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent';

class DmeeScenario extends ContractScenario {
  readonly name = 'DMEE format trees';

  readonly operations: ContractOperation[] = [
    {
      name: 'get XML tree content',
      contract: () => treeContent.getXmlTreeContent('PAYM', 'Z_DEMO_XML_CT'),
      method: 'GET',
      path: BASE,
      headers: { Accept: 'application/json' },
      query: {
        HierarchyTree: "'Z_DEMO_XML_CT'",
        HierarchyTreeType: "'PAYM'",
        $format: 'json',
      },
      response: { status: 200, schema: dmeeXmlTreeContentSchema },
    },
  ];
}

describe('DMEE format-tree contract', () => {
  const scenario = new DmeeScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('doubles embedded single quotes in OData string literals', () => {
    expect(odataStringLiteral("O'BRIEN")).toBe("'O''BRIEN'");
    expect(odataStringLiteral('')).toBe("''");
    expect(odataStringLiteral('Z_DEMO')).toBe("'Z_DEMO'");
  });

  it('escapes single quotes in both download keys', () => {
    const contract = treeContent.getXmlTreeContent("P'YM", "Z'X");
    expect(contract.query).toEqual({
      HierarchyTree: "'Z''X'",
      HierarchyTreeType: "'P''YM'",
      $format: 'json',
    });
  });

  it('parses the OData V2 JSON envelope', () => {
    const body = JSON.stringify({
      d: {
        HierarchyTree: 'Z_DEMO_XML_CT',
        HierarchyTreeType: 'PAYM',
        XMLContent:
          '<?xml version="1.0"?><DMEEX><Tree version="000"></Tree></DMEEX>',
        MessageType: 'S',
        Message: '',
      },
    });
    const parsed = dmeeXmlTreeContentSchema.parse(body);
    expect(normalizeDmeeXmlTreeContent(parsed)).toMatchObject({
      HierarchyTree: 'Z_DEMO_XML_CT',
      HierarchyTreeType: 'PAYM',
      MessageType: 'S',
    });
    expect(normalizeDmeeXmlTreeContent(parsed)?.XMLContent).toContain(
      '<DMEEX>',
    );
  });

  it('normalizes an empty body to an undefined entity', () => {
    expect(normalizeDmeeXmlTreeContent({})).toBeUndefined();
    expect(
      normalizeDmeeXmlTreeContent(dmeeXmlTreeContentSchema.parse('')),
    ).toBeUndefined();
  });

  it('builds the response schema back to JSON', () => {
    const build = dmeeXmlTreeContentSchema.build;
    expect(build).toBeDefined();
    const rebuilt =
      build?.({
        d: { HierarchyTree: 'Z_DEMO', MessageType: 'E', Message: 'missing' },
      }) ?? '';
    expect(JSON.parse(rebuilt)).toEqual({
      d: { HierarchyTree: 'Z_DEMO', MessageType: 'E', Message: 'missing' },
    });
  });
});
