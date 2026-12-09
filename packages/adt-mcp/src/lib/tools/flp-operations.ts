/**
 * Shared Fiori Launchpad read operation implementations.
 *
 * Fine-grained FLP tools and the explicit typed sap_admin facade actions are
 * thin adapters over these functions. Keeping endpoint selection,
 * normalization, success serialization, and compatibility error prefixes here
 * prevents semantic drift between the two MCP surfaces.
 */

import {
  normalizeOdataEntity,
  normalizeOdataFeed,
} from '@abapify/adt-contracts';
import type { ToolContext } from '../types';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function executeListFlpCatalogsRead(
  ctx: ToolContext,
  args: LegacyConnectionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const res = await client.adt.flp.catalogs.list();
    return successResult(normalizeOdataFeed(res));
  } catch (error) {
    return errorResult(`list_flp_catalogs failed: ${errorMessage(error)}`);
  }
}

export async function executeListFlpGroupsRead(
  ctx: ToolContext,
  args: LegacyConnectionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const res = await client.adt.flp.groups.list();
    return successResult(normalizeOdataFeed(res));
  } catch (error) {
    return errorResult(`list_flp_groups failed: ${errorMessage(error)}`);
  }
}

export interface FlpTileListInput extends LegacyConnectionArgs {
  catalogId?: string;
}

export async function executeListFlpTilesRead(
  ctx: ToolContext,
  args: FlpTileListInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const res = args.catalogId
      ? await client.adt.flp.catalogs.tiles(args.catalogId)
      : await client.adt.flp.tiles.list();
    return successResult(normalizeOdataFeed(res));
  } catch (error) {
    return errorResult(`list_flp_tiles failed: ${errorMessage(error)}`);
  }
}

export interface FlpTileGetInput extends LegacyConnectionArgs {
  tileId: string;
}

export async function executeGetFlpTileRead(
  ctx: ToolContext,
  args: FlpTileGetInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const res = await client.adt.flp.tiles.get(args.tileId);
    return successResult(normalizeOdataEntity(res) ?? null);
  } catch (error) {
    return errorResult(`get_flp_tile failed: ${errorMessage(error)}`);
  }
}
