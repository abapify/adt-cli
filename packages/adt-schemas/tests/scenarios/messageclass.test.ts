import { describe, it, expect } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  Scenario,
  checkScenarioFixture,
  type SchemaType,
} from './base/scenario';
import { messageClass } from '../../src/schemas/index';

/**
 * Message class response — GET /sap/bc/adt/messageclass/{name}.
 * The fixture uses SAP's MessageClass namespace and qualified adtcore/mc
 * attributes from the public abap-adt-py response evidence.
 */
class MessageClassScenario extends Scenario<typeof messageClass> {
  readonly schema = messageClass;
  readonly fixtures = [fixtures.messageclass.single];

  validateParsed(data: SchemaType<typeof messageClass>): void {
    const classData = data.messageClass;
    expect(classData).toBeDefined();
    expect(classData.name).toBe('ZTEST_MESSAGES');
    expect(classData.type).toBe('MSAG/N');
    expect(classData.description).toBe('Test messages');
    expect(classData.language).toBe('DE');
    expect(classData.masterLanguage).toBe('EN');
    expect(classData.packageRef?.name).toBe('ZTEST_PACKAGE');
    const messages = classData.messages ?? [];
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      msgno: '001',
      msgtext: 'Test message',
      selfexplainatory: true,
      documented: false,
    });
    expect(messages[1].msgtext).toBe('');
  }

  override validateBuilt(xml: string): void {
    expect(xml).toContain('xmlns:mc="http://www.sap.com/adt/MessageClass"');
    expect(xml).toContain('<mc:messageClass');
    expect(xml).toContain('name="ZTEST_MESSAGES"');
    expect(xml).toContain('<mc:messages');
    expect(xml).toContain('msgno="001"');
  }
}

describe('MessageClassScenario', () => {
  const scenario = new MessageClassScenario();
  for (const fixture of scenario.fixtures) {
    it(fixture.path.replace('.xml', ''), async () => {
      await checkScenarioFixture(scenario, fixture);
    });
  }
});
