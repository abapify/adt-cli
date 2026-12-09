import { AdkTransportRequest, type ReleaseResult } from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';
import { createLockService, type LockStore } from '@abapify/adt-locks';

function normalizeTransportIdentifier(
  transport: string,
  errorMessage = 'Transport identifier is required',
): string {
  const normalized = transport.trim().toUpperCase();
  if (!normalized) {
    throw new Error(errorMessage);
  }
  return normalized;
}

export interface CtsTransportLifecycleOperations {
  getTransport(
    transport: string,
    client: AdtClient,
  ): Promise<AdkTransportRequest>;
}

function createDefaultOperations(
  lockStore?: LockStore,
): CtsTransportLifecycleOperations {
  return {
    getTransport: (transport, client) =>
      AdkTransportRequest.get(transport, {
        client,
        lockService: createLockService(client, { store: lockStore }),
      }),
  };
}

export interface CtsTransportLifecycleServiceOptions {
  /** Optional persistent lock store for ADT lock handles. */
  lockStore?: LockStore;
}

export interface CtsTransportSummary {
  transport: string;
  status: string;
  statusText: string;
  owner: string;
  description: string;
  target: string;
  targetDescription: string;
  taskCount: number;
  objectCount: number;
}

export interface ReleaseTransportInput {
  transport: string;
  releaseAll?: boolean;
}

export interface ReleaseTransportResult {
  status: 'released' | 'already_released';
  transport: string;
  releaseAll: boolean;
  result: ReleaseResult;
}

export interface ReassignTransportInput {
  transport: string;
  newOwner: string;
  recursive?: boolean;
}

export interface ReassignTransportResult {
  status: 'reassigned';
  transport: string;
  previousOwner: string;
  newOwner: string;
  recursive: boolean;
}

export interface UpdateTransportInput {
  transport: string;
  description?: string;
  target?: string;
  project?: string;
}

export interface UpdateTransportResult {
  status: 'updated';
  transport: string;
  description?: string;
  target?: string;
  project?: string;
}

export interface DeleteTransportInput {
  transport: string;
}

export interface DeleteTransportResult {
  status: 'deleted';
  transport: string;
}

const UPDATE_FIELDS = ['description', 'target', 'project'] as const;
type UpdateField = (typeof UPDATE_FIELDS)[number];
type SuppliedTransportUpdate = Partial<Record<UpdateField, string>>;

function validatedUpdateFields(
  input: UpdateTransportInput,
): SuppliedTransportUpdate {
  const entries = UPDATE_FIELDS.map(
    (field) => [field, input[field]] as const,
  ).filter(
    (entry): entry is readonly [UpdateField, string] => entry[1] !== undefined,
  );
  if (entries.length === 0) {
    throw new Error(
      'At least one of description, target, or project must be provided',
    );
  }
  const invalid = entries.find(
    ([, value]) => value.trim().length === 0 || value.trim() !== value,
  );
  if (invalid) {
    throw new Error(
      `Transport update ${invalid[0]} must not be blank or whitespace-padded`,
    );
  }
  return Object.fromEntries(entries);
}

export interface CreateTaskInput {
  transport: string;
  owner: string;
}

export interface CreateTaskResult {
  status: 'created';
  transport: string;
  task: string;
  owner: string;
}

export class CtsTransportLifecycleService {
  private readonly operations: CtsTransportLifecycleOperations;

  constructor(
    private readonly client: AdtClient,
    operations?: CtsTransportLifecycleOperations,
    options?: CtsTransportLifecycleServiceOptions,
  ) {
    this.operations = operations ?? createDefaultOperations(options?.lockStore);
  }

  async getTransport(transport: string): Promise<CtsTransportSummary> {
    const normalizedTransport = normalizeTransportIdentifier(transport);
    const model = await this.operations.getTransport(
      normalizedTransport,
      this.client,
    );
    return {
      transport: model.number,
      status: model.status,
      statusText: model.statusText,
      owner: model.owner,
      description: model.description,
      target: model.target,
      targetDescription: model.targetDescription,
      taskCount: model.tasks.length,
      objectCount: model.objects.length,
    };
  }

  async update(input: UpdateTransportInput): Promise<UpdateTransportResult> {
    const transport = normalizeTransportIdentifier(input.transport);
    const supplied = validatedUpdateFields(input);

    const model = await this.operations.getTransport(transport, this.client);
    await model.update(supplied);

    return {
      status: 'updated',
      transport: model.number,
      ...supplied,
    };
  }

  async delete(input: DeleteTransportInput): Promise<DeleteTransportResult> {
    const transport = normalizeTransportIdentifier(input.transport);
    await this.client.services.transports.delete(transport);
    return {
      status: 'deleted',
      transport,
    };
  }

  async release(input: ReleaseTransportInput): Promise<ReleaseTransportResult> {
    const transport = normalizeTransportIdentifier(input.transport);
    const releaseAll = input.releaseAll ?? false;
    const model = await this.operations.getTransport(transport, this.client);
    if (model.status === 'R') {
      return {
        status: 'already_released',
        transport: model.number,
        releaseAll,
        result: { success: true },
      };
    }

    const result = releaseAll
      ? await model.releaseAll()
      : await model.release();
    if (!result.success) {
      throw new Error(
        result.message || `Release of transport ${model.number} failed`,
      );
    }

    return {
      status: 'released',
      transport: model.number,
      releaseAll,
      result,
    };
  }

  async createTask(input: CreateTaskInput): Promise<CreateTaskResult> {
    const transport = normalizeTransportIdentifier(
      input.transport,
      'Transport and task owner are required',
    );
    const owner = input.owner.trim().toUpperCase();
    if (!owner) {
      throw new Error('Transport and task owner are required');
    }
    const model = await this.operations.getTransport(transport, this.client);
    const task = await model.addTask(owner);
    const updatedModel = await this.operations.getTransport(
      transport,
      this.client,
    );
    const confirmed = updatedModel.tasks.some(
      (t) => t.number === task.number && t.owner === task.owner,
    );
    if (!confirmed) {
      throw new Error(`no new task owned by ${owner}`);
    }
    return {
      status: 'created',
      transport: model.number,
      task: task.number,
      owner: task.owner,
    };
  }

  async reassign(
    input: ReassignTransportInput,
  ): Promise<ReassignTransportResult> {
    const transport = normalizeTransportIdentifier(
      input.transport,
      'Transport and new owner are required',
    );
    const newOwner = input.newOwner.trim().toUpperCase();
    if (!newOwner) {
      throw new Error('Transport and new owner are required');
    }
    const model = await this.operations.getTransport(transport, this.client);
    if (model.status === 'R') {
      throw new Error(`Transport ${model.number} is already released`);
    }

    const recursive = input.recursive ?? false;
    const previousOwner = model.owner;
    await model.reassign(newOwner, recursive);

    return {
      status: 'reassigned',
      transport: model.number,
      previousOwner,
      newOwner: model.owner,
      recursive,
    };
  }
}
