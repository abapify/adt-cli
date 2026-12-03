/**
 * Read-only ADT text element contracts.
 *
 * Endpoint: /sap/bc/adt/textelements/programs
 * This slice intentionally exposes no lock, write, activation, or deletion surface.
 */

import { http } from '../../base';
import { textelements, type InferTypedSchema } from '../../schemas';

export type ProgramTextElementsResponse = InferTypedSchema<typeof textelements>;

const metadataMediaType = 'application/vnd.sap.adt.textelements.v1+xml';

export const textElementPartMediaTypes = {
  symbols: 'application/vnd.sap.adt.textelements.symbols.v1',
  selections: 'application/vnd.sap.adt.textelements.selections.v1',
  headings: 'application/vnd.sap.adt.textelements.headings.v1',
} as const;

export type TextElementPart = keyof typeof textElementPartMediaTypes;

function mediaTypeForPart(part: TextElementPart): string {
  switch (part) {
    case 'symbols':
      return textElementPartMediaTypes.symbols;
    case 'selections':
      return textElementPartMediaTypes.selections;
    case 'headings':
      return textElementPartMediaTypes.headings;
  }
}

function encodedName(name: string): string {
  return encodeURIComponent(name.toLowerCase());
}

function sourcePart(basePath: string, part: TextElementPart) {
  return {
    get: (name: string) =>
      http.get(`${basePath}/${encodedName(name)}/source/${part}`, {
        responses: { 200: undefined as unknown as string },
        headers: { Accept: mediaTypeForPart(part) },
      }),
  };
}

const programsBasePath = '/sap/bc/adt/textelements/programs';

/** Read-only program text-pool contract. */
export const programTextElementsContract = {
  get: (name: string) =>
    http.get(`${programsBasePath}/${encodedName(name)}`, {
      responses: { 200: textelements },
      headers: { Accept: metadataMediaType },
    }),
  source: {
    symbols: sourcePart(programsBasePath, 'symbols'),
    selections: sourcePart(programsBasePath, 'selections'),
    headings: sourcePart(programsBasePath, 'headings'),
  },
} as const;

export type ProgramTextElementsContract = typeof programTextElementsContract;

export interface TextElementsContract {
  programs: ProgramTextElementsContract;
}

export const textelementsContract: TextElementsContract = {
  programs: programTextElementsContract,
};
