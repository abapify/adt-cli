/**
 * XML 1.0 character validation.
 */

const XML_LEGAL_CODE_POINT_RANGES = [
  { start: 0x9, end: 0xa },
  { start: 0xd, end: 0xd },
  { start: 0x20, end: 0xd7ff },
  { start: 0xe000, end: 0xfffd },
  { start: 0x10000, end: 0x10ffff },
] as const;

function isLegalXmlCodePoint(code: number): boolean {
  for (const range of XML_LEGAL_CODE_POINT_RANGES) {
    if (code < range.start) return false;
    if (code <= range.end) return true;
  }
  return false;
}

/** Reject code points outside the XML 1.0 character range. */
export function assertLegalXmlCharacters(xml: string): void {
  for (const character of xml) {
    const code = character.codePointAt(0);
    if (code === undefined || isLegalXmlCodePoint(code)) continue;

    const hex = code.toString(16).padStart(4, '0');
    throw new Error(`Invalid XML: illegal XML character U+${hex}`);
  }
}
