import {
  AdkTransportRequest,
  type TransportCreateOptions,
  type TransportType,
} from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';
import { isValidCtsInspectCurrentOwnerToken } from './transport-inspect-current';

export interface CreateTransportRequestWithTaskInput {
  description: string;
  type?: TransportType;
  target?: string;
  project?: string;
  owner?: string;
}

export interface CreateTransportRequestWithTaskResult {
  transport: string;
  description: string;
  type: string;
  target: string;
  owner: string;
  status: string;
  tasks: Array<{
    number: string;
    owner: string;
  }>;
}

export interface CtsTransportCreateRequestOperations {
  create(
    input: TransportCreateOptions,
    client: AdtClient,
  ): Promise<AdkTransportRequest>;
}

const DEFAULT_OPERATIONS: CtsTransportCreateRequestOperations = {
  create: (input, client) => AdkTransportRequest.create(input, { client }),
};

function normalizeOptional(
  value: string | undefined,
  label: string,
): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`Transport ${label} must not be blank`);
  }
  return normalized;
}

function normalizedOwner(value: string | undefined): string | undefined {
  const owner = normalizeOptional(value, 'owner');
  if (owner && !isValidCtsInspectCurrentOwnerToken(owner)) {
    throw new Error('Transport owner must be a valid SAP user name');
  }
  return owner;
}

const COMPOSITE_TRANSPORT_TYPES: ReadonlySet<TransportType> = new Set([
  'K',
  'W',
]);

function normalizedType(
  value: TransportType | undefined,
): TransportType | undefined {
  if (value === undefined) return undefined;
  if (!COMPOSITE_TRANSPORT_TYPES.has(value)) {
    throw new Error('Transport type must be K or W');
  }
  return value;
}

function creationInput(
  input: CreateTransportRequestWithTaskInput,
): TransportCreateOptions {
  if (!input.description.trim()) {
    throw new Error('Transport description must not be blank');
  }
  const type = normalizedType(input.type);
  const target = normalizeOptional(input.target, 'target');
  const project = normalizeOptional(input.project, 'project');
  const owner = normalizedOwner(input.owner);
  return {
    description: input.description,
    ...(type ? { type } : {}),
    ...(target ? { target } : {}),
    ...(project ? { project } : {}),
    ...(owner ? { owner } : {}),
  };
}

function verifyInitialTask(
  model: AdkTransportRequest,
  explicitOwner: string | undefined,
): void {
  const modifiableTasks = model.tasks.filter(
    (task) => task.reportedStatus === 'D',
  );
  if (modifiableTasks.length === 0) {
    throw new Error(
      `Transport creation verification failed for ${model.number}: no initial modifiable task`,
    );
  }
  if (!explicitOwner) return;
  const ownerMatches = modifiableTasks.some(
    (task) => task.owner.toUpperCase() === explicitOwner.toUpperCase(),
  );
  if (!ownerMatches) {
    throw new Error(
      `Transport creation verification failed for ${model.number}: no initial modifiable task owned by ${explicitOwner}`,
    );
  }
}

/**
 * Create one transport request through ADK's typed newrequest composite and
 * verify that SAP materialized its initial modifiable task.
 *
 * The result intentionally preserves the canonical `adt cts tr create --json`
 * payload shape; this service is shared by CLI and MCP and must not acquire
 * facade-specific fields.
 */
export class CtsTransportCreateRequestService {
  constructor(
    private readonly client: AdtClient,
    private readonly operations: CtsTransportCreateRequestOperations = DEFAULT_OPERATIONS,
  ) {}

  async createRequestWithTask(
    input: CreateTransportRequestWithTaskInput,
  ): Promise<CreateTransportRequestWithTaskResult> {
    const createInput = creationInput(input);
    const model = await this.operations.create(createInput, this.client);
    verifyInitialTask(model, createInput.owner);

    return {
      transport: model.number,
      description: model.description,
      type: model.type,
      target: model.target,
      owner: model.owner,
      status: model.statusText,
      tasks: model.tasks.map((task) => ({
        number: task.number,
        owner: task.owner,
      })),
    };
  }
}
