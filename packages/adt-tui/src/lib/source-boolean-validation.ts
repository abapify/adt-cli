/**
 * Validate source-object xs:boolean lexical values before schema coercion.
 */

import { assertValidRootBooleanAttributes } from './xml-boolean-validation';

/**
 * xs:boolean attributes declared on classic and CDS/RAP source-object root
 * types in the canonical SAP ADT schemas. Beyond the shared abapsource pair,
 * classic roots carry object-specific booleans that ts-xsd coerces with the
 * same `value === 'true' || value === '1'` rule, so an invalid lexeme would
 * silently render as `false`:
 * - programs: startUsingVariant, lockedByEditor
 * - includes/function groups: lockedByEditor
 * - classes/interfaces: modeled (abapoo)
 * - classes: final, abstract, sharedMemoryEnabled, constructorGenerated,
 *   hasTests
 * Only root-element attributes are inspected, so these names cannot collide
 * with identically named non-boolean attributes on nested elements.
 */
const SOURCE_BOOLEAN_ATTRIBUTES = [
  'fixPointArithmetic',
  'activeUnicodeCheck',
  'startUsingVariant',
  'lockedByEditor',
  'modeled',
  'final',
  'abstract',
  'sharedMemoryEnabled',
  'constructorGenerated',
  'hasTests',
] as const;

export function assertValidSourceBooleanAttributes(
  xml: string,
  objectLabel: string,
): void {
  assertValidRootBooleanAttributes(
    { xml, objectLabel },
    SOURCE_BOOLEAN_ATTRIBUTES,
  );
}
