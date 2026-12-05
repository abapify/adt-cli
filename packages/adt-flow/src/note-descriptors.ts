/**
 * Metadata-only SAP Note descriptors persisted under `.adt/notes/<note>.json`.
 *
 * SAP CTS E071 inventory links `R3TR/NOTE`, `R3TR/CINS`, and touched objects
 * only at transport scope — the CTS XML carries no per-note foreign key — so
 * correction instructions and touched objects are associated to notes through
 * the transports that carry them. One transport carrying several notes
 * therefore contributes its inventory rows to each of those notes.
 */
import type { TransportSourceManifest } from '@abapify/adk';
import {
  noteDescriptorPath,
  normalizeSapNoteNumber,
  sapNoteUrl,
} from './identity';
import { compareStrings, stableJson } from './deterministic';
import {
  computeNoteImpact,
  createNoteImpactPorts,
  mapBounded,
  NOTE_IMPACT_CONCURRENCY,
  type NoteImpactPorts,
} from './note-impact';
import { readText, type DesiredFile } from './repository';
import {
  noteDescriptorSchema,
  type NoteDescriptor,
  type NoteImpact,
  type NoteTouchedObject,
} from './schemas';
import { AdtFlowError, type FlowCheckoutDependencies } from './types';

/** Inputs `addNoteDescriptors` needs from the flow context. */
interface NoteDescriptorContext {
  root: string;
  mode: 'base' | 'head';
  configDigest: string;
  /** Normalized where-used package prefixes; empty means impact is disabled. */
  noteImpactPackages: readonly string[];
  dependencies: FlowCheckoutDependencies;
}

/** Accumulator surface `addNoteDescriptors` appends to. */
interface NoteDescriptorAccumulator {
  desired: DesiredFile[];
  descriptorPaths: string[];
  ownedPaths: Set<string>;
  ownedOwners: Map<string, string>;
}

/** Structural inventory row shared by manifests and transport descriptors. */
interface NoteInventoryRow {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  sourceTransport: string;
}

/** Per-note evidence collected from one manifest's inventory. */
interface CollectedNote {
  /** Zero-padded ten-digit SAP Note number (normalized). */
  noteNumber: string;
  transports: Set<string>;
  correctionInstructions: Set<string>;
  touchedObjects: Map<string, NoteTouchedObject>;
}

function newCollectedNote(noteNumber: string): CollectedNote {
  return {
    noteNumber,
    transports: new Set<string>(),
    correctionInstructions: new Set<string>(),
    touchedObjects: new Map<string, NoteTouchedObject>(),
  };
}

function normalizedInventoryType(row: { pgmid: string; type: string }): {
  pgmid: string;
  type: string;
} {
  return {
    pgmid: row.pgmid.trim().toUpperCase(),
    type: row.type.trim().toUpperCase(),
  };
}

/** R3TR/NOTE rows are SNOTE tracking metadata, not repository source. */
function isNoteInventoryRow(row: { pgmid: string; type: string }): boolean {
  const { pgmid, type } = normalizedInventoryType(row);
  return pgmid === 'R3TR' && type === 'NOTE';
}

/**
 * Whether any manifest or transport descriptor carries an R3TR/NOTE row.
 * Note descriptors must be rebuilt/validated on every head checkout, so a
 * note-carrying manifest never qualifies for descriptor-only fast paths.
 */
export function hasNoteInventory(
  manifest: { inventory?: readonly NoteInventoryRow[] } | undefined,
): boolean {
  return (manifest?.inventory ?? []).some((row) => isNoteInventoryRow(row));
}

/** Identity key without wbtype: rows with/without a subtype collapse into one. */
function touchedObjectKey(object: NoteTouchedObject): string {
  return JSON.stringify([object.pgmid, object.type, object.name]);
}

/**
 * Deduplicate by (pgmid, type, name); a missing subtype is filled by a
 * defined one, and two DIFFERENT defined subtypes resolve deterministically
 * to the lexicographically smallest so the persisted descriptor never
 * depends on CTS row order.
 */
function absorbTouchedObject(
  objects: Map<string, NoteTouchedObject>,
  object: NoteTouchedObject,
): void {
  const key = touchedObjectKey(object);
  const current = objects.get(key);
  if (!current) {
    objects.set(key, object);
    return;
  }
  const wbtype =
    current.wbtype === undefined
      ? object.wbtype
      : object.wbtype === undefined ||
          compareStrings(current.wbtype, object.wbtype) <= 0
        ? current.wbtype
        : object.wbtype;
  objects.set(key, {
    pgmid: current.pgmid,
    type: current.type,
    name: current.name,
    ...(wbtype ? { wbtype } : {}),
  });
}

function sortNoteTouchedObjects(
  objects: readonly NoteTouchedObject[],
): NoteTouchedObject[] {
  return [...objects].sort(
    (left, right) =>
      compareStrings(left.pgmid, right.pgmid) ||
      compareStrings(left.type, right.type) ||
      compareStrings(left.name, right.name) ||
      compareStrings(left.wbtype ?? '', right.wbtype ?? ''),
  );
}

function mergeNoteTouchedObjects(
  existing: readonly NoteTouchedObject[],
  incoming: readonly NoteTouchedObject[],
): NoteTouchedObject[] {
  const merged = new Map<string, NoteTouchedObject>();
  for (const object of existing) absorbTouchedObject(merged, object);
  for (const object of incoming) absorbTouchedObject(merged, object);
  return sortNoteTouchedObjects([...merged.values()]);
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareStrings);
}

/** Collapse CTS correction-instruction names to a stable single-space form. */
function collapseInstructionName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** How one non-NOTE inventory row contributes to a note descriptor. */
type InventoryRowRole = 'correction-instruction' | 'ignored' | 'touched';

function inventoryRowRole(pgmid: string, type: string): InventoryRowRole {
  if (pgmid === 'R3TR' && type === 'CINS') return 'correction-instruction';
  if (pgmid === 'CORR') return 'ignored';
  // Rows without a usable key carry no identity to associate.
  if (!pgmid || !type) return 'ignored';
  return 'touched';
}

/** Build a touched-object entry with its optional normalized subtype. */
function touchedObjectFrom(
  row: NoteInventoryRow,
  pgmid: string,
  type: string,
): NoteTouchedObject {
  const name = row.name.trim().toUpperCase();
  const wbtype = row.wbtype?.trim();
  return {
    pgmid,
    type,
    name,
    ...(wbtype ? { wbtype: wbtype.toUpperCase() } : {}),
  };
}

/** Attach one non-NOTE inventory row to a note that shares its transport. */
function absorbInventoryRow(note: CollectedNote, row: NoteInventoryRow): void {
  const { pgmid, type } = normalizedInventoryType(row);
  const role = inventoryRowRole(pgmid, type);
  if (role === 'correction-instruction') {
    const instruction = collapseInstructionName(row.name);
    if (instruction) note.correctionInstructions.add(instruction);
    return;
  }
  if (role !== 'touched') return;
  const touched = touchedObjectFrom(row, pgmid, type);
  if (!touched.name) return;
  absorbTouchedObject(note.touchedObjects, touched);
}

/** Register one R3TR/NOTE row; malformed note numbers are skipped. */
function absorbNoteRow(
  notes: Map<string, CollectedNote>,
  row: NoteInventoryRow,
): void {
  let noteNumber: string;
  try {
    noteNumber = normalizeSapNoteNumber(row.name);
  } catch {
    // One malformed R3TR/NOTE row must not abort a checkout or index run.
    return;
  }
  const note = notes.get(noteNumber) ?? newCollectedNote(noteNumber);
  const transport = row.sourceTransport.trim().toUpperCase();
  if (transport) note.transports.add(transport);
  notes.set(note.noteNumber, note);
}

/** Give every non-NOTE row to each note that shares its transport. */
function associateInventoryRows(
  inventory: readonly NoteInventoryRow[],
  notes: ReadonlyMap<string, CollectedNote>,
): void {
  for (const row of inventory) {
    if (isNoteInventoryRow(row)) continue;
    const transport = row.sourceTransport.trim().toUpperCase();
    if (!transport) continue;
    associateRowWithNotes(row, transport, notes);
  }
}

/** Hand one non-NOTE row to every note carried by its transport. */
function associateRowWithNotes(
  row: NoteInventoryRow,
  transport: string,
  notes: ReadonlyMap<string, CollectedNote>,
): void {
  for (const note of notes.values()) {
    if (!note.transports.has(transport)) continue;
    absorbInventoryRow(note, row);
  }
}

/**
 * Aggregate an inventory into per-note evidence. Malformed R3TR/NOTE rows
 * (empty, zero, or over-long note numbers) are skipped so one bad row never
 * aborts a checkout or index run.
 */
function collectNotesFromInventory(
  inventory: readonly NoteInventoryRow[],
): Map<string, CollectedNote> {
  const notes = new Map<string, CollectedNote>();
  for (const row of inventory) {
    if (isNoteInventoryRow(row)) absorbNoteRow(notes, row);
  }
  associateInventoryRows(inventory, notes);
  return notes;
}

/**
 * Read a persisted note descriptor for merge. Fails closed on corrupted
 * bytes or an unsupported schema instead of silently overwriting evidence.
 */
async function readExistingNoteDescriptor(
  root: string,
  expectedNoteNumber: string,
): Promise<NoteDescriptor | undefined> {
  const path = noteDescriptorPath(expectedNoteNumber);
  const content = await readText(root, path);
  if (content === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new AdtFlowError(
      'invalid_input',
      'A persisted SAP Note descriptor is not valid JSON.',
      { path },
    );
  }
  const result = noteDescriptorSchema.safeParse(value);
  if (!result.success) {
    throw new AdtFlowError(
      'invalid_input',
      'A persisted SAP Note descriptor uses an unsupported or invalid schema.',
      { path },
    );
  }
  // The persisted descriptor must identify exactly the note this run is
  // merging into; anything else means the path no longer matches its
  // content and overwriting it would silently destroy foreign evidence.
  if (
    result.data.noteNumber !== expectedNoteNumber ||
    result.data.url !== sapNoteUrl(expectedNoteNumber)
  ) {
    throw new AdtFlowError(
      'invalid_input',
      'A persisted SAP Note descriptor identifies a different SAP Note.',
      {
        path,
        expectedNoteNumber,
        noteNumber: result.data.noteNumber,
        url: result.data.url,
      },
    );
  }
  return result.data;
}

/** Union the collected touched objects with the persisted descriptor state. */
function mergedTouchedObjects(
  note: CollectedNote,
  existing: NoteDescriptor | undefined,
): NoteTouchedObject[] {
  return existing
    ? mergeNoteTouchedObjects(existing.touchedObjects, [
        ...note.touchedObjects.values(),
      ])
    : sortNoteTouchedObjects([...note.touchedObjects.values()]);
}

/** Build one descriptor by unioning the collected evidence with persisted state. */
function buildNoteDescriptor(
  note: CollectedNote,
  touchedObjects: readonly NoteTouchedObject[],
  existing: NoteDescriptor | undefined,
  configDigest: string,
  impact?: NoteImpact,
): NoteDescriptor {
  const transports = [...note.transports].sort(compareStrings);
  const correctionInstructions = [...note.correctionInstructions].sort(
    compareStrings,
  );
  return {
    schemaVersion: 1,
    noteNumber: note.noteNumber,
    url: sapNoteUrl(note.noteNumber),
    transports: existing
      ? uniqueSorted([...existing.transports, ...transports])
      : transports,
    correctionInstructions: existing
      ? uniqueSorted([
          ...existing.correctionInstructions,
          ...correctionInstructions,
        ])
      : correctionInstructions,
    touchedObjects: [...touchedObjects],
    ...(impact ? { impact } : {}),
    configDigest,
  };
}

/** Per-note inputs for impact resolution. */
interface NoteImpactInput {
  touched: NoteTouchedObject[];
  existing: NoteDescriptor | undefined;
}

/**
 * Resolve the impact evidence for every in-scope note. When the run opted
 * into impact, each note's MERGED touched objects are analyzed with bounded
 * SAP concurrency (per-URI memoized); without the opt-in the previously
 * persisted impact evidence passes through untouched, so re-runs keep it
 * byte-for-byte.
 */
async function resolveNoteImpacts(
  ports: NoteImpactPorts | undefined,
  perNote: readonly NoteImpactInput[],
  inventory: readonly NoteInventoryRow[],
): Promise<Array<NoteImpact | undefined>> {
  if (!ports) {
    return perNote.map((entry) => entry.existing?.impact);
  }
  return mapBounded(perNote, NOTE_IMPACT_CONCURRENCY, (entry) =>
    computeNoteImpact(ports, entry.touched, inventory),
  );
}

/**
 * Persist metadata-only SAP Note descriptors under `.adt/notes/<note>.json`.
 * A SNOTE import carries R3TR/NOTE inventory rows; the descriptor records
 * which transports carried the note, its correction instructions (R3TR/CINS
 * rows on the same transports), and the touched objects as pure metadata —
 * never SAP source bytes. Transports without R3TR/NOTE rows are skipped
 * silently, so normal checkouts pay no overhead. Repeated imports of the
 * same note accumulate deterministically by unioning with the persisted
 * descriptor. Head mode only — a base checkout never writes note state.
 *
 * When the run opts into `noteImpactPackages` (and the dependency ports are
 * available), each touched object is additionally enriched with a fail-open
 * where-used impact analysis filtered to the requested custom packages.
 */
export async function addNoteDescriptors(
  ctx: NoteDescriptorContext,
  manifest: Pick<TransportSourceManifest, 'inventory'>,
  accum: NoteDescriptorAccumulator,
): Promise<void> {
  if (ctx.mode !== 'head') return;
  const inventory = manifest.inventory ?? [];
  const notes = collectNotesFromInventory(inventory);
  const notesInScope = [...notes.values()].filter(
    (note) => note.transports.size > 0,
  );
  if (notesInScope.length === 0) return;

  const impactPorts = createNoteImpactPorts(ctx);
  if (ctx.noteImpactPackages.length > 0 && !impactPorts) {
    // A requested-but-unavailable impact analysis must fail loudly instead
    // of silently persisting stale evidence without the requested prefixes.
    throw new AdtFlowError(
      'invalid_input',
      'noteImpactPackages was requested, but the flow dependencies provide no where-used impact ports.',
    );
  }

  // Read every persisted descriptor concurrently; never await inside a loop.
  const existing = await Promise.all(
    notesInScope.map((note) =>
      readExistingNoteDescriptor(ctx.root, note.noteNumber),
    ),
  );
  const perNote = notesInScope.map((note, index) => ({
    note,
    existing: existing[index],
    touched: mergedTouchedObjects(note, existing[index]),
  }));
  const impacts = await resolveNoteImpacts(impactPorts, perNote, inventory);

  for (const [index, entry] of perNote.entries()) {
    const path = noteDescriptorPath(entry.note.noteNumber);
    const descriptor = buildNoteDescriptor(
      entry.note,
      entry.touched,
      entry.existing,
      ctx.configDigest,
      impacts[index],
    );
    accum.desired.push({
      path,
      content: stableJson(descriptor),
      role: 'metadata',
      owner: 'flow-index',
    });
    if (!accum.descriptorPaths.includes(path)) {
      accum.descriptorPaths.push(path);
    }
    if (entry.existing) {
      accum.ownedPaths.add(path);
      accum.ownedOwners.set(path, 'flow-index');
    }
  }
}
