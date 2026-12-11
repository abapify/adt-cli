/**
 * Typed read-only DDIC data element page.
 */

import { objectFields, yesNo } from '../../_shared';
import { createDdicMetadataPage } from '../_metadata-page';
import { loadDataElement, type DataElementMetadata } from './[slug].loader';

function metadataRows(object: DataElementMetadata): Array<[string, unknown]> {
  const dataElement = objectFields(object.dataElement);
  return [
    ['Type Kind', dataElement.typeKind],
    ['Type Name', dataElement.typeName],
    ['Data Type', dataElement.dataType],
    ['Data Type Length', dataElement.dataTypeLength],
    ['Length Editable', yesNo(dataElement.dataTypeLengthEnabled)],
    ['Data Type Decimals', dataElement.dataTypeDecimals],
    ['Decimals Editable', yesNo(dataElement.dataTypeDecimalsEnabled)],
    ['Short Label', dataElement.shortFieldLabel],
    ['Medium Label', dataElement.mediumFieldLabel],
    ['Long Label', dataElement.longFieldLabel],
    ['Heading Label', dataElement.headingFieldLabel],
    ['Search Help', dataElement.searchHelp],
    ['Search Help Parameter', dataElement.searchHelpParameter],
    ['Set/Get Parameter', dataElement.setGetParameter],
    ['Default Component', dataElement.defaultComponentName],
    ['Input History Off', yesNo(dataElement.deactivateInputHistory)],
    ['Change Document', yesNo(dataElement.changeDocument)],
    ['Left-to-right', yesNo(dataElement.leftToRightDirection)],
    ['BIDI Filtering Off', yesNo(dataElement.deactivateBIDIFiltering)],
    ['Documentation Status', dataElement.documentationStatus],
  ];
}

export const dataElementPage = createDdicMetadataPage({
  objectLabel: 'Data Element',
  icon: '🧾',
  color: 'yellow',
  footer: '[o] raw body | [e] Eclipse ADT | read-only data element navigation',
  load: loadDataElement,
  extraRows: metadataRows,
});

export default dataElementPage;
