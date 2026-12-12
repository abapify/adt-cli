/**
 * Validate transformation root xs:boolean lexical values before schema coercion.
 */

import { assertValidBooleanAttributePaths } from './xml-boolean-validation';

const TRANSFORMATION_BOOLEAN_ATTRIBUTE_PATHS = [
  { path: [], attribute: 'fixPointArithmetic' },
  { path: [], attribute: 'activeUnicodeCheck' },
  { path: [], attribute: 'isGenerated' },
] as const;

export function assertValidTransformationBooleanAttributes(xml: string): void {
  assertValidBooleanAttributePaths(
    { xml, objectLabel: 'Transformation' },
    TRANSFORMATION_BOOLEAN_ATTRIBUTE_PATHS,
  );
}
