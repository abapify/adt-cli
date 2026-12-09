/**
 * MCP adapter re-exports for ABAP object creation.
 *
 * The transport-agnostic implementation now lives in
 * `@abapify/adt-services` (`services/object-creation`). This module only
 * re-exports the shared constants, type guards, and `createAdtObject` so
 * that fine-grained `create_object`, `clone_object`, and the opt-in
 * `sap_write` facade composite share one creation behavior.
 *
 * STATUS (parity note): migrating creation to ADK create
 * (AdkClass.create / AdkProgram.create / AdkInterface.create /
 * AdkPackage.create) remains blocked until the mock server gains coverage
 * for the full ADK save flow (see packages/adk/AGENTS.md). Do not claim the
 * ADK migration here; the shared implementation is the exact pre-existing
 * typed-contract behavior.
 */

export {
  CREATE_OBJECT_TYPES,
  SOURCE_BACKED_OBJECT_TYPES,
  createAdtObject,
  isCreateObjectType,
  isSourceBackedObjectType,
} from '@abapify/adt-services';
export type {
  CreateAdtObjectArgs,
  CreateObjectType,
  SourceBackedObjectType,
} from '@abapify/adt-services';
