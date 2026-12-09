/**
 * Shared MCP session-control operations.
 *
 * Fine-grained sap_connect/sap_disconnect and the canonical sap_admin facade
 * are thin adapters over these exact implementations. The behavior is transport
 * control-plane lifecycle infrastructure: it binds or releases MCP-session
 * routing state and never performs a repository write.
 */

import type { AdtClient } from '@abapify/adt-client';
import {
  getAdtClientV2Safe,
  AdtAuthError,
  resolveConnectionClient,
  ChangesetService,
} from '@abapify/adt-services';
import type { ToolContext } from '../types';
import type { TextToolResult } from './read-operations';
import { resolveDestinationClient } from './session-helpers';

export interface SessionConnectArgs {
  destination?: string;
  baseUrl?: string;
  client?: string;
  username?: string;
  password?: string;
  systemId?: string;
}

export interface SessionDisconnectArgs {
  destination?: string;
}

export interface SessionControlExtra {
  sessionId?: string;
}

interface ResolvedSessionClient {
  client: AdtClient;
  systemId?: string;
  source: string;
}

function resolveAdtClient(
  ctx: ToolContext,
  args: SessionConnectArgs,
): Promise<ResolvedSessionClient> {
  return resolveConnectionClient(args, {
    createClient: (params) => ctx.getClient(params),
    resolveSystem: ctx.resolveSystem,
    resolveFromAuthStore: (systemId) => getAdtClientV2Safe({ sid: systemId }),
  });
}

interface VerifiedClient {
  ok: true;
  resolved: ResolvedSessionClient;
  serverInfo: unknown;
}

interface VerificationFailed {
  ok: false;
  text: string;
}

/** Resolve a legacy client, then smoke-test it (discovery — GET, no side
 *  effects) so credentials are verified before registering. */
async function resolveVerifiedClient(
  ctx: ToolContext,
  args: SessionConnectArgs,
): Promise<VerifiedClient | VerificationFailed> {
  let resolved: ResolvedSessionClient;
  try {
    resolved = await resolveAdtClient(ctx, args);
  } catch (error) {
    const prefix =
      error instanceof AdtAuthError
        ? `sap_connect auth failure (${error.code})`
        : 'sap_connect failed to resolve a client';
    return {
      ok: false,
      text: `${prefix}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }

  try {
    const serverInfo = await resolved.client.adt.discovery.getDiscovery();
    return { ok: true, resolved, serverInfo };
  } catch (error) {
    return {
      ok: false,
      text: `sap_connect verification call failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/**
 * Exact connect-target identity used only for rebind safety. Explicit URLs
 * intentionally compare as exact caller-supplied strings: when equivalence is
 * uncertain, the safe behavior is to require disconnect before rebinding.
 */
function connectTargetKey(args: SessionConnectArgs): string | undefined {
  if (args.baseUrl) return `baseUrl:${args.baseUrl}`;
  if (args.systemId) return `systemId:${args.systemId}`;
  return undefined;
}

function differentTargetResult(): TextToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text:
          'sap_connect: this MCP session is already bound to a different ' +
          'SAP target; refusing to rebind. Call sap_disconnect first, ' +
          'then reconnect.',
      },
    ],
  };
}

/** Result for a re-connect while this MCP session is already bound. */
function existingSessionResult(
  existing: { systemId?: string; connectTargetKey?: string },
  args: SessionConnectArgs,
  mcpSessionId: string,
): TextToolResult {
  // Idempotent only when the caller re-requests the exact same target (or
  // makes a bare re-connect with no target). Reject mismatches explicitly —
  // silently binding a PROD request to an already-open DEV session would
  // risk writing to the wrong SAP.
  if (
    args.systemId !== undefined &&
    existing.systemId !== undefined &&
    args.systemId !== existing.systemId
  ) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text:
            `sap_connect: this MCP session is already bound to ` +
            `systemId=${existing.systemId}; refusing to rebind to ` +
            `${args.systemId}. Call sap_disconnect first, then reconnect.`,
        },
      ],
    };
  }

  const requestedTargetKey = connectTargetKey(args);
  if (
    requestedTargetKey !== undefined &&
    existing.connectTargetKey !== requestedTargetKey
  ) {
    return differentTargetResult();
  }

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            ok: true,
            alreadyConnected: true,
            systemId: existing.systemId,
            mcpSessionId,
          },
          null,
          2,
        ),
      },
    ],
  };
}

/** Shared ADT Server mode prewarm: resolve one destination context. */
async function connectDestination(
  ctx: ToolContext,
  sharedArgs: SessionConnectArgs,
  extra: SessionControlExtra,
): Promise<TextToolResult> {
  try {
    const destination = await resolveDestinationClient(ctx, sharedArgs, extra);
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              ok: true,
              alreadyConnected: destination.alreadyConnected,
              destination: destination.destination,
              mcpSessionId: destination.mcpSessionId,
            },
            null,
            2,
          ),
        },
      ],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `sap_connect requires HTTP shared-service mode: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      ],
    };
  }
}

/** Execute exact fine-grained sap_connect behavior. */
export async function executeSessionConnect(
  ctx: ToolContext,
  args: SessionConnectArgs,
  extra: SessionControlExtra = {},
): Promise<TextToolResult> {
  const mcpSessionId = extra.sessionId;

  // Shared ADT Server mode has no caller-supplied connection data. A
  // connect is merely an explicit prewarm of one destination context;
  // all other tools may resolve the same context lazily.
  if (args.destination !== undefined) {
    return connectDestination(ctx, args, extra);
  }

  // Reject ambiguous input up-front. baseUrl and systemId select
  // different resolution paths; supplying both is most likely a
  // copy-paste mistake and silently preferring baseUrl could
  // connect the caller to the wrong target.
  if (args.baseUrl && args.systemId) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text:
            'sap_connect: `baseUrl` and `systemId` are mutually exclusive. ' +
            'Supply exactly one — `baseUrl` for an explicit endpoint, ' +
            '`systemId` to resolve from multi-system config or ~/.adt.',
        },
      ],
    };
  }

  if (!mcpSessionId) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text:
            'sap_connect requires HTTP transport (Mcp-Session-Id). ' +
            'Stdio callers should pass credentials per tool call instead.',
        },
      ],
    };
  }

  if (!ctx.registry) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: 'server not configured with session registry.',
        },
      ],
    };
  }

  // Idempotent when the caller re-requests the SAME system (or makes
  // a bare re-connect with no target).
  const existing = ctx.registry.get(mcpSessionId);
  if (existing) {
    return existingSessionResult(existing, args, mcpSessionId);
  }

  const verification = await resolveVerifiedClient(ctx, args);
  if (!verification.ok) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: verification.text,
        },
      ],
    };
  }
  const { resolved, serverInfo } = verification;

  // Verification is asynchronous, so a concurrent connect may have won the
  // registration race while this call awaited discovery. Re-check before the
  // synchronous create; there is intentionally no await between this check
  // and registration, which makes the check/create pair atomic in Node.js.
  const concurrentExisting = ctx.registry.get(mcpSessionId);
  if (concurrentExisting) {
    return existingSessionResult(concurrentExisting, args, mcpSessionId);
  }

  // Capture the session via a forward-ref so the close handler can
  // look at the current changeset state *after* registry.delete()
  // has already removed it from the map.
  const sessionRef: { value?: ReturnType<typeof ctx.registry.create> } = {};
  const created = ctx.registry.create(
    mcpSessionId,
    {
      systemId: resolved.systemId,
      connectTargetKey: connectTargetKey(args),
      client: resolved.client,
      locks: new Set<string>(),
    },
    async () => {
      // Auto-rollback any open changeset so we never leak SAP locks
      // when a client disconnects mid-unit-of-work. Best-effort: a
      // failure here must not prevent session teardown.
      const session = sessionRef.value;
      const cs = session?.changeset;
      if (cs?.status === 'open' && session) {
        try {
          const service = new ChangesetService(session.client);
          await service.rollback(cs);
        } catch {
          /* best-effort — can't surface to client at teardown */
        }
      }
    },
  );
  sessionRef.value = created;

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            ok: true,
            mcpSessionId,
            systemId: resolved.systemId,
            source: resolved.source,
            verifiedVia: 'discovery',
            serverInfoPresent: serverInfo !== undefined,
          },
          null,
          2,
        ),
      },
    ],
  };
}

/** Execute exact fine-grained sap_disconnect behavior. */
export async function executeSessionDisconnect(
  ctx: ToolContext,
  args: SessionDisconnectArgs,
  extra: SessionControlExtra = {},
): Promise<TextToolResult> {
  const mcpSessionId = extra.sessionId;
  const destination = args.destination;

  if (destination !== undefined) {
    if (!mcpSessionId || !ctx.destinationRegistry) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ ok: true, hadSession: false }, null, 2),
          },
        ],
      };
    }
    const existing = ctx.destinationRegistry.get(mcpSessionId, destination);
    await ctx.destinationRegistry.release(mcpSessionId, destination);
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              ok: true,
              hadSession: existing !== undefined,
              mcpSessionId,
              destination,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (!mcpSessionId || !ctx.registry) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ ok: true, hadSession: false }, null, 2),
        },
      ],
    };
  }

  const existing = ctx.registry.get(mcpSessionId);
  if (!existing) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ ok: true, hadSession: false }, null, 2),
        },
      ],
    };
  }

  await ctx.registry.delete(mcpSessionId);
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            ok: true,
            hadSession: true,
            mcpSessionId,
            systemId: existing.systemId,
          },
          null,
          2,
        ),
      },
    ],
  };
}
