/**
 * Program metadata loader backed by the canonical ADT program schema.
 */

import { programsSchema, type ProgramResponse } from '@abapify/adt-contracts';

export type ProgramMetadata = Extract<
  ProgramResponse,
  { abapProgram: unknown }
>['abapProgram'];

export function loadProgram(xml: string): ProgramMetadata {
  const parsed = programsSchema.parse(xml);
  if (!('abapProgram' in parsed)) {
    throw new Error('Program metadata response does not contain abapProgram');
  }
  if (
    typeof parsed.abapProgram.name !== 'string' ||
    parsed.abapProgram.name.trim().length === 0
  ) {
    throw new Error('Program metadata response does not contain a name');
  }
  return parsed.abapProgram;
}
