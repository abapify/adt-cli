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

/**
 * True when schema-document namespace metadata proves that an unprefixed QName
 * is a no-namespace reference: there is no default binding and no chameleon
 * include transformation assigned a namespace.
 */
export function isDocumentedNoNamespaceQName(
  qname: Pick<
    ParsedSchemaQName,
    'prefix' | 'namespaceUri' | 'chameleonAdjusted'
  >,
  lexicalSchema: Schema | undefined,
): boolean {
  if (qname.prefix) return false;
  if (qname.namespaceUri !== undefined) return false;
  if (qname.chameleonAdjusted) return false;
  return lexicalSchema?.$xmlns !== undefined;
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
