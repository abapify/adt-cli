import { randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import type { AdtClient } from '@abapify/adt-client';
import type { FlowConfig } from '@abapify/adt-config';
import {
  getFormatPlugin,
  type CliCommandPlugin,
  type CliContext,
  type FormatPlugin,
} from '@abapify/adt-plugin';
import { createAdtFlowDependencies } from '../adt-client-adapter';
import {
  createFlowCheckoutReport,
  createFlowPartialReport,
} from '../checkout-report';
import {
  createAdtFlowService,
  type AdtFlowService,
  type FlowCheckoutHooks,
} from '../service';
import { flowConfigSchema } from '../schemas';
import { AdtFlowError, type FlowCheckoutInput } from '../types';

export interface FlowCommandDependencies {
  getFormat(id: string): FormatPlugin | undefined;
  createService(
    client: AdtClient,
    format: FormatPlugin,
  ): Pick<AdtFlowService, 'checkout' | 'index'>;
}

const DEFAULT_DEPENDENCIES: FlowCommandDependencies = {
  getFormat: getFormatPlugin,
  createService: (client, format) =>
    createAdtFlowService(createAdtFlowDependencies(client, format)),
};

function transports(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Resolve the real checkout root, falling back to cwd when realpath fails. */
function resolveRealRoot(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
}

/**
 * Resolve and validate the optional --partial-report / --report targets.
 * Commander normalizes --partial-report to partialReport at runtime; retain
 * the dashed spelling for direct plugin callers and tests.
 */
function resolveReportTargets(
  args: Record<string, unknown>,
  cwd: string,
  realRoot: string,
): { report?: string; coverageReport?: string; reportTargets: string[] } {
  const report = partialReportPath(
    args['partialReport'] ?? args['partial-report'],
    cwd,
    realRoot,
    '--partial-report',
  );
  if (report && args['partial'] !== true) {
    throw new AdtFlowError(
      'invalid_input',
      '--partial-report requires the explicit --partial opt-in.',
    );
  }
  const coverageReport = partialReportPath(
    args['report'],
    cwd,
    realRoot,
    '--report',
  );
  assertReportPathsDistinct(report, coverageReport);
  if (report) assertReportPathNotManaged(report, realRoot, '--partial-report');
  if (coverageReport) {
    assertReportPathNotManaged(coverageReport, realRoot, '--report');
  }
  const reportTargets = [report, coverageReport].filter(
    (path): path is string => path !== undefined,
  );
  return { report, coverageReport, reportTargets };
}

/**
 * Whether a report-storage failure is environmental (permissions, disk,
 * transient IO) and must not fail an otherwise successful checkout.
 */
function isRecoverableReportError(error: unknown): boolean {
  const recoverableCodes = [
    'EACCES',
    'EPERM',
    'ENOSPC',
    'EDQUOT',
    'EIO',
    'EROFS',
    'ENOTDIR',
    'EEXIST',
    'ENOENT',
    'EMFILE',
    'ENFILE',
  ];
  return (
    error instanceof Error &&
    'code' in error &&
    recoverableCodes.includes(String(error.code))
  );
}

/** Build the checkout hooks that keep both optional report files fresh. */
function checkoutReportHooks(
  reportTargets: readonly string[],
  report: string | undefined,
  coverageReport: string | undefined,
  realRoot: string,
  logger: CliContext['logger'],
): FlowCheckoutHooks {
  return {
    beforeCheckout: async () => {
      await Promise.all(reportTargets.map(removeStaleReport));
    },
    afterCheckout: async (checkoutResult) => {
      if (report) {
        await writePartialReport(
          report,
          realRoot,
          checkoutResult,
          false,
          '--partial-report',
        );
      }
      if (!coverageReport) return;
      try {
        await writePartialReport(
          coverageReport,
          realRoot,
          checkoutResult,
          true,
          '--report',
        );
      } catch (error) {
        if (!isRecoverableReportError(error)) throw error;
        const outcome = checkoutResult.indexedOnly
          ? 'index-only succeeded; no sources were materialized'
          : 'checkout succeeded';
        logger.warn(
          `INVENTORY_REPORT_UNAVAILABLE: ${outcome}; completeness is unknown because the diagnostic report could not be stored.`,
        );
      }
    },
  };
}
/**
 * Parse `--note-impact-packages` into its raw prefix tokens. Empty tokens
 * (e.g. `Z, ,Y` or a bare comma) are a caller mistake — fail closed before
 * any SAP interaction instead of silently analyzing nothing.
 */
function noteImpactPackages(value: unknown): string[] | undefined {
  if (value === undefined || value === false) return undefined;
  if (typeof value !== 'string') {
    throw new AdtFlowError(
      'invalid_input',
      '--note-impact-packages requires a comma-separated list of package prefixes.',
    );
  }
  const prefixes = value.split(',').map((item) => item.trim());
  if (prefixes.some((item) => !item)) {
    throw new AdtFlowError(
      'invalid_input',
      '--note-impact-packages requires non-empty, comma-separated package prefixes.',
    );
  }
  // Wildcards never match the prefix-based filter and whitespace never
  // appears in package names, so both spellings are caller mistakes.
  if (prefixes.some((item) => /\s/.test(item) || item.includes('*'))) {
    throw new AdtFlowError(
      'invalid_input',
      '--note-impact-packages requires plain package prefixes (no wildcards or whitespace).',
    );
  }
  return prefixes;
}

function flowConfig(ctx: CliContext): FlowConfig {
  const value = ctx.config['flow'];
  if (!value || typeof value !== 'object') {
    throw new AdtFlowError(
      'configuration_invalid',
      'adt.config.ts must define a flow section.',
    );
  }
  try {
    return flowConfigSchema.parse(value);
  } catch (error) {
    throw new AdtFlowError(
      'configuration_invalid',
      'Flow configuration is invalid.',
      { cause: error instanceof Error ? error.message : String(error) },
    );
  }
}

function escapeRoot(realRoot: string, path: string): boolean {
  const fromRoot = relative(realRoot, path);
  return (
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
  );
}

function assertNoSymlinkEscape(
  path: string,
  realRoot: string,
  optionName = '--partial-report',
): void {
  let linkCurrent = path;
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(linkCurrent)) {
      throw new AdtFlowError(
        'invalid_input',
        `${optionName} path contains a symlink loop.`,
      );
    }
    seen.add(linkCurrent);
    const stat = tryLstat(linkCurrent);
    if (stat === undefined) {
      // Dangling or non-existent target — check parent chain for
      // intermediate symlink components that escape the checkout.
      assertParentChainSafe(linkCurrent, realRoot, optionName);
      return;
    }
    if (!stat.isSymbolicLink()) return;
    const linkTarget = resolve(dirname(linkCurrent), readlinkSync(linkCurrent));
    if (escapeRoot(realRoot, linkTarget)) {
      throw new AdtFlowError(
        'invalid_input',
        `${optionName} must not escape the checkout root via symlinks.`,
      );
    }
    linkCurrent = linkTarget;
  }
}

function tryLstat(path: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

function assertParentChainSafe(
  path: string,
  realRoot: string,
  optionName: string,
): void {
  const parent = dirname(path);
  if (parent === path) return;
  try {
    assertNoSymlinkEscape(parent, realRoot, optionName);
  } catch (error) {
    if (error instanceof AdtFlowError) throw error;
  }
}

/**
 * Resolve the nearest existing ancestor directory of `parent`, re-appending
 * the non-existent segments. At each step, check for dangling symlinks
 * (existing lstat but realpath fails) that point outside the checkout —
 * mkdir/writeFile would follow them. Returns `parent` itself when no
 * ancestor resolves.
 */
function resolveRealParent(
  parent: string,
  realRoot: string,
  optionName: string,
): string {
  let current = parent;
  const segments: string[] = [];
  for (;;) {
    // Check if current is a symlink (including dangling ones) whose
    // chain escapes the checkout root.
    try {
      assertNoSymlinkEscape(current, realRoot, optionName);
    } catch (error) {
      if (error instanceof AdtFlowError) throw error;
      // lstat failed — path doesn't exist at all, continue walking up.
    }
    try {
      const realCurrent = realpathSync(current);
      segments.reverse();
      return resolve(realCurrent, ...segments);
    } catch {
      segments.push(basename(current));
      const next = dirname(current);
      if (next === current) {
        return parent;
      }
      current = next;
    }
  }
}

function partialReportPath(
  value: unknown,
  root: string,
  realRoot: string,
  optionName = '--partial-report',
): string | undefined {
  if (value === undefined || value === false) return undefined;
  if (typeof value !== 'string' || !value.trim()) {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} requires a non-empty repository-relative file path.`,
    );
  }
  if (isAbsolute(value)) {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} must be a repository-relative path, not absolute.`,
    );
  }
  const target = resolve(root, value);
  const fromRoot = relative(root, target);
  if (fromRoot === '') {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} must not target the checkout root directory.`,
    );
  }
  if (escapeRoot(root, target)) {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} must remain inside the checkout root.`,
    );
  }
  // Resolve symlinks in the parent directory to detect in-root symlinks
  // that point outside the checkout. The target file itself may not exist
  // yet, so we resolve its parent. If the parent doesn't exist either,
  // walk up to the nearest existing ancestor, resolving that, and
  // re-append the remaining path segments. At each step, check for
  // dangling symlinks (existing lstat but realpath fails) that point
  // outside the checkout — mkdir/writeFile would follow them.
  const parent = dirname(target);
  const base = basename(target);
  let realParent: string;
  try {
    realParent = realpathSync(parent);
  } catch {
    // Parent doesn't exist — walk up to the nearest existing ancestor
    // and re-append the non-existent segments.
    realParent = resolveRealParent(parent, realRoot, optionName);
  }
  const realTarget = resolve(realParent, base);
  if (escapeRoot(realRoot, realTarget)) {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} must not escape the checkout root via symlinks.`,
    );
  }
  // Validate the target file itself — if it already exists as a symlink,
  // the report write would replace it or follow it outside the checkout.
  assertNoSymlinkEscape(target, realRoot, optionName);
  return realTarget;
}

function assertReportPathNotManaged(
  output: string,
  root: string,
  optionName: string,
): void {
  const path = relative(root, output)
    .replaceAll('\\', '/')
    .toLocaleLowerCase('en-US');
  const segments = path.split('/');
  const reserved =
    segments[0] === 'src' ||
    segments[0] === '.git' ||
    (segments[0] === '.adt' &&
      (segments[1] === 'tr' ||
        segments[1] === 'objects' ||
        segments[1] === 'notes'));
  if (reserved) {
    throw new AdtFlowError(
      'invalid_input',
      `${optionName} must not target flow-managed source, descriptor, or Git paths.`,
      { path },
    );
  }
}

function assertReportPathsDistinct(
  partialReport: string | undefined,
  coverageReport: string | undefined,
): void {
  if (!partialReport || !coverageReport) return;
  const normalize = (path: string) =>
    process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  if (normalize(partialReport) === normalize(coverageReport)) {
    throw new AdtFlowError(
      'invalid_input',
      '--partial-report and --report must use different output paths.',
    );
  }
}

async function removeStaleReport(output: string): Promise<void> {
  try {
    await unlink(output);
  } catch (error) {
    if (
      error === null ||
      typeof error !== 'object' ||
      !('code' in error) ||
      error.code !== 'ENOENT'
    ) {
      throw error;
    }
  }
}

async function writePartialReport(
  output: string,
  realRoot: string,
  result: Awaited<ReturnType<AdtFlowService['checkout']>>,
  coverage = false,
  optionName = coverage ? '--report' : '--partial-report',
): Promise<void> {
  const payload = `${JSON.stringify(
    coverage
      ? createFlowCheckoutReport(result)
      : createFlowPartialReport(result),
    null,
    2,
  )}\n`;
  // Re-validate the output path right before writing to mitigate
  // TOCTOU: a parent directory could be replaced with a symlink
  // between partialReportPath validation and the actual write.
  assertNoSymlinkEscape(output, realRoot, optionName);
  assertNoSymlinkEscape(dirname(output), realRoot, optionName);
  await mkdir(dirname(output), { recursive: true });
  const temporary = `${output}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, payload, 'utf8');
    await rename(temporary, output);
  } catch (error) {
    await unlink(temporary).catch(() => {
      // Ignore cleanup failures — the original error is more important.
    });
    throw error;
  }
}

function checkoutTrCommand(
  dependencies: FlowCommandDependencies,
): CliCommandPlugin {
  return {
    name: 'tr',
    description: 'Checkout the exact source-tree boundary for transports',
    arguments: [
      {
        name: '<transport>',
        description: 'Transport number or comma-separated transport scope',
      },
    ],
    options: [
      {
        flags: '--base',
        description: 'Checkout the version immediately before the scope',
      },
      {
        flags: '--partial',
        description:
          'Materialize only objects with exact source-history boundaries',
      },
      {
        flags: '--partial-report <file>',
        description:
          'Write skipped-object and caveat JSON after a successful partial checkout',
      },
      {
        flags: '--report <file>',
        description:
          'Write inventory and materialization evidence after a successful checkout',
      },
      {
        flags: '--index-on-inexact',
        description:
          'Persist source-free inventory when an exact source boundary is unavailable',
      },
      {
        flags: '--note-impact-packages <prefixes>',
        description:
          'Comma-separated package prefixes for optional SAP Note where-used impact analysis',
      },
    ],
    async execute(args, ctx) {
      if (!ctx.getAdtClient) {
        throw new AdtFlowError(
          'sap_operation_failed',
          'An authenticated ADT client is required.',
        );
      }
      const config = flowConfig(ctx);
      const format = dependencies.getFormat(config.format?.id);
      if (!format) {
        throw new AdtFlowError(
          'format_unsupported',
          `Format plugin "${config.format?.id ?? ''}" is not registered.`,
        );
      }
      const noteImpact = noteImpactPackages(
        args['noteImpactPackages'] ?? args['note-impact-packages'],
      );
      const client = (await ctx.getAdtClient()) as AdtClient;
      // Resolve the real checkout root once to detect symlink escapes
      // in --partial-report paths.
      const realRoot = resolveRealRoot(ctx.cwd);
      const { report, coverageReport, reportTargets } = resolveReportTargets(
        args,
        ctx.cwd,
        realRoot,
      );
      const checkoutInput: FlowCheckoutInput = {
        root: ctx.cwd,
        transports: transports(args['transport']),
        mode: args['base'] === true ? 'base' : 'head',
        partial: args['partial'] === true,
        ...(coverageReport ? { verifyInventory: true } : {}),
        ...(args['indexOnInexact'] === true ? { indexOnInexact: true } : {}),
        ...(noteImpact ? { noteImpactPackages: noteImpact } : {}),
        config,
      };
      const service = dependencies.createService(client, format);
      const result =
        reportTargets.length > 0
          ? await service.checkout(
              checkoutInput,
              checkoutReportHooks(
                reportTargets,
                report,
                coverageReport,
                realRoot,
                ctx.logger,
              ),
            )
          : await service.checkout(checkoutInput);
      ctx.logger.info(
        result.indexedOnly
          ? `Indexed inventory for ${result.requestedTransports.join(', ')}; no sources were materialized.`
          : `Checked out ${result.mode} for ${result.requestedTransports.join(', ')}: ` +
              `${result.changed.length} changed, ${result.moved.length} moved, ` +
              `${result.removed.length} removed, ${result.unchanged.length} unchanged.`,
      );
      for (const skipped of result.skipped) {
        ctx.logger.warn(
          `Skipped object ${skipped.object} (${skipped.component}; ${skipped.diagnostic}).`,
        );
      }
      ctx.logger.info(
        `SAP calls: manifest=${result.sapCalls.manifest}, metadata=${result.sapCalls.metadata}, ` +
          `source=${result.sapCalls.source}; fast-path=${result.fastPath}.`,
      );
    },
  };
}

function indexTrCommand(
  dependencies: FlowCommandDependencies,
): CliCommandPlugin {
  return {
    name: 'tr',
    description: 'Index transport inventory without materializing source',
    arguments: [
      {
        name: '<transport>',
        description: 'Transport number or comma-separated transport scope',
      },
    ],
    options: [
      {
        flags: '--note-impact-packages <prefixes>',
        description:
          'Comma-separated package prefixes for optional SAP Note where-used impact analysis',
      },
    ],
    async execute(args, ctx) {
      if (!ctx.getAdtClient) {
        throw new AdtFlowError(
          'sap_operation_failed',
          'An authenticated ADT client is required.',
        );
      }
      const config = flowConfig(ctx);
      const format = dependencies.getFormat(config.format.id);
      if (!format) {
        throw new AdtFlowError(
          'format_unsupported',
          `Format plugin "${config.format.id}" is not registered.`,
        );
      }
      const noteImpact = noteImpactPackages(
        args['noteImpactPackages'] ?? args['note-impact-packages'],
      );
      const client = (await ctx.getAdtClient()) as AdtClient;
      const result = await dependencies.createService(client, format).index({
        root: ctx.cwd,
        transports: transports(args['transport']),
        ...(noteImpact ? { noteImpactPackages: noteImpact } : {}),
        config,
      });
      ctx.logger.info(
        `Indexed ${result.requestedTransports.join(', ')}: ` +
          `${result.descriptors.length} descriptors, ${result.skipped.length} omissions.`,
      );
      for (const skipped of result.skipped) {
        ctx.logger.warn(
          `Indexed omission ${skipped.object} (${skipped.component}; ${skipped.diagnostic}).`,
        );
      }
      ctx.logger.info(
        `SAP calls: manifest=${result.sapCalls.manifest}, metadata=${result.sapCalls.metadata}, ` +
          `source=${result.sapCalls.source}.`,
      );
    },
  };
}

export function createFlowCommand(
  overrides: Partial<FlowCommandDependencies> = {},
): CliCommandPlugin {
  const dependencies = { ...DEFAULT_DEPENDENCIES, ...overrides };
  return {
    name: 'flow',
    description: 'Materialize incremental ADT source-tree boundaries',
    subcommands: [
      {
        name: 'checkout',
        description: 'Reconcile a source tree to an ADT boundary',
        subcommands: [checkoutTrCommand(dependencies)],
      },
      {
        name: 'index',
        description:
          'Persist transport inventory without source materialization',
        subcommands: [indexTrCommand(dependencies)],
      },
    ],
  };
}

export const flowCommand = createFlowCommand();
export default flowCommand;
