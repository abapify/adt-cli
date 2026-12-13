/**
 * Typed TUI support detection and lifecycle evidence.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  genericSupport,
  lifecycleSupport,
  supportCell,
  unsupportedSupport,
  type LifecycleSupport,
} from './compatibility-model';

export type TypedTuiSupportKind =
  'static-route' | 'evidence-activated-transaction';

function readExistingSources(
  root: string,
  files: readonly string[],
): string[] | undefined {
  const sources: string[] = [];
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) return undefined;
    sources.push(readFileSync(path, 'utf8'));
  }
  return sources;
}

function containsAll(source: string, needles: readonly string[]): boolean {
  return needles.every((needle) => source.includes(needle));
}

function hasEvidenceActivatedTransactionTui(
  root: string,
  endpointSource: string,
): boolean {
  if (!/^\s*\[\s*'TRAN',/mu.test(endpointSource)) return false;
  const sources = readExistingSources(root, [
    'packages/adt-tui/src/pages/_TransactionPage.tsx',
    'packages/adt-tui/src/lib/transaction-evidence.ts',
    'packages/adt-tui/src/lib/select-page.ts',
    'packages/adt-cli/src/lib/commands/repl/index.ts',
  ]);
  if (!sources) return false;

  const [page = '', evidence = '', selector = '', repl = ''] = sources;
  return [
    containsAll(page, [
      'transactionPage',
      'dialogTransaction',
      'reportTransaction',
    ]),
    containsAll(evidence, ['readVerifiedTransactionEvidence']),
    containsAll(selector, ['transactionPage(props)']),
    containsAll(repl, ['services.transactions.getWithSource']),
  ].every(Boolean);
}

export function typedTuiTypes(
  root: string,
): ReadonlyMap<string, TypedTuiSupportKind> {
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
  const typedTypes = new Map<string, TypedTuiSupportKind>();
  for (const match of endpointSource.matchAll(
    /^\s*\[\s*'([^']+)',\s*'[^']+',\s*'([^']+)'\s*(?:,\s*)?\]/gmu,
  )) {
    if (routePatterns.has(`${match[2]}/:slug`)) {
      typedTypes.set(match[1], 'static-route');
    }
  }
  if (hasEvidenceActivatedTransactionTui(root, endpointSource)) {
    typedTypes.set('TRAN', 'evidence-activated-transaction');
  }
  return typedTypes;
}

export function tuiLifecycle(
  typedSupport: TypedTuiSupportKind | undefined,
): LifecycleSupport {
  return lifecycleSupport((operation) => {
    if (operation !== 'read') {
      return unsupportedSupport({ summary: 'TUI object pages are read-only.' });
    }
    if (typedSupport === 'static-route') {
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
    if (typedSupport === 'evidence-activated-transaction') {
      return supportCell({
        state: 'native',
        summary:
          'An evidence-activated typed TUI transaction page exists for service-verified metadata/AFF snapshots. Typed rendering is limited to dialog/report payloads accepted by the narrow AFF v1 contract; unsupported families or missing verification use generic fallback.',
        evidence: ['source'],
        refs: [
          {
            file: 'packages/adt-tui/src/pages/_TransactionPage.tsx',
            symbol: 'transactionPage',
          },
          {
            file: 'packages/adt-tui/src/lib/transaction-evidence.ts',
            symbol: 'readVerifiedTransactionEvidence',
          },
          {
            file: 'packages/adt-cli/src/lib/commands/repl/index.ts',
            symbol: 'createReplCommand',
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
