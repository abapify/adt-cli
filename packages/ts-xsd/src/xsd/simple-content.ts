/**
 * Shared XSD simple-content inheritance semantics.
 */

export const XSD_SCALAR_TYPE_NAMES: ReadonlySet<string> = new Set([
  'string',
  'normalizedString',
  'token',
  'language',
  'Name',
  'NCName',
  'ID',
  'IDREF',
  'IDREFS',
  'ENTITY',
  'ENTITIES',
  'NMTOKEN',
  'NMTOKENS',
  'anyURI',
  'QName',
  'NOTATION',
  'integer',
  'int',
  'long',
  'short',
  'byte',
  'decimal',
  'float',
  'double',
  'nonNegativeInteger',
  'positiveInteger',
  'nonPositiveInteger',
  'negativeInteger',
  'unsignedLong',
  'unsignedInt',
  'unsignedShort',
  'unsignedByte',
  'boolean',
  'date',
  'time',
  'dateTime',
  'duration',
  'gYear',
  'gYearMonth',
  'gMonth',
  'gMonthDay',
  'gDay',
  'base64Binary',
  'hexBinary',
  'anyType',
  'anySimpleType',
]);

export interface SimpleContentDerivationLike {
  readonly base?: string;
}

export interface SimpleContentTypeLike<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike = Extension,
> {
  readonly simpleContent?: {
    readonly extension?: Extension;
    readonly restriction?: Restriction;
  };
}

export interface SimpleContentTypeResolution<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
> {
  declaration: SimpleContentTypeLike<Extension, Restriction>;
  context: Context;
}

export interface SimpleContentLookup<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
> {
  isScalarType(typeName: string, context: Context): boolean;
  complexType(
    typeName: string,
    context: Context,
  ): SimpleContentTypeResolution<Extension, Restriction, Context> | undefined;
}

type RequiredDerivation<Derivation extends SimpleContentDerivationLike> =
  Derivation & { base: string };

export interface SimpleContentBaseStep<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
> {
  typeName: string;
  kind: 'extension' | 'restriction';
  derivation: RequiredDerivation<Extension> | RequiredDerivation<Restriction>;
  context: Context;
}

export interface SimpleContentBaseChain<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
> {
  /** Complex simple-content derivations from the direct base toward the scalar base. */
  steps: SimpleContentBaseStep<Extension, Restriction, Context>[];
  /** Terminal built-in or named simple type after all complex bases are resolved. */
  scalarBase: string;
  /** Schema/context in which the terminal scalar base should be resolved. */
  scalarContext: Context;
}

function stripNamespacePrefix(name: string): string {
  const index = name.indexOf(':');
  return index >= 0 ? name.slice(index + 1) : name;
}

interface SeenBase<Context> {
  typeName: string;
  context: Context;
}

function assertUnvisitedBase<Context>(
  typeName: string,
  context: Context,
  seen: readonly SeenBase<Context>[],
): void {
  if (
    seen.some(
      (entry) => entry.typeName === typeName && entry.context === context,
    )
  ) {
    throw new Error(
      `Invalid simpleContent inheritance: circular base reference "${typeName}"`,
    );
  }
}

function requireComplexType<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
>(
  typeName: string,
  context: Context,
  lookup: SimpleContentLookup<Extension, Restriction, Context>,
): SimpleContentTypeResolution<Extension, Restriction, Context> {
  const resolution = lookup.complexType(typeName, context);
  if (!resolution) {
    throw new Error(
      `Invalid simpleContent inheritance: base reference "${typeName}" could not be resolved`,
    );
  }
  return resolution;
}

function requireSimpleContentDerivation<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
>(
  typeName: string,
  declaration: SimpleContentTypeLike<Extension, Restriction>,
): Omit<
  SimpleContentBaseStep<Extension, Restriction, never>,
  'typeName' | 'context'
> {
  const extension = declaration.simpleContent?.extension;
  if (extension?.base) {
    return {
      kind: 'extension',
      derivation: extension as RequiredDerivation<Extension>,
    };
  }

  const restriction = declaration.simpleContent?.restriction;
  if (restriction?.base) {
    return {
      kind: 'restriction',
      derivation: restriction as RequiredDerivation<Restriction>,
    };
  }

  throw new Error(
    `Invalid simpleContent inheritance: base reference "${typeName}" does not provide simple content`,
  );
}

/**
 * Resolve the chain of complex simple-content bases without conflating the
 * containing complex interface with the scalar text-content type.
 */
export function simpleContentBaseChain<
  Extension extends SimpleContentDerivationLike,
  Restriction extends SimpleContentDerivationLike,
  Context,
>(
  base: string,
  initialContext: Context,
  lookup: SimpleContentLookup<Extension, Restriction, Context>,
): SimpleContentBaseChain<Extension, Restriction, Context> {
  const steps: SimpleContentBaseStep<Extension, Restriction, Context>[] = [];
  const seen: SeenBase<Context>[] = [];
  let current = stripNamespacePrefix(base);
  let context = initialContext;

  while (!lookup.isScalarType(current, context)) {
    assertUnvisitedBase(current, context, seen);
    seen.push({ typeName: current, context });

    const resolution = requireComplexType(current, context, lookup);
    const derivation = requireSimpleContentDerivation(
      current,
      resolution.declaration,
    );
    steps.push({
      typeName: current,
      kind: derivation.kind,
      derivation: derivation.derivation,
      context: resolution.context,
    });

    context = resolution.context;
    current = stripNamespacePrefix(derivation.derivation.base);
  }

  return { steps, scalarBase: current, scalarContext: context };
}
