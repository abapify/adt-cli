/**
 * Minimal registered-tool admission composition contract. A hook runs inside
 * tool dispatch but before downstream policy/scope/handler work; a defined
 * result is terminal, while undefined continues normal dispatch.
 */
export interface McpToolCallAdmissionInput {
  readonly name: string;
  readonly toolArguments: Readonly<Record<string, unknown>>;
  readonly extra: { sessionId?: string };
}

export type McpToolCallAdmissionHook = (
  input: McpToolCallAdmissionInput,
) => unknown | Promise<unknown>;
