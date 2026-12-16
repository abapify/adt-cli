/**
 * ADT Contracts - Aggregated
 */

export * from './cts';
export * from './atc';
export * from './aunit';
export * from './oo';
export * from './discovery';
export * from './packages';
export * from './messageclass';
export * from './object-path';
export * from './setgetparameters';
export * from './suso';
export * from './sush';
export * from './ktd';
export * from './sicf';
export * from './transactions';
export * from './core';
export * from './repository';
export * from './programs';
export * from './functions';
export * from './ddic';
export * from './system';
export * from './checkruns';
export * from './activation';
export * from './datapreview';
export * from './runtime';
export * from './gcts';
export * from './bo';
export * from './businessservices';
export * from './enhancements';
export * from './uifsa';
export * from './codeassistance';
export * from './vit';
export * from './textelements';
export * from './xslt';
export * from './dmee';

/**
 * Complete ADT Contract
 */
import { ctsContract, type CtsContract } from './cts';
import { atcContract, type AtcContract } from './atc';
import { aunitContract, type AunitContract } from './aunit';
import { ooContract, type OoContract } from './oo';
import { discoveryContract, type DiscoveryContract } from './discovery';
import { packagesContract, type PackagesContract } from './packages';
import {
  messageclassContract,
  type MessageclassContract,
} from './messageclass';
import {
  setgetparametersContract,
  type SetgetparametersContract,
} from './setgetparameters';
import { susoContract, type SusoContract } from './suso';
import { sushContract, type SushContract } from './sush';
import { ktdContract, type KtdContract } from './ktd';
import { sicfContract, type SicfContract } from './sicf';
import {
  transactionsDiscoveryContract,
  type TransactionsDiscoveryContract,
} from './transactions';
import { coreContract, type CoreContract } from './core';
import { repositoryContract, type RepositoryContract } from './repository';
import {
  programsModuleContract,
  type ProgramsModuleContract,
} from './programs';
import { functionsContract, type FunctionsContract } from './functions';
import { ddicContract, type DdicContract } from './ddic';
import { systemContract, type SystemContract } from './system';
import { checkrunsContract, type CheckrunsContract } from './checkruns';
import { activationContract, type ActivationContract } from './activation';
import { datapreviewContract, type DatapreviewContract } from './datapreview';
import { runtimeContract, type RuntimeContract } from './runtime';
import { gctsContract, type GctsContract } from './gcts';
import { boContract, type BoContract } from './bo';
import {
  businessservicesContract,
  type BusinessservicesContract,
} from './businessservices';
import {
  enhancementsContract,
  type EnhancementsContract,
} from './enhancements';
import { flpContract, type FlpContract } from './uifsa';
import {
  codeassistanceContract,
  type CodeassistanceContract,
} from './codeassistance';
import { vitContract, type VitContract } from './vit';
import {
  textelementsContract,
  type TextElementsContract,
} from './textelements';
import { xsltContract, type XsltContract } from './xslt';
import { dmeeContract, type DmeeContract } from './dmee';

/**
 * Explicit type to avoid TS7056 "inferred type exceeds maximum length"
 */
export interface AdtContract {
  cts: CtsContract;
  atc: AtcContract;
  aunit: AunitContract;
  oo: OoContract;
  discovery: DiscoveryContract;
  packages: PackagesContract;
  messageclass: MessageclassContract;
  setgetparameters: SetgetparametersContract;
  suso: SusoContract;
  sush: SushContract;
  ktd: KtdContract;
  sicf: SicfContract;
  transactions: TransactionsDiscoveryContract;
  core: CoreContract;
  repository: RepositoryContract;
  programs: ProgramsModuleContract;
  functions: FunctionsContract;
  ddic: DdicContract;
  system: SystemContract;
  checkruns: CheckrunsContract;
  activation: ActivationContract;
  datapreview: DatapreviewContract;
  runtime: RuntimeContract;
  gcts: GctsContract;
  bo: BoContract;
  businessservices: BusinessservicesContract;
  enhancements: EnhancementsContract;
  flp: FlpContract;
  codeassistance: CodeassistanceContract;
  vit: VitContract;
  textelements: TextElementsContract;
  xslt: XsltContract;
  dmee: DmeeContract;
}

export const adtContract: AdtContract = {
  cts: ctsContract,
  atc: atcContract,
  aunit: aunitContract,
  oo: ooContract,
  discovery: discoveryContract,
  packages: packagesContract,
  messageclass: messageclassContract,
  setgetparameters: setgetparametersContract,
  suso: susoContract,
  sush: sushContract,
  ktd: ktdContract,
  sicf: sicfContract,
  transactions: transactionsDiscoveryContract,
  core: coreContract,
  repository: repositoryContract,
  programs: programsModuleContract,
  functions: functionsContract,
  ddic: ddicContract,
  system: systemContract,
  checkruns: checkrunsContract,
  activation: activationContract,
  datapreview: datapreviewContract,
  runtime: runtimeContract,
  gcts: gctsContract,
  bo: boContract,
  businessservices: businessservicesContract,
  enhancements: enhancementsContract,
  flp: flpContract,
  codeassistance: codeassistanceContract,
  vit: vitContract,
  textelements: textelementsContract,
  xslt: xsltContract,
  dmee: dmeeContract,
};

// Import RestClient from base for client type definition
import type { RestClient } from '../base';

/**
 * Type for the ADT client instance
 * Use this when you need to type a variable holding the client
 */
export type AdtClientType = RestClient<AdtContract>;
