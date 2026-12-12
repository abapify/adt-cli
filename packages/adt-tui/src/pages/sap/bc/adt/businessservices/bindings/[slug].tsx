/**
 * Typed read-only RAP service binding page.
 */

import * as React from 'react';
import { Text } from 'ink';
import { objectFields, yesNo } from '../../_shared';
import { createMetadataPage } from '../../_metadata-page';
import {
  loadServiceBinding,
  type ServiceBindingMetadata,
} from './[slug].loader';

interface ObjectReference {
  uri?: string;
  name?: string;
  type?: string;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined;
}

function referenceText(ref: ObjectReference | undefined): string | undefined {
  if (!ref) return undefined;
  return nonEmpty(ref.name) ?? nonEmpty(ref.uri);
}

function metadataRows(
  serviceBinding: ServiceBindingMetadata,
): Array<[string, unknown]> {
  const serviceDefinition = objectFields(serviceBinding.serviceDefinition);
  const binding = objectFields(serviceBinding.binding);
  const implementation = objectFields(binding.implementation);
  return [
    ['Contract', serviceBinding.contract],
    ['Release Supported', yesNo(serviceBinding.releaseSupported)],
    ['Published', yesNo(serviceBinding.published)],
    ['Repair', yesNo(serviceBinding.repair)],
    ['Binding Created', yesNo(serviceBinding.bindingCreated)],
    ['Service Definition', referenceText(serviceDefinition)],
    ['Service Definition Type', nonEmpty(serviceDefinition.type)],
    ['Binding Type', binding.type],
    ['Binding Version', binding.version],
    ['Binding Category', binding.category],
    ['Implementation', referenceText(implementation)],
    ['Implementation Type', nonEmpty(implementation.type)],
  ];
}

function stableRowKeys(): (kind: string, parts: readonly unknown[]) => string {
  const occurrences = new Map<string, number>();
  return (kind, parts) => {
    const identity = JSON.stringify([
      kind,
      ...parts.map((part) => (part === undefined ? null : part)),
    ]);
    const occurrence = (occurrences.get(identity) ?? 0) + 1;
    occurrences.set(identity, occurrence);
    return `${identity}#${occurrence}`;
  };
}

type ServiceBindingService = ServiceBindingMetadata['services'][number];
type ServiceBindingContent = ServiceBindingService['content'][number];
type RowKeyFactory = ReturnType<typeof stableRowKeys>;

function contentDetails(content: ServiceBindingContent): string[] {
  const serviceDefinition = objectFields(content.serviceDefinition);
  const version = nonEmpty(content.version);
  const releaseState = nonEmpty(content.releaseState);
  const definition = referenceText(serviceDefinition);
  return [
    version ? `Version: ${version}` : undefined,
    releaseState ? `Release State: ${releaseState}` : undefined,
    definition ? `Service Definition: ${definition}` : undefined,
  ].filter((detail): detail is string => detail !== undefined);
}

function serviceContentRow(
  service: ServiceBindingService,
  content: ServiceBindingContent,
  keyFor: RowKeyFactory,
): React.ReactElement | null {
  const serviceDefinition = objectFields(content.serviceDefinition);
  const details = contentDetails(content);
  if (details.length === 0) return null;
  return (
    <Text
      key={keyFor('service-content', [
        service.name,
        content.version,
        content.minorVersion,
        content.patchVersion,
        content.buildVersion,
        content.releaseState,
        serviceDefinition.name,
        serviceDefinition.uri,
        serviceDefinition.type,
      ])}
    >
      {'  '}
      {details.join(' · ')}
    </Text>
  );
}

function rowsForService(
  service: ServiceBindingService,
  keyFor: RowKeyFactory,
): React.ReactNode[] {
  const serviceName = nonEmpty(service.name);
  const contentRows = service.content
    .map((content) => serviceContentRow(service, content, keyFor))
    .filter((row): row is React.ReactElement => row !== null);
  if (!serviceName) return contentRows;
  return [
    <Text key={keyFor('service', [service.name])}>
      {' '}
      Service: {serviceName}
    </Text>,
    ...contentRows,
  ];
}

function serviceWindowRows(
  serviceBinding: ServiceBindingMetadata,
): React.ReactNode[] {
  const services = serviceBinding.services;
  if (services.length === 0) return [];

  const keyFor = stableRowKeys();
  return [
    <Text
      key="services-heading"
      color="yellow"
    >
      Services:
    </Text>,
    ...services.flatMap((service) => rowsForService(service, keyFor)),
  ];
}

export const serviceBindingPage = createMetadataPage({
  objectLabel: 'Service Binding',
  icon: '🔗',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only service binding metadata',
  load: loadServiceBinding,
  extraRows: metadataRows,
  extraWindowRows: serviceWindowRows,
});

export default serviceBindingPage;
