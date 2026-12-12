/**
 * Package metadata loader backed by the canonical ADT packages v1 schema.
 */

import { XMLValidator } from 'fast-xml-parser';
import { packagesContract, type Package } from '@abapify/adt-contracts';
import { assertValidPackageBooleanAttributes } from '../../../../../lib/package-boolean-validation';
import {
  localXmlName,
  namespacePreservingRootElement,
} from '../../../../../lib/xml-root';

export const PACKAGE_V1_NAMESPACE = 'http://www.sap.com/adt/packages';

export type PackageMetadata = Extract<Package, { package: unknown }>['package'];

function namespaceDeclarationAttribute(rootName: string): string {
  const separator = rootName.indexOf(':');
  if (separator < 0) return '@_xmlns';
  return `@_xmlns:${rootName.slice(0, separator)}`;
}

export function assertCanonicalPackageV1Root(xml: string): void {
  const root = namespacePreservingRootElement(xml);
  if (!root || localXmlName(root.name) !== 'package') {
    throw new Error('Package response does not contain a v1 package root');
  }
  const declaration = namespaceDeclarationAttribute(root.name);
  if (root.value[declaration] !== PACKAGE_V1_NAMESPACE) {
    throw new Error('Package response uses a foreign package namespace');
  }
}

function assertWellFormedXml(xml: string): void {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new Error(
      `Package response is not well-formed XML: ${validation.err.msg}`,
    );
  }
}

export function loadPackage(xml: string): PackageMetadata {
  assertWellFormedXml(xml);
  assertCanonicalPackageV1Root(xml);
  assertValidPackageBooleanAttributes(xml);
  const parsed = packagesContract.bodySchema.parse(xml);
  if (!('package' in parsed)) {
    throw new Error('Package response does not contain package');
  }
  if (
    typeof parsed.package.name !== 'string' ||
    parsed.package.name.trim().length === 0
  ) {
    throw new Error('Package response does not contain a name');
  }
  return parsed.package;
}
