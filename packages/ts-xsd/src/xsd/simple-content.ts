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

export interface SimpleContentExtensionLike {
  readonly base?: string;
}

export interface SimpleContentTypeLike<
  Extension extends SimpleContentExtensionLike,
> {
  readonly simpleContent?: {
    readonly extension?: Extension;
  };
}

export interface SimpleContentLookup<
  Extension extends SimpleContentExtensionLike,
> {
  isScalarType(typeName: string): boolean;
  complexType(typeName: string): SimpleContentTypeLike<Extension> | undefined;
}

export interface SimpleContentBaseChain<
  Extension extends SimpleContentExtensionLike,
> {
  /** Complex simple-content extensions from the direct base toward the scalar base. */
  extensions: Extension[];
  /** Terminal built-in or named simple type after all complex bases are resolved. */
  scalarBase: string;
}

function stripNamespacePrefix(name: string): string {
  const index = name.indexOf(':');
  return index >= 0 ? name.slice(index + 1) : name;
}

function assertUnvisitedBase(
  typeName: string,
  seen: ReadonlySet<string>,
): void {
  if (seen.has(typeName)) {
    throw new Error(
      `Invalid simpleContent inheritance: circular base reference "${typeName}"`,
    );
  }
}

function requireComplexType<Extension extends SimpleContentExtensionLike>(
  typeName: string,
  lookup: SimpleContentLookup<Extension>,
): SimpleContentTypeLike<Extension> {
  const declaration = lookup.complexType(typeName);
  if (!declaration) {
    throw new Error(
      `Invalid simpleContent inheritance: base reference "${typeName}" could not be resolved`,
    );
  }
  return declaration;
}

function requireSimpleContentExtension<
  Extension extends SimpleContentExtensionLike,
>(
  typeName: string,
  declaration: SimpleContentTypeLike<Extension>,
): Extension & { base: string } {
  const extension = declaration.simpleContent?.extension;
  if (!extension?.base) {
    throw new Error(
      `Invalid simpleContent inheritance: base reference "${typeName}" does not provide simple content`,
    );
  }
  return extension as Extension & { base: string };
}

/**
 * Resolve the chain of complex simple-content bases without conflating the
 * containing complex interface with the scalar text-content type.
 */
export function simpleContentBaseChain<
  Extension extends SimpleContentExtensionLike,
>(
  base: string,
  lookup: SimpleContentLookup<Extension>,
): SimpleContentBaseChain<Extension> {
  const extensions: Extension[] = [];
  const seen = new Set<string>();
  let current = stripNamespacePrefix(base);

  while (!lookup.isScalarType(current)) {
    assertUnvisitedBase(current, seen);
    seen.add(current);

    const extension = requireSimpleContentExtension(
      current,
      requireComplexType(current, lookup),
    );
    extensions.push(extension);
    current = stripNamespacePrefix(extension.base);
  }

  return { extensions, scalarBase: current };
}
