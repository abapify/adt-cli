/**
 * Strict XML document parsing boundary.
 */

import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom';
import type { Document } from '@xmldom/xmldom';
import { assertLegalXmlCharacters } from './chars';

const UTF8_ENCODING_SIGNATURE = '\ufeff';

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
  return new DOMParser({ onError: onWarningStopParsing }).parseFromString(
    entity,
    'text/xml',
  );
}
