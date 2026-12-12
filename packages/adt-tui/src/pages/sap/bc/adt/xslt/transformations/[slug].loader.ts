/**
 * XSLT/Simple Transformation metadata loader backed by the canonical SAP
 * transformation schema.
 */

import {
  transformationSchema,
  type TransformationResponse,
} from '@abapify/adt-contracts';
import { assertValidTransformationBooleanAttributes } from '../../../../../../lib/transformation-boolean-validation';
import {
  localXmlName,
  namespacePreservingRootElement,
} from '../../../../../../lib/xml-root';

type ParsedTransformation = TransformationResponse['transformation'];

type TransformationType = 'XSLTProgram' | 'SimpleTransformation';

export type TransformationMetadata = Omit<
  ParsedTransformation,
  'transformationType'
> & {
  transformationType?: TransformationType;
};

function transformationTypeOf(value: unknown): TransformationType | undefined {
  if (value === undefined) return undefined;
  if (value === 'XSLTProgram' || value === 'SimpleTransformation') {
    return value;
  }
  throw new Error(
    'Transformation response contains an invalid transformationType',
  );
}

const TRANSFORMATION_NAMESPACE = 'http://www.sap.com/adt/transformation';

function assertTransformationRoot(xml: string): void {
  const root = namespacePreservingRootElement(xml);
  if (!root || localXmlName(root.name) !== 'transformation') {
    throw new Error('Transformation response has an invalid root element');
  }

  const separator = root.name.indexOf(':');
  const namespaceAttribute =
    separator === -1 ? '@_xmlns' : `@_xmlns:${root.name.slice(0, separator)}`;
  if (root.value[namespaceAttribute] !== TRANSFORMATION_NAMESPACE) {
    throw new Error('Transformation response has an invalid root namespace');
  }
}

export function loadTransformation(xml: string): TransformationMetadata {
  assertTransformationRoot(xml);
  assertValidTransformationBooleanAttributes(xml);
  const parsed = transformationSchema.parse(xml);
  if (!('transformation' in parsed)) {
    throw new Error('Transformation response does not contain transformation');
  }
  const object = parsed.transformation;
  if (typeof object.name !== 'string' || object.name.trim().length === 0) {
    throw new Error('Transformation response does not contain a name');
  }
  const transformationType = transformationTypeOf(object.transformationType);
  return { ...object, transformationType };
}
