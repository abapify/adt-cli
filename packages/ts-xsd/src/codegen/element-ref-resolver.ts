import type { LocalElement, Schema } from '../xsd/types';

interface ElementRefName {
  localName: string;
  prefix?: string;
  /** Undefined namespace means the XSD no-namespace, not an unknown binding. */
  namespace?: string;
  namespaceKnown: boolean;
}

function findLocalElement(
  schema: Schema,
  refName: string,
): LocalElement | undefined {
  return schema.element?.find((element) => element.name === refName);
}

function parseElementRefName(ref: string, schema: Schema): ElementRefName {
  const separator = ref.indexOf(':');
  if (separator < 0) {
    const defaultNamespace = schema.$xmlns?.[''];
    return {
      localName: ref,
      namespace: defaultNamespace || undefined,
      namespaceKnown: true,
    };
  }
  const prefix = ref.slice(0, separator);
  const namespace = schema.$xmlns?.[prefix];
  return {
    localName: ref.slice(separator + 1),
    prefix,
    namespace: namespace || undefined,
    namespaceKnown: typeof namespace === 'string' && namespace.length > 0,
  };
}

function schemaNamespace(schema: Schema): string | undefined {
  return schema.targetNamespace || undefined;
}

function refNamespaceMatches(
  ref: ElementRefName,
  schema: Schema,
  inheritedNamespace?: string,
): boolean {
  const effectiveNamespace = schemaNamespace(schema) ?? inheritedNamespace;
  return ref.namespaceKnown && effectiveNamespace === ref.namespace;
}

interface LinkedSchemaScope {
  schema: Schema;
  inheritedNamespace?: string;
}

function linkedSchemaScopes(
  schema: Schema,
  inheritedNamespace?: string,
): LinkedSchemaScope[] {
  const effectiveNamespace = schemaNamespace(schema) ?? inheritedNamespace;
  return [
    ...(schema.$imports ?? []).map((imported) => ({ schema: imported })),
    ...(schema.$includes ?? []).map((included) => ({
      schema: included,
      inheritedNamespace: effectiveNamespace,
    })),
  ];
}

function findDirectLinkedElement(
  scopes: readonly LinkedSchemaScope[],
  ref: ElementRefName,
): LocalElement | undefined {
  for (const scope of scopes) {
    if (!refNamespaceMatches(ref, scope.schema, scope.inheritedNamespace)) {
      continue;
    }
    const direct = findLocalElement(scope.schema, ref.localName);
    if (direct) return direct;
  }
  return undefined;
}

function findTransitiveLinkedElement(
  scopes: readonly LinkedSchemaScope[],
  ref: ElementRefName,
  seen: Map<Schema, Set<string | undefined>>,
): LocalElement | undefined {
  for (const scope of scopes) {
    const transitive = findRefElementInSchema(
      ref,
      scope.schema,
      seen,
      scope.inheritedNamespace,
    );
    if (transitive) return transitive;
  }
  return undefined;
}

function findRefElementInSchema(
  ref: ElementRefName,
  schema: Schema,
  seen: Map<Schema, Set<string | undefined>>,
  inheritedNamespace?: string,
): LocalElement | undefined {
  const effectiveNamespace = schemaNamespace(schema) ?? inheritedNamespace;
  const visitedNamespaces = seen.get(schema) ?? new Set<string | undefined>();
  if (visitedNamespaces.has(effectiveNamespace)) return undefined;
  visitedNamespaces.add(effectiveNamespace);
  seen.set(schema, visitedNamespaces);

  // Check every direct import/include before descending transitively, while
  // accepting only declarations in the namespace named by the element reference.
  // A chameleon include has no targetNamespace and inherits the including
  // schema's namespace; imports never inherit that namespace.
  const scopes = linkedSchemaScopes(schema, inheritedNamespace);
  const own = refNamespaceMatches(ref, schema, inheritedNamespace)
    ? findLocalElement(schema, ref.localName)
    : undefined;
  return (
    own ??
    findDirectLinkedElement(scopes, ref) ??
    findTransitiveLinkedElement(scopes, ref, seen)
  );
}

/**
 * Find a referenced element definition by qualified name across the current
 * schema and its transitive imports. XSD imports commonly form a chain (for
 * example a document schema imports a core schema which itself imports
 * atom:link); the reference target is not always a direct import of the
 * document schema. Namespace-unresolvable references fail closed rather than
 * binding a same-named element from a foreign namespace.
 */
function applyUnprefixedNamespaceOverride(
  ref: ElementRefName,
  override: string | undefined,
): ElementRefName {
  if (ref.prefix) return ref;
  if (ref.namespace !== undefined) return ref;
  if (override === undefined) return ref;
  return { ...ref, namespace: override };
}

export function resolveElementReference(
  ref: string,
  lexicalSchema: Schema,
  lookupSchema: Schema = lexicalSchema,
  unprefixedNamespaceOverride?: string,
): LocalElement {
  const parsedRef = applyUnprefixedNamespaceOverride(
    parseElementRefName(ref, lexicalSchema),
    unprefixedNamespaceOverride,
  );
  if (!parsedRef.namespaceKnown) {
    throw new Error(
      `Cannot generate TypeScript interfaces: element reference "${ref}" uses unbound namespace prefix "${parsedRef.prefix}". Declare the prefix in schema $xmlns.`,
    );
  }
  const element = findRefElementInSchema(parsedRef, lookupSchema, new Map());
  if (!element) {
    const namespaceDescription = parsedRef.namespace
      ? `namespace "${parsedRef.namespace}"`
      : 'the XSD no-namespace';
    throw new Error(
      `Cannot generate TypeScript interfaces: element reference "${ref}" could not be resolved in ${namespaceDescription}. Import the declaring schema or correct the reference.`,
    );
  }
  return element;
}
