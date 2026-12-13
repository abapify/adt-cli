import type { Schema } from './types';

export interface ParsedSchemaQName {
  raw: string;
  localName: string;
  prefix?: string;
  namespaceUri?: string;
  namespaceKnown: boolean;
  explicitlyNamespaced: boolean;
  chameleonAdjusted: boolean;
}

function normalizedNamespace(
  namespace: string | undefined,
): string | undefined {
  return namespace || undefined;
}

/** Canonical collision-free key for an expanded QName. */
export function expandedQNameKey(
  namespaceUri: string | undefined,
  localName: string,
): string {
  return JSON.stringify([namespaceUri ?? null, localName]);
}

/** Parse a schema-document QName using the lexical root namespace bindings. */
export function parseSchemaQName(
  reference: string,
  lexicalSchema: Schema | undefined,
): ParsedSchemaQName {
  const separator = reference.indexOf(':');
  if (separator < 0) {
    const defaultNamespace = normalizedNamespace(lexicalSchema?.$xmlns?.['']);
    return {
      raw: reference,
      localName: reference,
      namespaceUri: defaultNamespace,
      namespaceKnown: true,
      explicitlyNamespaced: defaultNamespace !== undefined,
      chameleonAdjusted: false,
    };
  }

  const prefix = reference.slice(0, separator);
  const bound = lexicalSchema?.$xmlns?.[prefix];
  return {
    raw: reference,
    localName: reference.slice(separator + 1),
    prefix,
    namespaceUri: normalizedNamespace(bound),
    namespaceKnown: typeof bound === 'string' && bound.length > 0,
    explicitlyNamespaced: true,
    chameleonAdjusted: false,
  };
}
