/**
 * ADK re-exports for abapGit handlers
 *
 * Centralizes all ADK imports used by object handlers.
 */

// Classes (used as values in createHandler)
export {
  AdkClass,
  AdkInterface,
  AdkPackage,
  AdkProgram,
  AdkInclude,
  AdkFunctionGroup,
  AdkFunctionModule,
  AdkFunctionInclude,
  AdkDomain,
  AdkDataElement,
  AdkTable,
  AdkStructure,
  AdkTableType,
} from '@abapify/adk';

// Types
export type {
  AdkObject,
  AdkProgramTextPool,
  ClassIncludeType,
} from '@abapify/adk';
