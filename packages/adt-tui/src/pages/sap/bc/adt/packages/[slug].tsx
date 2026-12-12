/**
 * Typed read-only ABAP package (DEVC) metadata page.
 */

import * as React from 'react';
import { Text } from 'ink';
import type { MenuItem, PageProps, PageResult } from '../../../../../lib/types';
import {
  addLinkMenuItem,
  asArray,
  metadataFields,
  objectFields,
  stableRowKeys,
  yesNo,
} from '../_shared';
import { createMetadataPage } from '../_metadata-page';
import { loadPackage, type PackageMetadata } from './[slug].loader';

interface ObjectReferenceLike {
  uri?: string | undefined;
  type?: string | undefined;
  name?: string | undefined;
  description?: string | undefined;
}

function nonEmptyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function referenceText(
  ref: ObjectReferenceLike | undefined,
): string | undefined {
  if (!ref) return undefined;
  const name = nonEmptyText(ref.name);
  const description = nonEmptyText(ref.description);
  if (name && description) return `${name} — ${description}`;
  return name ?? description;
}

function packageMetadataRows(pkg: PackageMetadata): Array<[string, unknown]> {
  const attributes = objectFields(pkg.attributes);
  const applicationComponent = objectFields(pkg.applicationComponent);
  const transport = objectFields(pkg.transport);
  const translation = objectFields(pkg.translation);
  return [
    ['Package Type', nonEmptyText(attributes.packageType)],
    ['Adding Objects Allowed', yesNo(attributes.isAddingObjectsAllowed)],
    ['Encapsulated', yesNo(attributes.isEncapsulated)],
    ['Record Changes', yesNo(attributes.recordChanges)],
    ['Package Language Version', nonEmptyText(attributes.languageVersion)],
    ['Superpackage', referenceText(objectFields(pkg.superPackage))],
    ['Extension Alias', referenceText(objectFields(pkg.extensionAlias))],
    ['Application Component', referenceText(applicationComponent)],
    [
      'Software Component',
      referenceText(objectFields(transport.softwareComponent)),
    ],
    ['Transport Layer', referenceText(objectFields(transport.transportLayer))],
    [
      'Translation Relevance',
      referenceText({
        name: nonEmptyText(translation.relevance),
        description: nonEmptyText(translation.relevanceDescription),
      }),
    ],
  ];
}

function editorControlRows(pkg: PackageMetadata): React.ReactNode[] {
  const attributes = objectFields(pkg.attributes);
  const applicationComponent = objectFields(pkg.applicationComponent);
  const extensionAlias = objectFields(pkg.extensionAlias);
  const transport = objectFields(pkg.transport);
  const softwareComponent = objectFields(transport.softwareComponent);
  const transportLayer = objectFields(transport.transportLayer);
  const translation = objectFields(pkg.translation);
  const useAccesses = objectFields(pkg.useAccesses);
  const packageInterfaces = objectFields(pkg.packageInterfaces);
  const rows = metadataFields([
    ['Package Type Editable', yesNo(attributes.isPackageTypeEditable)],
    [
      'Adding Objects Allowed Editable',
      yesNo(attributes.isAddingObjectsAllowedEditable),
    ],
    ['Encapsulation Editable', yesNo(attributes.isEncapsulationEditable)],
    ['Encapsulation Visible', yesNo(attributes.isEncapsulationVisible)],
    ['Record Changes Editable', yesNo(attributes.isRecordChangesEditable)],
    ['Switch Visible', yesNo(attributes.isSwitchVisible)],
    ['Language Version Visible', yesNo(attributes.isLanguageVersionVisible)],
    ['Language Version Editable', yesNo(attributes.isLanguageVersionEditable)],
    ['Application Component Visible', yesNo(applicationComponent.isVisible)],
    ['Application Component Editable', yesNo(applicationComponent.isEditable)],
    ['Extension Alias Visible', yesNo(extensionAlias.isVisible)],
    ['Extension Alias Editable', yesNo(extensionAlias.isEditable)],
    ['Software Component Visible', yesNo(softwareComponent.isVisible)],
    ['Software Component Editable', yesNo(softwareComponent.isEditable)],
    ['Transport Layer Visible', yesNo(transportLayer.isVisible)],
    ['Transport Layer Editable', yesNo(transportLayer.isEditable)],
    ['Translation Relevance Visible', yesNo(translation.isVisible)],
    ['Use Accesses Visible', yesNo(useAccesses.isVisible)],
    ['Package Interfaces Visible', yesNo(packageInterfaces.isVisible)],
  ]);
  if (rows.length === 0) return [];
  return [
    <Text
      key="editor-controls-heading"
      color="yellow"
    >
      Editor visibility/editability controls:
    </Text>,
    ...rows,
  ];
}

function referenceRow(
  key: string,
  label: string,
  ref: ObjectReferenceLike,
): React.ReactNode {
  const details = [nonEmptyText(ref.type), nonEmptyText(ref.description)]
    .filter((value) => value !== undefined)
    .join(' · ');
  return (
    <Text key={key}>
      {' '}
      {label} {details ? <Text dimColor>{details}</Text> : null}
    </Text>
  );
}

function objectReferenceRows(
  refs: ObjectReferenceLike[],
  kind: string,
): React.ReactNode[] {
  const keyFor = stableRowKeys();
  return refs.flatMap((ref) => {
    const label = nonEmptyText(ref.name) ?? nonEmptyText(ref.uri);
    if (!label) return [];
    return [
      referenceRow(keyFor(kind, [ref.uri, ref.name, ref.type]), label, ref),
    ];
  });
}

function subpackageRows(pkg: PackageMetadata): React.ReactNode[] {
  return objectReferenceRows(
    asArray(objectFields(pkg.subPackages).packageRef),
    'subpackage',
  );
}

function packageInterfaceRows(pkg: PackageMetadata): React.ReactNode[] {
  return objectReferenceRows(
    asArray(objectFields(pkg.packageInterfaces).packageInterfaceRef),
    'package-interface',
  );
}

function useAccessRows(pkg: PackageMetadata): React.ReactNode[] {
  const keyFor = stableRowKeys();
  return asArray(objectFields(pkg.useAccesses).useAccess).flatMap(
    (useAccess) => {
      const interfaceRef = objectFields(useAccess.packageInterfaceRef);
      const packageRef = objectFields(useAccess.packageRef);
      const interfaceName =
        nonEmptyText(interfaceRef.name) ?? nonEmptyText(interfaceRef.uri);
      const packageName =
        nonEmptyText(packageRef.name) ?? nonEmptyText(packageRef.uri);
      if (!interfaceName || !packageName) return [];
      const severity = nonEmptyText(useAccess.severity);
      return [
        <Text
          key={keyFor('use-access', [
            interfaceRef.uri,
            interfaceRef.name,
            packageRef.uri,
            packageRef.name,
            severity,
          ])}
        >
          {' '}
          {interfaceName} → {packageName}{' '}
          {severity ? <Text dimColor>severity: {severity}</Text> : null}
        </Text>,
      ];
    },
  );
}

function withHeading(
  key: string,
  heading: string,
  rows: React.ReactNode[],
): React.ReactNode[] {
  if (rows.length === 0) return [];
  return [
    <Text
      key={key}
      color="yellow"
    >
      {heading}
    </Text>,
    ...rows,
  ];
}

function packageWindowRows(pkg: PackageMetadata): React.ReactNode[] {
  return [
    ...editorControlRows(pkg),
    ...withHeading(
      'package-interfaces-heading',
      'Package Interfaces:',
      packageInterfaceRows(pkg),
    ),
    ...withHeading('use-accesses-heading', 'Use Accesses:', useAccessRows(pkg)),
    ...withHeading('subpackages-heading', 'Subpackages:', subpackageRows(pkg)),
  ];
}

function subpackageHref(ref: ObjectReferenceLike): string | undefined {
  const uri = nonEmptyText(ref.uri);
  if (uri) return uri;
  const name = nonEmptyText(ref.name);
  return name ? `/sap/bc/adt/packages/${encodeURIComponent(name)}` : undefined;
}

function addSubpackageMenuItems(
  menu: MenuItem[],
  seen: Set<string>,
  url: string,
  pkg: PackageMetadata,
): void {
  for (const ref of asArray(objectFields(pkg.subPackages).packageRef)) {
    const href = subpackageHref(ref);
    if (!href) continue;
    addLinkMenuItem({
      menu,
      seen,
      url,
      href,
      label: `Subpackage: ${nonEmptyText(ref.name) ?? href}`,
      icon: '📦',
      info: nonEmptyText(ref.description),
    });
  }
}

const typedPackagePage = createMetadataPage({
  objectLabel: 'Package',
  icon: '📦',
  color: 'cyan',
  footer: '[o] raw body | [e] Eclipse ADT | read-only package navigation',
  load: loadPackage,
  extraRows: packageMetadataRows,
  extraWindowRows: packageWindowRows,
  extraMenuItems: addSubpackageMenuItems,
});

function isPackageTreeControlUrl(url: string): boolean {
  const pathname = url.split('?')[0];
  const segment = pathname.slice(pathname.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(segment) === '$tree';
  } catch {
    return segment === '$tree';
  }
}

export function packagePage(props: PageProps): PageResult | null {
  if (isPackageTreeControlUrl(props.url)) return null;
  return typedPackagePage(props);
}

export default packagePage;
