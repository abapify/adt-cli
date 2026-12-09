/**
 * Shared read/search operation implementations.
 *
 * Fine-grained tools and the canonical facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import type { AdtClient } from '@abapify/adt-client';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { getSource, GetSourceTooLargeError } from '@abapify/adt-services';
import type { ToolContext } from '../types';
import {
  extractDiscoveryWorkspaces,
  extractObjectReferences,
  resolveObjectUri,
  resolveObjectUriFromType,
} from './utils';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';

export interface ToolExtra {
  sessionId?: string;
}

export type TextToolResult = CallToolResult;

export function successResult(payload: unknown): TextToolResult {
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify(payload, null, 2) },
    ],
  };
}

export function errorResult(message: string): TextToolResult {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: message }],
  };
}

function sourceTooLargeResult(maxBytes: number): TextToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({
          error: {
            code: 'SOURCE_TOO_LARGE',
            message: 'The source exceeds the requested MCP response limit.',
            maxBytes,
          },
        }),
      },
    ],
  };
}

export interface SourceReadInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  version?: 'active' | 'inactive';
  include?: string;
  method?: string;
  grep?: string;
  maxBytes?: number;
  format?: 'raw' | 'structured';
}

export async function executeSourceRead(
  ctx: ToolContext,
  args: SourceReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    const result = await getSource(client, {
      objectName: args.objectName,
      objectType: args.objectType,
      version: args.version,
      include: args.include,
      method: args.method,
      grep: args.grep,
      maxBytes: args.maxBytes,
      format: args.format,
    });

    return successResult(result);
  } catch (error) {
    if (error instanceof GetSourceTooLargeError) {
      return sourceTooLargeResult(error.maxBytes);
    }
    return errorResult(
      `Get source failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface ObjectReadInput extends LegacyConnectionArgs {
  objectName: string;
  objectType: string;
}

export async function executeObjectRead(
  ctx: ToolContext,
  args: ObjectReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    // Step 1: Search for the object
    const searchResult =
      await client.adt.repository.informationsystem.search.quickSearch({
        query: args.objectName,
        maxResults: 10,
        ...(args.objectType
          ? { objectType: args.objectType.toUpperCase() }
          : {}),
      });

    const objects = extractObjectReferences(searchResult);

    // Find exact match, optionally filtered by object type
    const exactMatch = objects.find((obj) => {
      const nameMatch =
        String(obj.name ?? '').toUpperCase() === args.objectName.toUpperCase();
      if (!nameMatch) return false;
      if (!args.objectType) return true;
      return (
        String(obj.type ?? '')
          .toUpperCase()
          .split('/')[0] === args.objectType.toUpperCase().split('/')[0]
      );
    });

    if (!exactMatch) {
      const similar = objects
        .filter((obj) =>
          String(obj.name ?? '')
            .toUpperCase()
            .includes(args.objectName.toUpperCase()),
        )
        .slice(0, 5);

      return successResult({
        found: false,
        message: `Object '${args.objectName}' not found`,
        similar,
      });
    }

    return successResult({ found: true, object: exactMatch });
  } catch (error) {
    return errorResult(
      `Get object failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Dispatch to the appropriate typed CRUD contract's objectstructure() method
 * based on the object type, or fall back to a raw fetch if unknown.
 */
export async function fetchObjectStructure(
  client: AdtClient,
  objectName: string,
  objectType: string | undefined,
  version?: 'active' | 'inactive',
): Promise<unknown> {
  const name = objectName.toLowerCase();
  const encodedName = encodeURIComponent(name);
  const type = objectType?.toUpperCase().split('/')[0];

  const structureOptions = version ? { version } : {};

  switch (type) {
    case 'PROG':
      return client.adt.programs.programs.objectstructure(
        encodedName,
        structureOptions,
      );
    case 'CLAS':
      return client.adt.oo.classes.objectstructure(
        encodedName,
        structureOptions,
      );
    case 'INTF':
      return client.adt.oo.interfaces.objectstructure(
        encodedName,
        structureOptions,
      );
    case 'FUGR':
      return client.adt.functions.groups.objectstructure(
        encodedName,
        structureOptions,
      );
    default: {
      // Generic fallback: resolve URI and fetch /objectstructure
      const staticUri = type
        ? resolveObjectUriFromType(type, objectName)
        : undefined;
      const uri =
        staticUri ?? (await resolveObjectUri(client, objectName, objectType));

      if (!uri) throw new Error(`Object '${objectName}' not found`);

      const params = version ? `?version=${version}` : '';
      return client.fetch(`${uri}/objectstructure${params}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
    }
  }
}

export interface ObjectStructureReadInput extends LegacyConnectionArgs {
  objectName: string;
  objectType: string;
  version?: 'active' | 'inactive';
}

export async function executeObjectStructureRead(
  ctx: ToolContext,
  args: ObjectStructureReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    const result = await fetchObjectStructure(
      client,
      args.objectName,
      args.objectType,
      args.version,
    );

    return successResult(result);
  } catch (error) {
    return errorResult(
      `Get object structure failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface PackageReadInput extends LegacyConnectionArgs {
  packageName: string;
  includeObjects?: boolean;
}

export async function executePackageRead(
  ctx: ToolContext,
  args: PackageReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const pkgName = args.packageName.toUpperCase();

    const metadata = await client.adt.packages.get(pkgName);

    let objects: ReturnType<typeof extractObjectReferences> | undefined;

    if (args.includeObjects) {
      const searchResult =
        await client.adt.repository.informationsystem.search.quickSearch({
          query: '*',
          packageName: pkgName,
          maxResults: 1000,
        });
      objects = extractObjectReferences(searchResult).filter(
        (o) =>
          o.type !== 'DEVC/K' &&
          (!o.packageName || o.packageName.toUpperCase() === pkgName),
      );
    }

    return successResult({
      packageName: pkgName,
      metadata,
      ...(objects ? { objects, count: objects.length } : {}),
    });
  } catch (error) {
    return errorResult(
      `Get package failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface SystemInfoReadInput extends LegacyConnectionArgs {
  scope?: 'session' | 'system' | 'both';
}

export async function executeSystemInfoRead(
  ctx: ToolContext,
  args: SystemInfoReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const scope = args.scope ?? 'both';
    const result: Record<string, unknown> = {};

    if (scope === 'session' || scope === 'both') {
      result.session = await client.adt.core.http.sessions.getSession();
    }

    if (scope === 'system' || scope === 'both') {
      result.system =
        await client.adt.core.http.systeminformation.getSystemInfo();
    }

    return successResult(result);
  } catch (error) {
    return errorResult(
      `System info failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface DiscoveryReadInput extends LegacyConnectionArgs {
  filter?: string;
}

export async function executeDiscoveryRead(
  ctx: ToolContext,
  args: DiscoveryReadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const discovery = await client.adt.discovery.getDiscovery();
    const workspaces = extractDiscoveryWorkspaces(discovery);

    // Preserve the fine-grained compatibility semantics exactly: a truthy
    // filter switches the output to a bare array; empty/whitespace strings
    // are not normalized into a new meaning here.
    const filter = args.filter;
    if (filter) {
      const filtered = workspaces.filter((workspace) =>
        String(workspace.title ?? '')
          .toLowerCase()
          .includes(filter.toLowerCase()),
      );
      return successResult(filtered);
    }

    return successResult({ workspaces });
  } catch (error) {
    return errorResult(
      `Discovery failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface ObjectSearchInput extends LegacyConnectionArgs {
  query: string;
  maxResults?: number;
}

export async function executeObjectSearch(
  ctx: ToolContext,
  args: ObjectSearchInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const maxResults = args.maxResults ?? 50;

    const results =
      await client.adt.repository.informationsystem.search.quickSearch({
        query: args.query,
        maxResults,
      });

    const objects = extractObjectReferences(results);

    return successResult({ count: objects.length, objects });
  } catch (error) {
    return errorResult(
      `Search failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface ObjectSourceSearchInput extends LegacyConnectionArgs {
  pattern: string;
  objects: Array<{ objectName: string; objectType: string }>;
  maxResults?: number;
}

export async function executeObjectSourceSearch(
  ctx: ToolContext,
  args: ObjectSourceSearchInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const maxResults = args.maxResults ?? 50;

    // Resolve SAP-internal URIs from the canonical name/type pairs.
    const uris: string[] = [];
    if (args.objects && args.objects.length > 0) {
      const resolved = await Promise.all(
        args.objects.map((obj) =>
          resolveObjectUri(client, obj.objectName, obj.objectType),
        ),
      );
      for (const uri of resolved) {
        if (uri) uris.push(uri);
      }
    }

    if (uris.length === 0) {
      return errorResult(
        'Specify at least one resolvable object name/type pair',
      );
    }

    // Build query parameters
    const params = new URLSearchParams({
      userannotation: 'userwhere',
      query: args.pattern,
      maxResults: String(maxResults),
    });

    // Add object URI references
    uris.forEach((uri, i) => {
      params.set(`objectReferences.${i}.uri`, uri);
    });

    const result = await client.fetch(
      `/sap/bc/adt/repository/informationsystem/search?${params.toString()}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    return successResult({ pattern: args.pattern, results: result });
  } catch (error) {
    return errorResult(
      `Grep objects failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface PackageSearchInput extends LegacyConnectionArgs {
  pattern: string;
  packageName: string;
  includeSubPackages?: boolean;
  maxResults?: number;
}

export async function executePackageSearch(
  ctx: ToolContext,
  args: PackageSearchInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const maxResults = args.maxResults ?? 50;
    const includeSubPackages = args.includeSubPackages ?? true;

    const params = new URLSearchParams({
      userannotation: 'userwhere',
      query: args.pattern,
      maxResults: String(maxResults),
      packageName: args.packageName.toUpperCase(),
      includeSubpackages: String(includeSubPackages),
    });

    const result = await client.fetch(
      `/sap/bc/adt/repository/informationsystem/search?${params.toString()}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    return successResult({
      pattern: args.pattern,
      packageName: args.packageName.toUpperCase(),
      results: result,
    });
  } catch (error) {
    return errorResult(
      `Grep packages failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
