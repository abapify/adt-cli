/**
 * Regression coverage for namespace-aware QName type resolution in
 * schemaToSourceFile.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { schemaToSourceFile } from '../../src/codegen/ts-morph';
import { generateInterfaces } from '../../src/codegen/interface-generator';
import { interfaces } from '../../src/generators/interfaces';
import { resolveSchema } from '../../src/xsd/resolve';
import type { Schema } from '../../src/xsd/types';

function importedValueSchemas(): { schemaA: Schema; schemaB: Schema } {
  const schemaA: Schema = {
    $filename: 'a.xsd',
    targetNamespace: 'urn:a',
    $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
    simpleType: [
      {
        name: 'Value',
        restriction: {
          base: 'xs:string',
          enumeration: [{ value: 'alpha' }],
        },
      },
    ],
  };
  const schemaB: Schema = {
    $filename: 'b.xsd',
    targetNamespace: 'urn:b',
    $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
    simpleType: [
      {
        name: 'Value',
        restriction: {
          base: 'xs:string',
          enumeration: [{ value: 'beta' }],
        },
      },
    ],
  };
  return { schemaA, schemaB };
}

function rootWithImports(
  schemaA: Schema,
  schemaB: Schema,
  declarations: Omit<Schema, '$filename' | 'targetNamespace' | '$xmlns'>,
): Schema {
  return {
    ...declarations,
    $filename: 'root.xsd',
    targetNamespace: 'urn:root',
    $xmlns: {
      xs: 'http://www.w3.org/2001/XMLSchema',
      a: 'urn:a',
      b: 'urn:b',
    },
    $imports: [schemaA, schemaB],
  };
}

function generatedText(schema: Schema): string {
  return schemaToSourceFile(schema).sourceFile.getFullText();
}

function flattenedPluginOutput(schema: Schema): string {
  const plugin = interfaces({ flatten: true, header: false });
  const files = plugin.transform?.({
    schema: {
      name: 'types/root',
      xsdContent: '',
      schema,
      sourceName: 'test',
      xsdPath: 'types/root.xsd',
    },
    source: {
      name: 'test',
      xsdDir: '.',
      outputDir: '.',
      schemas: ['types/root'],
    },
    allSchemas: new Map(),
    allSources: {},
    rootDir: '.',
    resolveImport: () => null,
  });
  if (files instanceof Promise) {
    throw new Error('flattened interface generation unexpectedly became async');
  }
  assert.equal(files?.length, 1);
  return files?.[0]?.content ?? '';
}

function assertImportsAValue(code: string): void {
  assert.match(code, /import \{ ValueType \} from "\.\/a\.types";/, code);
  assert.ok(!code.includes('./b.types'), code);
}

describe('schemaToSourceFile QName type resolution', () => {
  it('resolves an explicit element type to the imported declaration in that namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const { sourceFile: aTypes } = schemaToSourceFile(schemaA);
    const { sourceFile: bTypes } = schemaToSourceFile(schemaB);
    assert.ok(aTypes.getFullText().includes("'alpha'"));
    assert.ok(!aTypes.getFullText().includes("'beta'"));
    assert.ok(bTypes.getFullText().includes("'beta'"));
    assert.ok(!bTypes.getFullText().includes("'alpha'"));

    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        element: [{ name: 'root', type: 'a:Value' }],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('resolves a colliding complex element type by QName namespace', () => {
    const atomLike: Schema = {
      $filename: 'atom.xsd',
      targetNamespace: 'urn:atom',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      complexType: [
        {
          name: 'LinkType',
          attribute: [{ name: 'href', type: 'xs:string', use: 'required' }],
        },
      ],
    };
    const templateLike: Schema = {
      $filename: 'template.xsd',
      targetNamespace: 'urn:template',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      complexType: [
        {
          name: 'LinkType',
          attribute: [{ name: 'template', type: 'xs:string', use: 'required' }],
        },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        atom: 'urn:atom',
        adtcomp: 'urn:template',
      },
      $imports: [atomLike, templateLike],
      element: [{ name: 'root', type: 'atom:LinkType' }],
    };

    const code = generatedText(schema);
    assert.match(code, /import \{ LinkType \} from "\.\/atom\.types";/, code);
    assert.doesNotMatch(code, /template\.types/, code);

    const flattened = flattenedPluginOutput(schema);
    assert.match(flattened, /href: string/, flattened);
    assert.doesNotMatch(flattened, /template: string/, flattened);
  });

  it('resolves a named simpleType restriction base by QName namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        simpleType: [{ name: 'Restricted', restriction: { base: 'a:Value' } }],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /export type RestrictedType = ValueType;/, code);
  });

  it('resolves an inline simpleType restriction base by QName namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        element: [
          {
            name: 'root',
            simpleType: { restriction: { base: 'a:Value' } },
          },
        ],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('resolves an attribute type by QName namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        complexType: [
          {
            name: 'Holder',
            attribute: [{ name: 'value', type: 'a:Value' }],
          },
        ],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /value\?: ValueType/, code);
  });

  it('resolves a simpleContent extension base by QName namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        complexType: [
          {
            name: 'TextPayload',
            simpleContent: {
              extension: {
                base: 'a:Value',
                attribute: [{ name: 'lang', type: 'xs:string' }],
              },
            },
          },
        ],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /\$value\?: ValueType/, code);
  });

  it('resolves a simpleContent restriction base by QName namespace', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const code = generatedText(
      rootWithImports(schemaA, schemaB, {
        complexType: [
          {
            name: 'RestrictedTextPayload',
            simpleContent: {
              restriction: {
                base: 'a:Value',
                attribute: [{ name: 'lang', type: 'xs:string' }],
              },
            },
          },
        ],
      }),
    );

    assertImportsAValue(code);
    assert.match(code, /\$value\?: ValueType/, code);
  });

  it('resolves a complexContent extension base by QName namespace', () => {
    const baseA: Schema = {
      $filename: 'base-a.xsd',
      targetNamespace: 'urn:base-a',
      complexType: [
        {
          name: 'Base',
          sequence: { element: [{ name: 'fromA', type: 'xs:string' }] },
        },
      ],
    };
    const baseB: Schema = {
      $filename: 'base-b.xsd',
      targetNamespace: 'urn:base-b',
      complexType: [
        {
          name: 'Base',
          sequence: { element: [{ name: 'fromB', type: 'xs:string' }] },
        },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a: 'urn:base-a',
        b: 'urn:base-b',
      },
      $imports: [baseA, baseB],
      complexType: [
        {
          name: 'Derived',
          complexContent: {
            extension: {
              base: 'a:Base',
              sequence: { element: [{ name: 'own', type: 'xs:string' }] },
            },
          },
        },
      ],
    };

    const code = generatedText(schema);

    assert.match(code, /import \{ BaseType \} from "\.\/base-a\.types";/, code);
    assert.ok(!code.includes('./base-b.types'), code);
    assert.match(code, /export interface DerivedType extends BaseType/, code);
  });

  it('uses the originating included schema binding for a conflicting prefix', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const includedSchema: Schema = {
      $filename: 'included.xsd',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema', imp: 'urn:a' },
      $imports: [schemaA],
      simpleType: [
        { name: 'IncludedRestricted', restriction: { base: 'imp:Value' } },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        imp: 'urn:b',
        a: 'urn:a',
        b: 'urn:b',
      },
      $imports: [schemaA, schemaB],
      $includes: [includedSchema],
    };

    const code = generatedText(schema);

    assertImportsAValue(code);
    assert.match(code, /export type IncludedRestrictedType = ValueType;/, code);
  });

  it('preserves included schema bindings through resolveSchema', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const includedSchema: Schema = {
      $filename: 'included.xsd',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema', imp: 'urn:a' },
      $imports: [schemaA],
      simpleType: [
        { name: 'IncludedRestricted', restriction: { base: 'imp:Value' } },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        imp: 'urn:b',
        a: 'urn:a',
        b: 'urn:b',
        root: 'urn:root',
      },
      $imports: [schemaB],
      $includes: [includedSchema],
      element: [{ name: 'root', type: 'root:IncludedRestricted' }],
    };

    const resolved = resolveSchema(schema, { keepImportsRef: true });
    const code = generatedText(resolved);

    assert.match(code, /export type IncludedRestrictedType = ValueType;/, code);
    assert.match(code, /export type ValueType = 'alpha';/, code);
    assert.doesNotMatch(code, /beta/, code);

    const flattened = flattenedPluginOutput(resolved);
    assert.match(flattened, /root: "alpha"/, flattened);
    assert.doesNotMatch(flattened, /beta/, flattened);
  });

  it('uses the originating included schema binding for element refs', () => {
    const baseSchemas = importedValueSchemas();
    const schemaA: Schema = {
      ...baseSchemas.schemaA,
      element: [{ name: 'item', type: 'a:Value' }],
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a: 'urn:a',
      },
    };
    const schemaB: Schema = {
      ...baseSchemas.schemaB,
      element: [{ name: 'item', type: 'b:Value' }],
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        b: 'urn:b',
      },
    };
    const includedSchema: Schema = {
      $filename: 'included.xsd',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema', imp: 'urn:a' },
      $imports: [schemaA],
      complexType: [
        {
          name: 'IncludedHolder',
          sequence: { element: [{ ref: 'imp:item' }] },
        },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        imp: 'urn:b',
        a: 'urn:a',
        b: 'urn:b',
      },
      $imports: [schemaA, schemaB],
      $includes: [includedSchema],
    };

    const code = generatedText(schema);

    assertImportsAValue(code);
    assert.match(code, /item: ValueType/, code);
  });

  it('assigns chameleon include declarations the including namespace identity', () => {
    const includedChameleon: Schema = {
      $filename: 'value-chameleon.xsd',
      simpleType: [
        {
          name: 'Value',
          restriction: {
            base: 'xs:string',
            enumeration: [{ value: 'alpha' }],
          },
        },
      ],
    };
    const schemaA: Schema = {
      $filename: 'a.xsd',
      targetNamespace: 'urn:a',
      $includes: [includedChameleon],
    };
    const { schemaB } = importedValueSchemas();
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a: 'urn:a',
        b: 'urn:b',
      },
      $imports: [schemaA, schemaB],
      element: [{ name: 'root', type: 'a:Value' }],
    };

    const code = generatedText(schema);

    assertImportsAValue(code);
    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('resolves unprefixed references in the SAP authorization chameleon shape', () => {
    const authorizationDetail: Schema = {
      $filename: 'authorizationDetail.xsd',
      element: [{ name: 'flag', type: 'xs:string' }],
      simpleType: [
        {
          name: 'Fields',
          restriction: {
            base: 'xs:string',
            enumeration: [{ value: 'ACTVT' }],
          },
        },
      ],
      complexType: [
        {
          name: 'AuthDetail',
          sequence: {
            element: [{ name: 'fields', type: 'Fields' }, { ref: 'flag' }],
          },
        },
      ],
    };
    const authorization: Schema = {
      $filename: 'authorization.xsd',
      targetNamespace: 'urn:authorization',
      $includes: [authorizationDetail],
    };
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      complexType: [
        {
          name: 'AuthDetail',
          sequence: { element: [{ name: 'wrong', type: 'xs:string' }] },
        },
      ],
    };
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        auth: 'urn:authorization',
        foreign: 'urn:foreign',
      },
      $imports: [authorization, foreign],
      element: [{ name: 'root', type: 'auth:AuthDetail' }],
    };

    const includedOutput = generatedText(authorization);
    assert.match(
      includedOutput,
      /export type FieldsType = 'ACTVT'/,
      includedOutput,
    );
    assert.match(includedOutput, /fields: FieldsType/, includedOutput);
    assert.match(includedOutput, /flag: string/, includedOutput);
    assert.ok(!includedOutput.includes('wrong'), includedOutput);

    const code = generatedText(schema);
    assert.match(
      code,
      /import \{ AuthDetailType \} from "\.\/authorization\.types";/,
      code,
    );
    assert.ok(!code.includes('./foreign.types'), code);
  });

  it('does not bind a failed chameleon QName lookup to a foreign same-named type', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      simpleType: [
        {
          name: 'Missing',
          restriction: { base: 'xs:string' },
        },
      ],
    };
    const included: Schema = {
      $filename: 'included.xsd',
      simpleType: [
        {
          name: 'UsesMissing',
          restriction: { base: 'Missing' },
        },
      ],
    };
    const schemaA: Schema = {
      $filename: 'a.xsd',
      targetNamespace: 'urn:a',
      $imports: [foreign],
      $includes: [included],
    };

    assert.throws(
      () => schemaToSourceFile(schemaA),
      /type reference "Missing" could not be resolved/,
    );
  });

  it('fails for an unbound prefixed non-built-in type reference when bindings are present', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { root: 'urn:root' },
      element: [{ name: 'root', type: 'missing:Value' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /type reference "missing:Value" uses unbound namespace prefix "missing"/,
    );
  });

  it('fails for an unbound xs built-in prefix when bindings are present', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { root: 'urn:root' },
      element: [{ name: 'root', type: 'xs:string' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /type reference "xs:string" uses unbound namespace prefix "xs"/,
    );
  });

  it('fails for a bound foreign namespace with no matching declaration', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { foreign: 'urn:foreign' },
      element: [{ name: 'root', type: 'foreign:Missing' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /type reference "foreign:Missing" could not be resolved/,
    );
  });

  it('resolves an unprefixed type in a non-XSD default namespace', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:custom',
      $xmlns: {
        '': 'urn:custom',
        xs: 'http://www.w3.org/2001/XMLSchema',
      },
      simpleType: [
        {
          name: 'string',
          restriction: { base: 'xs:int' },
        },
      ],
      element: [{ name: 'root', type: 'string' }],
    };

    const code = generatedText(schema);

    assert.match(code, /export type StringType = number;/, code);
    assert.match(code, /\{ root: StringType \}/, code);
  });

  it('fails instead of using a built-in for an unresolved non-XSD default namespace type', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:custom',
      $xmlns: {
        '': 'urn:custom',
        xs: 'http://www.w3.org/2001/XMLSchema',
      },
      element: [{ name: 'root', type: 'string' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /type reference "string" could not be resolved/,
    );
  });

  it('does not bind a foreign QName to a distinct root-local declaration', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a: 'urn:a',
      },
      simpleType: [
        {
          name: 'Value',
          restriction: { base: 'xs:string' },
        },
      ],
      element: [{ name: 'root', type: 'a:Value' }],
    };

    assert.throws(
      () => schemaToSourceFile(schema),
      /type reference "a:Value" could not be resolved/,
    );
  });

  it('preserves foreign lexical bindings through resolveSchema pre-merging', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: { x: 'http://www.w3.org/2001/XMLSchema' },
      complexType: [
        {
          name: 'Base',
          attribute: [{ name: 'value', type: 'x:string' }],
        },
      ],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        x: 'urn:not-xsd',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      complexType: [
        {
          name: 'Derived',
          complexContent: {
            extension: { base: 'foreign:Base' },
          },
        },
      ],
    };
    const resolved = resolveSchema(root, { keepImportsRef: true });

    const { code } = generateInterfaces(resolved);

    assert.match(code, /value\?: string/, code);
  });

  it('does not leak foreign prefix bindings into the resolved root schema', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: { x: 'http://www.w3.org/2001/XMLSchema' },
      complexType: [
        {
          name: 'Payload',
          sequence: { element: [{ name: 'value', type: 'x:string' }] },
        },
      ],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      $imports: [foreign],
      element: [{ name: 'root', type: 'x:string' }],
    };

    const resolved = resolveSchema(root, { keepImportsRef: true });
    assert.throws(
      () => schemaToSourceFile(resolved),
      /type reference "x:string" uses unbound namespace prefix "x"/,
    );
  });

  it('does not treat copied foreign declarations as root-namespace types', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [
        {
          name: 'Value',
          restriction: { base: 'xs:string' },
        },
      ],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        root: 'urn:root',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      element: [{ name: 'root', type: 'root:Value' }],
    };
    const resolved = resolveSchema(root, { keepImportsRef: true });

    assert.throws(
      () => schemaToSourceFile(resolved),
      /type reference "root:Value" could not be resolved/,
    );
  });

  it('does not hide an unbound xs:anyType base during resolveSchema expansion', () => {
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { other: 'urn:other' },
      complexType: [
        {
          name: 'Derived',
          complexContent: {
            extension: { base: 'xs:anyType' },
          },
        },
      ],
    };

    const resolved = resolveSchema(schema, { keepImportsRef: true });
    assert.throws(
      () => schemaToSourceFile(resolved),
      /type reference "xs:anyType" uses unbound namespace prefix "xs"/,
    );
  });

  it('expands complexContent bases by namespace through resolveSchema', () => {
    const xs = 'http://www.w3.org/2001/XMLSchema';
    const schemaA: Schema = {
      $filename: 'base-a.xsd',
      targetNamespace: 'urn:base-a',
      $xmlns: { xs },
      complexType: [
        {
          name: 'Base',
          sequence: { element: [{ name: 'fromA', type: 'xs:string' }] },
        },
      ],
    };
    const schemaB: Schema = {
      $filename: 'base-b.xsd',
      targetNamespace: 'urn:base-b',
      $xmlns: { xs },
      complexType: [
        {
          name: 'Base',
          sequence: { element: [{ name: 'fromB', type: 'xs:string' }] },
        },
      ],
    };
    const root = (imports: Schema[]): Schema => ({
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { xs, a: 'urn:base-a', b: 'urn:base-b' },
      $imports: imports,
      complexType: [
        {
          name: 'Derived',
          complexContent: {
            extension: {
              base: 'a:Base',
              sequence: { element: [{ name: 'own', type: 'xs:string' }] },
            },
          },
        },
      ],
    });

    for (const imports of [
      [schemaA, schemaB],
      [schemaB, schemaA],
    ]) {
      const resolved = resolveSchema(root(imports), { keepImportsRef: true });
      const derived = resolved.complexType?.find(
        (type) => type.name === 'Derived',
      );
      const names = derived?.all?.element?.map((element) => element.name);
      assert.deepEqual(names, ['fromA', 'own']);
    }
  });

  it('preserves foreign lexical bindings in substitution-expanded clones', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: {
        x: 'http://www.w3.org/2001/XMLSchema',
        f: 'urn:foreign',
      },
      element: [
        { name: 'abstractItem', abstract: true, type: 'x:string' },
        {
          name: 'item',
          substitutionGroup: 'f:abstractItem',
          type: 'x:string',
        },
      ],
      complexType: [
        {
          name: 'Holder',
          sequence: { element: [{ ref: 'f:abstractItem' }] },
        },
      ],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        x: 'urn:not-xsd',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      $includes: [{ $filename: 'included.xsd' }],
      element: [{ name: 'root', type: 'foreign:Holder' }],
    };
    const resolved = resolveSchema(root, { keepImportsRef: true });

    const { code } = generateInterfaces(resolved);

    assert.match(code, /item\?: string/, code);
  });

  it('preserves substitution provenance in flattened nested-path generation', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: {
        x: 'http://www.w3.org/2001/XMLSchema',
        f: 'urn:foreign',
      },
      element: [
        { name: 'abstractItem', abstract: true, type: 'x:string' },
        {
          name: 'item',
          substitutionGroup: 'f:abstractItem',
          type: 'x:string',
        },
      ],
      complexType: [
        {
          name: 'Holder',
          sequence: { element: [{ ref: 'f:abstractItem' }] },
        },
      ],
    };
    const root: Schema = {
      $filename: 'types/root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        x: 'urn:not-xsd',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      element: [{ name: 'root', type: 'foreign:Holder' }],
    };
    assert.match(flattenedPluginOutput(root), /item\?: string/);
  });

  it('flattens colliding imported simple types by explicit namespace in production order', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const root = (imports: Schema[]): Schema => ({
      $filename: 'types/root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a: 'urn:a',
        b: 'urn:b',
      },
      $imports: imports,
      element: [{ name: 'root', type: 'a:Value' }],
    });

    for (const imports of [
      [schemaA, schemaB],
      [schemaB, schemaA],
    ]) {
      const output = flattenedPluginOutput(root(imports));
      assert.match(output, /root: "alpha"/, output);
      assert.ok(!output.includes('beta'), output);
    }
  });

  it('resolves namespace aliases to one imported declaration binding', () => {
    const { schemaA, schemaB } = importedValueSchemas();
    const schema: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        a1: 'urn:a',
        a2: 'urn:a',
        b: 'urn:b',
      },
      $imports: [schemaA, schemaB],
      complexType: [
        {
          name: 'Aliases',
          sequence: {
            element: [
              { name: 'first', type: 'a1:Value' },
              { name: 'second', type: 'a2:Value' },
            ],
          },
        },
      ],
    };

    const code = generatedText(schema);

    assertImportsAValue(code);
    assert.equal(code.match(/\.\/a\.types/g)?.length, 1, code);
    assert.match(code, /first: ValueType/, code);
    assert.match(code, /second: ValueType/, code);
  });

  it('treats an unprefixed type as no-namespace in a documented schema without a default namespace', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const rootDocumented = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        root: 'urn:root',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      element: [{ name: 'root', type: 'Value' }],
    } satisfies Omit<Schema, 'complexType'>;

    assert.throws(
      () =>
        generatedText({
          ...rootDocumented,
          complexType: [{ name: 'Value' }],
        }),
      /type reference "Value" could not be resolved/,
      'a root-namespace declaration must not satisfy a no-namespace QName',
    );
    assert.throws(
      () => generatedText(rootDocumented),
      /type reference "Value" could not be resolved/,
      'a foreign same-local declaration must not satisfy a no-namespace QName',
    );
  });

  it('keeps legacy unqualified local-name fallback for incomplete schemas without xmlns bindings', () => {
    const localOnly: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      complexType: [{ name: 'Value' }],
      element: [{ name: 'root', type: 'Value' }],
    };
    assert.match(generatedText(localOnly), /\{ root: ValueType \}/);

    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      complexType: [{ name: 'ImportedValue' }],
    };
    const foreignOnly: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $imports: [foreign],
      element: [{ name: 'root', type: 'ImportedValue' }],
    };
    const code = generatedText(foreignOnly);
    assert.match(
      code,
      /import \{ ImportedValueType \} from "\.\/foreign\.types";/,
      code,
    );
    assert.match(code, /\{ root: ImportedValueType \}/, code);
  });

  it('does not expand an unprefixed complexContent base as root or foreign in a documented schema without a default namespace', () => {
    const xs = 'http://www.w3.org/2001/XMLSchema';
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: { xs },
      complexType: [
        {
          name: 'Base',
          sequence: { element: [{ name: 'foreignField', type: 'xs:string' }] },
        },
      ],
    };
    const makeRoot = (includeRootBase: boolean): Schema => ({
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { xs, root: 'urn:root', foreign: 'urn:foreign' },
      $imports: [foreign],
      complexType: [
        ...(includeRootBase
          ? [
              {
                name: 'Base',
                sequence: {
                  element: [{ name: 'rootField', type: 'xs:string' }],
                },
              },
            ]
          : []),
        {
          name: 'Derived',
          complexContent: {
            extension: {
              base: 'Base',
              sequence: { element: [{ name: 'own', type: 'xs:string' }] },
            },
          },
        },
      ],
    });

    for (const includeRootBase of [true, false]) {
      const resolved = resolveSchema(makeRoot(includeRootBase), {
        keepImportsRef: true,
      });
      const derived = resolved.complexType?.find(
        (type) => type.name === 'Derived',
      );
      assert.ok(
        derived?.complexContent?.extension,
        `unprefixed no-namespace base must remain unexpanded (root base: ${includeRootBase})`,
      );
      const serialized = JSON.stringify(derived);
      assert.ok(!serialized.includes('rootField'), serialized);
      assert.ok(!serialized.includes('foreignField'), serialized);
    }
  });

  it('tracks transitive imports introduced only through an imported schema include', () => {
    const schemaC: Schema = {
      $filename: 'c.xsd',
      targetNamespace: 'urn:c',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const includedInA: Schema = {
      $filename: 'a-included.xsd',
      $imports: [schemaC],
    };
    const schemaA: Schema = {
      $filename: 'a.xsd',
      targetNamespace: 'urn:a',
      $includes: [includedInA],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        c: 'urn:c',
      },
      $imports: [schemaA],
      element: [{ name: 'root', type: 'c:Value' }],
    };

    const code = generatedText(root);

    assert.match(code, /import \{ ValueType \} from "\.\/c\.types";/, code);
    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('deduplicates one original imported schema reached through separate include merges', () => {
    const sharedInclude: Schema = { $filename: 'c-included.xsd' };
    const schemaC: Schema = {
      $filename: 'c.xsd',
      targetNamespace: 'urn:c',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      $includes: [sharedInclude],
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const schemaA: Schema = {
      $filename: 'a.xsd',
      targetNamespace: 'urn:a',
      $imports: [schemaC],
    };
    const schemaB: Schema = {
      $filename: 'b.xsd',
      targetNamespace: 'urn:b',
      $imports: [schemaC],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        c: 'urn:c',
      },
      $imports: [schemaA, schemaB],
      element: [{ name: 'root', type: 'c:Value' }],
    };

    const code = generatedText(root);

    assert.match(code, /import \{ ValueType \} from "\.\/c\.types";/, code);
    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('preserves ambiguity for genuinely distinct declarations in one namespace', () => {
    const first: Schema = {
      $filename: 'first-c.xsd',
      targetNamespace: 'urn:c',
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const second: Schema = {
      $filename: 'second-c.xsd',
      targetNamespace: 'urn:c',
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { c: 'urn:c' },
      $imports: [first, second],
      element: [{ name: 'root', type: 'c:Value' }],
    };

    assert.throws(() => generatedText(root), /ambiguous/);
  });

  it('selects a root-namespace complex type before a foreign simple type in a resolved composite', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:a',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        root: 'urn:root',
        a: 'urn:a',
      },
      $imports: [foreign],
      complexType: [
        {
          name: 'Value',
          sequence: { element: [{ name: 'payload', type: 'xs:string' }] },
        },
      ],
      element: [{ name: 'root', type: 'root:Value' }],
    };
    const resolved = resolveSchema(root, { keepImportsRef: true });

    const code = generatedText(resolved);

    assert.match(code, /export interface ValueComplexType/, code);
    assert.match(code, /\{ root: ValueComplexType \}/, code);
  });

  it('resolves nested in-memory dependency modules while flattening', () => {
    const leaf: Schema = {
      // linkSchema records the schemaLocation lexical to the importing
      // document, so a sibling of sub/base.xsd is only leaf.xsd here.
      $filename: 'leaf.xsd',
      targetNamespace: 'urn:leaf',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [
        {
          name: 'Value',
          restriction: {
            base: 'xs:string',
            enumeration: [{ value: 'leaf' }],
          },
        },
      ],
    };
    const base: Schema = {
      $filename: 'sub/base.xsd',
      targetNamespace: 'urn:base',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        leaf: 'urn:leaf',
      },
      $imports: [leaf],
      complexType: [
        {
          name: 'Holder',
          sequence: { element: [{ name: 'value', type: 'leaf:Value' }] },
        },
      ],
    };
    const root: Schema = {
      $filename: 'types/root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        base: 'urn:base',
      },
      $imports: [base],
      // Force generation through the imported base module instead of the
      // resolved composite's same-named root declarations. The root simple
      // type also hides the leaf declaration in the pre-merged composite, so
      // correct flattening must resolve the leaf module in base.types.ts.
      complexType: [{ name: 'Holder' }],
      simpleType: [
        {
          name: 'Value',
          restriction: {
            base: 'xs:string',
            enumeration: [{ value: 'wrong' }],
          },
        },
      ],
      element: [{ name: 'root', type: 'base:Holder' }],
    };

    const output = flattenedPluginOutput(root);

    assert.match(output, /value: "leaf"/, output);
    assert.doesNotMatch(output, /wrong/, output);
    assert.doesNotMatch(output, /ValueType/, output);
  });

  it('preserves foreign lexical bindings when resolveSchema is applied twice', () => {
    const foreign: Schema = {
      $filename: 'foreign.xsd',
      targetNamespace: 'urn:foreign',
      $xmlns: {
        x: 'http://www.w3.org/2001/XMLSchema',
        f: 'urn:foreign',
      },
      element: [
        { name: 'abstractItem', abstract: true, type: 'x:string' },
        {
          name: 'item',
          substitutionGroup: 'f:abstractItem',
          type: 'x:string',
        },
      ],
      complexType: [
        {
          name: 'Holder',
          sequence: { element: [{ ref: 'f:abstractItem' }] },
        },
      ],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: {
        x: 'urn:not-xsd',
        foreign: 'urn:foreign',
      },
      $imports: [foreign],
      element: [{ name: 'root', type: 'foreign:Holder' }],
    };
    const once = resolveSchema(root, { keepImportsRef: true });
    const twice = resolveSchema(once, { keepImportsRef: true });

    const { code } = generateInterfaces(twice);

    assert.match(code, /item\?: string/, code);
  });

  it('deduplicates one shared include declaration across different include views', () => {
    const sharedInclude: Schema = {
      $filename: 'shared-include.xsd',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const schemaA: Schema = {
      $filename: 'a.xsd',
      targetNamespace: 'urn:shared',
      $includes: [sharedInclude],
    };
    const schemaB: Schema = {
      $filename: 'b.xsd',
      targetNamespace: 'urn:shared',
      $includes: [sharedInclude],
    };
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { s: 'urn:shared' },
      $imports: [schemaA, schemaB],
      element: [{ name: 'root', type: 's:Value' }],
    };

    const code = generatedText(root);

    assert.match(code, /\{ root: ValueType \}/, code);
  });

  it('indexes pre-resolved imported composite declarations by declaring namespace', () => {
    const schemaG: Schema = {
      $filename: 'g.xsd',
      targetNamespace: 'urn:g',
      $xmlns: { xs: 'http://www.w3.org/2001/XMLSchema' },
      simpleType: [{ name: 'Value', restriction: { base: 'xs:string' } }],
    };
    const schemaF: Schema = {
      $filename: 'f.xsd',
      targetNamespace: 'urn:f',
      $xmlns: {
        xs: 'http://www.w3.org/2001/XMLSchema',
        g: 'urn:g',
      },
      $imports: [schemaG],
      complexType: [
        {
          name: 'Value',
          sequence: { element: [{ name: 'payload', type: 'xs:string' }] },
        },
      ],
    };
    const resolvedF = resolveSchema(schemaF, { keepImportsRef: true });
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { f: 'urn:f' },
      $imports: [resolvedF],
      element: [{ name: 'root', type: 'f:Value' }],
    };

    const code = generatedText(root);

    assert.match(
      code,
      /import \{ ValueComplexType \} from "\.\/f\.types";/,
      code,
    );
    assert.match(code, /\{ root: ValueComplexType \}/, code);
  });

  it('preserves dependency lexical bindings when importing a pre-resolved composite', () => {
    const schemaG: Schema = {
      $filename: 'g.xsd',
      targetNamespace: 'urn:g',
      $xmlns: { x: 'http://www.w3.org/2001/XMLSchema' },
      complexType: [
        {
          name: 'Scalar',
          simpleContent: {
            extension: {
              base: 'x:string',
              attribute: [{ name: 'code', type: 'x:string' }],
            },
          },
        },
      ],
    };
    const schemaF: Schema = {
      $filename: 'f.xsd',
      targetNamespace: 'urn:f',
      $xmlns: {
        x: 'urn:not-xsd',
        g: 'urn:g',
      },
      $imports: [schemaG],
    };
    const resolvedF = resolveSchema(schemaF, { keepImportsRef: true });
    const root: Schema = {
      $filename: 'root.xsd',
      targetNamespace: 'urn:root',
      $xmlns: { g: 'urn:g' },
      $imports: [resolvedF],
      complexType: [
        {
          name: 'Wrapper',
          simpleContent: {
            extension: {
              base: 'g:Scalar',
              attribute: [{ name: 'lang', type: 'g:Scalar' }],
            },
          },
        },
      ],
    };

    const code = generatedText(root);

    assert.match(code, /\$value\?: string/, code);
    assert.match(code, /code\?: string/, code);
  });
});
