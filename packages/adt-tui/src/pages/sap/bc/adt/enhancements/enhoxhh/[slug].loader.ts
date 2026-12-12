/**
 * ENHO/XHH enhancement implementation metadata loader backed by the existing
 * typed enhancement implementation envelope schema.
 */

import { enhoxhhContract, type BadiResponse } from '@abapify/adt-contracts';
import {
  localXmlName,
  namespacePreservingRootElement,
} from '../../../../../../lib/xml-root';

const ENHANCEMENT_IMPLEMENTATION_NAMESPACE =
  'http://www.sap.com/adt/abapsource/enhancements';
const ENHANCEMENT_IMPLEMENTATION_TYPE = 'ENHO/XHH';

export type EnhancementImplementationMetadata = Extract<
  BadiResponse,
  { enhancementImplementation: unknown }
>['enhancementImplementation'];

function namespaceDeclarationAttribute(rootName: string): string {
  const separator = rootName.indexOf(':');
  if (separator < 0) return '@_xmlns';
  return `@_xmlns:${rootName.slice(0, separator)}`;
}

function assertCanonicalEnhancementImplementationRoot(xml: string): void {
  const root = namespacePreservingRootElement(xml);
  if (!root || localXmlName(root.name) !== 'enhancementImplementation') {
    throw new Error(
      'Enhancement implementation response has an invalid root element',
    );
  }

  const declaration = namespaceDeclarationAttribute(root.name);
  if (root.value[declaration] !== ENHANCEMENT_IMPLEMENTATION_NAMESPACE) {
    throw new Error(
      'Enhancement implementation response has an invalid root namespace',
    );
  }
}

export function loadEnhancementImplementation(
  xml: string,
): EnhancementImplementationMetadata {
  assertCanonicalEnhancementImplementationRoot(xml);
  const parsed = enhoxhhContract.bodySchema.parse(xml);
  if (!('enhancementImplementation' in parsed)) {
    throw new Error(
      'Enhancement implementation response does not contain enhancementImplementation',
    );
  }
  const object = parsed.enhancementImplementation;
  if (typeof object.name !== 'string' || object.name.trim().length === 0) {
    throw new Error(
      'Enhancement implementation response does not contain a name',
    );
  }
  if (object.type !== ENHANCEMENT_IMPLEMENTATION_TYPE) {
    throw new Error(
      'Enhancement implementation response is not exactly ENHO/XHH',
    );
  }
  return object;
}
