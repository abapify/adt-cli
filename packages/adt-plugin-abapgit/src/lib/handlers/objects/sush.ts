/**
 * SUSH (Authorization Default / SU22) handler for abapGit format
 *
 * Authorization defaults are XML-only. The abapGit format stores
 * HEAD, USOBX, and USOBT nodes.
 */

import { sush } from '../../../schemas/generated';
import { createHandler, normalizeItems, mapItems, unwrapData } from '../base';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import { abapLangVerFromAdt, abapLangVerToAdt } from '../lang';

type SushDataLike = {
  name: string;
  /**
   * ADK-like wrappers carry the loaded payload under `dataSync`;
   * `unwrapData` unwraps it before mapping. Plain data literals omit it.
   */
  dataSync?: SushDataLike | Record<string, unknown>;
  displayName?: string;
  abapLanguageVersion?: string;
  usobx?: Array<{
    name?: string;
    type?: string;
    object?: string;
    okFlag?: string;
  }>;
  usobt?: Array<{
    name?: string;
    type?: string;
    object?: string;
    field?: string;
    low?: string;
    high?: string;
  }>;
};

export const authHierarchyHandler = createHandler<SushDataLike, typeof sush>(
  'SUSH',
  {
    schema: sush,
    version: 'v1.0.0',
    serializer: 'LCL_OBJECT_SUSH',
    serializer_version: 'v1.0.0',

    // Classic CTS SUSH keys pad the service name to 30 characters with
    // internal ASCII spaces; upstream `zcl_abapgit_filename_logic` escapes
    // them as `%20` so the filename stays one clean segment.
    xmlFileName: (obj, ctx) => {
      const objectName = ctx.getObjectName(obj);
      // A literal `%` would collide with the `%20` space encoding:
      // `ZDEMO%20RF` and `ZDEMO RF` would serialize to the same abapGit
      // filename and parse back as the space form. Classic and hash SUSH
      // keys never contain `%`, so an unsupported spelling fails closed
      // instead of writing an ambiguous file.
      if (objectName.includes('%')) {
        throw new FormatMaterializationError(
          'FORMAT_MATERIALIZATION_UNSUPPORTED',
          `SUSH key "${objectName}" contains a literal '%', which the %20 space encoding cannot represent unambiguously.`,
        );
      }
      return `${objectName.replaceAll(' ', '%20')}.sush.xml`;
    },

    toAbapGit: (raw) => {
      const obj = unwrapData<SushDataLike>(raw);
      const abapLanguageVersion = abapLangVerFromAdt(obj.abapLanguageVersion);
      return {
        HEAD: {
          DISPLAY_NAME: obj.displayName ?? String(obj.name ?? '').toUpperCase(),
          ...(abapLanguageVersion
            ? { ABAP_LANGUAGE_VERSION: abapLanguageVersion }
            : {}),
        },
        USOBX: obj.usobx?.length
          ? {
              item: obj.usobx.map((u) => ({
                NAME: u.name,
                TYPE: u.type,
                OBJECT: u.object,
                OKFLAG: u.okFlag,
              })),
            }
          : undefined,
        USOBT: obj.usobt?.length
          ? {
              item: obj.usobt.map((u) => ({
                NAME: u.name,
                TYPE: u.type,
                OBJECT: u.object,
                FIELD: u.field,
                LOW: u.low,
                HIGH: u.high,
              })),
            }
          : undefined,
      };
    },

    fromAbapGit: ({ HEAD, USOBX, USOBT }) => {
      const usobx = normalizeItems(USOBX?.item);
      const usobt = normalizeItems(USOBT?.item);
      return {
        // The sush XML carries no key: HEAD.DISPLAY_NAME is a descriptive
        // label, while the padded classic key lives only in the abapGit
        // filename. An empty name defers to the filename-derived identity
        // in the deserializer instead of replacing it with the label.
        name: '',
        displayName: HEAD?.DISPLAY_NAME,
        abapLanguageVersion: abapLangVerToAdt(HEAD?.ABAP_LANGUAGE_VERSION),
        usobx: mapItems(usobx, (u) => ({
          name: u.NAME,
          type: u.TYPE,
          object: u.OBJECT,
          okFlag: u.OKFLAG,
        })),
        usobt: mapItems(usobt, (u) => ({
          name: u.NAME,
          type: u.TYPE,
          object: u.OBJECT,
          field: u.FIELD,
          low: u.LOW,
          high: u.HIGH,
        })),
      };
    },
  },
);
