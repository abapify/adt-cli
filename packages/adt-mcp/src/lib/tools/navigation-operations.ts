/**
 * Shared navigation operation implementations.
 *
 * Fine-grained navigation tools and the canonical facade are thin adapters over
 * these functions so both surfaces preserve one behavior implementation.
 */

import type { AdtClient } from '@abapify/adt-client';
import type { ToolContext } from '../types';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import { extractObjectReferences, resolveObjectUri } from './utils';

export interface FindDefinitionInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  parentObjectName?: string;
  parentObjectType?: string;
}

/**
 * Resolve a symbol using the same repository-search behavior as
 * `find_definition`. Parent input remains a scoping hint only; nested-symbol
 * navigation is not fabricated without typed protocol evidence.
 */
export async function executeFindDefinition(
  ctx: ToolContext,
  args: FindDefinitionInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    if (args.parentObjectName) {
      const parentUri = await resolveObjectUri(
        client,
        args.parentObjectName,
        args.parentObjectType,
      );
      if (parentUri) {
        return successResult({
          objectName: args.objectName,
          parentObjectName: args.parentObjectName,
          uri: parentUri,
          note: 'Returned parent object URI — nested symbol navigation requires the proprietary POST /sap/bc/adt/navigation/target protocol, not yet supported.',
        });
      }
    }

    const searchResult =
      await client.adt.repository.informationsystem.search.quickSearch({
        query: args.objectName,
        maxResults: 10,
      });
    const target = extractObjectReferences(searchResult).find(
      (o) =>
        String(o.name ?? '').toUpperCase() === args.objectName.toUpperCase() &&
        (!args.objectType ||
          String(o.type ?? '')
            .toUpperCase()
            .startsWith(args.objectType.toUpperCase())),
    );

    if (!target?.uri) {
      const typeSuffix = args.objectType ? ` (type: ${args.objectType})` : '';
      return errorResult(
        `Could not resolve '${args.objectName}'${typeSuffix} — no search hit matched.`,
      );
    }

    return successResult({
      objectName: args.objectName,
      objectType: target.type,
      uri: target.uri,
      packageName: (target as { packageName?: string }).packageName,
    });
  } catch (error) {
    return errorResult(
      `Find definition failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface FindReferencesInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  maxResults?: number;
}

interface Reference {
  isResult?: string;
  usageInformation?: string;
  name?: string;
  type?: string;
  responsible?: string;
  packageName?: string;
}

function invalidMaxResults(value: unknown): boolean {
  return (
    value !== undefined &&
    (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
  );
}

function invalidMaxResultsResult(): TextToolResult {
  return errorResult('maxResults must be a positive integer');
}

type BoundedNavigationInput = LegacyConnectionArgs & { maxResults?: number };

interface ResolvedClientOperation<Input extends BoundedNavigationInput> {
  ctx: ToolContext;
  args: Input;
  extra: ToolExtra;
  failureLabel: string;
  operation: (client: AdtClient, input: Input) => Promise<TextToolResult>;
}

async function executeWithResolvedClient<Input extends BoundedNavigationInput>({
  ctx,
  args,
  extra,
  failureLabel,
  operation,
}: ResolvedClientOperation<Input>): Promise<TextToolResult> {
  if (invalidMaxResults(args.maxResults)) return invalidMaxResultsResult();
  try {
    const { client } = await resolveClient(ctx, args, extra);
    return await operation(client, args);
  } catch (error) {
    return errorResult(
      `${failureLabel}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function navigationExecutor<Input extends BoundedNavigationInput>(
  failureLabel: string,
  operation: (client: AdtClient, input: Input) => Promise<TextToolResult>,
): (
  ctx: ToolContext,
  args: Input,
  extra: ToolExtra,
) => Promise<TextToolResult> {
  return (ctx, args, extra) =>
    executeWithResolvedClient({ ctx, args, extra, failureLabel, operation });
}

async function findReferencesWithClient(
  client: AdtClient,
  args: FindReferencesInput,
): Promise<TextToolResult> {
  try {
    const maxResults = args.maxResults ?? 100;

    const objectUri = await resolveObjectUri(
      client,
      args.objectName,
      args.objectType,
    );
    if (!objectUri) {
      return errorResult(`Object '${args.objectName}' not found`);
    }

    const result = await client.services.usageReferences.findReferences({
      uri: objectUri,
      maxResults,
    });

    const results: Reference[] = result.references.map((ref) => ({
      isResult: ref.isResult,
      usageInformation: ref.usageInformation,
      name: ref.name,
      type: ref.type,
      responsible: ref.responsible,
      packageName: ref.packageName,
    }));

    return successResult({
      objectName: args.objectName,
      objectUri,
      numberOfResults: result.numberOfResults,
      description: result.description,
      results,
    });
  } catch (error) {
    return errorResult(
      `Find references failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Shared behavior backing `find_references` and facade `references`. */
export const executeFindReferences = navigationExecutor<FindReferencesInput>(
  'Find references failed',
  findReferencesWithClient,
);

export interface CallHierarchyInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  maxResults?: number;
}

async function fetchCallHierarchy(
  client: AdtClient,
  endpoint: 'callers' | 'callees',
  objectName: string,
  objectType: string | undefined,
  maxResults: number,
): Promise<{ objectUri: string; result: unknown } | null> {
  const resolvedUri = await resolveObjectUri(client, objectName, objectType);
  if (!resolvedUri) return null;

  const params = new URLSearchParams({
    objectUri: resolvedUri,
    maxResults: String(maxResults),
  });

  const result = await client.fetch(
    `/sap/bc/adt/repository/informationsystem/${endpoint}?${params.toString()}`,
    { method: 'GET', headers: { Accept: 'application/json' } },
  );

  return { objectUri: resolvedUri, result };
}

export interface CallHierarchyOperationConfig {
  endpoint: 'callers' | 'callees';
  failureLabel: string;
  resultKey: 'callers' | 'callees';
}

async function callHierarchyWithClient(
  client: AdtClient,
  args: CallHierarchyInput,
  config: CallHierarchyOperationConfig,
): Promise<TextToolResult> {
  try {
    const res = await fetchCallHierarchy(
      client,
      config.endpoint,
      args.objectName,
      args.objectType,
      args.maxResults ?? 50,
    );
    if (!res) {
      return errorResult(`Object '${args.objectName}' not found`);
    }
    return successResult({
      objectName: args.objectName,
      objectUri: res.objectUri,
      [config.resultKey]: res.result,
    });
  } catch (error) {
    return errorResult(
      `${config.failureLabel}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Shared behavior backing `get_callers_of`/`get_callees_of` and facade actions. */
export async function executeCallHierarchy(
  ctx: ToolContext,
  args: CallHierarchyInput,
  extra: ToolExtra,
  config: CallHierarchyOperationConfig,
): Promise<TextToolResult> {
  return navigationExecutor<CallHierarchyInput>(
    config.failureLabel,
    (client, input) => callHierarchyWithClient(client, input, config),
  )(ctx, args, extra);
}

export interface TypeHierarchyInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: 'CLAS' | 'INTF';
  includeSubTypes?: boolean;
}

/** Shared behavior backing `get_type_hierarchy` and facade `type_hierarchy`. */
export async function executeTypeHierarchy(
  ctx: ToolContext,
  args: TypeHierarchyInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const objectName = args.objectName.toUpperCase();

    // Detect type from name if not provided (interfaces often start with ZIF_/IF_)
    let objectType = args.objectType?.toUpperCase() ?? 'CLAS';
    if (!args.objectType) {
      const upper = objectName.toUpperCase();
      if (upper.startsWith('IF_') || upper.startsWith('ZIF_')) {
        objectType = 'INTF';
      }
    }

    const expand = ['superClasses', 'interfaces'];
    if (args.includeSubTypes) {
      expand.push('subClasses');
    }

    const params = new URLSearchParams({
      type: objectType === 'INTF' ? 'INTF/OI' : 'CLAS/OC',
      objectName,
      expand: expand.join(','),
    });

    const result = await client.fetch(
      `/sap/bc/adt/oo/typeinfo?${params.toString()}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    return successResult(result);
  } catch (error) {
    return errorResult(
      `Get type hierarchy failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function jsonPayload(result: TextToolResult): unknown {
  const [first] = result.content;
  if (first?.type !== 'text') return undefined;
  return JSON.parse(first.text) as unknown;
}

/**
 * Facade-only bounded impact evidence. This intentionally composes the two
 * existing operations in a fixed order; it is not a SAP-native endpoint and
 * not a complete transitive impact closure.
 */
async function impactWithClient(
  client: AdtClient,
  args: FindReferencesInput,
): Promise<TextToolResult> {
  const references = await findReferencesWithClient(client, args);
  if (references.isError) return references;

  const callers = await callHierarchyWithClient(client, args, {
    endpoint: 'callers',
    failureLabel: 'Get callers failed',
    resultKey: 'callers',
  });
  if (callers.isError) return callers;

  return successResult({
    objectName: args.objectName,
    ...(args.objectType ? { objectType: args.objectType } : {}),
    composition: {
      kind: 'client_side_composite',
      nativeSapEndpoint: false,
      deterministicOrder: ['references', 'callers'],
      boundary:
        'Bounded direct evidence only: where-used references plus upward callers. This is not a complete transitive impact analysis.',
    },
    references: jsonPayload(references),
    callers: jsonPayload(callers),
  });
}

export const executeImpact = navigationExecutor<FindReferencesInput>(
  'Find references failed',
  impactWithClient,
);
