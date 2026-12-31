/**
 * Generic OBJSL-driven object handlers for abapGit format
 *
 * Upstream `zcl_abapgit_objects_generic` serializes every table listed
 * in the OBJSL runtime metadata for the object type as an element named
 * after the table, containing <item> rows with the table's DDIC fields.
 * The table list is SAP runtime metadata, so these handlers use a
 * wildcard schema and map a `tables` record (table name → rows)
 * directly onto the XML payload.
 */

import type { AbapGitSchema } from '../base';
import { createHandler, unwrapData } from '../base';
import {
  aifc,
  aqbg,
  aqqu,
  aqsg,
  asfc,
  g4ba,
  g4bs,
  iwmo,
  iwom,
  iwpr,
  iwsg,
  iwsv,
  iwvb,
  sldd,
  sobj,
  sppf,
  wdyn,
} from '../../../schemas/generated';

type GenericObjslObject = {
  name: string;
  /** Table name → table rows ({ item: [...] } or row list) */
  tables?: Record<string, unknown>;
};

function createGenericObjslHandler(
  type: string,
  schema: AbapGitSchema<unknown, Record<string, unknown>>,
) {
  return createHandler<GenericObjslObject, typeof schema>(type, {
    schema,
    version: 'v1.0.0',
    serializer: `LCL_OBJECT_${type}`,
    serializer_version: 'v1.0.0',

    toAbapGit: (raw) => {
      const obj = unwrapData<GenericObjslObject>(raw);
      return { ...obj.tables };
    },

    fromAbapGit: (values) => ({
      name: '',
      tables: { ...values },
    }),
  });
}

export const aifcHandler = createGenericObjslHandler('AIFC', aifc);
export const aqbgHandler = createGenericObjslHandler('AQBG', aqbg);
export const aqquHandler = createGenericObjslHandler('AQQU', aqqu);
export const aqsgHandler = createGenericObjslHandler('AQSG', aqsg);
export const asfcHandler = createGenericObjslHandler('ASFC', asfc);
export const g4baHandler = createGenericObjslHandler('G4BA', g4ba);
export const g4bsHandler = createGenericObjslHandler('G4BS', g4bs);
export const iwmoHandler = createGenericObjslHandler('IWMO', iwmo);
export const iwomHandler = createGenericObjslHandler('IWOM', iwom);
export const iwprHandler = createGenericObjslHandler('IWPR', iwpr);
export const iwsgHandler = createGenericObjslHandler('IWSG', iwsg);
export const iwsvHandler = createGenericObjslHandler('IWSV', iwsv);
export const iwvbHandler = createGenericObjslHandler('IWVB', iwvb);
export const slddHandler = createGenericObjslHandler('SLDD', sldd);
export const sobjHandler = createGenericObjslHandler('SOBJ', sobj);
export const sppfHandler = createGenericObjslHandler('SPPF', sppf);

// UENO deliberately has NO handler either: upstream UENO is a data-modeler
// entity type serialized by a dedicated upstream class (DM* tables plus
// DOCU_* docu blocks via LXE_OBJ_DOKU_GET_XSTRING), not a generic OBJSL
// object, and no ADT resource can produce its data — the former generic
// wildcard registration was data-orphaned AND mis-modeled the upstream
// serializer (see packages/adk/docs/cts-boundaries/limu-docu.md). Removed
// with the same discipline as WAPA; the boundary tests in
// tests/handlers/ueno-boundary.test.ts pin that no handler is registered
// for UENO.
//
// WDYN (Web Dynpro component) serializes arbitrary SAP structures (WDY_*
// DDIC types not available at compile time), so it uses the wildcard payload.
//
// WAPA deliberately has NO handler here: the former generic wildcard
// registration was data-orphaned (no ADK model, no ADT resource can produce
// BSP application/page data) and could not produce abapGit-compatible WAPA
// files — see packages/adk/docs/cts-boundaries/r3tr-wapa-limu-wapp.md. The
// boundary tests in tests/handlers/wapa-boundary.test.ts pin that no handler
// is registered for WAPA or its LIMU WAPP page-part key.
export const wdynHandler = createGenericObjslHandler('WDYN', wdyn);
