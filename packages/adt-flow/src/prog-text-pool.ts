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
