/**
 * Generated schema exports
 *
 * THIS FILE IS AUTO-GENERATED - DO NOT EDIT MANUALLY
 * Run: npx tsx scripts/generate-schemas.ts
 */

import * as adtSchemas from '@abapify/adt-schemas';
import { toSpeciSchema } from '../helpers/speci-schema';

// ============================================================================
// XML Schemas (wrapped for speci compatibility)
// ============================================================================
export const acoverageResult = toSpeciSchema(adtSchemas.acoverageResult);
export const acoverageStatements = toSpeciSchema(
  adtSchemas.acoverageStatements,
);
export const adtcore = toSpeciSchema(adtSchemas.adtcore);
export const atc = toSpeciSchema(adtSchemas.atc);
export const atcexemption = toSpeciSchema(adtSchemas.atcexemption);
export const atcfinding = toSpeciSchema(adtSchemas.atcfinding);
export const atcinfo = toSpeciSchema(adtSchemas.atcinfo);
export const atcobject = toSpeciSchema(adtSchemas.atcobject);
export const atcresult = toSpeciSchema(adtSchemas.atcresult);
export const atcresultquery = toSpeciSchema(adtSchemas.atcresultquery);
export const atcRun = toSpeciSchema(adtSchemas.atcRun);
export const atctagdescription = toSpeciSchema(adtSchemas.atctagdescription);
export const atcworklist = toSpeciSchema(adtSchemas.atcworklist);
export const atom = toSpeciSchema(adtSchemas.atom);
export const atomExtended = toSpeciSchema(adtSchemas.atomExtended);
export const atomFeed = toSpeciSchema(adtSchemas.atomFeed);
export const aunitResult = toSpeciSchema(adtSchemas.aunitResult);
export const aunitRun = toSpeciSchema(adtSchemas.aunitRun);
export const authDefault = toSpeciSchema(adtSchemas.authDefault);
export const authObject = toSpeciSchema(adtSchemas.authObject);
export const badi = toSpeciSchema(adtSchemas.badi);
export const blueSource = toSpeciSchema(adtSchemas.blueSource);
export const checklist = toSpeciSchema(adtSchemas.checklist);
export const checkrun = toSpeciSchema(adtSchemas.checkrun);
export const chkvFormTemplate = toSpeciSchema(adtSchemas.chkvFormTemplate);
export const classes = toSpeciSchema(adtSchemas.classes);
export const configuration = toSpeciSchema(adtSchemas.configuration);
export const configurations = toSpeciSchema(adtSchemas.configurations);
export const dataelements = toSpeciSchema(adtSchemas.dataelements);
export const dataelementWrapper = toSpeciSchema(adtSchemas.dataelementWrapper);
export const dclSource = toSpeciSchema(adtSchemas.dclSource);
export const ddlSource = toSpeciSchema(adtSchemas.ddlSource);
export const ddlxSource = toSpeciSchema(adtSchemas.ddlxSource);
export const debuggerSchema = toSpeciSchema(adtSchemas.debuggerSchema);
export const discovery = toSpeciSchema(adtSchemas.discovery);
export const domain = toSpeciSchema(adtSchemas.domain);
export const dtebSource = toSpeciSchema(adtSchemas.dtebSource);
export const exception = toSpeciSchema(adtSchemas.exception);
export const fincludes = toSpeciSchema(adtSchemas.fincludes);
export const fmodules = toSpeciSchema(adtSchemas.fmodules);
export const groups = toSpeciSchema(adtSchemas.groups);
export const http = toSpeciSchema(adtSchemas.http);
export const httpServiceContentData = toSpeciSchema(
  adtSchemas.httpServiceContentData,
);
export const includes = toSpeciSchema(adtSchemas.includes);
export const interfaces = toSpeciSchema(adtSchemas.interfaces);
export const ktdObject = toSpeciSchema(adtSchemas.ktdObject);
export const log = toSpeciSchema(adtSchemas.log);
export const logpoint = toSpeciSchema(adtSchemas.logpoint);
export const messageClass = toSpeciSchema(adtSchemas.messageClass);
export const objectProperties = toSpeciSchema(adtSchemas.objectProperties);
export const packagesV1 = toSpeciSchema(adtSchemas.packagesV1);
export const programs = toSpeciSchema(adtSchemas.programs);
export const quickfixes = toSpeciSchema(adtSchemas.quickfixes);
export const servicebinding = toSpeciSchema(adtSchemas.servicebinding);
export const setgetparameters = toSpeciSchema(adtSchemas.setgetparameters);
export const srvdSource = toSpeciSchema(adtSchemas.srvdSource);
export const tablesettings = toSpeciSchema(adtSchemas.tablesettings);
export const tabletype = toSpeciSchema(adtSchemas.tabletype);
export const templatelink = toSpeciSchema(adtSchemas.templatelink);
export const templatelinkExtended = toSpeciSchema(
  adtSchemas.templatelinkExtended,
);
export const textelements = toSpeciSchema(adtSchemas.textelements);
export const traces = toSpeciSchema(adtSchemas.traces);
export const transformation = toSpeciSchema(adtSchemas.transformation);
export const transportfind = toSpeciSchema(adtSchemas.transportfind);
export const transportmanagment = toSpeciSchema(adtSchemas.transportmanagment);
export const transportmanagmentCreate = toSpeciSchema(
  adtSchemas.transportmanagmentCreate,
);
export const transportmanagmentSingle = toSpeciSchema(
  adtSchemas.transportmanagmentSingle,
);
export const transportsearch = toSpeciSchema(adtSchemas.transportsearch);
export const transportUseraction = toSpeciSchema(
  adtSchemas.transportUseraction,
);

// ============================================================================
// JSON Schemas (re-exported directly - they use zod, not ts-xsd)
// ============================================================================
export {
  systeminformation,
  systeminformationSchema,
} from '@abapify/adt-schemas';
