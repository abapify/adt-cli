/**
 * XML character-reference decoding shared by the abapGit handlers.
 *
 * Extracted from `tpool.ts` and `tabl-serialize.ts`, whose two private
 * `decodedReference` copies had drifted into opposite parameter orders
 * (hex-first vs decimal-first) for identical semantics. The canonical entry
 * point takes a keyed reference object, so call sites cannot transpose the
 * arguments; the XML 1.0 `Char` validity gate stays private to this module.
 */

/** XML 1.0 `Char` production as the allowed inclusive code point ranges. */
const XML_CHAR_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x9, 0xa],
  [0xd, 0xd],
  [0x20, 0xd7ff],
  [0xe000, 0xfffd],
  [0x10000, 0x10ffff],
];

/**
 * True when the code point is an XML 1.0 `Char` worth decoding. Forbidden
 * code points (control characters other than tab/LF/CR, surrogates,
 * noncharacters such as U+FFFE/U+FFFF) stay undecoded so the raw reference
 * survives verbatim and re-serializes as valid escaped text.
 */
function isXmlCharCode(code: number): boolean {
  return (
    Number.isInteger(code) &&
    XML_CHAR_RANGES.some(([min, max]) => code >= min && code <= max)
  );
}

/** One numeric XML character reference, keyed by its reference form. */
export interface XmlCharReference {
  /** Digits of a `&#DDDD;` decimal reference (regex capture group). */
  decimal?: string;
  /** Hex digits of a `&#xHHHH;` hexadecimal reference (regex capture group). */
  hex?: string;
}

/**
 * Decoded text of a numeric character reference, `undefined` when the code
 * point is not an XML `Char`: zero, surrogate code points and anything above
 * `0x10ffff` stay undecoded so the raw reference survives verbatim instead of
 * letting `String.fromCodePoint` throw. Hex wins when both texts are
 * provided; regex alternations only ever match one form.
 */
export function decodeXmlCharReference(
  reference: XmlCharReference,
): string | undefined {
  const code =
    reference.hex !== undefined
      ? Number.parseInt(reference.hex, 16)
      : reference.decimal !== undefined
        ? Number.parseInt(reference.decimal, 10)
        : Number.NaN;
  if (!isXmlCharCode(code)) return undefined;
  return String.fromCodePoint(code);
}
