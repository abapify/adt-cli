/**
 * Surface defaults and external evidence inputs for the compatibility matrix.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  genericSupport,
  lifecycleSupport,
  supportCell,
  unsupportedSupport,
  type AffCoverageReport,
  type AffCoverageRow,
  type AffEvidence,
  type LifecycleSupport,
} from './compatibility-model';

export function runAffCoverage(root: string): AffCoverageReport {
  const packageRoot = join(root, 'packages/adt-plugin-gcts');
  const script = join(packageRoot, 'scripts/aff-coverage.ts');
  if (!existsSync(script)) {
    throw new Error(
      'AFF coverage script not found; matrix evidence input is missing.',
    );
  }
  const result = spawnSync(process.execPath, [script, '--json'], {
    cwd: packageRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout?.trim() ?? '';
  if (!stdout) {
    throw new Error(
      `AFF coverage produced no JSON output: ${result.stderr || result.error?.message || 'unknown error'}`,
    );
  }
  return JSON.parse(stdout) as AffCoverageReport;
}

export function affEvidence(row: AffCoverageRow): AffEvidence {
  const validation = row.roundtripValidation;
  const total = validation?.total ?? row.examples ?? 0;
  return {
    type: row.type.toUpperCase(),
    support: row.support ?? 'unknown',
    handler: row.handler ?? 'unknown',
    schemaVersions: row.versions ?? [],
    upstreamExamples: row.examples ?? 0,
    companions: row.companions ?? 0,
    companionKinds: row.companionKinds ?? [],
    ...(validation
      ? {
          roundtrip: {
            status: validation.status ?? 'unknown',
            passed: validation.passed ?? 0,
            total: validation.total ?? 0,
            failures: validation.failures ?? [],
          },
        }
      : {}),
    evidence: total > 0 ? ['fixture'] : ['none'],
    boundary:
      'Official AFF fixture/file-format round-trip evidence only; not evidence of ADT create/read/write/delete/activate reachability.',
  };
}

export function cliBaseLifecycle(): LifecycleSupport {
  return lifecycleSupport((operation) => {
    if (operation === 'read') {
      return genericSupport({
        summary:
          'Generic `adt get` can render repository objects found through search; typed semantics are not guaranteed.',
        refs: [
          {
            file: 'packages/adt-cli/src/lib/commands/get.ts',
            symbol: 'getCommand',
          },
        ],
      });
    }
    if (operation === 'write') {
      return genericSupport({
        summary:
          'Generic `adt source put` can attempt a source/main write after URI resolution; source reachability is input-dependent.',
        refs: [
          {
            file: 'packages/adt-cli/src/lib/commands/source.ts',
            symbol: 'sourceCommand',
          },
        ],
      });
    }
    return unsupportedSupport({
      summary:
        'No built-in generic typed-object lifecycle operation is exposed.',
    });
  });
}

export function mcpBaseLifecycle(): LifecycleSupport {
  return lifecycleSupport((operation) => {
    if (operation === 'read') {
      return genericSupport({
        summary:
          'Generic `get_object`/`get_source` can resolve and read objects without typed object semantics.',
        refs: [
          {
            file: 'packages/adt-mcp/src/lib/tools/get-object.ts',
            symbol: 'registerGetObjectTool',
          },
          {
            file: 'packages/adt-mcp/src/lib/tools/get-source.ts',
            symbol: 'registerGetSourceTool',
          },
        ],
      });
    }
    if (operation === 'write') {
      return genericSupport({
        summary:
          'Generic `update_source` can attempt a source/main write after URI resolution; source reachability is input-dependent.',
        refs: [
          {
            file: 'packages/adt-mcp/src/lib/tools/update-source.ts',
            symbol: 'registerUpdateSourceTool',
          },
        ],
      });
    }
    if (operation === 'delete') {
      return genericSupport({
        summary:
          '`delete_object` falls back to direct DELETE after URI resolution for types outside its typed dispatch.',
        refs: [
          {
            file: 'packages/adt-mcp/src/lib/tools/delete-object.ts',
            symbol: 'deleteByResolvedUri',
          },
        ],
      });
    }
    if (operation === 'activate') {
      return genericSupport({
        summary:
          'Generic `activate_object` activates resolved object references without per-type semantics.',
        refs: [
          {
            file: 'packages/adt-mcp/src/lib/tools/activate-object.ts',
            symbol: 'registerActivateObjectTool',
          },
        ],
      });
    }
    return unsupportedSupport({
      summary: 'No generic create fallback exists.',
    });
  });
}

function openApiOperationIds(artifact: string): ReadonlySet<string> {
  const openapi = JSON.parse(readFileSync(artifact, 'utf8')) as {
    paths?: Record<string, Record<string, { operationId?: string }>>;
  };
  return new Set(
    Object.values(openapi.paths ?? {}).flatMap((path) =>
      Object.values(path)
        .map((operation) => operation.operationId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  );
}

export function restLifecycle(root: string): LifecycleSupport {
  const artifact = join(root, 'website/static/openapi/adt-server.openapi.json');
  let operationIds: ReadonlySet<string>;
  try {
    operationIds = openApiOperationIds(artifact);
  } catch {
    operationIds = new Set();
  }
  const hasObjectReads =
    operationIds.has('getObjectMetadata') &&
    operationIds.has('readObjectSource') &&
    operationIds.has('getObjectSourceHistory');

  return lifecycleSupport((operation) => {
    if (operation === 'read' && hasObjectReads) {
      return genericSupport({
        summary:
          'REST exposes generic object metadata, bounded source read, and source-history operations only.',
        refs: [
          {
            file: 'packages/adt-server/src/openapi.ts',
            symbol: 'getObjectMetadata',
          },
          {
            file: 'packages/adt-server/src/openapi.ts',
            symbol: 'readObjectSource',
          },
        ],
      });
    }
    if (operation === 'read') {
      return supportCell({
        state: 'unknown',
        summary:
          'The owned OpenAPI artifact does not currently prove the complete generic object read surface.',
        evidence: ['none'],
      });
    }
    return unsupportedSupport({
      summary:
        'The owned OpenAPI surface has no object create/write/delete/activate operation.',
    });
  });
}

export function typedTuiTypes(root: string): ReadonlySet<string> {
  const endpointSource = readFileSync(
    join(root, 'packages/adt-tui/src/lib/object-endpoints.ts'),
    'utf8',
  );
  const routesSource = readFileSync(
    join(root, 'packages/adt-tui/src/pages/_routes.ts'),
    'utf8',
  );
  const routePatterns = new Set(
    [...routesSource.matchAll(/pattern:\s*'([^']+)'/gu)].map(
      (match) => match[1],
    ),
  );
  const typedTypes = new Set<string>();
  for (const match of endpointSource.matchAll(
    /^\s*\[\s*'([^']+)',\s*'[^']+',\s*'([^']+)'\s*(?:,\s*)?\]/gmu,
  )) {
    if (routePatterns.has(`${match[2]}/:slug`)) typedTypes.add(match[1]);
  }
  return typedTypes;
}

export function tuiLifecycle(hasTypedRoute: boolean): LifecycleSupport {
  return lifecycleSupport((operation) => {
    if (operation !== 'read') {
      return unsupportedSupport({ summary: 'TUI object pages are read-only.' });
    }
    if (hasTypedRoute) {
      return supportCell({
        state: 'native',
        summary: 'A typed TUI route exists for this object family.',
        evidence: ['source'],
        refs: [
          {
            file: 'packages/adt-tui/src/pages/_routes.ts',
            symbol: 'routes',
          },
        ],
      });
    }
    return genericSupport({
      summary:
        'The generic TUI object page can render reachable metadata/source read-only, without typed object UX.',
      refs: [
        {
          file: 'packages/adt-tui/src/pages/GenericPage.tsx',
          symbol: 'genericPage',
        },
      ],
    });
  });
}
