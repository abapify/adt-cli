/**
 * Validate package v1 xs:boolean attribute lexemes before schema coercion.
 */

import { assertValidBooleanAttributePaths } from './xml-boolean-validation';

const PACKAGE_BOOLEAN_ATTRIBUTE_PATHS = [
  { path: ['attributes'], attribute: 'isPackageTypeEditable' },
  { path: ['attributes'], attribute: 'isAddingObjectsAllowed' },
  { path: ['attributes'], attribute: 'isAddingObjectsAllowedEditable' },
  { path: ['attributes'], attribute: 'isEncapsulated' },
  { path: ['attributes'], attribute: 'isEncapsulationEditable' },
  { path: ['attributes'], attribute: 'isEncapsulationVisible' },
  { path: ['attributes'], attribute: 'recordChanges' },
  { path: ['attributes'], attribute: 'isRecordChangesEditable' },
  { path: ['attributes'], attribute: 'isSwitchVisible' },
  { path: ['attributes'], attribute: 'isLanguageVersionEditable' },
  { path: ['attributes'], attribute: 'isLanguageVersionVisible' },
  { path: ['extensionAlias'], attribute: 'isVisible' },
  { path: ['extensionAlias'], attribute: 'isEditable' },
  { path: ['applicationComponent'], attribute: 'isVisible' },
  { path: ['applicationComponent'], attribute: 'isEditable' },
  { path: ['transport', 'softwareComponent'], attribute: 'isVisible' },
  { path: ['transport', 'softwareComponent'], attribute: 'isEditable' },
  { path: ['transport', 'transportLayer'], attribute: 'isVisible' },
  { path: ['transport', 'transportLayer'], attribute: 'isEditable' },
  { path: ['translation'], attribute: 'isVisible' },
  { path: ['useAccesses'], attribute: 'isVisible' },
  { path: ['packageInterfaces'], attribute: 'isVisible' },
] as const;

export function assertValidPackageBooleanAttributes(xml: string): void {
  assertValidBooleanAttributePaths(
    { xml, objectLabel: 'Package' },
    PACKAGE_BOOLEAN_ATTRIBUTE_PATHS,
  );
}
