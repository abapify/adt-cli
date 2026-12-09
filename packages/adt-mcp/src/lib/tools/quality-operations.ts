/**
 * Shared quality operation implementations.
 *
 * Fine-grained tools and the canonical facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import type { InferTypedSchema } from '@abapify/adt-schemas';
import { checkrun } from '@abapify/adt-schemas';
import {
  lintAndFix,
  lintSource,
  listRules,
  type LintOptions,
} from '@abapify/adt-lint';
import type { ToolContext } from '../types';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import { resolveObjectUri } from './utils';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';

type CheckrunData = InferTypedSchema<typeof checkrun>;

/** Extract the checkRunReports variant from the discriminated union */
type CheckRunReports = Extract<CheckrunData, { checkRunReports: unknown }>;

type CheckReport = NonNullable<
  CheckRunReports['checkRunReports']['checkReport']
>[number];

type CheckMessage = NonNullable<
  NonNullable<CheckReport['checkMessageList']>['checkMessage']
>[number];

interface CheckSummary {
  reports: CheckReport[];
  hasErrors: boolean;
  hasWarnings: boolean;
}

function scanReportMessages(report: CheckReport): {
  hasErrors: boolean;
  hasWarnings: boolean;
} {
  let hasErrors = false;
  let hasWarnings = false;
  const msgs = report.checkMessageList?.checkMessage ?? [];
  const arr = Array.isArray(msgs) ? msgs : [msgs as CheckMessage];
  for (const msg of arr) {
    const sev = msg.type ?? msg.category;
    if (sev === 'E' || sev === 'A') hasErrors = true;
    if (sev === 'W') hasWarnings = true;
  }
  return { hasErrors, hasWarnings };
}

/** Parse the discriminated union: response is checkRunReports */
function summarizeCheckResponse(response: CheckrunData): CheckSummary {
  const reports: CheckReport[] = [];
  let hasErrors = false;
  let hasWarnings = false;

  if ('checkRunReports' in response) {
    const raw = response.checkRunReports.checkReport ?? [];
    reports.push(...raw);

    for (const report of raw) {
      const flags = scanReportMessages(report);
      hasErrors ||= flags.hasErrors;
      hasWarnings ||= flags.hasWarnings;
    }
  }

  return { reports, hasErrors, hasWarnings };
}

export interface SyntaxCheckOperationInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  version?: 'active' | 'inactive' | 'new';
}

export async function executeSyntaxCheck(
  ctx: ToolContext,
  args: SyntaxCheckOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    const objectUri = await resolveObjectUri(
      client,
      args.objectName,
      args.objectType,
    );
    if (!objectUri) {
      return errorResult(`Object '${args.objectName}' not found`);
    }

    // Build typed request body – schema.build() (called by the adapter) serialises this to XML
    const body: CheckrunData = {
      checkObjectList: {
        checkObject: [{ uri: objectUri, version: args.version ?? 'active' }],
      },
    };

    // Use the typed contract – the adapter calls checkrun.build(body) for the request
    // and checkrun.parse(responseXml) for the response automatically
    const response = await client.adt.checkruns.checkObjects.post(body);

    const { reports, hasErrors, hasWarnings } =
      summarizeCheckResponse(response);

    return successResult({ hasErrors, hasWarnings, reports });
  } catch (error) {
    return errorResult(
      `Syntax check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export type LintOperationAction = 'lint' | 'lint_and_fix' | 'list_rules';

export interface LintOperationInput {
  action: LintOperationAction;
  source?: string;
  objectName?: string;
  lintPreset?: 'btp' | 'onpremise';
  ruleOverrides?: Record<string, unknown>;
}

/**
 * Execute the exact local lint behavior shared by the fine-grained tool and
 * the canonical facade. This operation deliberately has no client/context input:
 * it cannot resolve credentials or perform SAP I/O.
 */
export function executeLintOperation(args: LintOperationInput): TextToolResult {
  try {
    const options: LintOptions = {
      filename: args.objectName
        ? `${args.objectName.toLowerCase()}.abap`
        : undefined,
      systemType: args.lintPreset,
      ruleOverrides: args.ruleOverrides,
    };

    if (args.action === 'list_rules') {
      return successResult({ rules: listRules(options) });
    }

    if (!args.source) {
      return errorResult(
        'source is required for lint and lint_and_fix actions',
      );
    }

    if (args.action === 'lint_and_fix') {
      return successResult(lintAndFix(args.source, options));
    }

    return successResult({ issues: lintSource(args.source, options) });
  } catch (error) {
    return errorResult(
      `Lint ABAP failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
