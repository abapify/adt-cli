import { simpleContentBaseChain } from '../xsd/simple-content';
import type {
  LocalAttribute,
  LocalComplexType,
  Schema,
  SimpleContentExtension,
  SimpleContentRestriction,
  TopLevelComplexType,
} from '../xsd/types';
import { XSD_BUILT_IN_TYPES } from './xsd-built-in-types';

export interface SimpleContentProperty {
  name: string;
  type: string;
  hasQuestionToken: boolean;
}

export type SimpleContentPropertyList = SimpleContentProperty[];

interface ImportedTypeReference {
  schema: Schema;
  kind: 'complex' | 'simple';
}

export interface SimpleContentCodegenInput {
  schema: Schema;
  importedTypes: ReadonlyMap<string, ImportedTypeReference>;
  useImportedType(typeName: string): string;
  simpleTypeTsName(typeName: string): string;
  collectAttributes(
    attributes: readonly LocalAttribute[] | undefined,
    properties: SimpleContentPropertyList,
  ): void;
}

interface TypeLookup {
  typeName: string;
  input: SimpleContentCodegenInput;
  schemaContext: Schema;
}

interface ComplexTypeDeclaration {
  declaration: TopLevelComplexType | LocalComplexType;
  schema: Schema;
}

function localComplexTypeDeclaration(
  lookup: TypeLookup,
): ComplexTypeDeclaration | undefined {
  const declaration = lookup.schemaContext.complexType?.find(
    (ct) => ct.name === lookup.typeName,
  );
  if (!declaration) return undefined;
  return { declaration, schema: lookup.schemaContext };
}

function importedComplexTypeDeclaration(
  lookup: TypeLookup,
): ComplexTypeDeclaration | undefined {
  const imported = lookup.input.importedTypes.get(lookup.typeName);
  if (imported?.kind !== 'complex') return undefined;

  const declaration = imported.schema.complexType?.find(
    (ct) => ct.name === lookup.typeName,
  );
  if (!declaration) return undefined;
  return { declaration, schema: imported.schema };
}

function findComplexTypeDeclaration(
  lookup: TypeLookup,
): ComplexTypeDeclaration | undefined {
  return (
    localComplexTypeDeclaration(lookup) ??
    importedComplexTypeDeclaration(lookup)
  );
}

function localSimpleTypeReference(lookup: TypeLookup): string | undefined {
  const declared = lookup.schemaContext.simpleType?.some(
    (st) => st.name === lookup.typeName,
  );
  if (!declared) return undefined;
  return lookup.input.simpleTypeTsName(lookup.typeName);
}

function importedSimpleTypeReference(lookup: TypeLookup): string | undefined {
  const imported = lookup.input.importedTypes.get(lookup.typeName);
  if (imported?.kind !== 'simple') return undefined;
  return lookup.input.useImportedType(lookup.typeName);
}

function resolveSimpleTypeReference(lookup: TypeLookup): string | undefined {
  if (lookup.schemaContext !== lookup.input.schema) {
    return importedSimpleTypeReference(lookup);
  }
  return (
    localSimpleTypeReference(lookup) ?? importedSimpleTypeReference(lookup)
  );
}

function hasSimpleTypeDeclaration(lookup: TypeLookup): boolean {
  const local = lookup.schemaContext.simpleType?.some(
    (st) => st.name === lookup.typeName,
  );
  if (local) return true;
  return lookup.input.importedTypes.get(lookup.typeName)?.kind === 'simple';
}

function isScalarType(lookup: TypeLookup): boolean {
  if (XSD_BUILT_IN_TYPES[lookup.typeName]) return true;
  return hasSimpleTypeDeclaration(lookup);
}

function complexTypeResolution(lookup: TypeLookup) {
  const resolved = findComplexTypeDeclaration(lookup);
  if (!resolved) return undefined;
  return { declaration: resolved.declaration, context: resolved.schema };
}

function simpleContentChain(
  base: string,
  input: SimpleContentCodegenInput,
  schemaContext = input.schema,
) {
  return simpleContentBaseChain<
    SimpleContentExtension,
    SimpleContentRestriction,
    Schema
  >(base, schemaContext, {
    isScalarType: (typeName, currentSchema) =>
      isScalarType({ typeName, input, schemaContext: currentSchema }),
    complexType: (typeName, currentSchema) =>
      complexTypeResolution({ typeName, input, schemaContext: currentSchema }),
  });
}

function requireSimpleTypeReference(lookup: TypeLookup): string {
  const simpleType = resolveSimpleTypeReference(lookup);
  if (simpleType) return simpleType;

  throw new Error(
    `Cannot generate TypeScript interfaces: simpleContent scalar base "${lookup.typeName}" could not be resolved.`,
  );
}

function resolveSimpleContentScalarType(
  base: string,
  input: SimpleContentCodegenInput,
): string {
  const { scalarBase, scalarContext } = simpleContentChain(base, input);
  const builtIn = XSD_BUILT_IN_TYPES[scalarBase];
  if (builtIn) return builtIn;
  return requireSimpleTypeReference({
    typeName: scalarBase,
    input,
    schemaContext: scalarContext,
  });
}

function collectInheritedSimpleContentAttributes(
  base: string,
  properties: SimpleContentPropertyList,
  input: SimpleContentCodegenInput,
): void {
  const { steps } = simpleContentChain(base, input);
  for (const step of [...steps].reverse()) {
    input.collectAttributes(step.derivation.attribute, properties);
  }
}

function derivationBaseType(
  derivation: SimpleContentExtension | SimpleContentRestriction,
  input: SimpleContentCodegenInput,
): string {
  if (!derivation.base) return 'string';
  return resolveSimpleContentScalarType(derivation.base, input);
}

function collectInheritedAttributesIfPresent(
  derivation: SimpleContentExtension | SimpleContentRestriction,
  properties: SimpleContentPropertyList,
  input: SimpleContentCodegenInput,
): void {
  if (!derivation.base) return;
  collectInheritedSimpleContentAttributes(derivation.base, properties, input);
}

/** Collect properties from a simpleContent derivation ($value + attributes). */
export function collectSimpleContentProperties(
  derivation: SimpleContentExtension | SimpleContentRestriction,
  properties: SimpleContentPropertyList,
  input: SimpleContentCodegenInput,
): void {
  properties.push({
    name: '$value',
    type: derivationBaseType(derivation, input),
    hasQuestionToken: true,
  });
  collectInheritedAttributesIfPresent(derivation, properties, input);
  input.collectAttributes(derivation.attribute, properties);
}
