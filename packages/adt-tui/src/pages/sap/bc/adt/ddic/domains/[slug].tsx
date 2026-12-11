/**
 * Typed read-only DDIC domain page.
 */

import * as React from 'react';
import { Text } from 'ink';
import { asArray, objectFields, yesNo } from '../../_shared';
import { createDdicMetadataPage } from '../_metadata-page';
import { loadDomain, type DomainMetadata } from './[slug].loader';

function metadataRows(domain: DomainMetadata): Array<[string, unknown]> {
  const content = objectFields(domain.content);
  const typeInformation = objectFields(content.typeInformation);
  const outputInformation = objectFields(content.outputInformation);
  const valueInformation = objectFields(content.valueInformation);
  const valueTableRef = objectFields(valueInformation.valueTableRef);
  return [
    ['Data Type', typeInformation.datatype],
    ['Data Length', typeInformation.length],
    ['Decimals', typeInformation.decimals],
    ['Output Length', outputInformation.length],
    ['Output Style', outputInformation.style],
    ['Conversion Exit', outputInformation.conversionExit],
    ['Sign Exists', yesNo(outputInformation.signExists)],
    ['Lowercase', yesNo(outputInformation.lowercase)],
    ['AM/PM Format', yesNo(outputInformation.ampmFormat)],
    ['Value Table', valueTableRef.name],
    ['Append Exists', yesNo(valueInformation.appendExists)],
  ];
}

function fixedValueRows(domain: DomainMetadata): React.ReactNode[] {
  const content = objectFields(domain.content);
  const valueInformation = objectFields(content.valueInformation);
  const fixValues = objectFields(valueInformation.fixValues);
  return asArray(fixValues.fixValue).map((fixValue) => (
    <Text key={`fix-value-${fixValue.position}`}>
      {' '}
      {fixValue.position}: {fixValue.low}
      {fixValue.high ? `–${fixValue.high}` : ''}{' '}
      <Text dimColor>{fixValue.text || '(empty)'}</Text>
    </Text>
  ));
}

function detailWindowRows(domain: DomainMetadata): React.ReactNode[] {
  const rows = fixedValueRows(domain);
  if (rows.length === 0) return [];
  return [
    <Text
      key="fixed-values-heading"
      color="yellow"
    >
      Fixed Values:
    </Text>,
    ...rows,
  ];
}

export const domainPage = createDdicMetadataPage({
  objectLabel: 'Domain',
  icon: '🔤',
  color: 'magenta',
  footer: '[o] raw body | [e] Eclipse ADT | read-only domain navigation',
  load: loadDomain,
  extraRows: metadataRows,
  extraWindowRows: detailWindowRows,
});

export default domainPage;
