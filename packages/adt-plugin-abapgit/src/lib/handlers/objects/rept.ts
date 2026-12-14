/**
 * PROG/PX program text-pool handler (AFF only).
 *
 * This handler is intentionally explicit-source-only: immutable payload bytes
 * must come from source-history materialization. It never reads mutable active
 * head content and never emits legacy TPOOL XML.
 */

import type { AdkProgramTextPool } from '../adk';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import { prog } from '../../../schemas/generated';
import { createHandler } from '../base';
import { encodeAffObjectName } from '../../filename-parser';

function affSegmentForTextPoolPart(part: string): string {
  switch (part) {
    case 'symbols':
      return 'texts';
    case 'selections':
      return 'selections';
    case 'headings':
      return 'headings';
    default:
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        `The PROG/PX format handler cannot map source component "${part}".`,
      );
  }
}

export const programTextPoolHandler = createHandler<
  AdkProgramTextPool,
  typeof prog
>('PROG/PX', {
  schema: prog,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_PROG',
  serializer_version: 'v1.0.0',
  supportsExplicitSources: true,

  toAbapGit: () => ({
    PROGDIR: {
      NAME: '',
      STATE: 'A',
      SUBC: '1',
      FIXPT: 'X',
      UNICODE: 'X',
    },
  }),

  serialize: async (object, ctx, options) => {
    if (options?.format !== 'aff') {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        'Program text pools support only AFF .properties output; legacy TPOOL serialization is intentionally unvalidated.',
      );
    }
    const sources = options?.sources;
    if (!sources || Object.keys(sources).length === 0) {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        'Program text pools require exact immutable explicit source selections.',
      );
    }
    const rawLanguage = object.textLanguage;
    if (!rawLanguage) {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        'Program text-pool metadata does not expose a language for the AFF filename.',
      );
    }
    const language = rawLanguage.toLowerCase();
    if (!/^[a-z]{2}$/.test(language)) {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        'Program text-pool metadata language cannot be represented in the validated AFF filename shape.',
      );
    }
    // encodeAffObjectName consumes the raw object name: ctx.getObjectName
    // already applies the legacy `#` namespace escaping, which the AFF
    // `(ns)name` form must not double-apply.
    const objectName = encodeAffObjectName(object.name);
    const files = [];
    for (const [key, source] of Object.entries(sources).sort(
      ([left], [right]) => left.localeCompare(right, 'en-US'),
    )) {
      const segment = affSegmentForTextPoolPart(key);
      files.push(
        ctx.createFile(
          `${objectName}.prog.${segment}.${language}.properties`,
          source,
        ),
      );
    }
    return files;
  },
});
