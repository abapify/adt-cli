/**
 * Strict XML document parsing boundary.
 */

import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom';
import type { Document } from '@xmldom/xmldom';
import { assertLegalXmlCharacters, isXmlWhitespace } from './chars';

const UTF8_ENCODING_SIGNATURE = '\ufeff';

/**
 * xmldom validates epilog text before markup with XML whitespace, but its
 * end-of-document fast path uses JavaScript `\s`, which also matches U+FEFF.
 * After strict parsing succeeds, text trailing the final root end tag can only
 * be epilog whitespace; reject U+FEFF there without scanning valid XML markup.
 */
function assertNoEncodingSignatureInEpilog(xml: string): void {
  if (!xml.includes(UTF8_ENCODING_SIGNATURE)) return;

  let index = xml.length;
  let hasEncodingSignature = false;
  while (index > 0) {
    const character = xml[index - 1];
    if (isXmlWhitespace(character)) {
      index -= 1;
    } else if (character === UTF8_ENCODING_SIGNATURE) {
      hasEncodingSignature = true;
      index -= 1;
    } else {
      break;
    }
  }
  if (hasEncodingSignature) {
    throw new Error('Invalid XML: U+FEFF outside the document element');
  }
}

/**
 * Parse an XML entity as a strict DOM document.
 *
 * XML 1.0 permits one UTF-8 byte order mark at the start of an entity. Because
 * input has already been decoded to a JavaScript string, that encoding
 * signature is represented here as one leading U+FEFF and is not document
 * markup or character data. Remove exactly that one code point. Repeated or
 * misplaced U+FEFF remains subject to normal strict XML parsing.
 */
export function parseXmlDocument(xml: string): Document {
  assertLegalXmlCharacters(xml);
  const entity = xml.startsWith(UTF8_ENCODING_SIGNATURE) ? xml.slice(1) : xml;
  const document = new DOMParser({
    onError: onWarningStopParsing,
  }).parseFromString(entity, 'text/xml');
  assertNoEncodingSignatureInEpilog(entity);
  return document;
}
