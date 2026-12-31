/**
 * AVAR (Activation Variant) handler for abapGit format
 *
 * File format aligned with upstream abapGit's zcl_abapgit_object_avar
 * (verified from the public sources, 2026-12-31): the XML carries a
 * `DESCRIPTION` element (aab_var_descript) plus an `IDS` table of
 * `aab_var_obj_act` rows. The upstream renderer (zcl_abapgit_xml_output)
 * serializes with plain `CALL TRANSFORMATION id`, which names internal-table
 * row elements after the DDIC line type — so the rows are
 * `<AAB_VAR_OBJ_ACT>` elements (NOT `<item>`), each carrying `NAME`
 * (PROGNAME program name), `OBJECT` (TROBJTYPE object type) and `ACTMODE`
 * (AAB_ID_MODE, an INT1 numeric owned by the AAB runtime; upstream passes
 * `initial_components = 'suppress'`, so initial components are absent).
 * That is the complete upstream structure — the DDIC structure has exactly
 * these three components and upstream touches no other XML element — so
 * files produced here round-trip with upstream abapGit AVAR files. The
 * former repo-local shape (`<item>` rows with OBJ_NAME/OBJ_TYPE/ACTIVE)
 * had no external consumers; `<item>` rows are still accepted on read so
 * files written by this repo's former drifted format keep loading. Pinned
 * by tests/handlers/avar-cross-compat.test.ts.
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
          AAB_VAR_OBJ_ACT: obj.ids.map((i) => ({
            NAME: i.name,
            OBJECT: i.object,
            ACTMODE: i.actmode,
          })),
        }
      : undefined,
  }),

  fromAbapGit: ({ DESCRIPTION, IDS }) => {
    // Upstream files carry the rows as <AAB_VAR_OBJ_ACT> elements (named
    // after the DDIC line type by the id transformation). The <item>
    // fallback reads files written by this repo's former drifted format.
    const upstreamRows = IDS?.AAB_VAR_OBJ_ACT;
    const legacyRows = (IDS as typeof IDS & { item?: typeof upstreamRows })
      ?.item;
    const ids = normalizeItems(upstreamRows ?? legacyRows);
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
