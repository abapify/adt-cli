import type {
  McpToolCallAdmissionHook,
  McpToolCallAdmissionInput,
} from './tool-admission';
import type { McpWriteSafetyInvocationHooks } from './write-safety-composition';

/**
 * Execute trusted outer admission before invocation-scoped central admission.
 * A defined hook result is terminal; undefined continues write-safety evaluation.
 */
export async function runMcpPrewriteAdmissionHooks(
  input: McpToolCallAdmissionInput,
  invocationHooks: McpWriteSafetyInvocationHooks | undefined,
  beforeWriteSafety: McpToolCallAdmissionHook | undefined,
): Promise<unknown> {
  const outerResult = await beforeWriteSafety?.(input);
  if (outerResult !== undefined) return outerResult;
  return await invocationHooks?.beforeWriteSafety?.(input);
}
