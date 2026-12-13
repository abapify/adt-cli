import {
  Type,
  TypeChecker,
  Node,
  SourceFile,
  Symbol as TsSymbol,
} from 'ts-morph';
import { propertyName } from './property-name';

export interface FlattenTypeOptions {
  /** Output filename */
  filename?: string;
  /** Additional source files to include for resolving imports (e.g., base type files) */
  additionalSourceFiles?: SourceFile[];
}

interface TypeExpansionInput {
  checker: TypeChecker;
  context: Node;
  indent?: string;
  visited?: Set<string>;
}

interface TypeExpansionState {
  checker: TypeChecker;
  context: Node;
  indent: string;
  visited: Set<string>;
}

function expansionState(input: TypeExpansionInput): TypeExpansionState {
  return {
    checker: input.checker,
    context: input.context,
    indent: input.indent ?? '',
    visited: input.visited ?? new Set<string>(),
  };
}

function nestedState(
  state: TypeExpansionState,
  indent: string,
  visited = state.visited,
): TypeExpansionState {
  return { ...state, indent, visited };
}

function childState(state: TypeExpansionState): TypeExpansionState {
  return nestedState(state, `${state.indent}  `);
}

function branchState(
  state: TypeExpansionState,
  typeId: string,
): TypeExpansionState {
  const visited = new Set(state.visited);
  visited.add(typeId);
  return { ...state, visited };
}

/**
 * Flatten a type from a SourceFile into a new file with all nested types inlined.
 *
 * @param sourceFile - The source file containing the type
 * @param typeName - Name of the type to flatten
 * @param options - Options
 * @returns New SourceFile with the flattened type
 */
export function flattenType(
  sourceFile: SourceFile,
  typeName: string,
  options: FlattenTypeOptions = {},
): SourceFile {
  const project = sourceFile.getProject();

  // Add additional source files to the project for cross-file type resolution
  if (options.additionalSourceFiles) {
    for (const additionalFile of options.additionalSourceFiles) {
      // Copy the content to the same project so types can be resolved
      const existingFile = project.getSourceFile(additionalFile.getFilePath());
      if (!existingFile) {
        project.createSourceFile(
          additionalFile.getFilePath(),
          additionalFile.getFullText(),
          { overwrite: true },
        );
      }
    }
  }

  const checker = project.getTypeChecker();

  // Find the type alias or interface
  const typeAlias = sourceFile.getTypeAlias(typeName);
  const iface = sourceFile.getInterface(typeName);
  const node = typeAlias ?? iface;

  if (!node) {
    throw new Error(`Type "${typeName}" not found in source file`);
  }

  const type = node.getType();
  const flattened = expandTypeToString(type, { checker, context: node });

  const outputFilename =
    options.filename ?? `${typeName.toLowerCase()}.flattened.ts`;
  const flatFile = project.createSourceFile(outputFilename, '', {
    overwrite: true,
  });

  flatFile.addTypeAlias({
    name: typeName,
    isExported: true,
    type: flattened,
  });

  flatFile.formatText();
  return flatFile;
}

const primitiveTypePredicates: readonly ((type: Type) => boolean)[] = [
  (type) => type.isString(),
  (type) => type.isNumber(),
  (type) => type.isBoolean(),
  (type) => type.isUndefined(),
  (type) => type.isNull(),
  (type) => type.isUnknown(),
  (type) => type.isStringLiteral(),
  (type) => type.isNumberLiteral(),
  (type) => type.isBooleanLiteral(),
  (type) => type.isAny(),
  (type) => type.isNever(),
  (type) => type.isVoid(),
];

/** Check if a type is a primitive that shouldn't be expanded. */
export function isPrimitiveType(type: Type): boolean {
  return primitiveTypePredicates.some((predicate) => predicate(type));
}

/**
 * Expand a type's string index signature (e.g. from xs:any wildcards)
 * to a `[key: string]: T;` line, or null when absent.
 */
function expandIndexSignature(
  type: Type,
  state: TypeExpansionState,
): string | null {
  const stringIndexType = type.getStringIndexType();
  if (!stringIndexType) return null;
  const expandedIndex = expandType(stringIndexType, childState(state));
  return `${state.indent}  [key: string]: ${expandedIndex};`;
}

/**
 * Expand a type's named properties (and any index signature) into an
 * object-literal string. Caller handles cycle detection via `visited`.
 */
function expandObjectLiteral(
  type: Type,
  props: TsSymbol[],
  state: TypeExpansionState,
): string {
  const lines: string[] = ['{'];
  for (const prop of props) {
    let name = prop.getName();

    // Handle namespaced property names like "xml: base" -> "base"
    // These come from XSD attribute references like xml:base
    if (name.includes(': ')) {
      name = name.split(': ').pop() ?? name;
    }

    const declarations = prop.getDeclarations();
    const declNode = declarations[0] ?? state.context;
    const propType = state.checker.getTypeOfSymbolAtLocation(prop, declNode);
    const optional = prop.isOptional() ? '?' : '';
    const expanded = expandType(propType, childState(state));
    lines.push(
      `${state.indent}  ${propertyName(name)}${optional}: ${expanded};`,
    );
  }

  // Preserve index signatures (e.g. [key: string]: unknown from xs:any)
  const indexLine = expandIndexSignature(type, state);
  if (indexLine) lines.push(indexLine);

  lines.push(`${state.indent}}`);
  return lines.join('\n');
}

function expandArrayType(type: Type, state: TypeExpansionState): string {
  const elementType = type.getArrayElementType();
  if (!elementType) return 'unknown[]';
  const elementText = expandType(elementType, state);
  if (!isPrimitiveType(elementType) && elementType.isUnion()) {
    return `(${elementText})[]`;
  }
  return `${elementText}[]`;
}

function expandIntersectionType(type: Type, state: TypeExpansionState): string {
  return type
    .getIntersectionTypes()
    .map((member) => expandType(member, state))
    .join(' & ');
}

function expandType(type: Type, state: TypeExpansionState): string {
  if (isPrimitiveType(type)) return type.getText();
  if (type.isArray()) return expandArrayType(type, state);
  if (type.isUnion()) return expandUnionType(type, state);
  if (type.isIntersection()) return expandIntersectionType(type, state);

  const props = type.getProperties();
  if (props.length > 0) return expandPropsObject(type, props, state);

  // Type with only an index signature (no named properties)
  const indexLine = expandIndexSignature(type, state);
  if (indexLine) return `{\n${indexLine}\n${state.indent}}`;

  // For types without properties, check if getText() returns an import() - if so, try to expand
  const textRepr = type.getText();
  if (textRepr.includes('import(')) {
    return expandImportType(type, textRepr, state);
  }

  return textRepr;
}

/**
 * Recursively expand a type to an inline string representation.
 * Fully inlines all types - no import() statements in output.
 */
export function expandTypeToString(
  type: Type,
  input: TypeExpansionInput,
): string {
  return expandType(type, expansionState(input));
}

/** Expand a union type to a `A | B | ...` string. */
function expandUnionType(type: Type, state: TypeExpansionState): string {
  const unionTypes = type.getUnionTypes();
  if (unionTypes.every((member) => isPrimitiveType(member))) {
    // All primitives - but check if getText() returns import() reference
    const textRepr = type.getText();
    if (textRepr.includes('import(')) {
      // Expand each union member individually to avoid import() in output
      return unionTypes.map((member) => member.getText()).join(' | ');
    }
    return textRepr;
  }
  return unionTypes.map((member) => expandType(member, state)).join(' | ');
}

/** Expand a type's properties into an object literal with cycle detection. */
function expandPropsObject(
  type: Type,
  props: TsSymbol[],
  state: TypeExpansionState,
): string {
  // Get a stable type identifier for cycle detection
  const symbol = type.getSymbol() ?? type.getAliasSymbol();
  const typeId = symbol?.getName() ?? type.getText();

  // Check for cycles ONLY when we're about to expand properties
  // This prevents infinite recursion on self-referential types
  if (state.visited.has(typeId)) return 'unknown';

  return expandObjectLiteral(type, props, branchState(state, typeId));
}

function importedTypeName(textRepr: string): string | undefined {
  return /import\([^)]+\)\.(\w+)/.exec(textRepr)?.[1];
}

function expandBaseType(
  type: Type,
  textRepr: string,
  state: TypeExpansionState,
): string | undefined {
  const baseTypes = type.getBaseTypes();
  if (baseTypes.length === 0) return undefined;
  const nextState = branchState(state, textRepr);
  return expandType(baseTypes[0], nextState);
}

/**
 * Try to expand a type whose text form is an import() reference:
 * look up the named type in the project, else expand base types,
 * else return unknown to avoid import() in output.
 */
function expandImportType(
  type: Type,
  textRepr: string,
  state: TypeExpansionState,
): string {
  const typeName = importedTypeName(textRepr);
  if (typeName) {
    const expanded = expandNamedTypeReference(typeName, state);
    if (expanded) return expanded;
  }

  return expandBaseType(type, textRepr, state) ?? 'unknown';
}

function expandTypeAliasReference(
  sourceFile: SourceFile,
  typeName: string,
): string | undefined {
  const typeNode = sourceFile.getTypeAlias(typeName)?.getTypeNode();
  return typeNode?.getText();
}

function expandInterfaceReference(
  sourceFile: SourceFile,
  typeName: string,
  state: TypeExpansionState,
): string | undefined {
  const iface = sourceFile.getInterface(typeName);
  if (!iface) return undefined;
  if (state.visited.has(typeName)) return 'unknown';
  return expandType(iface.getType(), branchState(state, typeName));
}

/**
 * Look up a named type reference in all source files of the project and
 * expand it, or return undefined when it cannot be found.
 */
function expandNamedTypeReference(
  typeName: string,
  state: TypeExpansionState,
): string | undefined {
  const project = state.context.getSourceFile().getProject();
  for (const sourceFile of project.getSourceFiles()) {
    const aliased = expandTypeAliasReference(sourceFile, typeName);
    if (aliased) return aliased;
    const interfaceExpansion = expandInterfaceReference(
      sourceFile,
      typeName,
      state,
    );
    if (interfaceExpansion) return interfaceExpansion;
  }
  return undefined;
}
