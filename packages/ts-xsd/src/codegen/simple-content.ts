import type {
  LocalAttribute,
  LocalComplexType,
  SimpleContentExtension,
  SimpleContentRestriction,
  TopLevelComplexType,
} from '../xsd/types';

export interface SimpleContentProperty {
  name: string;
  type: string;
  hasQuestionToken: boolean;
}

export type SimpleContentPropertyList = SimpleContentProperty[];

/**
 * Structural view of the central QName-aware type resolver used by ts-morph
 * codegen. Importing simple types is intentionally lazy: `tsTypeName` is
 * called only for the terminal scalar type, not for intermediate complex
 * simple-content bases.
 */
export interface SimpleContentTypeResolution {
  kind: 'builtin' | 'simple' | 'complex';
  localName: string;
  identity: string;
  declaration?: unknown;
  tsTypeName(): string;
}

export interface SimpleContentCodegenInput {
  resolveTypeReference(
    reference: string,
    owner?: object,
  ): SimpleContentTypeResolution;
  collectAttributes(
    attributes: readonly LocalAttribute[] | undefined,
    properties: SimpleContentPropertyList,
  ): void;
}

type RequiredDerivation = (
  SimpleContentExtension | SimpleContentRestriction
) & { base: string };

interface SimpleContentChain {
  steps: RequiredDerivation[];
  scalar: SimpleContentTypeResolution;
}

function complexDeclaration(
  resolution: SimpleContentTypeResolution,
): TopLevelComplexType | LocalComplexType | undefined {
  return resolution.declaration as
    TopLevelComplexType | LocalComplexType | undefined;
}

type SimpleContentDerivation =
  | {
      kind: 'extension' | 'restriction';
      derivation: RequiredDerivation;
    }
  | undefined;

function extensionDerivation(
  content: LocalComplexType['simpleContent'],
): SimpleContentDerivation {
  const extension = content?.extension;
  if (!extension) return undefined;
  if (!extension.base) return undefined;
  return {
    kind: 'extension',
    derivation: extension as RequiredDerivation,
  };
}

function restrictionDerivation(
  content: LocalComplexType['simpleContent'],
): SimpleContentDerivation {
  const restriction = content?.restriction;
  if (!restriction) return undefined;
  if (!restriction.base) return undefined;
  return {
    kind: 'restriction',
    derivation: restriction as RequiredDerivation,
  };
}

function findSimpleContentDerivation(
  declaration: TopLevelComplexType | LocalComplexType | undefined,
): SimpleContentDerivation {
  if (!declaration) return undefined;
  const content = declaration.simpleContent;
  return extensionDerivation(content) ?? restrictionDerivation(content);
}

function requireSimpleContentDerivation(
  resolution: SimpleContentTypeResolution,
): { kind: 'extension' | 'restriction'; derivation: RequiredDerivation } {
  const derivation = findSimpleContentDerivation(
    complexDeclaration(resolution),
  );
  if (derivation) return derivation;
  throw new Error(
    `Invalid simpleContent inheritance: base reference "${resolution.localName}" does not provide simple content`,
  );
}

/**
 * Resolve complex simple-content bases through the same QName-aware reference
 * seam as every other codegen type reference. The owner object passed with
 * each base is the derivation element itself, allowing the resolver to use
 * declaration-provenance namespace bindings.
 */
function simpleContentChain(
  base: string,
  input: SimpleContentCodegenInput,
  owner?: object,
): SimpleContentChain {
  const steps: RequiredDerivation[] = [];
  const seen = new Set<string>();
  let currentReference = base;
  let currentOwner = owner;

  for (;;) {
    const resolution = input.resolveTypeReference(
      currentReference,
      currentOwner,
    );
    if (resolution.kind !== 'complex') {
      return { steps, scalar: resolution };
    }

    if (seen.has(resolution.identity)) {
      throw new Error(
        `Invalid simpleContent inheritance: circular base reference "${resolution.localName}"`,
      );
    }
    seen.add(resolution.identity);

    const derivation = requireSimpleContentDerivation(resolution);
    steps.push(derivation.derivation);
    currentReference = derivation.derivation.base;
    currentOwner = derivation.derivation;
  }
}

/** Collect properties from a simpleContent derivation ($value + attributes). */
export function collectSimpleContentProperties(
  derivation: SimpleContentExtension | SimpleContentRestriction,
  properties: SimpleContentPropertyList,
  input: SimpleContentCodegenInput,
): void {
  const chain = derivation.base
    ? simpleContentChain(derivation.base, input, derivation)
    : undefined;
  properties.push({
    name: '$value',
    type: chain?.scalar.tsTypeName() ?? 'string',
    hasQuestionToken: true,
  });
  for (const step of [...(chain?.steps ?? [])].reverse()) {
    input.collectAttributes(step.attribute, properties);
  }
  input.collectAttributes(derivation.attribute, properties);
}
