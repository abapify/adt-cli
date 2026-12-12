import { bdef } from '../../../schemas/generated';
import { createHandler, type SerializedFile, unwrapData } from '../base';
import { affFromAffJson } from '../source-resolver';
import { encodeAffObjectName } from '../../filename-parser';

type DesdLike = {
  name: string;
  description?: string;
  originalLanguage?: string;
};

export const externalSchemaHandler = createHandler<DesdLike, typeof bdef>(
  'DESD',
  {
    schema: bdef,
    version: 'v1.0.0',
    serializer: 'LCL_OBJECT_DESD',
    serializer_version: 'v1.0.0',
    toAbapGit: (raw) => {
      const obj = unwrapData<DesdLike>(raw);
      return {
        SKEY: { TYPE: 'DESD', NAME: String(obj?.name ?? '').toUpperCase() },
      };
    },
    fromAffJson: (json) => affFromAffJson(json, ''),
    serialize(object, ctx): Promise<SerializedFile[]> {
      const header = {
        description: object.description || String(object.name ?? ''),
        originalLanguage: (object.originalLanguage ?? 'en').toLowerCase(),
      };
      return Promise.resolve([
        ctx.createFile(
          // AFF filenames encode namespaced names as `(ns)name` — never the
          // legacy `#ns#` escaping that ctx.getObjectName applies.
          `${encodeAffObjectName(object.name)}.desd.json`,
          `${JSON.stringify({ formatVersion: '1', header }, null, 2)}\n`,
        ),
      ]);
    },
  },
);
