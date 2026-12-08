import { basename } from 'node:path';
import type { FormatPlugin, ParsedFormatFilename } from '@abapify/adt-plugin';

/**
 * Format-independent ownership shape for the PROG/PX text-pool file family.
 * The format plugin remains responsible for recognizing its concrete filename
 * syntax; this predicate only partitions the parsed AFF text-pool shape from
 * ordinary PROG files.
 */
export function isProgTextPoolFilename(
  parsed: ParsedFormatFilename | undefined,
): boolean {
  return (
    parsed?.type.toUpperCase() === 'PROG' &&
    parsed.extension === 'properties' &&
    /^(texts|selections|headings)\.[a-z]{2}$/i.test(parsed.suffix ?? '')
  );
}

export function parseOwnedProgTextPoolFilename(
  format: FormatPlugin,
  path: string,
  objectName: string,
): ParsedFormatFilename | undefined {
  const parsed = format.parseFilename?.(basename(path));
  if (!parsed || !isProgTextPoolFilename(parsed)) return undefined;
  return parsed.name.toUpperCase() === objectName.toUpperCase()
    ? parsed
    : undefined;
}

/**
 * Flow checkout source component id for a text-pool filename suffix such as
 * `texts.en`: the AFF `texts` segment stores the program's text symbols, so
 * it folds into the `symbols` source component. `undefined` when the suffix
 * is not a text-pool family.
 */
export function progTextPoolSourceKey(
  suffix: string | undefined,
): 'symbols' | 'selections' | 'headings' | undefined {
  const match = /^(texts|selections|headings)\.[a-z]{2}$/i.exec(suffix ?? '');
  if (!match) return undefined;
  const segment = match[1].toLowerCase();
  return segment === 'texts'
    ? 'symbols'
    : (segment as 'selections' | 'headings');
}
