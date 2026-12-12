/**
 * Validate metadata-only DDIC xs:boolean element lexemes before schema coercion.
 */

import {
  assertValidBooleanAttributePaths,
  assertValidBooleanElementPaths,
} from './xml-boolean-validation';

const DOMAIN_BOOLEAN_ELEMENT_PATHS = [
  ['content', 'outputInformation', 'signExists'],
  ['content', 'outputInformation', 'lowercase'],
  ['content', 'outputInformation', 'ampmFormat'],
  ['content', 'valueInformation', 'appendExists'],
] as const;

const DATA_ELEMENT_BOOLEAN_ELEMENT_PATHS = [
  ['dataElement', 'dataTypeLengthEnabled'],
  ['dataElement', 'dataTypeDecimalsEnabled'],
  ['dataElement', 'deactivateInputHistory'],
  ['dataElement', 'changeDocument'],
  ['dataElement', 'leftToRightDirection'],
  ['dataElement', 'deactivateBIDIFiltering'],
] as const;

const TABLE_TYPE_BOOLEAN_ATTRIBUTE_PATHS = [
  { path: ['primaryKey'], attribute: 'isVisible' },
  { path: ['primaryKey'], attribute: 'isEditable' },
  { path: ['primaryKey', 'components'], attribute: 'isVisible' },
  { path: ['secondaryKeys'], attribute: 'isVisible' },
  { path: ['secondaryKeys'], attribute: 'isEditable' },
  {
    path: ['secondaryKeys', 'secondaryKey', 'components'],
    attribute: 'isVisible',
  },
] as const;

export function assertValidDomainBooleanElements(xml: string): void {
  assertValidBooleanElementPaths(
    { xml, objectLabel: 'Domain' },
    DOMAIN_BOOLEAN_ELEMENT_PATHS,
  );
}

export function assertValidDataElementBooleanElements(xml: string): void {
  assertValidBooleanElementPaths(
    { xml, objectLabel: 'Data element' },
    DATA_ELEMENT_BOOLEAN_ELEMENT_PATHS,
  );
}

export function assertValidTableTypeBooleanAttributes(xml: string): void {
  assertValidBooleanAttributePaths(
    { xml, objectLabel: 'Table type' },
    TABLE_TYPE_BOOLEAN_ATTRIBUTE_PATHS,
  );
}
