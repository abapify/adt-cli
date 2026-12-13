/**
 * Tests for attribute reference (ref) cardinality in generated TypeScript
 *
 * Per W3C XSD, a local attribute reference may carry `use="required"`,
 * which makes the attribute mandatory on the referencing type. The
 * generator must honor ref-local `use` instead of treating every
 * attribute reference as optional.
 *
 * @see https://www.w3.org/TR/xmlschema11-1/#cAttribute_Declarations
 */

import { describe, test as it } from 'node:test';
import { strict as assert } from 'node:assert';
import { schemaToSourceFile } from '../../src/codegen/ts-morph';
import type { Schema } from '../../src/xsd/types';

describe('codegen/ts-morph attribute ref cardinality', () => {
  it('generates non-optional property for ref with use="required"', () => {
    const schema: Schema = {
      $filename: 'test.xsd',
      complexType: [
        {
          name: 'Checkin',
          attribute: [{ ref: 'adtcore:name', use: 'required' }],
        },
      ],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(code.includes('name: string'), code);
    assert.ok(!code.includes('name?:'), code);
  });

  it('keeps refs without use="required" optional', () => {
    const schema: Schema = {
      $filename: 'test.xsd',
      complexType: [
        {
          name: 'Checkin',
          attribute: [
            { ref: 'adtcore:name', use: 'required' },
            { ref: 'adtcore:description' },
          ],
        },
      ],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(code.includes('description?: string'), code);
  });

  it('keeps refs with use="optional" optional', () => {
    const schema: Schema = {
      $filename: 'test.xsd',
      complexType: [
        {
          name: 'Checkin',
          attribute: [{ ref: 'adtcore:description', use: 'optional' }],
        },
      ],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(code.includes('description?: string'), code);
  });

  it('removes refs with use="prohibited"', () => {
    const schema: Schema = {
      $filename: 'test.xsd',
      complexType: [
        {
          name: 'Checkin',
          attribute: [
            { ref: 'adtcore:name', use: 'required' },
            { ref: 'adtcore:description', use: 'prohibited' },
          ],
        },
      ],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(code.includes('name: string'), code);
    assert.ok(!code.includes('description'), code);
  });

  it('does not change direct attribute cardinality behavior', () => {
    const schema: Schema = {
      $filename: 'test.xsd',
      complexType: [
        {
          name: 'Direct',
          attribute: [
            { name: 'requiredAttr', type: 'xs:string', use: 'required' },
            { name: 'plainAttr', type: 'xs:string' },
          ],
        },
      ],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(code.includes('requiredAttr: string'), code);
    assert.ok(code.includes('plainAttr?: string'), code);
  });
});
