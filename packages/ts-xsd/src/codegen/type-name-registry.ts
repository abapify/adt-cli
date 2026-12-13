import type { Schema } from '../xsd/types';

export interface TypeNameRegistry {
  complexTypes: Map<string, string>;
  simpleTypes: Map<string, string>;
  inlineTypes: Map<string, string>;
}

export function toInterfaceName(name: string): string {
  const n = name.charAt(0).toUpperCase() + name.slice(1);
  return n.endsWith('Type') ? n : `${n}Type`;
}

/**
 * Allocate a collision-free generated TypeScript name. XSD type names are
 * case-sensitive and complex type names are normalized by appending `Type`,
 * so two distinct XSD declarations can otherwise collapse to the same TS name
 * (for example complexType `Package` and simpleType `PackageType`).
 */
function allocateTypeName(
  preferredName: string,
  kind: 'complex' | 'simple',
  usedNames: Set<string>,
): string {
  if (!usedNames.has(preferredName)) {
    usedNames.add(preferredName);
    return preferredName;
  }

  const stem = preferredName.endsWith('Type')
    ? preferredName.slice(0, -'Type'.length)
    : preferredName;
  const alternativeBase = `${stem}${kind === 'complex' ? 'ComplexType' : 'SimpleType'}`;
  let candidate = alternativeBase;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    candidate = `${alternativeBase}${suffix}`;
    suffix += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

function registerTypeNames(
  declarations: readonly { name?: string }[],
  kind: 'complex' | 'simple',
  usedNames: Set<string>,
  registry: Map<string, string>,
): void {
  for (const declaration of declarations) {
    if (!declaration.name) continue;
    registry.set(
      declaration.name,
      allocateTypeName(toInterfaceName(declaration.name), kind, usedNames),
    );
  }
}

/**
 * Build the deterministic XSD-type-name to TypeScript-name mapping for one
 * resolved schema. Simple types are allocated first so simpleType references
 * keep their natural names; colliding complex types receive a deterministic
 * `ComplexType` disambiguator. Schemas without collisions keep the historical
 * names unchanged.
 */
export function createTypeNameRegistry(schema: Schema): TypeNameRegistry {
  const usedNames = new Set<string>();
  const simpleTypes = new Map<string, string>();
  const complexTypes = new Map<string, string>();
  const inlineTypes = new Map<string, string>();

  registerTypeNames(schema.simpleType ?? [], 'simple', usedNames, simpleTypes);
  registerTypeNames(
    schema.complexType ?? [],
    'complex',
    usedNames,
    complexTypes,
  );
  registerTypeNames(
    (schema.element ?? []).filter((element) => element.complexType),
    'complex',
    usedNames,
    inlineTypes,
  );

  return { complexTypes, simpleTypes, inlineTypes };
}
