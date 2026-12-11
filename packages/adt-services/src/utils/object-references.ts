// Canonical extraction lives in ADK so package listing and service consumers
// share the same response-envelope semantics without a dependency cycle.
export { extractAdtObjectReferences } from '@abapify/adk';
export type { AdtObjectReference } from '@abapify/adk';
