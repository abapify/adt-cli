/**
 * XSLT/Simple Transformation metadata loader backed by the canonical SAP
 * transformation schema.
 */

import {
  transformationSchema,
  type TransformationResponse,
} from '@abapify/adt-contracts';
import { assertValidTransformationBooleanAttributes } from '../../../../../../lib/transformation-boolean-validation';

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

export function loadTransformation(xml: string): TransformationMetadata {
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
