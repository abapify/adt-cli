/**
 * Tests for codegen/ts-morph module
 *
 * Tests schema to ts-morph SourceFile conversion.
 */

import { describe, test as it } from 'node:test';
import { strict as assert } from 'node:assert';
import { Project } from 'ts-morph';
import { schemaToSourceFile } from '../../src/codegen/ts-morph';
import {
  deriveRootTypeName,
  generateInterfaces,
} from '../../src/codegen/interface-generator';
import type { Schema, TopLevelComplexType } from '../../src/xsd/types';
import { resolveSchema } from '../../src/xsd/resolve';

describe('codegen/ts-morph', () => {
  describe('deriveRootTypeName', () => {
    it('derives name from filename with .xsd extension', () => {
      assert.equal(deriveRootTypeName('discovery.xsd'), 'DiscoverySchema');
    });

    it('derives name from filename without extension', () => {
      assert.equal(deriveRootTypeName('discovery'), 'DiscoverySchema');
    });

    it('handles path in filename', () => {
      assert.equal(
        deriveRootTypeName('path/to/discovery.xsd'),
        'DiscoverySchema',
      );
    });

    it('returns undefined for undefined input', () => {
      assert.equal(deriveRootTypeName(undefined), undefined);
    });
  });

  describe('schemaToSourceFile', () => {
    it('creates source file from empty schema', () => {
      const schema: Schema = {
        $filename: 'empty.xsd',
      };

      const { project, sourceFile, rootTypeName } = schemaToSourceFile(schema);

      assert.ok(project);
      assert.ok(sourceFile);
      assert.equal(rootTypeName, 'EmptySchema');
    });

    it('generates interface for complex type with sequence', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [
                { name: 'name', type: 'xs:string' },
                { name: 'age', type: 'xs:int' },
              ],
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.ok(code.includes('export interface PersonType'));
      assert.ok(code.includes('name: string'));
      assert.ok(code.includes('age: number'));
    });

    it('generates type alias for simple type with enumeration', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        simpleType: [
          {
            name: 'Status',
            restriction: {
              base: 'xs:string',
              enumeration: [{ value: 'active' }, { value: 'inactive' }],
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.ok(code.includes('export type StatusType'));
      assert.ok(code.includes("'active'"));
      assert.ok(code.includes("'inactive'"));
    });

    it('escapes enumeration values in generated TypeScript literals', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        simpleType: [
          {
            name: 'Status',
            restriction: {
              base: 'xs:string',
              enumeration: [
                { value: "O'Brien" },
                { value: 'say "hi"' },
                { value: 'back\\slash' },
                { value: 'line\nbreak' },
              ],
            },
          },
        ],
      };

      const { project } = schemaToSourceFile(schema);
      assert.deepStrictEqual(
        project.getPreEmitDiagnostics().map((d) => d.getMessageText()),
        [],
      );
    });

    it('generates root schema type from elements', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        element: [{ name: 'person', type: 'Person' }],
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [{ name: 'name', type: 'xs:string' }],
            },
          },
        ],
      };

      const { sourceFile, rootTypeName } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.equal(rootTypeName, 'TestSchema');
      assert.ok(code.includes('export type TestSchema'));
      // Root type is now wrapped with element name (matches parse() behavior)
      // Element name is 'person' (lowercase) as defined in schema
      assert.ok(
        code.includes('export type TestSchema = { person: PersonType }'),
      );
    });

    it('handles optional elements (minOccurs=0)', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [
                { name: 'nickname', type: 'xs:string', minOccurs: '0' },
              ],
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.ok(code.includes('nickname?:'));
    });

    it('handles array elements (maxOccurs=unbounded)', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [
                { name: 'phones', type: 'xs:string', maxOccurs: 'unbounded' },
              ],
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.ok(code.includes('phones: string[]'));
    });

    it('handles complexContent extension with extends', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Base',
            sequence: {
              element: [{ name: 'name', type: 'xs:string' }],
            },
          },
          {
            name: 'Child',
            complexContent: {
              extension: {
                base: 'Base',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      assert.ok(code.includes('export interface ChildType extends BaseType'));
      assert.ok(code.includes('extra: string'));
    });

    it('handles $imports with extends for base types', () => {
      const importedSchema: Schema = {
        $filename: 'base.xsd',
        complexType: [
          {
            name: 'Base',
            sequence: {
              element: [{ name: 'id', type: 'xs:string' }],
            },
          },
        ],
      };

      const schema: Schema = {
        $filename: 'main.xsd',
        $imports: [importedSchema],
        complexType: [
          {
            name: 'Child',
            complexContent: {
              extension: {
                base: 'Base',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
      };

      const { sourceFile } = schemaToSourceFile(schema);
      const code = sourceFile.getFullText();

      // Should have import statement (Base -> BaseType)
      assert.ok(code.includes('import { BaseType } from "./base.types"'));
      // Should extend imported type
      assert.ok(code.includes('extends BaseType'));
    });

    it('imports collision-renamed complex types by their declaring-schema export name', () => {
      const importedSchema: Schema = {
        $filename: 'base.xsd',
        simpleType: [
          {
            name: 'PackageType',
            restriction: { base: 'xs:string' },
          },
        ],
        complexType: [
          {
            name: 'Package',
            sequence: {
              element: [{ name: 'id', type: 'xs:string' }],
            },
          },
        ],
      };
      const schema: Schema = {
        $filename: 'main.xsd',
        $imports: [importedSchema],
        complexType: [
          {
            name: 'Child',
            complexContent: {
              extension: {
                base: 'Package',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
      };

      const project = new Project({ useInMemoryFileSystem: true });
      schemaToSourceFile(importedSchema, { project });
      const { sourceFile } = schemaToSourceFile(schema, { project });
      const code = sourceFile.getFullText();

      assert.ok(
        code.includes('import { PackageComplexType } from "./base.types"'),
        code,
      );
      assert.ok(code.includes('extends PackageComplexType'), code);
      assert.deepStrictEqual(
        project.getPreEmitDiagnostics().map((d) => d.getMessageText()),
        [],
      );
    });

    it('aliases an imported type when it collides with a local generated name', () => {
      const importedSchema: Schema = {
        $filename: 'base.xsd',
        complexType: [
          {
            name: 'Package',
            sequence: {
              element: [{ name: 'id', type: 'xs:string' }],
            },
          },
        ],
      };
      const schema: Schema = {
        $filename: 'main.xsd',
        $imports: [importedSchema],
        simpleType: [
          {
            name: 'PackageType',
            restriction: { base: 'xs:string' },
          },
        ],
        complexType: [
          {
            name: 'Child',
            complexContent: {
              extension: {
                base: 'Package',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
      };

      const project = new Project({ useInMemoryFileSystem: true });
      schemaToSourceFile(importedSchema, { project });
      const { sourceFile } = schemaToSourceFile(schema, { project });
      const code = sourceFile.getFullText();

      assert.ok(
        code.includes(
          'import { PackageType as PackageTypeImport } from "./base.types"',
        ),
        code,
      );
      assert.ok(code.includes('extends PackageTypeImport'), code);
      assert.deepStrictEqual(
        project.getPreEmitDiagnostics().map((d) => d.getMessageText()),
        [],
      );
    });

    it('uses custom rootTypeName when provided', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        element: [{ name: 'root', type: 'xs:string' }],
      };

      const { rootTypeName, sourceFile } = schemaToSourceFile(schema, {
        rootTypeName: 'CustomRootType',
      });
      const code = sourceFile.getFullText();

      assert.equal(rootTypeName, 'CustomRootType');
      assert.ok(code.includes('export type CustomRootType'));
    });

    it('uses schemaLocationResolver to load imports', () => {
      // Mock schema that would be loaded from schemaLocation
      const baseSchema: Schema = {
        $filename: 'base.xsd',
        complexType: [
          {
            name: 'Base', // Will become BaseType
            sequence: {
              element: [{ name: 'id', type: 'xs:string' }],
            },
          },
        ],
      };

      // Schema with import element (W3C standard way)
      const schema: Schema = {
        $filename: 'derived.xsd',
        import: [
          {
            namespace: 'http://example.com/base',
            schemaLocation: 'base.xsd',
          },
        ],
        complexType: [
          {
            name: 'Derived',
            complexContent: {
              extension: {
                base: 'Base', // References Base, becomes BaseType
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
      };

      // Resolver that returns the base schema
      const resolver = (location: string) => {
        if (location === 'base.xsd') return baseSchema;
        return undefined;
      };

      const { sourceFile } = schemaToSourceFile(schema, {
        schemaLocationResolver: resolver,
      });
      const code = sourceFile.getFullText();

      // Should have import statement from resolved schema (Base -> BaseType)
      assert.ok(code.includes('import { BaseType } from "./base.types"'));
      // Should extend the imported type
      assert.ok(code.includes('extends BaseType'));
    });
  });

  describe('generateInterfaces', () => {
    it('generates interfaces without flatten (default)', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [
                { name: 'name', type: 'xs:string' },
                { name: 'age', type: 'xs:integer' },
              ],
            },
          },
        ],
        element: [{ name: 'person', type: 'Person' }],
      };

      const { code, rootTypeName } = generateInterfaces(schema);

      assert.equal(rootTypeName, 'TestSchema');
      assert.ok(code.includes('export interface PersonType'));
      assert.ok(code.includes('export type TestSchema'));
      // Root type is now wrapped with element name (matches parse() behavior)
      // Element name is 'person' (lowercase) as defined in schema
      assert.ok(
        code.includes('export type TestSchema = { person: PersonType }'),
      );
    });

    it('generates flattened type with flatten: true', () => {
      const schema: Schema = {
        $filename: 'test.xsd',
        complexType: [
          {
            name: 'Person',
            sequence: {
              element: [
                { name: 'name', type: 'xs:string' },
                { name: 'age', type: 'xs:integer' },
              ],
            },
          },
        ],
        element: [{ name: 'person', type: 'Person' }],
      };

      const { code, rootTypeName } = generateInterfaces(schema, {
        flatten: true,
      });

      assert.equal(rootTypeName, 'TestSchema');
      // Should be flattened - inline object type directly (matches parse() behavior)
      assert.ok(code.includes('export type TestSchema'));
      // Root type is the element's content type directly, flattened inline
      assert.ok(code.includes('name: string'));
      assert.ok(code.includes('age: number'));
      // Should NOT have separate interface
      assert.ok(!code.includes('export interface PersonType'));
    });

    it('generates flattened type with inherited properties', () => {
      const baseSchema: Schema = {
        $filename: 'base.xsd',
        complexType: [
          {
            name: 'Base',
            sequence: {
              element: [{ name: 'id', type: 'xs:string' }],
            },
          },
        ],
      };

      const schema: Schema = {
        $filename: 'derived.xsd',
        $imports: [baseSchema],
        complexType: [
          {
            name: 'Derived',
            complexContent: {
              extension: {
                base: 'Base',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
        element: [{ name: 'item', type: 'Derived' }],
      };

      // Generate base schema source file first
      const { sourceFile: baseSourceFile } = schemaToSourceFile(baseSchema);

      const { code } = generateInterfaces(schema, {
        flatten: true,
        additionalSourceFiles: [baseSourceFile],
      });

      // Should have both own and inherited properties inlined
      assert.ok(
        code.includes('id: string'),
        'Should have inherited id property',
      );
      assert.ok(
        code.includes('extra: string'),
        'Should have own extra property',
      );
    });

    it('resolves element references through transitive imports when flattening', () => {
      const atomSchema: Schema = {
        $filename: 'atom.xsd',
        targetNamespace: 'urn:atom',
        element: [{ name: 'link', type: 'atom:AtomLinkPayload' }],
        complexType: [
          {
            name: 'AtomLinkPayload',
            attribute: [
              { name: 'atomOnlyHref', type: 'xs:string', use: 'required' },
            ],
          },
        ],
      };
      const objectType: TopLevelComplexType = {
        name: 'Object',
        sequence: {
          element: [
            { ref: 'atom:link', minOccurs: '0', maxOccurs: 'unbounded' },
          ],
        },
        attribute: [{ name: 'name', type: 'xs:string', use: 'required' }],
      };
      const coreSchema: Schema = {
        $filename: 'core.xsd',
        targetNamespace: 'urn:core',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          atom: 'urn:atom',
          core: 'urn:core',
        },
        $imports: [atomSchema],
        complexType: [objectType],
      };
      const unresolvedDocumentSchema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: { core: 'urn:core', doc: 'urn:doc' },
        $imports: [coreSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [
                {
                  name: 'subobject',
                  type: 'core:Object',
                  minOccurs: '0',
                  maxOccurs: 'unbounded',
                },
              ],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };
      const documentSchema = resolveSchema(unresolvedDocumentSchema, {
        keepImportsRef: true,
      });

      const { sourceFile: atomSourceFile } = schemaToSourceFile(atomSchema);
      const { code } = generateInterfaces(documentSchema, {
        flatten: true,
        additionalSourceFiles: [atomSourceFile],
      });

      assert.ok(code.includes('link?:'), code);
      assert.ok(code.includes('atomOnlyHref: string'), code);
    });

    it('checks direct imports before recursively resolving same-named elements', () => {
      const atomSchema: Schema = {
        $filename: 'atom.xsd',
        targetNamespace: 'urn:atom',
        element: [{ name: 'link', type: 'atom:AtomLinkPayload' }],
        complexType: [
          {
            name: 'AtomLinkPayload',
            attribute: [
              { name: 'atomOnlyHref', type: 'xs:string', use: 'required' },
            ],
          },
        ],
      };
      const otherSchema: Schema = {
        $filename: 'other.xsd',
        targetNamespace: 'urn:other',
        element: [{ name: 'link', type: 'other:OtherLinkPayload' }],
        complexType: [
          {
            name: 'OtherLinkPayload',
            attribute: [
              { name: 'otherOnlyHref', type: 'xs:string', use: 'required' },
            ],
          },
        ],
      };
      const coreSchema: Schema = {
        $filename: 'core.xsd',
        targetNamespace: 'urn:core',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          atom: 'urn:atom',
          core: 'urn:core',
        },
        $imports: [atomSchema],
        complexType: [
          {
            name: 'Object',
            sequence: {
              element: [
                { ref: 'atom:link', minOccurs: '0', maxOccurs: 'unbounded' },
              ],
            },
          },
        ],
      };
      const unresolvedDocumentSchema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          other: 'urn:other',
          doc: 'urn:doc',
        },
        $imports: [coreSchema, otherSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [
                {
                  ref: 'other:link',
                  minOccurs: '0',
                  maxOccurs: 'unbounded',
                },
              ],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };
      const documentSchema = resolveSchema(unresolvedDocumentSchema, {
        keepImportsRef: true,
      });
      const { sourceFile: atomSourceFile } = schemaToSourceFile(atomSchema);
      const { sourceFile: otherSourceFile } = schemaToSourceFile(otherSchema);

      const { code } = generateInterfaces(documentSchema, {
        flatten: true,
        additionalSourceFiles: [atomSourceFile, otherSourceFile],
      });

      assert.ok(code.includes('otherOnlyHref: string'), code);
      assert.ok(!code.includes('atomOnlyHref'), code);
    });

    it('matches the referenced namespace for same-named transitive elements', () => {
      const atomSchema: Schema = {
        $filename: 'atom.xsd',
        targetNamespace: 'urn:atom',
        element: [{ name: 'link', type: 'atom:AtomLinkPayload' }],
        complexType: [
          {
            name: 'AtomLinkPayload',
            attribute: [
              { name: 'atomOnlyHref', type: 'xs:string', use: 'required' },
            ],
          },
        ],
      };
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
      const coreSchema: Schema = {
        $filename: 'core.xsd',
        targetNamespace: 'urn:core',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          atom: 'urn:atom',
        },
        $imports: [foreignSchema, atomSchema],
        complexType: [
          {
            name: 'Object',
            sequence: {
              element: [
                { ref: 'atom:link', minOccurs: '0', maxOccurs: 'unbounded' },
              ],
            },
          },
        ],
      };
      const documentSchema = resolveSchema(
        {
          $filename: 'document.xsd',
          targetNamespace: 'urn:doc',
          $xmlns: { core: 'urn:core', doc: 'urn:doc' },
          $imports: [coreSchema],
          complexType: [
            {
              name: 'Document',
              sequence: {
                element: [{ name: 'subobject', type: 'core:Object' }],
              },
            },
          ],
          element: [{ name: 'document', type: 'doc:Document' }],
        },
        { keepImportsRef: true },
      );
      const { sourceFile: atomSourceFile } = schemaToSourceFile(atomSchema);
      const { sourceFile: foreignSourceFile } =
        schemaToSourceFile(foreignSchema);

      const { code } = generateInterfaces(documentSchema, {
        flatten: true,
        additionalSourceFiles: [atomSourceFile, foreignSourceFile],
      });

      assert.ok(code.includes('atomOnlyHref: string'), code);
      assert.ok(!code.includes('foreignOnlyHref'), code);
    });

    it('fails loudly instead of binding a transitive element whose namespace differs from the ref', () => {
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
      const documentSchema = resolveSchema(
        {
          $filename: 'document.xsd',
          targetNamespace: 'urn:doc',
          $xmlns: {
            xs: 'http://www.w3.org/2001/XMLSchema',
            xsd: 'http://www.w3.org/2001/XMLSchema',
            atom: 'urn:atom',
            doc: 'urn:doc',
          },
          $imports: [foreignSchema],
          complexType: [
            {
              name: 'Document',
              sequence: {
                element: [
                  { ref: 'atom:link', minOccurs: '0', maxOccurs: 'unbounded' },
                ],
              },
            },
          ],
          element: [{ name: 'document', type: 'doc:Document' }],
        },
        { keepImportsRef: true },
      );
      const { sourceFile: foreignSourceFile } =
        schemaToSourceFile(foreignSchema);

      assert.throws(
        () =>
          generateInterfaces(documentSchema, {
            flatten: true,
            additionalSourceFiles: [foreignSourceFile],
          }),
        /element reference "atom:link" could not be resolved in namespace "urn:atom"/,
      );
    });

    it('fails loudly for an element ref with an unbound namespace prefix', () => {
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          doc: 'urn:doc',
        },
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'atom:link', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      assert.throws(
        () => generateInterfaces(schema),
        /element reference "atom:link" uses unbound namespace prefix "atom"/,
      );
    });

    it('preserves transitive imports needed by content merged through includes', () => {
      const atomSchema: Schema = {
        $filename: 'atom.xsd',
        targetNamespace: 'urn:atom',
        element: [{ name: 'link', type: 'atom:AtomLinkPayload' }],
        complexType: [
          {
            name: 'AtomLinkPayload',
            attribute: [{ name: 'href', type: 'xs:string', use: 'required' }],
          },
        ],
      };
      const includedCoreSchema: Schema = {
        $filename: 'core.xsd',
        targetNamespace: 'urn:core',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          atom: 'urn:atom',
          core: 'urn:core',
        },
        $imports: [atomSchema],
        complexType: [
          {
            name: 'Base',
            sequence: {
              element: [
                { ref: 'atom:link', minOccurs: '0', maxOccurs: 'unbounded' },
              ],
            },
          },
        ],
      };
      const unresolvedExtensionSchema: Schema = {
        $filename: 'extension.xsd',
        targetNamespace: 'urn:core',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          core: 'urn:core',
        },
        $includes: [includedCoreSchema],
        complexType: [
          {
            name: 'Derived',
            complexContent: {
              extension: {
                base: 'core:Base',
                sequence: {
                  element: [{ name: 'extra', type: 'xs:string' }],
                },
              },
            },
          },
        ],
        element: [{ name: 'derived', type: 'core:Derived' }],
      };
      const extensionSchema = resolveSchema(unresolvedExtensionSchema, {
        keepImportsRef: true,
      });
      const { sourceFile: atomSourceFile } = schemaToSourceFile(atomSchema);

      const { code } = generateInterfaces(extensionSchema, {
        flatten: true,
        additionalSourceFiles: [atomSourceFile],
      });

      assert.ok(code.includes('link?:'), code);
      assert.ok(code.includes('href: string'), code);
      assert.ok(code.includes('extra: string'), code);
    });

    it('resolves chameleon includes in the including schema namespace', () => {
      const includedSchema: Schema = {
        $filename: 'included.xsd',
        element: [{ name: 'includedPayload', type: 'xs:string' }],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          doc: 'urn:doc',
        },
        $includes: [includedSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'doc:includedPayload', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.ok(code.includes('includedPayload?: string'), code);
    });

    it('generates type declarations from included schemas', () => {
      const includedSchema: Schema = {
        $filename: 'included.xsd',
        complexType: [
          {
            name: 'Payload',
            sequence: { element: [{ name: 'value', type: 'xs:string' }] },
          },
        ],
        element: [{ name: 'includedPayload', type: 'Payload' }],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          doc: 'urn:doc',
        },
        $includes: [includedSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'doc:includedPayload', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.match(code, /export interface PayloadType/);
      assert.match(code, /includedPayload\?: PayloadType/);
    });

    it('tracks type declarations included into imported schemas', () => {
      const includedSchema: Schema = {
        $filename: 'payload-types.xsd',
        complexType: [
          {
            name: 'Payload',
            sequence: { element: [{ name: 'value', type: 'xs:string' }] },
          },
        ],
      };
      const importedSchema: Schema = {
        $filename: 'payload.xsd',
        targetNamespace: 'urn:payload',
        $includes: [includedSchema],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          payload: 'urn:payload',
          doc: 'urn:doc',
        },
        $imports: [importedSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ name: 'payload', type: 'payload:Payload' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.match(code, /import \{ PayloadType \} from "\.\/payload\.types"/);
      assert.match(code, /payload: PayloadType/);
    });

    it('resolves inherited simpleContent scalar and attributes', () => {
      const schema: Schema = {
        $filename: 'price.xsd',
        complexType: [
          {
            name: 'BasePrice',
            simpleContent: {
              extension: {
                base: 'xs:decimal',
                attribute: [{ name: 'unit', type: 'xs:string' }],
              },
            },
          },
          {
            name: 'DerivedPrice',
            simpleContent: {
              extension: {
                base: 'BasePrice',
                attribute: [{ name: 'currency', type: 'xs:string' }],
              },
            },
          },
        ],
        element: [{ name: 'price', type: 'DerivedPrice' }],
      };

      const { code } = generateInterfaces(schema);
      const derived = /export interface DerivedPriceType \{([\s\S]*?)\n\}/.exec(
        code,
      );

      assert.ok(derived, code);
      assert.match(derived[1], /\$value\?: number/);
      assert.match(derived[1], /unit\?: string/);
      assert.match(derived[1], /currency\?: string/);
      assert.doesNotMatch(derived[1], /\$value\?: BasePriceType/);
    });

    it('resolves restriction-derived simpleContent scalar and attributes', () => {
      const schema: Schema = {
        $filename: 'price.xsd',
        complexType: [
          {
            name: 'OriginalPrice',
            simpleContent: {
              extension: {
                base: 'xs:decimal',
                attribute: [{ name: 'unit', type: 'xs:string' }],
              },
            },
          },
          {
            name: 'RestrictedPrice',
            simpleContent: {
              restriction: {
                base: 'OriginalPrice',
              },
            },
          },
          {
            name: 'DerivedPrice',
            simpleContent: {
              extension: {
                base: 'RestrictedPrice',
                attribute: [{ name: 'currency', type: 'xs:string' }],
              },
            },
          },
        ],
        element: [{ name: 'price', type: 'DerivedPrice' }],
      };

      const { code } = generateInterfaces(schema);
      const derived = /export interface DerivedPriceType \{([\s\S]*?)\n\}/.exec(
        code,
      );

      assert.ok(derived, code);
      assert.match(derived[1], /\$value\?: number/);
      assert.match(derived[1], /unit\?: string/);
      assert.match(derived[1], /currency\?: string/);
    });

    it('keeps declaring schema context for imported simpleContent scalars', () => {
      const amountSchema: Schema = {
        $filename: 'amount-c.xsd',
        simpleType: [{ name: 'Amount', restriction: { base: 'xs:decimal' } }],
      };
      const baseSchema: Schema = {
        $filename: 'base-b.xsd',
        $imports: [amountSchema],
        complexType: [
          {
            name: 'Base',
            simpleContent: { extension: { base: 'Amount' } },
          },
        ],
      };
      const schema: Schema = {
        $filename: 'root.xsd',
        $imports: [baseSchema],
        simpleType: [{ name: 'Amount', restriction: { base: 'xs:boolean' } }],
        complexType: [
          {
            name: 'Derived',
            simpleContent: { extension: { base: 'Base' } },
          },
        ],
        element: [{ name: 'price', type: 'Derived' }],
      };

      const { code } = generateInterfaces(schema);
      const derived = /export interface DerivedType \{([\s\S]*?)\n\}/.exec(
        code,
      );

      assert.ok(
        code.includes(
          'import { AmountType as AmountTypeImport } from "./amount-c.types"',
        ),
        code,
      );
      assert.ok(derived, code);
      assert.match(derived[1], /\$value\?: AmountTypeImport/);
    });

    it('omits attributes prohibited by a simpleContent restriction', () => {
      const schema: Schema = {
        $filename: 'price.xsd',
        complexType: [
          {
            name: 'OriginalPrice',
            simpleContent: {
              extension: {
                base: 'xs:decimal',
                attribute: [{ name: 'unit', type: 'xs:string' }],
              },
            },
          },
          {
            name: 'RestrictedPrice',
            simpleContent: {
              restriction: {
                base: 'OriginalPrice',
                attribute: [{ name: 'unit', use: 'prohibited' }],
              },
            },
          },
          {
            name: 'DerivedPrice',
            simpleContent: {
              extension: {
                base: 'RestrictedPrice',
                attribute: [{ name: 'currency', type: 'xs:string' }],
              },
            },
          },
        ],
        element: [{ name: 'price', type: 'DerivedPrice' }],
      };

      const { code } = generateInterfaces(schema);
      const derived = /export interface DerivedPriceType \{([\s\S]*?)\n\}/.exec(
        code,
      );

      assert.ok(derived, code);
      assert.doesNotMatch(derived[1], /unit\?: string/);
      assert.match(derived[1], /currency\?: string/);
    });

    it('keeps include import dependencies available to merged declarations', () => {
      const foreignSchema: Schema = {
        $filename: 'foreign.xsd',
        targetNamespace: 'urn:foreign',
        simpleType: [{ name: 'ForeignId', restriction: { base: 'xs:string' } }],
      };
      const includedSchema: Schema = {
        $filename: 'included.xsd',
        $xmlns: { foreign: 'urn:foreign' },
        $imports: [foreignSchema],
        complexType: [
          {
            name: 'Payload',
            sequence: {
              element: [{ name: 'id', type: 'foreign:ForeignId' }],
            },
          },
        ],
        element: [{ name: 'includedPayload', type: 'Payload' }],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          doc: 'urn:doc',
        },
        $includes: [includedSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'doc:includedPayload', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.match(
        code,
        /import \{ ForeignIdType \} from "\.\/foreign\.types"/,
      );
      assert.match(code, /id: ForeignIdType/);
    });

    it('keeps include namespace bindings available to merged declarations', () => {
      const includedSchema: Schema = {
        $filename: 'included.xsd',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          p: 'urn:doc',
        },
        complexType: [
          {
            name: 'Holder',
            sequence: {
              element: [{ ref: 'p:thing', minOccurs: '0' }],
            },
          },
        ],
        element: [
          { name: 'thing', type: 'xs:string' },
          { name: 'includedPayload', type: 'Holder' },
        ],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          doc: 'urn:doc',
        },
        $includes: [includedSchema],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'doc:includedPayload', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.match(code, /thing\?: string/);
    });

    it('searches a shared chameleon include separately in each namespace', () => {
      const sharedD: Schema = {
        $filename: 'shared-d.xsd',
        element: [{ name: 'item', type: 'xs:string' }],
      };
      const sharedC: Schema = {
        $filename: 'shared-c.xsd',
        $includes: [sharedD],
      };
      const schemaA: Schema = {
        $filename: 'a.xsd',
        targetNamespace: 'urn:a',
        $includes: [sharedC],
      };
      const schemaB: Schema = {
        $filename: 'b.xsd',
        targetNamespace: 'urn:b',
        $includes: [sharedC],
      };
      const schema: Schema = {
        $filename: 'document.xsd',
        targetNamespace: 'urn:doc',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          b: 'urn:b',
          doc: 'urn:doc',
        },
        $imports: [schemaA, schemaB],
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'b:item', minOccurs: '0' }],
            },
          },
        ],
        element: [{ name: 'document', type: 'doc:Document' }],
      };

      const { code } = generateInterfaces(schema);

      assert.match(code, /item\?: string/);
    });

    it('allocates distinct names for inline root complex types', () => {
      const schema: Schema = {
        $filename: 'document.xsd',
        simpleType: [{ name: 'FooType', restriction: { base: 'xs:string' } }],
        complexType: [
          {
            name: 'Foo',
            sequence: { element: [{ name: 'named', type: 'xs:string' }] },
          },
        ],
        element: [
          {
            name: 'fooComplex',
            complexType: {
              sequence: { element: [{ name: 'inline', type: 'xs:string' }] },
            },
          },
        ],
      };

      const { code } = generateInterfaces(schema);

      const rootReference = /fooComplex: (\w+)/.exec(code);
      assert.ok(rootReference, code);
      assert.notEqual(rootReference[1], 'FooComplexType');
      const declarationStart = code.indexOf(
        `export interface ${rootReference[1]} {`,
      );
      assert.notEqual(declarationStart, -1, code);
      assert.ok(code.slice(declarationStart).includes('inline: string'), code);
    });

    it('continues resolving an unprefixed no-namespace element ref', () => {
      const schema: Schema = {
        $filename: 'document.xsd',
        complexType: [
          {
            name: 'Document',
            sequence: {
              element: [{ ref: 'link', minOccurs: '0' }],
            },
          },
        ],
        element: [
          { name: 'document', type: 'Document' },
          { name: 'link', type: 'xs:string' },
        ],
      };

      const { code } = generateInterfaces(schema);

      assert.ok(code.includes('link?: string'), code);
    });

    it('keeps simple type references distinct from colliding complex type names', () => {
      const schema: Schema = {
        $filename: 'package.xsd',
        targetNamespace: 'urn:package',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          tns: 'urn:package',
        },
        simpleType: [
          {
            name: 'PackageType',
            restriction: {
              base: 'xs:string',
              enumeration: [{ value: 'structure' }, { value: 'main' }],
            },
          },
        ],
        complexType: [
          {
            name: 'Package',
            attribute: [
              { name: 'packageType', type: 'tns:PackageType', use: 'required' },
            ],
          },
        ],
        element: [{ name: 'package', type: 'tns:Package' }],
      };

      const { code } = generateInterfaces(schema, { flatten: true });

      assert.doesNotMatch(code, /packageType:\s*unknown/);
      assert.match(code, /packageType:\s*["']structure["'] \| ["']main["']/);
    });

    it('does not recurse forever while tracking cyclic imports', () => {
      const rootSchema: Schema = {
        $filename: 'root.xsd',
        targetNamespace: 'urn:root',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          payload: 'urn:payload',
        },
        element: [{ name: 'root', type: 'payload:Payload' }],
      };
      const importedSchema: Schema = {
        $filename: 'payload.xsd',
        targetNamespace: 'urn:payload',
        complexType: [
          {
            name: 'Payload',
            sequence: { element: [{ name: 'value', type: 'xs:string' }] },
          },
        ],
      };
      Object.assign(rootSchema, { $imports: [importedSchema] });
      Object.assign(importedSchema, { $imports: [rootSchema] });

      const { sourceFile } = schemaToSourceFile(rootSchema);

      assert.match(sourceFile.getFullText(), /PayloadType/);
    });

    it('fails loudly for a missing named type reference', () => {
      const schema: Schema = {
        $filename: 'broken.xsd',
        targetNamespace: 'urn:broken',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          tns: 'urn:broken',
        },
        element: [{ name: 'broken', type: 'tns:MissingType' }],
      };

      assert.throws(
        () => schemaToSourceFile(schema),
        /type reference "tns:MissingType" could not be resolved/,
      );
    });

    it('fails loudly for a missing simpleType restriction base', () => {
      const schema: Schema = {
        $filename: 'broken.xsd',
        targetNamespace: 'urn:broken',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          tns: 'urn:broken',
        },
        simpleType: [
          {
            name: 'BrokenName',
            restriction: { base: 'tns:MissingBase' },
          },
        ],
        element: [{ name: 'broken', type: 'tns:BrokenName' }],
      };

      assert.throws(
        () => schemaToSourceFile(schema),
        /type reference "tns:MissingBase" could not be resolved/,
      );
    });

    it('fails loudly for a missing inline simpleType restriction base', () => {
      const schema: Schema = {
        $filename: 'broken.xsd',
        targetNamespace: 'urn:broken',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          tns: 'urn:broken',
        },
        element: [
          {
            name: 'broken',
            simpleType: { restriction: { base: 'tns:MissingBase' } },
          },
        ],
      };

      assert.throws(
        () => schemaToSourceFile(schema),
        /type reference "tns:MissingBase" could not be resolved/,
      );
    });

    it('validates the restriction base even when enumerations are present', () => {
      const schema: Schema = {
        $filename: 'broken.xsd',
        targetNamespace: 'urn:broken',
        $xmlns: {
          xs: 'http://www.w3.org/2001/XMLSchema',
          xsd: 'http://www.w3.org/2001/XMLSchema',
          tns: 'urn:broken',
        },
        element: [
          {
            name: 'broken',
            simpleType: {
              restriction: {
                base: 'tns:MissingBase',
                enumeration: [{ value: 'one' }],
              },
            },
          },
        ],
      };

      assert.throws(
        () => schemaToSourceFile(schema),
        /type reference "tns:MissingBase" could not be resolved/,
      );
    });
  });
});
