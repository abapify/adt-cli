/**
 * Classic abapGit `<TPOOL>` serialization for program text pools.
 *
 * Converts ADT textelement `.properties` sources (`symbols`, `selections`,
 * `headings`) plus the program description into the legacy abapGit
 * `LCL_OBJECT_PROG` TPOOL item shape (`zif_abapgit_lang_definitions=>ty_tpool`:
 * ID, KEY, ENTRY, LENGTH, SPLIT — serialized in that field order).
 *
 * Category mapping (mirrors upstream `add_tpool`):
 * - `ID = 'R'` — report title, from the program description.
 * - `ID = 'I'` — text symbols, with `@MaxLength` driving LENGTH.
 * - `ID = 'S'` — selection texts; DDIC-referenced rows serialize as
 *   `ENTRY='.', LENGTH='9', SPLIT='D'`, unmaintained `?...` placeholders are
 *   omitted, and custom texts keep the 8 leading TEXTPOOL spaces folded into
 *   LENGTH (`8 + text.length`) while the blank SPLIT is omitted.
 * - `ID = 'T'` — list header (`listHeader=`).
 * - `ID = 'H'` — list column headers (`columnHeader_1..4=`), zero-padded keys.
 */

import { prog } from '../../../schemas/generated';
import { normalizeItems } from '../base';

/** One legacy abapGit TPOOL entry (`zif_abapgit_lang_definitions=>ty_tpool`). */
export interface ProgTpoolItem {
  ID: string;
  KEY?: string;
  ENTRY?: string;
  LENGTH?: string;
  SPLIT?: string;
}

/** Text-pool source component ids shared with the flow checkout contract. */
export const PROG_TEXT_POOL_SOURCE_KEYS = [
  'symbols',
  'selections',
  'headings',
] as const;

export type ProgTextPoolSourceKey = (typeof PROG_TEXT_POOL_SOURCE_KEYS)[number];

/** TPOOL item ids produced by each text-pool source category. */
const CATEGORY_ITEM_IDS: Record<ProgTextPoolSourceKey, readonly string[]> = {
  symbols: ['I'],
  selections: ['S'],
  headings: ['H', 'T'],
};

interface ParsedEntry {
  key: string;
  text: string;
}

function splitLines(source: string): string[] {
  return source.split(/\r\n|\r|\n/);
}

function isSkippableLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length === 0 || trimmed.startsWith('#');
}

/** Split `<KEY>=<TEXT>` on the first `=` only, so text may contain `=`. */
function parseEntryLine(line: string): ParsedEntry | undefined {
  const separator = line.indexOf('=');
  if (separator === -1) return undefined;
  const key = line.slice(0, separator).trim().toUpperCase();
  if (key.length === 0) return undefined;
  return { key, text: line.slice(separator + 1) };
}

/** `@MaxLength:<N>` annotation applying to the immediately following entry. */
function maxLengthAnnotation(line: string): number | undefined {
  const match = /^@MaxLength:(\d+)$/i.exec(line.trim());
  return match ? Number(match[1]) : undefined;
}

/** `@DDICReference` annotation state; `undefined` when the line is no annotation. */
function ddicAnnotation(line: string): boolean | undefined {
  const trimmed = line.trim();
  if (trimmed === '@DDICReference' || trimmed === '@DDICReference:true') {
    return true;
  }
  return trimmed === '@DDICReference:false' ? false : undefined;
}

function textSymbolItem(entry: ParsedEntry, maxLength: number | undefined) {
  return {
    ID: 'I',
    KEY: entry.key,
    ENTRY: entry.text,
    LENGTH: String(maxLength ?? entry.text.length),
  };
}

function selectionItem(
  entry: ParsedEntry,
  ddicReference: boolean,
): ProgTpoolItem | undefined {
  if (ddicReference) {
    return { ID: 'S', KEY: entry.key, ENTRY: '.', LENGTH: '9', SPLIT: 'D' };
  }
  // ADT synthesizes a `?...` placeholder when no TEXTPOOL row is maintained.
  if (entry.text.startsWith('?')) return undefined;
  return {
    ID: 'S',
    KEY: entry.key,
    ENTRY: entry.text,
    LENGTH: String(8 + entry.text.length),
  };
}

function headingItem(key: string, text: string): ProgTpoolItem | undefined {
  if (key === 'LISTHEADER') {
    return { ID: 'T', ENTRY: text, LENGTH: String(text.length) };
  }
  const column = /^COLUMNHEADER_([1-4])$/.exec(key);
  if (!column) return undefined;
  return {
    ID: 'H',
    KEY: String(Number(column[1])).padStart(3, '0'),
    ENTRY: text,
    LENGTH: String(text.length),
  };
}

/** Parse the ADT textelements `symbols` source into `ID = 'I'` items. */
export function textSymbolItems(symbols: string): ProgTpoolItem[] {
  const items: ProgTpoolItem[] = [];
  let maxLength: number | undefined;
  for (const line of splitLines(symbols)) {
    if (isSkippableLine(line)) continue;
    const annotation = maxLengthAnnotation(line);
    if (annotation !== undefined) {
      maxLength = annotation;
      continue;
    }
    if (line.trimStart().startsWith('@')) continue;
    const entry = parseEntryLine(line);
    if (!entry) continue;
    items.push(textSymbolItem(entry, maxLength));
    maxLength = undefined;
  }
  return items;
}

/** An annotation line (`@...`) never contributes a text-pool entry. */
function isAnnotationLine(line: string): boolean {
  return line.trimStart().startsWith('@');
}

interface SelectionParseState {
  items: ProgTpoolItem[];
  ddicReference: boolean;
}

function nextSelectionState(
  state: SelectionParseState,
  line: string,
): SelectionParseState {
  const annotation = ddicAnnotation(line);
  if (annotation !== undefined) {
    return { ...state, ddicReference: annotation };
  }
  if (isSkippableLine(line) || isAnnotationLine(line)) return state;
  const entry = parseEntryLine(line);
  if (!entry) return { ...state, ddicReference: false };
  const item = selectionItem(entry, state.ddicReference);
  if (!item) return { ...state, ddicReference: false };
  return { items: [...state.items, item], ddicReference: false };
}

/** Parse the ADT textelements `selections` source into `ID = 'S'` items. */
export function selectionTextItems(selections: string): ProgTpoolItem[] {
  const initial: SelectionParseState = { items: [], ddicReference: false };
  return splitLines(selections).reduce(
    (state, line) => nextSelectionState(state, line),
    initial,
  ).items;
}

/** Parse the ADT textelements `headings` source into `ID = 'T'/'H'` items. */
export function headingTextItems(headings: string): ProgTpoolItem[] {
  const items: ProgTpoolItem[] = [];
  for (const line of splitLines(headings)) {
    if (isSkippableLine(line)) continue;
    const entry = parseEntryLine(line);
    if (!entry || entry.text.length === 0) continue;
    const item = headingItem(entry.key, entry.text);
    if (item) items.push(item);
  }
  return items;
}

/** Report title item (`ID = 'R'`); omitted while the description is empty. */
export function reportTitleItem(
  description: string | undefined,
): ProgTpoolItem | undefined {
  if (!description || description.length === 0) return undefined;
  return { ID: 'R', ENTRY: description, LENGTH: String(description.length) };
}

function parseCategory(
  category: ProgTextPoolSourceKey,
  source: string,
): ProgTpoolItem[] {
  if (category === 'symbols') return textSymbolItems(source);
  if (category === 'selections') return selectionTextItems(source);
  return headingTextItems(source);
}

function categoryItems(
  category: ProgTextPoolSourceKey,
  sources: Readonly<Record<string, string>>,
  preservedItems: readonly ProgTpoolItem[],
): ProgTpoolItem[] {
  const provided = sources[category];
  if (provided !== undefined) return parseCategory(category, provided);
  const ids = CATEGORY_ITEM_IDS[category];
  return preservedItems.filter((item) => ids.includes(item.ID));
}

function compareItems(left: ProgTpoolItem, right: ProgTpoolItem): number {
  if (left.ID !== right.ID) return left.ID < right.ID ? -1 : 1;
  const leftKey = left.KEY ?? '';
  const rightKey = right.KEY ?? '';
  if (leftKey !== rightKey) return leftKey < rightKey ? -1 : 1;
  return 0;
}

export interface BuildProgTpoolInput {
  description?: string;
  sources: Readonly<Record<string, string>>;
  preservedItems: readonly ProgTpoolItem[];
}

/**
 * Build the deterministic TPOOL item list: the report title from the
 * description, provided source categories parsed from `.properties`, and
 * preserved items for every category the explicit selection did not cover.
 * An explicitly provided category — even as an empty string — replaces the
 * preserved items so cleared text elements are removed.
 */
export function buildProgTpoolItems(
  input: BuildProgTpoolInput,
): ProgTpoolItem[] {
  const items = [
    reportTitleItem(input.description),
    ...categoryItems('symbols', input.sources, input.preservedItems),
    ...categoryItems('selections', input.sources, input.preservedItems),
    ...categoryItems('headings', input.sources, input.preservedItems),
  ].filter((item): item is ProgTpoolItem => item !== undefined);
  return items.sort(compareItems);
}

/**
 * Extract existing TPOOL items from an owned `<name>.prog.xml` so unselected
 * text-pool categories survive an explicit-source checkout.
 */
export function parseExistingProgTpool(xmlContent: string): ProgTpoolItem[] {
  let parsed: unknown;
  try {
    parsed = prog.parse(xmlContent);
  } catch {
    return [];
  }
  const values = (
    parsed as
      | {
          abapGit?: { abap?: { values?: { TPOOL?: { item?: unknown } } } };
        }
      | undefined
  )?.abapGit?.abap?.values;
  const rawItems = values?.TPOOL?.item as
    ProgTpoolItem | ProgTpoolItem[] | undefined;
  return normalizeItems(rawItems).map((item) => ({ ...item }));
}
