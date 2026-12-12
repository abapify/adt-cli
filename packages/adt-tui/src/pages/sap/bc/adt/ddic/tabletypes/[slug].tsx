/**
 * Typed read-only DDIC table type page.
 */

import * as React from 'react';
import { Text } from 'ink';
import { asArray, objectFields, stableRowKeys, yesNo } from '../../_shared';
import { createMetadataPage } from '../../_metadata-page';
import { loadTableType, type TableTypeMetadata } from './[slug].loader';

type RowKeyFactory = ReturnType<typeof stableRowKeys>;
type KeyComponents = NonNullable<TableTypeMetadata['primaryKey']['components']>;
type KeyComponent = NonNullable<KeyComponents['component']>[number];
type SecondaryKey = NonNullable<
  TableTypeMetadata['secondaryKeys']['secondaryKey']
>[number];

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined;
}

function metadataRows(tableType: TableTypeMetadata): Array<[string, unknown]> {
  const rowType = objectFields(tableType.rowType);
  const builtInType = objectFields(rowType.builtInType);
  const primaryKey = objectFields(tableType.primaryKey);
  const primaryComponents = objectFields(primaryKey.components);
  const secondaryKeys = objectFields(tableType.secondaryKeys);
  return [
    ['Row Type Kind', nonEmpty(rowType.typeKind)],
    ['Row Type Name', nonEmpty(rowType.typeName)],
    ['Built-in Data Type', nonEmpty(builtInType.dataType)],
    ['Built-in Length', builtInType.length],
    ['Built-in Decimals', builtInType.decimals],
    ['Range Type', nonEmpty(rowType.rangeType)],
    ['Initial Row Count', tableType.initialRowCount],
    ['Access Type', nonEmpty(tableType.accessType)],
    ['Primary Key Definition', nonEmpty(primaryKey.definition)],
    ['Primary Key Kind', nonEmpty(primaryKey.kind)],
    ['Primary Key Alias', nonEmpty(primaryKey.alias)],
    ['Primary Key Visible', yesNo(primaryKey.isVisible)],
    ['Primary Key Editable', yesNo(primaryKey.isEditable)],
    ['Primary Components Visible', yesNo(primaryComponents.isVisible)],
    ['Secondary Keys Allowed', nonEmpty(secondaryKeys.allowed)],
    ['Secondary Keys Visible', yesNo(secondaryKeys.isVisible)],
    ['Secondary Keys Editable', yesNo(secondaryKeys.isEditable)],
  ];
}

function componentRows(
  components: Partial<KeyComponents> | undefined,
  ownerParts: readonly unknown[],
  keyFor: RowKeyFactory,
  indent: string,
): React.ReactNode[] {
  return asArray(objectFields(components).component)
    .map((component: KeyComponent) => nonEmpty(component.name))
    .filter((name): name is string => name !== undefined)
    .map((name) => (
      <Text key={keyFor('key-component', [...ownerParts, name])}>
        {indent}Component: {name}
      </Text>
    ));
}

function primaryKeyWindowRows(
  tableType: TableTypeMetadata,
  keyFor: RowKeyFactory,
): React.ReactNode[] {
  const primaryKey = objectFields(tableType.primaryKey);
  const components = objectFields(primaryKey.components);
  const ownerParts = [
    'primary',
    primaryKey.definition,
    primaryKey.kind,
    primaryKey.alias,
  ];
  const rows = componentRows(components, ownerParts, keyFor, '  ');
  if (rows.length === 0) return [];
  return [
    <Text
      key="primary-key-components-heading"
      color="yellow"
    >
      Primary Key Components:
    </Text>,
    ...rows,
  ];
}

function secondaryKeyIdentity(key: SecondaryKey): readonly unknown[] {
  const components = objectFields(key.components);
  return [
    key.identifier,
    key.access,
    key.definition,
    key.description,
    key.language,
    components.isVisible,
    asArray(components.component).length,
  ];
}

function secondaryKeyDetails(key: SecondaryKey): Array<[string, string]> {
  const components = objectFields(key.components);
  return [
    ['Access', nonEmpty(key.access)],
    ['Definition', nonEmpty(key.definition)],
    ['Description', nonEmpty(key.description)],
    ['Language', nonEmpty(key.language)],
    ['Components Visible', yesNo(components.isVisible)],
  ].filter((detail): detail is [string, string] => detail[1] !== undefined);
}

function secondaryKeyDetailRows(
  key: SecondaryKey,
  identity: readonly unknown[],
  keyFor: RowKeyFactory,
): React.ReactNode[] {
  return secondaryKeyDetails(key).map(([label, value]) => (
    <Text key={keyFor('secondary-key-detail', [...identity, label, value])}>
      {'    '}
      {label}: {value}
    </Text>
  ));
}

function hasSecondaryKeyRows(
  identifier: string | undefined,
  detailRows: React.ReactNode[],
  keyComponents: React.ReactNode[],
): boolean {
  if (identifier !== undefined) return true;
  if (detailRows.length > 0) return true;
  return keyComponents.length > 0;
}

function rowsForSecondaryKey(
  key: SecondaryKey,
  keyFor: RowKeyFactory,
): React.ReactNode[] {
  const identity = secondaryKeyIdentity(key);
  const components = objectFields(key.components);
  const detailRows = secondaryKeyDetailRows(key, identity, keyFor);
  const keyComponents = componentRows(
    components,
    ['secondary', ...identity],
    keyFor,
    '      ',
  );
  const identifier = nonEmpty(key.identifier);
  if (!hasSecondaryKeyRows(identifier, detailRows, keyComponents)) {
    return [];
  }
  return [
    <Text key={keyFor('secondary-key', identity)}>
      {'  '}Secondary Key{identifier ? `: ${identifier}` : ''}
    </Text>,
    ...detailRows,
    ...keyComponents,
  ];
}

function secondaryKeyWindowRows(
  tableType: TableTypeMetadata,
  keyFor: RowKeyFactory,
): React.ReactNode[] {
  const secondaryKeys = objectFields(tableType.secondaryKeys);
  const rows = asArray(secondaryKeys.secondaryKey).flatMap((key) =>
    rowsForSecondaryKey(key, keyFor),
  );
  if (rows.length === 0) return [];
  return [
    <Text
      key="secondary-keys-heading"
      color="yellow"
    >
      Secondary Keys:
    </Text>,
    ...rows,
  ];
}

function keyWindowRows(tableType: TableTypeMetadata): React.ReactNode[] {
  const keyFor = stableRowKeys();
  return [
    ...primaryKeyWindowRows(tableType, keyFor),
    ...secondaryKeyWindowRows(tableType, keyFor),
  ];
}

export const tableTypePage = createMetadataPage({
  objectLabel: 'Table Type',
  icon: '▤',
  color: 'blue',
  footer: '[o] raw body | [e] Eclipse ADT | read-only table type metadata',
  load: loadTableType,
  extraRows: metadataRows,
  extraWindowRows: keyWindowRows,
});

export default tableTypePage;
