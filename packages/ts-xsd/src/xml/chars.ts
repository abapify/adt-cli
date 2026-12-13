/**
 * XML 1.0 character validation.
 */

const XML_WHITESPACE_CODE_UNITS: ReadonlySet<number> = new Set([0x9, 0xa, 0xd]);

function isLegalXmlCodeUnit(input: string, index: number): boolean {
  const code = input.charCodeAt(index);
  if (XML_WHITESPACE_CODE_UNITS.has(code)) return true;
  if (code < 0x20) return false;
  if (code <= 0xd7ff) return true;
  if (code < 0xe000) return false;
  return code <= 0xfffd;
}

function isSupplementaryPair(input: string, index: number): boolean {
  const first = input.charCodeAt(index);
  const second = input.charCodeAt(index + 1);
  if (first < 0xd800) return false;
  if (first > 0xdbff) return false;
  if (second < 0xdc00) return false;
  return second <= 0xdfff;
}

/** Reject code points outside the XML 1.0 character range. */
export function assertLegalXmlCharacters(xml: string): void {
  for (let index = 0; index < xml.length; index += 1) {
    if (isSupplementaryPair(xml, index)) {
      index += 1;
      continue;
    }
    if (!isLegalXmlCodeUnit(xml, index)) {
      const hex = xml.charCodeAt(index).toString(16).padStart(4, '0');
      throw new Error(`Invalid XML: illegal XML character U+${hex}`);
    }
  }
}
