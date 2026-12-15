/**
 * ENHO (Enhancement Implementation) object handler for abapGit format
 *
 * Enhancement implementations are XML-based with multiple tool sub-types:
 *   - BADI_IMPL: BAdI implementation (most common, ADK-supported via AdkBadi)
 *   - HOOK_IMPL: Hook implementation (source-driven)
 *   - CLASS: Class enhancement (source-driven)
 *   - INTF: Interface enhancement
 *   - WDYC: Web Dynpro component enhancement
 *   - FUGR: Function group enhancement
 *   - WDYN: Web Dynpro application enhancement
 *
 * File layout:
 *   src/zfoo.enho.xml  — metadata (TOOL, SHORTTEXT, IMPL/ENHANCEMENTS, etc.)
 *   src/zfoo.enho.abap — source (for HOOK_IMPL, CLASS sub-types)
 */

import { enho } from '../../../schemas/generated';
import { createHandler, normalizeItems, unwrapData } from '../base';

type BadiImplData = {
  SPOT_NAME?: string;
  BADI_NAME?: string;
  IMPL_NAME?: string;
  IMPL_CLASS?: string;
  ACTIVE?: string;
  IMPL_SHORTTEXT?: string;
  IMPL_SHORTTEXT_ID?: string;
  LOCKED_IN_CUSTOMIZING?: string;
  FILTER_ROOT?: unknown;
  FILTER_VALUES?: unknown;
  FILTERS?: unknown;
};

type BadiImplLike = {
  spotName?: string;
  badiName?: string;
  implName?: string;
  implClass?: string;
  active?: boolean;
  implShorttext?: string;
  implShorttextId?: string;
  lockedInCustomizing?: boolean;
  filterRoot?: unknown;
  filterValues?: unknown;
  filters?: unknown;
};

type EnhancementImplementationLike = {
  name: string;
  type?: string;
  description?: string;
  /**
   * ADK-like wrappers carry the loaded payload under `dataSync`;
   * `unwrapData` unwraps it before mapping. Plain data literals omit it.
   */
  dataSync?: EnhancementImplementationLike | Record<string, unknown>;
  tool?: string;
  spotName?: string;
  badiName?: string;
  implName?: string;
  implClass?: string;
  active?: boolean;
  implShorttext?: string;
  implShorttextId?: string;
  lockedInCustomizing?: boolean;
  filterRoot?: unknown;
  filterValues?: unknown;
  filters?: unknown;
  impls?: BadiImplLike[];
  originalObject?: {
    pgmid?: string;
    objType?: string;
    objName?: string;
    mainType?: string;
    mainName?: string;
    programName?: string;
  };
  enhancements?: unknown;
  files?: unknown;
  sotr?: unknown;
  sotrUse?: unknown;
  getSource?: () => Promise<string> | string;
};

function resolveEnhancementTool(obj: EnhancementImplementationLike): string {
  const explicitTool = obj.tool?.trim() || undefined;
  if (obj.type !== 'ENHO/XHH') {
    if (explicitTool) return explicitTool;
    throw new Error(
      'ENHO abapGit serialization requires explicit subtype evidence; guessing BADI_IMPL is not supported',
    );
  }
  if (explicitTool !== undefined && explicitTool !== 'BADI_IMPL') {
    throw new Error(
      'ENHO/XHH abapGit serialization cannot use conflicting non-BADI_IMPL tool evidence',
    );
  }
  return 'BADI_IMPL';
}

function flattenedImplementation(
  obj: EnhancementImplementationLike,
): BadiImplLike[] {
  const hasImplementationEvidence = [
    obj.badiName,
    obj.implName,
    obj.implClass,
  ].some((value) => value !== undefined);
  if (!hasImplementationEvidence) return [];
  return [
    {
      spotName: obj.spotName,
      badiName: obj.badiName,
      implName: obj.implName,
      implClass: obj.implClass,
      active: obj.active,
      implShorttext: obj.implShorttext,
      implShorttextId: obj.implShorttextId,
      lockedInCustomizing: obj.lockedInCustomizing,
      filterRoot: obj.filterRoot,
      filterValues: obj.filterValues,
      filters: obj.filters,
    },
  ];
}

export const enhancementImplementationHandler = createHandler<
  EnhancementImplementationLike,
  typeof enho
>('ENHO', {
  schema: enho,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_ENHO',
  serializer_version: 'v1.0.0',

  toAbapGit: (raw) => {
    // ADK-like wrappers carry the loaded payload under `dataSync`;
    // `unwrapData` unwraps it before mapping. A raw AdkBadi instance's
    // `description` getter would otherwise fall back to the object name and
    // fabricate a SHORTTEXT for a blank loaded description.
    const obj = unwrapData<EnhancementImplementationLike>(raw);
    // ENHO/XHH maps to the abapGit BADI_IMPL serializer variant. Do not
    // default ambiguous objects to that variant: hook, class, and other ENHO
    // subtypes have incompatible payload evidence.
    const tool = resolveEnhancementTool(obj);
    // `adtcore:description` is optional on ENHO/XHH (enho.xsd marks
    // SHORTTEXT minOccurs="0"): missing or blank descriptions omit the
    // SHORTTEXT element instead of failing serialization closed.
    const result: Record<string, unknown> = { TOOL: tool };
    if (obj.description?.trim()) {
      result.SHORTTEXT = obj.description;
    }

    if (tool === 'BADI_IMPL') {
      const toImplXml = (i: BadiImplLike): BadiImplData => ({
        SPOT_NAME: i.spotName,
        BADI_NAME: i.badiName,
        IMPL_NAME: i.implName,
        IMPL_CLASS: i.implClass,
        ACTIVE: i.active ? 'X' : undefined,
        IMPL_SHORTTEXT: i.implShorttext,
        IMPL_SHORTTEXT_ID: i.implShorttextId,
        LOCKED_IN_CUSTOMIZING: i.lockedInCustomizing ? 'X' : undefined,
        FILTER_ROOT: i.filterRoot,
        FILTER_VALUES: i.filterValues,
        FILTERS: i.filters,
      });
      const impls = obj.impls ?? flattenedImplementation(obj);
      if (obj.spotName !== undefined) result.SPOT_NAME = obj.spotName;
      // Emit implementation rows only when implementation evidence exists.
      // Metadata-only ENHO/XHH snapshots intentionally omit the optional IMPL
      // table instead of fabricating a row from envelope fields.
      if (impls.length > 0) {
        result.IMPL = { ENH_BADI_IMPL_DATA: impls.map(toImplXml) };
      }
    } else if (obj.originalObject) {
      result.ORIGINAL_OBJECT = {
        PGMID: obj.originalObject.pgmid ?? 'R3TR',
        ORG_OBJ_TYPE: obj.originalObject.objType,
        ORG_OBJ_NAME: obj.originalObject.objName,
        ORG_MAIN_TYPE: obj.originalObject.mainType,
        ORG_MAIN_NAME: obj.originalObject.mainName,
        PROGRAMNAME: obj.originalObject.programName,
      };
    }

    if (obj.enhancements !== undefined) result.ENHANCEMENTS = obj.enhancements;
    if (obj.files !== undefined) result.FILES = obj.files;
    if (obj.sotr !== undefined) result.SOTR = obj.sotr;
    if (obj.sotrUse !== undefined) result.SOTR_USE = obj.sotrUse;

    return result;
  },

  fromAbapGit: ({
    TOOL,
    SHORTTEXT,
    SPOT_NAME,
    IMPL,
    ORIGINAL_OBJECT,
    ENHANCEMENTS,
    FILES,
    SOTR,
    SOTR_USE,
  }) => {
    const implRows = normalizeItems(
      (
        IMPL as
          { ENH_BADI_IMPL_DATA?: BadiImplData | BadiImplData[] } | undefined
      )?.ENH_BADI_IMPL_DATA,
    );
    const implData = implRows[0];
    return {
      name: '', // ENHO name comes from filename, not XML content
      description: SHORTTEXT,
      tool: TOOL,
      spotName: SPOT_NAME || implData?.SPOT_NAME,
      badiName: implData?.BADI_NAME,
      implName: implData?.IMPL_NAME,
      implClass: implData?.IMPL_CLASS,
      active: implData?.ACTIVE === 'X',
      implShorttext: implData?.IMPL_SHORTTEXT,
      implShorttextId: implData?.IMPL_SHORTTEXT_ID,
      lockedInCustomizing: implData?.LOCKED_IN_CUSTOMIZING === 'X',
      filterRoot: implData?.FILTER_ROOT,
      filterValues: implData?.FILTER_VALUES,
      filters: implData?.FILTERS,
      impls: implRows.map((i: BadiImplData) => ({
        spotName: i.SPOT_NAME,
        badiName: i.BADI_NAME,
        implName: i.IMPL_NAME,
        implClass: i.IMPL_CLASS,
        active: i.ACTIVE === 'X',
        implShorttext: i.IMPL_SHORTTEXT,
        implShorttextId: i.IMPL_SHORTTEXT_ID,
        lockedInCustomizing: i.LOCKED_IN_CUSTOMIZING === 'X',
        filterRoot: i.FILTER_ROOT,
        filterValues: i.FILTER_VALUES,
        filters: i.FILTERS,
      })),
      originalObject: ORIGINAL_OBJECT
        ? {
            pgmid: ORIGINAL_OBJECT.PGMID,
            objType: ORIGINAL_OBJECT.ORG_OBJ_TYPE,
            objName: ORIGINAL_OBJECT.ORG_OBJ_NAME,
            mainType: ORIGINAL_OBJECT.ORG_MAIN_TYPE,
            mainName: ORIGINAL_OBJECT.ORG_MAIN_NAME,
            programName: ORIGINAL_OBJECT.PROGRAMNAME,
          }
        : undefined,
      enhancements: ENHANCEMENTS,
      files: FILES,
      sotr: SOTR,
      sotrUse: SOTR_USE,
    };
  },

  // HOOK_IMPL / CLASS enhancements carry .enho.abap source
  getSource: (obj) => Promise.resolve(obj.getSource?.() ?? ''),
});
