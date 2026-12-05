/**
 * FUGR (function group) handler for gCTS / AFF format.
 *
 * Projects ADK function group data to the AFF fugr-v1.json schema shape:
 *
 *   {
 *     formatVersion: "1",
 *     header: { description, originalLanguage, abapLanguageVersion? },
 *     fixPointArithmetic: boolean (required),
 *     status?
 *   }
 *
 * AFF's FUGR representation nests function modules under the group
 * directory. This handler emits the group metadata plus per-function-module
 * files when function module data is available (LIMU naming keeps the
 * submodule files inside the parent's namespace):
 *   <parent>.fugr.<fmname>.func.json — FM metadata (func-v1.json schema)
 *   <parent>.fugr.<fmname>.func.abap — FM source
 */

import { AdkFunctionGroup } from '@abapify/adk';
import { createHandler, type GctsExtraFile } from '../base';
import { affName } from '../../format/filename';
import type { FugrAff } from '../../../schemas/generated';

type FmDescriptor = {
  name: string;
  description?: string;
  processingType?: string;
  includeNumber?: string;
  source?: string;
};

type FugrLike = {
  name: string;
  description?: string;
  dataSync?: Record<string, unknown>;
  functionModules?: FmDescriptor[];
  getSource?: () => Promise<string> | string;
};

function buildFuncMetadata(fm: FmDescriptor): string {
  const meta: Record<string, unknown> = {
    formatVersion: '1',
    header: {
      description: fm.description ?? fm.name ?? '',
    },
    processingType: fm.processingType ?? 'normal',
    includeNumber: fm.includeNumber ?? '0000',
  };
  return JSON.stringify(meta, null, 2) + '\n';
}

export const functionGroupHandler = createHandler(AdkFunctionGroup, {
  toMetadata(fugr: FugrLike): FugrAff {
    const data = (fugr.dataSync ?? {}) as Record<string, unknown>;
    const lang = (
      (data.language as string) ??
      (data.masterLanguage as string) ??
      ''
    ).toLowerCase();
    return {
      formatVersion: '1',
      header: {
        description: fugr.description ?? '',
        originalLanguage: lang,
      },
      fixPointArithmetic: data.fixPointArithmetic === true,
    };
  },

  // AFF FUGR has no suffix-less main source file; sources live in REPS
  // includes and FUNC sub-objects. Emit a staged main only when a legacy
  // input supplied one, and never trigger a lazy ADT read during export.
  getSource: (fugr: FugrLike) =>
    (fugr as { _pendingSource?: string })._pendingSource ?? '',

  getExtraFiles(fugr: FugrLike): GctsExtraFile[] {
    const fms = fugr.functionModules ?? [];
    const files: GctsExtraFile[] = [];
    // LIMU naming: `{parent}.{ptype}.{sub}.{stype}.{ext}` — the parent
    // prefix keeps the file inside the FUGR object's namespace so the
    // deserializer's suffix routing can re-attach it.
    const parent = affName(fugr.name ?? '');
    for (const fm of fms) {
      const fmName = affName(fm.name);
      files.push({
        path: `${parent}.fugr.${fmName}.func.json`,
        content: buildFuncMetadata(fm),
      });
      if (fm.source) {
        files.push({
          path: `${parent}.fugr.${fmName}.func.abap`,
          content: fm.source,
        });
      }
    }
    return files;
  },

  fromMetadata: (meta: FugrAff) => ({
    name: '',
    description: meta.header.description,
    language: meta.header.originalLanguage?.toUpperCase(),
    masterLanguage: meta.header.originalLanguage?.toUpperCase(),
    fixPointArithmetic: meta.fixPointArithmetic,
  }),
});
