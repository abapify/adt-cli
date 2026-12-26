/**
 * Shared source-write operation implementation.
 *
 * The fine-grained `update_source` tool and the canonical `sap_write` facade are
 * thin adapters over this module so both surfaces preserve one behavior
 * implementation.
 */

import { createLockService, resolveLockCorrelation } from '@abapify/adt-locks';
import {
  detectMethodBoundary,
  lintArtifactFilename,
  lintSource,
  normalizeMethodBody,
} from '@abapify/adt-lint';
import type { ToolContext } from '../types';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import { mcpErrorResult, resolveObjectUri } from './utils';
import type { TextToolResult, ToolExtra } from './read-operations';

type AdtClient = ReturnType<ToolContext['getClient']>;
type LockService = ReturnType<typeof createLockService>;

type PreparedSource = { sourceToWrite: string } | { errorText: string };

export interface SourceWriteOperationInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  action?: 'update' | 'editMethod';
  methodName?: string;
  sourceCode: string;
  lintBeforeWrite?: boolean;
  lintPreset?: 'btp' | 'onpremise';
  transport?: string;
}

interface LockedSourceWrite {
  client: AdtClient;
  lockService: LockService;
  objectUri: string;
  objectName: string;
  transport?: string;
  sourceToWrite: string;
  prepareSource?: () => Promise<PreparedSource>;
}

type LockedWriteResult = { status: 'written' } | { errorText: string };

async function writeSourceLocked(
  write: LockedSourceWrite,
): Promise<LockedWriteResult> {
  let lockHandle: string | undefined;
  try {
    const lock = await write.lockService.lock(write.objectUri, {
      transport: write.transport,
      objectName: write.objectName,
    });
    lockHandle = lock.handle;
    const effectiveTransport = resolveLockCorrelation(lock, write.transport);
    const prepared = write.prepareSource
      ? await write.prepareSource()
      : { sourceToWrite: write.sourceToWrite };

    if ('errorText' in prepared) {
      await write.lockService.unlock(write.objectUri, { lockHandle });
      lockHandle = undefined;
      return prepared;
    }

    const params = new URLSearchParams();
    params.set('lockHandle', lockHandle);
    if (effectiveTransport) params.set('corrNr', effectiveTransport);

    await write.client.fetch(
      `${write.objectUri}/source/main?${params.toString()}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain' },
        body: prepared.sourceToWrite,
      },
    );

    await write.lockService.unlock(write.objectUri, { lockHandle });
    lockHandle = undefined;
    return { status: 'written' };
  } catch (error) {
    if (lockHandle) {
      try {
        await write.lockService.unlock(write.objectUri, { lockHandle });
      } catch {
        // ignore unlock errors in error path
      }
    }
    throw error;
  }
}

async function applyMethodEdit(
  client: AdtClient,
  args: SourceWriteOperationInput,
  uri: string,
): Promise<PreparedSource> {
  if (!args.methodName) {
    return { errorText: 'methodName is required when action=editMethod' };
  }

  if (!uri.includes('/oo/classes/') && !uri.includes('/oo/interfaces/')) {
    return {
      errorText: `editMethod is only supported for classes and interfaces, but '${args.objectName}' resolved to ${uri}`,
    };
  }

  const currentSource = String(
    await client.fetch(`${uri}/source/main`, {
      method: 'GET',
      headers: { Accept: 'text/plain' },
    }),
  );
  const boundary = detectMethodBoundary(currentSource, args.methodName);
  if (!boundary) {
    return {
      errorText: `Method ${args.methodName} not found in ${args.objectName}`,
    };
  }

  const newline = currentSource.includes('\r\n') ? '\r\n' : '\n';
  const lines = currentSource.split(/\r?\n/);
  const methodBody = normalizeMethodBody(args.sourceCode, args.methodName);
  const methodBlock = [
    `METHOD ${args.methodName.toUpperCase()}.`,
    methodBody,
    'ENDMETHOD.',
  ].join(newline);

  lines.splice(
    boundary.startLine - 1,
    boundary.endLine - boundary.startLine + 1,
    methodBlock,
  );
  return { sourceToWrite: lines.join(newline) };
}

function lintGateError(
  args: SourceWriteOperationInput,
  sourceToWrite: string,
  objectUri: string,
): string | undefined {
  const diagnostics = lintSource(sourceToWrite, {
    filename: lintArtifactFilename({
      objectName: args.objectName,
      objectType: args.objectType,
      objectUri,
    }),
    systemType: args.lintPreset,
  });
  const blocking = diagnostics.filter((d) =>
    ['parser_error', 'cloud_types', 'strict_sql'].includes(d.key),
  );
  if (blocking.length === 0) return undefined;
  return JSON.stringify(
    {
      status: 'blocked_by_lint',
      diagnostics: blocking,
    },
    null,
    2,
  );
}

async function prepareSourceToWrite(
  client: AdtClient,
  args: SourceWriteOperationInput,
  uri: string,
): Promise<PreparedSource> {
  const prepared =
    args.action === 'editMethod'
      ? await applyMethodEdit(client, args, uri)
      : { sourceToWrite: args.sourceCode };
  if ('errorText' in prepared) return prepared;

  const sourceToWrite = prepared.sourceToWrite;
  if (!args.lintBeforeWrite) return { sourceToWrite };

  const lintError = lintGateError(args, sourceToWrite, uri);
  return lintError === undefined ? { sourceToWrite } : { errorText: lintError };
}

function sourceWriteErrorTextResult(errorText: string): TextToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: errorText,
      },
    ],
  };
}

/**
 * Execute the exact full-source/method-edit write behavior against an already
 * resolved request client. This is the shared core used after client
 * resolution by `executeSourceWrite` and by the `sap_write` facade
 * `create_object_with_source` composite, which must perform creation and the
 * initial source write on one request-scoped client without resolving a
 * second one.
 */
export async function executeSourceWriteWithClient(
  client: AdtClient,
  args: SourceWriteOperationInput,
): Promise<TextToolResult> {
  let objectUri: string | undefined;

  try {
    objectUri = await resolveObjectUri(
      client,
      args.objectName,
      args.objectType,
    );
  } catch (error) {
    return mcpErrorResult(error, 'Search');
  }

  if (!objectUri) {
    return sourceWriteErrorTextResult(`Object '${args.objectName}' not found`);
  }

  const lockService = createLockService(client);

  try {
    let sourceToWrite = args.sourceCode;
    if (args.action !== 'editMethod') {
      const prepared = await prepareSourceToWrite(client, args, objectUri);
      if ('errorText' in prepared) {
        return sourceWriteErrorTextResult(prepared.errorText);
      }
      sourceToWrite = prepared.sourceToWrite;
    }

    const writeResult = await writeSourceLocked({
      client,
      lockService,
      objectUri,
      objectName: args.objectName,
      transport: args.transport,
      sourceToWrite,
      ...(args.action === 'editMethod'
        ? {
            prepareSource: async () =>
              prepareSourceToWrite(client, args, objectUri),
          }
        : {}),
    });
    if ('errorText' in writeResult) {
      return sourceWriteErrorTextResult(writeResult.errorText);
    }
  } catch (error) {
    return mcpErrorResult(error, 'Update source');
  }

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            status: 'updated',
            object: args.objectName,
            action: args.action ?? 'update',
          },
          null,
          2,
        ),
      },
    ],
  };
}

/**
 * Execute the exact behavior shared by fine-grained `update_source` and the
 * facade `update_source`/`edit_method` actions.
 */
export async function executeSourceWrite(
  ctx: ToolContext,
  args: SourceWriteOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  let client: AdtClient;
  try {
    ({ client } = await resolveClient(ctx, args, extra));
  } catch (error) {
    return mcpErrorResult(error, 'Update source');
  }
  return executeSourceWriteWithClient(client, args);
}
