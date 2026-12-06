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

import { FormatMaterializationError } from '@abapify/adt-plugin';
import { prog } from '../../../schemas/generated';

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

interface SymbolParseState {
  items: ProgTpoolItem[];
  maxLength: number | undefined;
}

/**
 * Next parse state after one `symbols` line: `@MaxLength:<N>` arms the
 * following entry, blank/comment/other-annotation lines reset the pending
 * length, and an entry line consumes the armed length.
 */
function nextSymbolState(
  state: SymbolParseState,
  line: string,
): SymbolParseState {
  const annotation = maxLengthAnnotation(line);
  if (annotation !== undefined) {
    return { ...state, maxLength: annotation };
  }
  if (isSkippableLine(line) || isAnnotationLine(line)) {
    return { ...state, maxLength: undefined };
  }
  const entry = parseEntryLine(line);
  if (!entry) {
    return { ...state, maxLength: undefined };
  }
  return {
    items: [...state.items, textSymbolItem(entry, state.maxLength)],
    maxLength: undefined,
  };
}

/** Parse the ADT textelements `symbols` source into `ID = 'I'` items. */
export function textSymbolItems(symbols: string): ProgTpoolItem[] {
  const initial: SymbolParseState = { items: [], maxLength: undefined };
  return splitLines(symbols).reduce(
    (state, line) => nextSymbolState(state, line),
    initial,
  ).items;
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
  if (isSkippableLine(line) || isAnnotationLine(line)) {
    return { ...state, ddicReference: false };
  }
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
  /**
   * Keep the existing report title from `preservedItems` instead of the live
   * description. Base-boundary checkouts use this: the loaded description
   * reflects the head state, not the boundary being materialized.
   */
  preserveTitle?: boolean;
}

/** The preserved report title item (`ID = 'R'`), when the existing XML has one. */
function preservedTitleItem(
  preservedItems: readonly ProgTpoolItem[],
): ProgTpoolItem | undefined {
  return preservedItems.find((item) => item.ID === 'R');
}

/**
 * Build the deterministic TPOOL item list: the report title from the
 * description (or the preserved title in base-boundary mode), provided
 * source categories parsed from `.properties`, and preserved items for every
 * category the explicit selection did not cover. An explicitly provided
 * category — even as an empty string — replaces the preserved items so
 * cleared text elements are removed.
 */
export function buildProgTpoolItems(
  input: BuildProgTpoolInput,
): ProgTpoolItem[] {
  const title = input.preserveTitle
    ? preservedTitleItem(input.preservedItems)
    : reportTitleItem(input.description);
  const items = [
    title,
    ...categoryItems('symbols', input.sources, input.preservedItems),
    ...categoryItems('selections', input.sources, input.preservedItems),
    ...categoryItems('headings', input.sources, input.preservedItems),
  ].filter((item): item is ProgTpoolItem => item !== undefined);
  return items.sort(compareItems);
}

/**
 * Extract existing TPOOL items from an owned `<name>.prog.xml` so unselected
 * text-pool categories survive an explicit-source checkout. A malformed file
 * fails closed: treating its text pool as empty would silently delete the
 * unselected categories on the next rewrite.
 */

/** Named XML character references the serializer escapes. */
const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Single pass over every character reference the serializer can emit. */
const XML_ENTITY_PATTERN =
  /&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g;

/** True when the code point is an XML `Char` worth decoding. */
function isXmlCharCode(code: number): boolean {
  return (
    Number.isInteger(code) &&
    code >= 1 &&
    code <= 0x10ffff &&
    !(code >= 0xd800 && code <= 0xdfff)
  );
}

/**
 * Decoded text of a numeric reference, `undefined` when the code point is
 * not an XML `Char`: zero, surrogate code points and anything above
 * `0x10ffff` stay undecoded so the raw reference survives verbatim.
 */
function decodedReference(
  hex: string | undefined,
  dec: string | undefined,
): string | undefined {
  const code = hex !== undefined ? Number.parseInt(hex, 16) : Number(dec);
  if (!isXmlCharCode(code)) return undefined;
  return String.fromCodePoint(code);
}

/**
 * Decode the XML entities the serializer escapes in one single pass, so
 * decoded output is never decoded again (`&#x26;#65;` stays `&#65;`, not
 * `A`). Numeric references outside the Unicode range stay verbatim instead
 * of letting `String.fromCodePoint` throw.
 */
function decodeXmlEntities(text: string): string {
  return text.replace(
    XML_ENTITY_PATTERN,
    (match: string, hex: string, dec: string, named: string) =>
      named !== undefined
        ? (NAMED_XML_ENTITIES[named] ?? match)
        : (decodedReference(hex, dec) ?? match),
  );
}

/** First CDATA or comment start at or after `cursor`, -1 when neither. */
function nextMarkupIndex(inner: string, cursor: number): number {
  const cdata = inner.indexOf('<![CDATA[', cursor);
  const comment = inner.indexOf('<!--', cursor);
  if (cdata === -1) return comment;
  if (comment === -1) return cdata;
  return Math.min(cdata, comment);
}

/**
 * Decoded value of an element's inner text: `<![CDATA[…]]>` sections keep
 * their bytes verbatim (no entity decoding inside CDATA), `<!--…-->`
 * comments are dropped, and the remaining text slices are decoded in one
 * pass by `decodeXmlEntities`.
 */
function decodeElementText(inner: string): string {
  let text = '';
  let cursor = 0;
  for (;;) {
    const start = nextMarkupIndex(inner, cursor);
    if (start === -1) return text + decodeXmlEntities(inner.slice(cursor));
    if (inner.startsWith('<![CDATA[', start)) {
      text += decodeXmlEntities(inner.slice(cursor, start));
      const bodyEnd = cdataBodyEnd(inner, start);
      text += inner.slice(start + 9, bodyEnd);
      cursor = bodyEnd === inner.length ? inner.length : bodyEnd + 3;
      continue;
    }
    text += decodeXmlEntities(inner.slice(cursor, start));
    cursor = afterComment(inner, start);
  }
}

interface TagSpan {
  inner: string;
  /** Index just past the element's closing markup. */
  end: number;
}

/** Tag kind produced by the scanner. */
type TagKind = 'open' | 'close' | 'selfClosing';

/** Name and kind of one tag, namespace prefix stripped. */
interface TagStart {
  name: string;
  kind: TagKind;
}

/** A located tag: name, kind, index of its `<` and index just past `>`. */
interface TagToken extends TagStart {
  open: number;
  end: number;
}

/** End of one tag markup: unquoted `>` index and self-closing flag. */
interface TagEnd {
  end: number;
  selfClosing: boolean;
}

const ELEMENT_NAME_PATTERN = /^(?:[\w.-]+:)?([\w.-]+)/;

/** Leading local tag name (namespace prefix stripped), `undefined` when absent. */
function localTagName(markup: string): string | undefined {
  return ELEMENT_NAME_PATTERN.exec(markup)?.[1];
}

/** Index just past the `]]>` closing the CDATA section opened at `start`. */
function afterCdata(xml: string, start: number): number {
  const close = xml.indexOf(']]>', start + 9);
  return close === -1 ? xml.length : close + 3;
}

/**
 * End (exclusive) of the body of the `<![CDATA[` opened at `start`. An
 * unterminated section consumes the remaining text; a terminated one never
 * reaches `xml.length` because `]]>` follows the body, so the equality case
 * is unambiguous.
 */
function cdataBodyEnd(xml: string, start: number): number {
  const close = xml.indexOf(']]>', start + 9);
  return close === -1 ? xml.length : close;
}

/** Index just past the `-->` closing the comment opened at `start`. */
function afterComment(xml: string, start: number): number {
  const close = xml.indexOf('-->', start + 4);
  return close === -1 ? xml.length : close + 3;
}

/**
 * Index to resume scanning at when the `<` at `open` is comment or CDATA
 * markup instead of an element tag; `open` itself for a real element tag.
 */
function skipNonElementMarkup(xml: string, open: number): number {
  if (xml.startsWith('<!--', open)) return afterComment(xml, open);
  if (xml.startsWith('<![CDATA[', open)) return afterCdata(xml, open);
  return open;
}

/**
 * Index just past the character at `index`, jumping a quoted attribute
 * value whole so markup characters inside quotes are never scanned. -1
 * when the quote never closes.
 */
function nextUnquotedIndex(xml: string, index: number): number {
  const char = xml[index];
  if (char !== '"' && char !== "'") return index + 1;
  const close = xml.indexOf(char, index + 1);
  return close === -1 ? -1 : close + 1;
}

/**
 * End of the tag opened at `start`: the unquoted `>` index and whether the
 * tag ends in `/`. Quoted values are jumped whole, so a `>` or `/` inside
 * quotes is never mistaken for markup and `note="it's / ok"` scans
 * correctly.
 */
function findTagEnd(xml: string, start: number): TagEnd | undefined {
  let index = start;
  while (index !== -1 && index < xml.length && xml[index] !== '>') {
    index = nextUnquotedIndex(xml, index);
  }
  if (index === -1 || index >= xml.length) return undefined;
  return { end: index, selfClosing: xml[index - 1] === '/' };
}

/** Name and kind of a tag from its markup text between `<` and `>`. */
function readElementTag(
  markup: string,
  selfClosing: boolean,
): TagStart | undefined {
  if (markup.startsWith('/')) {
    const name = localTagName(markup.slice(1));
    return name === undefined ? undefined : { name, kind: 'close' };
  }
  const name = localTagName(markup);
  if (name === undefined) return undefined;
  return { name, kind: selfClosing ? 'selfClosing' : 'open' };
}

/** Token for the element tag opened at `open`, `undefined` when none. */
function readTagTokenAt(xml: string, open: number): TagToken | undefined {
  const tagEnd = findTagEnd(xml, open + 1);
  if (tagEnd === undefined) return undefined;
  const tag = readElementTag(
    xml.slice(open + 1, tagEnd.end),
    tagEnd.selfClosing,
  );
  if (tag === undefined) return undefined;
  return { ...tag, open, end: tagEnd.end + 1 };
}

/**
 * Next real tag token, skipping comments, CDATA sections and other markup.
 * The recursion visits only skipped markup positions (comments, CDATA
 * sections, processing instructions), never single characters.
 */
function nextTagToken(xml: string, start: number): TagToken | undefined {
  const open = xml.indexOf('<', start);
  if (open === -1) return undefined;
  const skipped = skipNonElementMarkup(xml, open);
  if (skipped !== open) return nextTagToken(xml, skipped);
  return readTagTokenAt(xml, open) ?? nextTagToken(xml, open + 1);
}

/** Span of the `</tag>` element closing the element opened at `innerStart`. */
function findCloseSpan(
  xml: string,
  tag: string,
  innerStart: number,
): TagSpan | undefined {
  let cursor = innerStart;
  for (;;) {
    const token = nextTagToken(xml, cursor);
    if (token === undefined) return undefined;
    if (token.name === tag && token.kind === 'close') {
      return {
        inner: xml.slice(innerStart, token.open),
        end: token.end,
      };
    }
    cursor = token.end;
  }
}

/**
 * First `<tag …/>` or `<tag …>…</tag …>` span at or after `start`, matched
 * by the quote-aware tag scanner so spellings with whitespace or attributes
 * before `>` (`<TPOOL >`, `<item key="x">`) and markup characters inside
 * quoted attribute values are handled. TPOOL documents never nest a field
 * tag inside itself, so first-match scanning is exact. Index-based scanning
 * keeps every whitespace byte, which the schema parser's text normalization
 * would drop.
 */
function elementSpan(
  xml: string,
  tag: string,
  start: number,
): TagSpan | undefined {
  let cursor = start;
  for (;;) {
    const token = nextTagToken(xml, cursor);
    if (token === undefined) return undefined;
    if (token.name !== tag || token.kind === 'close') {
      cursor = token.end;
      continue;
    }
    if (token.kind === 'selfClosing') return { inner: '', end: token.end };
    return findCloseSpan(xml, tag, token.end);
  }
}

/** Decoded text of one child element, `undefined` when absent. */
function itemField(itemXml: string, tag: string): string | undefined {
  const span = elementSpan(itemXml, tag, 0);
  return span === undefined ? undefined : decodeElementText(span.inner);
}

function itemWithOptionalFields(itemXml: string, id: string): ProgTpoolItem {
  const item: ProgTpoolItem = { ID: id };
  for (const tag of ['KEY', 'ENTRY', 'LENGTH', 'SPLIT'] as const) {
    const value = itemField(itemXml, tag);
    if (value !== undefined) item[tag] = value;
  }
  return item;
}

function itemsInTpoolSpan(tpoolXml: string): ProgTpoolItem[] {
  const tpool = elementSpan(tpoolXml, 'TPOOL', 0);
  if (tpool === undefined) return [];
  const items: ProgTpoolItem[] = [];
  let cursor = 0;
  for (;;) {
    const item = elementSpan(tpool.inner, 'item', cursor);
    if (item === undefined) break;
    const id = itemField(item.inner, 'ID');
    if (id !== undefined) items.push(itemWithOptionalFields(item.inner, id));
    cursor = item.end;
  }
  return items;
}

/**
 * Extract existing TPOOL items from an owned `<name>.prog.xml` so unselected
 * text-pool categories survive an explicit-source checkout. The schema parse
 * validates the document shape and fails closed on malformed content; the
 * item values are then read whitespace-exactly, because the schema parser
 * normalizes text nodes and would corrupt padded `ENTRY` values.
 */
export function parseExistingProgTpool(xmlContent: string): ProgTpoolItem[] {
  try {
    prog.parse(xmlContent);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    throw new FormatMaterializationError(
      'FORMAT_MATERIALIZATION_UNSUPPORTED',
      `The owned program metadata XML cannot be parsed for TPOOL preservation: ${reason}`,
    );
  }
  return itemsInTpoolSpan(xmlContent);
}
