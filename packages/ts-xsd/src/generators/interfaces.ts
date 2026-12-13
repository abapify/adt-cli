/**
 * Interfaces Generator
 *
 * Generates TypeScript interfaces from XSD schemas.
 * Uses ts-morph for TypeScript code generation.
 *
 * Two modes:
 * 1. flatten: false (default) - Generates interfaces with imports and extends
 * 2. flatten: true - Generates a single flattened type with all nested types inlined
 */

import { Project, type SourceFile } from 'ts-morph';
import type {
  GeneratorPlugin,
  TransformContext,
  GeneratedFile,
} from '../codegen/types';
import { generateInterfaces as generateInterfacesFromSchema } from '../codegen/interface-generator';
import { schemaToSourceFile } from '../codegen/ts-morph';
import {
  collectTransitiveImports,
  copyResolvedDeclarationOrigins,
  resolveSchema,
} from '../xsd/resolve';
import type { Schema } from '../xsd/types';

// ============================================================================
// Options
// ============================================================================

export interface InterfacesOptions {
  /** Output file name pattern. Use {name} for schema name, {source} for source name */
  filePattern?: string;
  /** Add file header comment */
  header?: boolean;
  /**
   * If true, generates a single flattened type with all nested types inlined.
   * If false (default), generates interfaces with imports and extends.
   */
  flatten?: boolean;
  /** Custom root type name pattern. Use {name} for schema name (default: '{Name}Schema') */
  rootTypePattern?: string;
  /** Add JSDoc comments to generated types */
  addJsDoc?: boolean;
}

// ============================================================================
// Helpers
// ============================================================================

/**
 * Extract base name from schema name (handles paths like 'sap/atom' -> 'atom')
 */
function getBaseName(schemaName: string): string {
  const parts = schemaName.split('/');
  return parts.at(-1) ?? schemaName;
}

function deriveRootTypeName(input: {
  schemaName: string;
  pattern: string;
}): string {
  const baseName = getBaseName(input.schemaName);
  const capitalized = baseName.charAt(0).toUpperCase() + baseName.slice(1);
  return input.pattern
    .replace('{name}', baseName)
    .replace('{Name}', capitalized);
}

/**
 * Flattened output is self-contained, but intermediate interface generation
 * intentionally uses imports for foreign namespace declarations. Generate those
 * dependencies into the same in-memory project so the TypeScript type checker
 * can expand imported aliases instead of degrading them to `any` or preserving
 * an unresolvable `*Import` type name.
 */
function dependencySourceFiles(schema: Schema, project: Project): SourceFile[] {
  return collectTransitiveImports(schema).map(
    (imported) =>
      schemaToSourceFile(imported, {
        project,
        rootTypeName: null,
        addJsDoc: false,
      }).sourceFile,
  );
}

interface InterfaceCodeOptions {
  targetSchema: Schema;
  rootTypeName: string;
  flatten: boolean;
  hasRootElements: boolean;
  addJsDoc: boolean;
}

interface MutableSchemaModuleFields {
  $filename?: string;
  $imports?: readonly Schema[];
  $includes?: readonly Schema[];
}

/**
 * Copy only the linked-schema shell graph for flattening and give every schema
 * object one collision-free root-level module name. Loader `$filename` values
 * are lexical to the importing document (a sibling imported from `sub/base.xsd`
 * can be just `leaf.xsd`), so they are not canonical module identities. The
 * flattened type is self-contained; these synthetic names exist only inside
 * the in-memory type-checking project. Declaration objects are intentionally
 * shared so QName provenance and resolver clone identity are unchanged.
 */
function canonicalFlatteningModuleGraph(schema: Schema): Schema {
  const copies = new Map<Schema, Schema>();
  let nextModuleIndex = 0;

  function copySchema(current: Schema): Schema {
    const existing = copies.get(current);
    if (existing) return existing;

    const copy: Schema = { ...current };
    copies.set(current, copy);
    copyResolvedDeclarationOrigins(current, copy);

    const mutable = copy as MutableSchemaModuleFields;
    mutable.$filename = `module${nextModuleIndex}.xsd`;
    nextModuleIndex += 1;
    if (current.$imports) {
      mutable.$imports = current.$imports.map((imported) =>
        copySchema(imported),
      );
    }
    if (current.$includes) {
      mutable.$includes = current.$includes.map((included) =>
        copySchema(included),
      );
    }
    return copy;
  }

  return copySchema(schema);
}

function flattenedGenerationSchema(input: {
  schema: Schema;
  flatten: boolean;
}): Schema {
  const { schema, flatten } = input;
  if (!flatten) return schema;
  return canonicalFlatteningModuleGraph(schema);
}

function generateInterfaceCode(options: InterfaceCodeOptions): string {
  const project = options.flatten
    ? new Project({ useInMemoryFileSystem: true })
    : undefined;
  const generationSchema = flattenedGenerationSchema({
    schema: options.targetSchema,
    flatten: options.flatten,
  });
  const additionalSourceFiles =
    options.flatten && project
      ? dependencySourceFiles(generationSchema, project)
      : [];
  return generateInterfacesFromSchema(generationSchema, {
    rootTypeName:
      options.flatten && options.hasRootElements ? options.rootTypeName : null,
    addJsDoc: options.addJsDoc,
    flatten: options.flatten,
    project,
    additionalSourceFiles,
  }).code;
}

// ============================================================================
// Generator
// ============================================================================

/**
 * Create an interfaces generator plugin
 *
 * @example
 * ```ts
 * import { interfaces } from '@abapify/ts-xsd/generators';
 *
 * export default defineConfig({
 *   generators: [
 *     interfaces(),                    // interfaces with imports
 *     interfaces({ flatten: true }),   // fully flattened types
 *   ],
 * });
 * ```
 */
export function interfaces(options: InterfacesOptions = {}): GeneratorPlugin {
  const {
    filePattern = options.flatten ? '{name}.flattened.ts' : '{name}.types.ts',
    header = true,
    flatten = false,
    rootTypePattern = '{Name}Schema',
    addJsDoc = true,
  } = options;

  return {
    name: 'interfaces',

    transform(ctx: TransformContext): GeneratedFile[] {
      const { schema, source } = ctx;
      const rootTypeName = deriveRootTypeName({
        schemaName: schema.name,
        pattern: rootTypePattern,
      });

      // Always resolve the schema to merge all imports into one flat schema.
      // keepImportsRef preserves lexical provenance inputs for foreign declarations.
      const targetSchema = resolveSchema(schema.schema, {
        keepImportsRef: true,
      });
      const hasRootElements = Boolean(targetSchema.element?.length);

      // Flattened output is self-contained; dependency schemas without root
      // elements do not need their own output file.
      if (flatten && !hasRootElements) return [];

      const code = generateInterfaceCode({
        targetSchema,
        rootTypeName,
        flatten,
        hasRootElements,
        addJsDoc,
      });
      const lines = header
        ? [
            '/**',
            ' * Auto-generated TypeScript interfaces from XSD',
            ' * DO NOT EDIT - Generated by ts-xsd codegen',
            ` * Source: ${source.name}/${schema.name}.xsd`,
            flatten ? ' * Mode: Flattened' : ' * Mode: Interfaces',
            ' */',
            '',
            code,
          ]
        : [code];

      return [
        {
          path: filePattern
            .replace('{name}', schema.name)
            .replace('{source}', source.name),
          content: lines.join('\n'),
        },
      ];
    },
  };
}
