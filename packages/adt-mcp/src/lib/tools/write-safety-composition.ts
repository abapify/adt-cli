import type { WriteSafetyEffectiveInvocationEnforcer } from '@abapify/adt-services';
import type {
  McpToolCallAdmissionHook,
  McpToolCallAdmissionInput,
} from './tool-admission';

export type McpEffectiveInvocationEnforcersHook = (
  input: McpToolCallAdmissionInput,
) => readonly WriteSafetyEffectiveInvocationEnforcer[] | undefined;

/** Per-invocation composition hooks that must share invocation-scoped state. */
export interface McpWriteSafetyInvocationHooks {
  readonly beforeWriteSafety?: McpToolCallAdmissionHook;
  readonly afterWriteSafety?: McpToolCallAdmissionHook;
  readonly effectiveInvocationEnforcers?: McpEffectiveInvocationEnforcersHook;
}

/** Backward-compatible composition seams around write-safety admission. */
export interface McpWriteSafetyCompositionOptions {
  /**
   * Creates hooks once at the start of registered tool dispatch, before any
   * pre-write admission hook runs. Use this when pre-write, post-write-safety,
   * and effective-transport checks must bind the same invocation-scoped
   * evidence; the resulting per-invocation hook takes precedence over the
   * corresponding top-level hook. Trusted outer `beforeWriteSafety` still runs
   * before the invocation-scoped pre-write hook.
   */
  readonly invocationHooks?: (
    input: McpToolCallAdmissionInput,
  ) => McpWriteSafetyInvocationHooks;
  /**
   * Runs inside registered tool dispatch before write-safety audit runtime
   * creation or policy evaluation. A defined result is terminal; undefined
   * continues normal write-safety admission.
   */
  readonly beforeWriteSafety?: McpToolCallAdmissionHook;
  /**
   * Runs after write-safety evaluation/audit admits the invocation and before
   * downstream runtime context activation or handler dispatch. A defined
   * result is terminal; undefined continues normal dispatch.
   */
  readonly afterWriteSafety?: McpToolCallAdmissionHook;
  /**
   * Additional conjunctive enforcement re-evaluated when the shared ADT
   * transport reveals the effective correlation before mutation dispatch.
   */
  readonly effectiveInvocationEnforcers?: McpEffectiveInvocationEnforcersHook;
}
