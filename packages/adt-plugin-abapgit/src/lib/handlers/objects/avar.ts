/**
 * AVAR (Activation Variant) handler for abapGit format
 *
 * File format aligned with upstream abapGit's zcl_abapgit_object_avar
 * (verified from the public source, 2026-12-31): the XML carries a
 * `DESCRIPTION` element (aab_var_descript) plus an `IDS` table whose items
 * mirror the AAB framework structure `aab_var_obj_act` — `NAME`, `OBJECT`,
 * `ACTMODE` — passed verbatim to `cl_aab_variant->set_id`. The item fields
 * are serialized exactly as the AAB structure carries them: NAME is the
 * PROGNAME program name, OBJECT the TROBJTYPE object type, and ACTMODE the
 * AAB_ID_MODE activation mode (an INT1 numeric owned by the AAB runtime,
 * serialized as its text form and never interpreted here). That is the
 * complete upstream structure — the DDIC structure has exactly these three
 * components and upstream touches no other XML element — so files produced
 * here round-trip with upstream abapGit AVAR files. The former
 * OBJ_NAME/OBJ_TYPE/ACTIVE field names were a repo-local drift with no
 * external consumers; pinned by tests/handlers/avar-cross-compat.test.ts.
 */

import { avar } from '../../../schemas/generated';
import { createHandler, normalizeItems, mapItems } from '../base';

type ActivationVariantLike = {
  name: string;
  description?: string;
  ids?: Array<{ name?: string; object?: string; actmode?: string }>;
};

export const activationVariantHandler = createHandler<
  ActivationVariantLike,
  typeof avar
>('AVAR', {
  schema: avar,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_AVAR',
  serializer_version: 'v1.0.0',

  toAbapGit: (obj) => ({
    DESCRIPTION: (obj as any).description,
    IDS: obj.ids?.length
      ? {
          item: obj.ids.map((i) => ({
            NAME: i.name,
            OBJECT: i.object,
            ACTMODE: i.actmode,
          })),
        }
      : undefined,
  }),

  fromAbapGit: ({ DESCRIPTION, IDS }) => {
    const ids = normalizeItems(IDS?.item);
    return {
      name: '',
      description: DESCRIPTION,
      ids: mapItems(ids, (i) => ({
        name: i.NAME,
        object: i.OBJECT,
        actmode: i.ACTMODE,
      })),
    };
  },
});
