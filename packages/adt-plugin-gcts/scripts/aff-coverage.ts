/**
 * AFF coverage matrix — per official type: schema versions, upstream
 * fixtures, companion files, handler implementation kind, and evidence for
 * the registered serializer's upstream-example round-trip.
 *
 * Every registered handler — dedicated or generic — counts as support only
 * when every upstream root metadata example survives production file-tree
 * deserialization into ADK and registered-handler serialization with
 * schema-valid, field-preserving metadata and companions. This is
 * file-format round-trip evidence, not ADT CRUD reachability.
 *
 * Usage: bun scripts/aff-coverage.ts [--json] [--fail-under=N]
 * Nx target: nx aff-coverage adt-plugin-gcts
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readAffExample, schemaTargetForExample } from '../src/lib/aff/schemas';
import '../src/lib/handlers/objects/index';
import { getSupportedTypes } from '../src/lib/handlers/base';
import { validateAffTypes, type AffTypeValidation } from './aff-roundtrip';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(PKG_ROOT, '..', '..');
const AFF_ROOT = join(
  REPO_ROOT,
  'git_modules',
  'abap-file-formats',
  'file-formats',
);
const OBJECTS_DIR = join(PKG_ROOT, 'src', 'lib', 'handlers', 'objects');

const SCHEMA_RE = /^([a-z0-9]+)-v(\d+)\.json$/;
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const failUnderRaw = args
  .find((a) => a.startsWith('--fail-under='))
  ?.split('=')[1];
const failUnder = failUnderRaw === undefined ? 0 : Number(failUnderRaw);
if (
  failUnderRaw !== undefined &&
  (!Number.isFinite(failUnder) || failUnder < 0 || failUnder > 100)
) {
  console.error(
    `aff-coverage: --fail-under must be a number in 0..100, got "${failUnderRaw}"`,
  );
  process.exit(1);
}

/** Types registered by the wave2 generic handler file. */
function wave2Registered(): Set<string> {
  const file = join(OBJECTS_DIR, 'wave2-generic.ts');
  // nosemgrep
  const src = readFileSync(file, 'utf8');
  const m = /WAVE2_TYPES\s*=\s*\[([^\]]*)\]/s.exec(src);
  return new Set(
    m
      ? [...m[1].matchAll(/'([A-Za-z0-9]+)'/g)].map((x) => x[1].toLowerCase())
      : [],
  );
}
const wave2 = wave2Registered();
const registeredTypes = new Set(
  getSupportedTypes().map((type) => type.toLowerCase()),
);
let roundtripValidations = new Map<string, AffTypeValidation>();

function implementationKind(type: string): HandlerKind {
  const dedicated = existsSync(join(OBJECTS_DIR, `${type}.ts`)); // nosemgrep
  return dedicated ? 'dedicated' : wave2.has(type) ? 'generic' : 'none';
}

type HandlerKind = 'dedicated' | 'generic' | 'none';
type SupportKind =
  | 'dedicated'
  | 'generic-roundtrip'
  | 'partial'
  | 'failing'
  | 'unverified'
  | 'unsupported';

interface ExampleInventory {
  metadata: string[];
  companions: string[];
  companionKinds: string[];
}

interface Row {
  type: string;
  versions: number[];
  bodyProps: string[];
  examples: number;
  companions: number;
  companionKinds: string[];
  handler: HandlerKind;
  support: SupportKind;
  roundtripValidation?: AffTypeValidation;
  docu: boolean;
}

interface TypeContext {
  type: string;
}

interface DirectoryContext {
  dir: string;
  sub?: string;
}

interface SupportContext {
  handler: HandlerKind;
  roundtripValidation?: AffTypeValidation;
}

interface SchemaVersionsContext extends TypeContext {
  files: string[];
}

interface SchemaBodyContext extends TypeContext {
  dir: string;
  versions: number[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function walkFiles(location: DirectoryContext): string[] {
  if (!existsSync(location.dir)) return [];
  const sub = location.sub ?? '';
  // nosemgrep
  return readdirSync(join(location.dir, sub), { withFileTypes: true }).flatMap(
    (e) => {
      const rel = sub ? `${sub}/${e.name}` : e.name;
      return e.isDirectory()
        ? walkFiles({ dir: location.dir, sub: rel })
        : [rel];
    },
  );
}

/** Companion shape used for coverage detail (`docu.json`, `func.json`, ext). */
function companionKind(file: string): string {
  if (file.toLowerCase().endsWith('.docu.json')) return 'docu.json';
  const limu = /\.(reps|sotr|sotu|cpub|cpro|cprt|cpri|func)\.json$/i.exec(file);
  if (limu) return `${limu[1].toLowerCase()}.json`;
  return file.split('.').at(-1) ?? file;
}

/**
 * Split upstream examples into root metadata documents and companion files.
 * JSON companions (DOCU/LIMU) are classified through the same routing logic
 * as the schema-conformance tests; non-JSON files are source companions.
 */
function inventoryExamples(context: TypeContext): ExampleInventory {
  const { type } = context;
  const examplesDir = join(AFF_ROOT, type, 'examples');
  const metadata: string[] = [];
  const companions: string[] = [];
  for (const rel of walkFiles({ dir: examplesDir })) {
    if (!rel.toLowerCase().endsWith('.json')) {
      companions.push(rel);
      continue;
    }
    try {
      const target = schemaTargetForExample(
        { type },
        rel,
        readAffExample({ type }, rel),
      );
      if (target.companion || target.type !== type) companions.push(rel);
      else metadata.push(rel);
    } catch {
      // Keep the file in the metadata bucket so validation reports the
      // malformed upstream fixture instead of silently dropping it.
      metadata.push(rel);
    }
  }
  return {
    metadata,
    companions,
    companionKinds: [...new Set(companions.map(companionKind))].sort(),
  };
}

function supportKind(context: SupportContext): SupportKind {
  const { handler, roundtripValidation } = context;
  if (handler === 'none') return 'unsupported';
  if (!roundtripValidation || roundtripValidation.total === 0) {
    return 'unverified';
  }
  if (roundtripValidation.status === 'roundtrip') {
    return handler === 'dedicated' ? 'dedicated' : 'generic-roundtrip';
  }
  return roundtripValidation.status === 'partial' ? 'partial' : 'failing';
}

function schemaVersions(context: SchemaVersionsContext): number[] {
  const { files, type } = context;
  return files
    .map((f) => SCHEMA_RE.exec(f))
    .filter((m): m is RegExpExecArray => !!m && m[1] === type)
    .map((m) => Number(m[2]))
    .sort((a, b) => a - b);
}

function schemaBodyProps(context: SchemaBodyContext) {
  const { dir, type, versions } = context;
  let bodyProps: string[] = [];
  for (const v of versions) {
    const file = join(dir, `${type}-v${v}.json`);
    try {
      // nosemgrep
      const schema = JSON.parse(readFileSync(file, 'utf8')) as {
        properties?: Record<string, unknown>;
      };
      const props = Object.keys(schema.properties ?? {}).filter(
        (p) => p !== 'formatVersion' && p !== 'header',
      );
      bodyProps = [...new Set([...bodyProps, ...props])];
    } catch (error) {
      console.error(
        `aff-coverage: ${type}-v${v}.json unreadable: ${errorMessage(error)}`,
      );
      process.exitCode = 1;
    }
  }
  return bodyProps;
}

function buildRow(context: TypeContext): Row {
  const { type } = context;
  const dir = join(AFF_ROOT, type);
  // nosemgrep
  const versions = schemaVersions({ files: readdirSync(dir), type });
  const inventory = inventoryExamples({ type });
  const implementation = implementationKind(type);
  const handler: HandlerKind = registeredTypes.has(type)
    ? implementation
    : 'none';
  const roundtripValidation = roundtripValidations.get(type);
  return {
    type,
    versions,
    bodyProps: schemaBodyProps({ dir, type, versions }),
    examples: inventory.metadata.length,
    companions: inventory.companions.length,
    companionKinds: inventory.companionKinds,
    handler,
    support: supportKind({
      handler,
      roundtripValidation,
    }),
    roundtripValidation,
    docu: inventory.companions.some((f) =>
      f.toLowerCase().endsWith('.docu.json'),
    ),
  };
}

// Tooling script — paths are repo-derived constants only.
const types = existsSync(AFF_ROOT) // nosemgrep
  ? readdirSync(AFF_ROOT, { withFileTypes: true }) // nosemgrep
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
  : [];

const validatedTypes = types.filter((type) => registeredTypes.has(type));
roundtripValidations = await validateAffTypes(
  validatedTypes.map((type) => ({
    type,
    examplesRoot: join(AFF_ROOT, type, 'examples'),
  })),
);

const rows: Row[] = types.map((type) => buildRow({ type }));

const dedicatedCount = rows.filter((r) => r.support === 'dedicated').length;
const genericRoundtripCount = rows.filter(
  (r) => r.support === 'generic-roundtrip',
).length;
const partialCount = rows.filter((r) => r.support === 'partial').length;
const failingCount = rows.filter((r) => r.support === 'failing').length;
const unverifiedCount = rows.filter((r) => r.support === 'unverified').length;
const noneCount = rows.filter((r) => r.support === 'unsupported').length;
const covered = dedicatedCount + genericRoundtripCount;
const coverageRatio = rows.length === 0 ? 0 : (covered / rows.length) * 100;
const coverage = Math.round(coverageRatio);
if (rows.length === 0) {
  console.error(
    'aff-coverage: no AFF type directories found — is the submodule initialized?',
  );
  process.exit(1);
}

function affPin(): string {
  try {
    // No shell (execFile); the gitlink recorded in the parent index IS the
    // pin — reading it never touches the submodule's own git metadata.
    // Dev tooling: fixed argv, repo-derived cwd — S4036 excluded in
    // .sonarcloud.properties (Automatic Analysis ignores inline NOSONAR).
    const out = execFileSync(
      'git',
      ['ls-tree', 'HEAD', 'git_modules/abap-file-formats'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], cwd: REPO_ROOT },
    ).trim();
    return out.split(/\s+/)[2]?.slice(0, 10) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function verificationText(row: Row): string {
  if (row.roundtripValidation) {
    const validation = row.roundtripValidation;
    if (validation.total === 0) return 'unverified (no examples)';
    return `${row.support} ${validation.passed}/${validation.total}`;
  }
  return row.support;
}

if (asJson) {
  console.log(
    JSON.stringify(
      {
        schemaVersion: 'aff-coverage/v1',
        generatedBy: 'packages/adt-plugin-gcts/scripts/aff-coverage.ts',
        submodulePin: affPin(),
        rows,
        dedicated: dedicatedCount,
        genericRoundtrip: genericRoundtripCount,
        partial: partialCount,
        failing: failingCount,
        unverified: unverifiedCount,
        unsupported: noneCount,
        covered,
        total: rows.length,
        coverage,
      },
      null,
      2,
    ),
  );
} else {
  console.log(`# AFF coverage — submodule pin ${affPin()}\n`);
  console.log(
    '| Type | Handler | Verification | Examples | Companions | Versions | Body fields | DOCU |',
  );
  console.log(
    '| ---- | ------- | ------------ | -------- | ---------- | -------- | ----------- | ---- |',
  );
  for (const r of rows) {
    console.log(
      `| ${r.type} | ${r.handler} | ${verificationText(r)} | ` +
        `${r.examples} | ${r.companions} | ${r.versions.join(',') || '-'} | ` +
        `${r.bodyProps.length ? r.bodyProps.join(', ') : '∅'} | ` +
        `${r.docu ? '✓' : ''} |`,
    );
  }
  console.log(
    `\n**${covered}/${rows.length} AFF example round-trip-supported types (${coverage}%)** — ` +
      `${dedicatedCount} dedicated, ${genericRoundtripCount} generic round-trip, ` +
      `${partialCount} partial, ${failingCount} failing, ${unverifiedCount} unverified, ` +
      `${noneCount} unsupported`,
  );
  console.log(
    '\n`dedicated` and `generic-roundtrip` both mean every upstream root ' +
      'metadata example survived the production file-tree deserialize → ADK → ' +
      'registered-handler serialize round-trip with schema-valid metadata and ' +
      'preserved companion files; the labels distinguish only the handler ' +
      'implementation kind. Neither label proves ADT fetch/CRUD reachability.',
  );
  const roundtripFailures = rows.flatMap((row) =>
    (row.roundtripValidation?.failures ?? []).map(
      (failure) => `${row.type}: ${failure}`,
    ),
  );
  if (roundtripFailures.length > 0) {
    console.log('\nAFF round-trip findings:');
    for (const failure of roundtripFailures) console.log(`- ${failure}`);
  }
}

if (partialCount > 0 || failingCount > 0) {
  console.error(
    `aff-coverage: ${partialCount} partial and ${failingCount} failing type(s)`,
  );
  process.exit(1);
}

if (coverageRatio < failUnder) {
  console.error(
    `aff-coverage: ${coverageRatio.toFixed(1)}% < ${failUnder}% threshold`,
  );
  process.exit(1);
}
