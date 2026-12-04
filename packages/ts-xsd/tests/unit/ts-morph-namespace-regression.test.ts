/**
 * Focused regression coverage for namespace-aware element reference binding
 * in schemaToSourceFile.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { schemaToSourceFile } from '../../src/codegen/ts-morph';
import type { Schema } from '../../src/xsd/types';

describe('schemaToSourceFile element reference namespace regressions', () => {
  it('throws before generating output for an unbound namespace prefix', () => {
    const schema: Schema = {
      $filename: 'document.xsd',
      targetNamespace: 'urn:document',
      $xmlns: { doc: 'urn:document' },
      complexType: [
        {
          name: 'Document',
          sequence: {
            element: [{ ref: 'missing:link', minOccurs: '0' }],
          },
        },
      ],
      element: [{ name: 'document', type: 'doc:Document' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /element reference "missing:link" uses unbound namespace prefix "missing"/,
    );
  });

  it('does not bind a same-named element from a foreign namespace', () => {
    const foreignSchema: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      element: [{ name: 'link', type: 'foreign:ForeignLinkPayload' }],
      complexType: [
        {
          name: 'ForeignLinkPayload',
          attribute: [
            { name: 'foreignOnlyHref', type: 'xs:string', use: 'required' },
          ],
        },
      ],
    };
    const schema: Schema = {
      $filename: 'document.xsd',
      targetNamespace: 'urn:document',
      $xmlns: { doc: 'urn:document' },
      $imports: [foreignSchema],
      complexType: [
        {
          name: 'Document',
          sequence: {
            element: [{ ref: 'doc:link', minOccurs: '0' }],
          },
        },
      ],
      element: [{ name: 'document', type: 'doc:Document' }],
    };

    const { sourceFile } = schemaToSourceFile(schema);
    const code = sourceFile.getFullText();

    assert.ok(!code.includes('link?:'), code);
    assert.ok(!code.includes('foreignOnlyHref'), code);
  });
});
