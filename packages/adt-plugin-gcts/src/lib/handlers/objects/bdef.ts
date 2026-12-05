/**
 * BDEF (RAP behavior definition) handler for gCTS / AFF format.
 *
 * Source-driven: emits `<name>.bdef.abdl` (source) + `<name>.bdef.json`
 * (metadata per bdef-v1.json schema).
 *
 *   {
 *     formatVersion: "1",
 *     header: { description, originalLanguage, abapLanguageVersion? },
 *     extendedBehaviorDefintion?: { name?: string }
 *   }
 */

import { createHandler, primarySource } from '../base';
import { payloadOf } from '../../aff/generic';
import type { BdefAff } from '../../../schemas/generated';

type BdefLike = {
  name: string;
  description?: string;
  originalLanguage?: string;
  abapLanguageVersion?: string;
  getSource?: () => Promise<string> | string;
};

export const behaviorDefinitionHandler = createHandler('BDEF', {
  toMetadata(obj: BdefLike): BdefAff {
    const lang = (obj.originalLanguage ?? '').toLowerCase();
    const data = payloadOf(obj);
    const extended = data?.extendedBehaviorDefintion;
    return {
      formatVersion: '1',
      header: {
        description: (obj as any).description ?? obj.name ?? '',
        originalLanguage: lang,
        ...(obj.abapLanguageVersion
          ? { abapLanguageVersion: obj.abapLanguageVersion }
          : {}),
      },
      ...(extended && typeof extended === 'object'
        ? {
            extendedBehaviorDefintion:
              extended as BdefAff['extendedBehaviorDefintion'],
          }
        : {}),
    } as BdefAff;
  },

  getSource: (obj) => primarySource(obj),

  fromMetadata: (meta: BdefAff) => ({
    name: '',
    description: meta.header.description,
    language: meta.header.originalLanguage?.toUpperCase(),
    masterLanguage: meta.header.originalLanguage?.toUpperCase(),
    extendedBehaviorDefintion: meta.extendedBehaviorDefintion,
  }),
});
