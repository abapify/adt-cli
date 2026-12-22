import type http from 'node:http';
import {
  HostedControlPlaneServiceError,
  type HostedControlPlaneArtifactResult,
  type HostedControlPlaneAuthorizer,
  type HostedControlPlaneOperatorIdentity,
  type HostedControlPlaneService,
} from '@abapify/adt-services';

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
const MAX_MAX_BODY_BYTES = 4 * 1024 * 1024;
const DEFAULT_ADMISSION_LIMIT = 120;
const MAX_ADMISSION_LIMIT = 10_000;
const DEFAULT_ADMISSION_WINDOW_MS = 60_000;
const MAX_ADMISSION_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_MAX_QUEUED_OPERATIONS = 16;
const MAX_QUEUED_OPERATIONS_LIMIT = 64;
const DEFAULT_MAX_CONCURRENT_BODY_READS = 4;
const MAX_CONCURRENT_BODY_READS_LIMIT = 32;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const MAX_REQUEST_TIMEOUT_MS = 60_000;

/**
 * Deployment-owned HTTP operator authentication hook. It must establish the
 * operator identity from trusted transport authentication; request body fields
 * are never supplied to it by this adapter and must never become identity.
 */
export interface ControlPlaneHttpOperatorAuthorizer {
  authorize(
    request: http.IncomingMessage,
  ):
    | Promise<HostedControlPlaneOperatorIdentity | undefined>
    | HostedControlPlaneOperatorIdentity
    | undefined;
}

/**
 * Optional hosted control-plane HTTP exposure. The factory composes the
 * service core with the per-request typed operator authorizer selected by the
 * deployment-owned HTTP authentication hook. The adapter serializes the narrow
 * reference API so independently constructed service-core instances cannot
 * interleave read/modify/write operations through this listener.
 */
export interface AdtServerControlPlaneOptions {
  readonly createService: (
    operatorAuthorizer: HostedControlPlaneAuthorizer,
  ) => HostedControlPlaneService;
  readonly operatorAuthorizer: ControlPlaneHttpOperatorAuthorizer;
  /** JSON request body cap; defaults to 1 MiB and is hard-capped at 4 MiB. */
  readonly maxBodyBytes?: number;
  /** Process-local fixed-window admissions; defaults to 120 per minute. */
  readonly admissionLimit?: number;
  /** Fixed window in milliseconds; defaults to 60000 and is hard-capped at one hour. */
  readonly admissionWindowMs?: number;
  /** Maximum operations waiting behind the serialized operation runner. */
  readonly maxQueuedOperations?: number;
  /** Maximum simultaneous JSON body reads; defaults to 4 and is hard-capped at 32. */
  readonly maxConcurrentBodyReads?: number;
  /** Total JSON body-read deadline; defaults to 10 seconds and is hard-capped at one minute. */
  readonly requestTimeoutMs?: number;
}

class InvalidControlPlaneJsonBodyError extends Error {}
class ControlPlaneBodyTooLargeError extends Error {}
class ControlPlaneRequestTimeoutError extends Error {
  readonly request: http.IncomingMessage;

  constructor(request: http.IncomingMessage) {
    super();
    this.request = request;
  }
}

function boundedPositiveInteger(input: {
  readonly value: number | undefined;
  readonly fallback: number;
  readonly maximum: number;
  readonly name: string;
}): number {
  const result = input.value ?? input.fallback;
  if (!Number.isSafeInteger(result)) {
    throw new Error(
      `${input.name} must be a positive integer within the fixed bound`,
    );
  }
  if (result < 1) {
    throw new Error(
      `${input.name} must be a positive integer within the fixed bound`,
    );
  }
  if (result > input.maximum) {
    throw new Error(
      `${input.name} must be a positive integer within the fixed bound`,
    );
  }
  return result;
}

function sendJson(
  response: http.ServerResponse,
  data: unknown,
  status = 200,
): void {
  response.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(data));
}

function writeProblem(
  response: http.ServerResponse,
  problem: {
    readonly status: number;
    readonly title: string;
    readonly reasonCode?: string;
  },
  onEnd?: () => void,
): void {
  response.writeHead(problem.status, {
    'content-type': 'application/problem+json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(
    JSON.stringify({
      title: problem.title,
      status: problem.status,
      ...(problem.reasonCode ? { reasonCode: problem.reasonCode } : {}),
    }),
    onEnd,
  );
}

function parseJsonBodyChunks(chunks: readonly Buffer[]): unknown {
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new InvalidControlPlaneJsonBodyError();
  }
}

async function readJsonBodyUnchecked(
  request: http.IncomingMessage,
  maxBodyBytes: number,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBodyBytes) throw new ControlPlaneBodyTooLargeError();
    chunks.push(bytes);
  }
  return parseJsonBodyChunks(chunks);
}

async function readJsonBody(
  request: http.IncomingMessage,
  limits: { readonly maxBodyBytes: number; readonly timeoutMs: number },
): Promise<unknown> {
  const reading = readJsonBodyUnchecked(request, limits.maxBodyBytes);
  // The timed-out request is destroyed below; mark the abandoned read as
  // handled while preserving the original promise for the race winner.
  reading.catch(() => undefined);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reading,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new ControlPlaneRequestTimeoutError(request));
        }, limits.timeoutMs);
        timeout.unref();
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

function redactArtifactEvidence(
  artifact: HostedControlPlaneArtifactResult['artifact'],
): Record<string, unknown> {
  // Explicit allowlist: future artifact fields must opt in to transport
  // exposure rather than leaking through an omit-based rest object.
  return {
    tenantId: artifact.tenantId,
    artifactDigest: artifact.artifactDigest,
    bundleId: artifact.bundleId,
    generation: artifact.generation,
    issuedAt: artifact.issuedAt,
    activationAt: artifact.activationAt,
    expiresAt: artifact.expiresAt,
    validationReportDigest: artifact.validationReportDigest,
    evidenceClass: artifact.evidenceClass,
  };
}

function redactArtifact(
  result: HostedControlPlaneArtifactResult,
): Record<string, unknown> {
  return {
    artifact: redactArtifactEvidence(result.artifact),
    nonClaims: result.nonClaims,
  };
}

function redactEnrollment(result: {
  readonly enrollment: {
    readonly tenantId: string;
    readonly instanceId: string;
    readonly enrolledAt: string;
    readonly enrollmentExpiresAt: string;
    readonly leaseExpiresAt: string;
    readonly enrollmentDigest: string;
    readonly instanceCredentialDigest: string;
  };
  readonly audit: unknown;
  readonly nonClaims: readonly string[];
}): Record<string, unknown> {
  return {
    enrollment: {
      tenantId: result.enrollment.tenantId,
      instanceId: result.enrollment.instanceId,
      enrolledAt: result.enrollment.enrolledAt,
      enrollmentExpiresAt: result.enrollment.enrollmentExpiresAt,
      leaseExpiresAt: result.enrollment.leaseExpiresAt,
    },
    audit: result.audit,
    nonClaims: result.nonClaims,
  };
}

function redactPublication(result: {
  readonly artifact: HostedControlPlaneArtifactResult['artifact'];
  readonly validationReportDigest: string;
  readonly audit: unknown;
  readonly nonClaims: readonly string[];
}): Record<string, unknown> {
  return {
    artifact: redactArtifactEvidence(result.artifact),
    validationReportDigest: result.validationReportDigest,
    audit: result.audit,
    nonClaims: result.nonClaims,
  };
}

function redactAssignment(result: {
  readonly assignment: unknown;
  readonly artifact: HostedControlPlaneArtifactResult['artifact'];
  readonly audit: unknown;
  readonly nonClaims: readonly string[];
}): Record<string, unknown> {
  return {
    assignment: result.assignment,
    artifact: redactArtifactEvidence(result.artifact),
    audit: result.audit,
    nonClaims: result.nonClaims,
  };
}

interface ControlPlaneProblem {
  readonly status: number;
  readonly title: string;
  readonly includeReason?: boolean;
}

const CONTROL_PLANE_PROBLEMS = new Map<string, ControlPlaneProblem>();

function registerProblems(
  reasons: readonly string[],
  problem: ControlPlaneProblem,
): void {
  for (const reason of reasons) CONTROL_PLANE_PROBLEMS.set(reason, problem);
}

registerProblems(
  [
    'HOSTED_OPERATOR_SELF_ASSERTED_CLAIM',
    'HOSTED_OPERATOR_AUTHORIZER_MISSING',
    'HOSTED_OPERATOR_IDENTITY_MISSING',
    'HOSTED_OPERATOR_TENANT_BINDING_MISSING',
    'HOSTED_OPERATOR_ROLE_MISSING',
    'HOSTED_OPERATOR_CREDENTIAL_INVALID',
  ],
  { status: 403, title: 'Forbidden' },
);
registerProblems(['HOSTED_CONTRACT_INPUT_INVALID'], {
  status: 400,
  title: 'Invalid control-plane request',
  includeReason: true,
});
registerProblems(['HOSTED_CONTRACT_INPUT_TOO_LARGE'], {
  status: 413,
  title: 'Control-plane input too large',
  includeReason: true,
});
registerProblems(
  ['HOSTED_INSTANCE_EVIDENCE_INVALID'],
  // Instance-credential authentication must not become an enrollment
  // existence oracle. Unknown instances and wrong credentials are uniform.
  { status: 401, title: 'Unauthorized' },
);
registerProblems(['HOSTED_BUNDLE_ARTIFACT_NOT_FOUND'], {
  status: 404,
  title: 'Not found',
});
registerProblems(
  [
    'HOSTED_BUNDLE_VALIDATION_FAILED',
    'HOSTED_ACTIVATION_TARGET_MISMATCH',
    'HOSTED_ACTIVATION_NOT_ACTIVE',
    'HOSTED_BACKUP_SCHEMA_INCOMPATIBLE',
    'HOSTED_BACKUP_TENANT_MISMATCH',
    'HOSTED_BACKUP_DIGEST_MISMATCH',
    'HOSTED_BACKUP_STATE_INVALID',
    'HOSTED_BACKUP_VALIDATION_FAILED',
    'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
  ],
  {
    status: 422,
    title: 'Control-plane operation rejected',
    includeReason: true,
  },
);
registerProblems(
  [
    'HOSTED_STORE_PATH_INVALID',
    'HOSTED_STORE_CORRUPT',
    'HOSTED_STORE_INCOMPATIBLE',
    'HOSTED_STORE_TOO_LARGE',
    'HOSTED_STORE_TENANT_MISMATCH',
  ],
  { status: 500, title: 'Control-plane service unavailable' },
);

function controlPlaneProblemForReason(reason: string): ControlPlaneProblem {
  return (
    CONTROL_PLANE_PROBLEMS.get(reason) ?? {
      status: 500,
      title: 'Control-plane service unavailable',
    }
  );
}

function writeControlPlaneError(
  response: http.ServerResponse,
  error: unknown,
): void {
  if (error instanceof ControlPlaneBodyTooLargeError) {
    writeProblem(response, {
      status: 413,
      title: 'Control-plane request body too large',
    });
    return;
  }
  if (error instanceof ControlPlaneRequestTimeoutError) {
    writeProblem(
      response,
      { status: 408, title: 'Control-plane request timeout' },
      () => error.request.destroy(),
    );
    return;
  }
  if (error instanceof InvalidControlPlaneJsonBodyError) {
    writeProblem(response, {
      status: 400,
      title: 'Invalid control-plane request',
    });
    return;
  }
  if (!(error instanceof HostedControlPlaneServiceError)) {
    throw error;
  }
  const problem = controlPlaneProblemForReason(error.reasonCode);
  writeProblem(response, {
    status: problem.status,
    title: problem.title,
    ...(problem.includeReason ? { reasonCode: error.reasonCode } : {}),
  });
}

type ControlPlaneOperation = (
  service: HostedControlPlaneService,
  body: unknown,
  artifactDigest?: string,
) => Promise<unknown>;

type ControlPlaneRoute = {
  readonly method: 'GET' | 'POST';
  readonly pattern: RegExp;
  readonly body: boolean;
  readonly operatorAuthenticated: boolean;
  readonly operation: ControlPlaneOperation;
};

const routes: readonly ControlPlaneRoute[] = [
  {
    method: 'GET',
    pattern: /^\/v1\/control-plane\/status$/u,
    body: false,
    operatorAuthenticated: true,
    operation: async (service) => service.supportStatus(),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/bundles$/u,
    body: true,
    operatorAuthenticated: true,
    operation: async (service, body) =>
      redactPublication(
        await service.publishBundle(body as { bundle: unknown }),
      ),
  },
  {
    method: 'GET',
    pattern: /^\/v1\/control-plane\/bundles\/([0-9a-f]{64})$/u,
    body: false,
    operatorAuthenticated: true,
    operation: async (service, _body, artifactDigest) => {
      if (!artifactDigest) throw new InvalidControlPlaneJsonBodyError();
      return redactArtifact(await service.inspectBundle({ artifactDigest }));
    },
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/activation-assignments$/u,
    body: true,
    operatorAuthenticated: true,
    operation: async (service, body) =>
      redactAssignment(
        await service.assignActivation(body as { artifactDigest: string }),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/enrollments$/u,
    body: true,
    operatorAuthenticated: true,
    operation: async (service, body) =>
      redactEnrollment(
        await service.enrollInstance(
          body as { instanceId: string; instanceCredential: string },
        ),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/heartbeats$/u,
    body: true,
    operatorAuthenticated: false,
    operation: async (service, body) =>
      service.heartbeat(
        body as {
          instanceId: string;
          instanceCredential: string;
          heartbeatId: string;
          generation?: number;
          digest?: string;
        },
      ),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/recovery-observations$/u,
    body: true,
    operatorAuthenticated: false,
    operation: async (service, body) =>
      service.recordRecoveryObservation(
        body as {
          instanceId: string;
          instanceCredential: string;
          generation: number;
          digest: string;
        },
      ),
  },
  {
    method: 'GET',
    pattern: /^\/v1\/control-plane\/recovery-posture$/u,
    body: false,
    operatorAuthenticated: true,
    operation: async (service) => service.reconcileRecovery(),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/backups:export$/u,
    body: false,
    operatorAuthenticated: true,
    operation: async (service) => {
      const result = await service.exportBackup();
      return {
        backup: result.backup,
        backupDigest: result.backupDigest,
        audit: result.audit,
        nonClaims: result.nonClaims,
      };
    },
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/restore-rehearsals$/u,
    body: true,
    operatorAuthenticated: true,
    operation: async (service, body) =>
      service.rehearseRestore(body as { backup: unknown }),
  },
  {
    method: 'POST',
    pattern: /^\/v1\/control-plane\/restores$/u,
    body: true,
    operatorAuthenticated: true,
    operation: async (service, body) =>
      service.restoreBackup(body as { backup: unknown }),
  },
];

export function isControlPlaneHttpPath(path: string): boolean {
  return path === '/v1/control-plane' || path.startsWith('/v1/control-plane/');
}

type ResolvedControlPlaneRoute = {
  readonly route: ControlPlaneRoute;
  readonly artifactDigest: string;
};

function resolveControlPlaneRoute(
  method: string | undefined,
  url: string | undefined,
): ResolvedControlPlaneRoute | undefined {
  const path = (url ?? '/').split('?', 1)[0] ?? '/';
  const route = routes.find(
    (candidate) => candidate.method === method && candidate.pattern.test(path),
  );
  if (!route) return undefined;
  return {
    route,
    artifactDigest: route.pattern.exec(path)?.[1] ?? '',
  };
}

type ControlPlaneAdmission = () => boolean;

function createControlPlaneAdmission(
  limit: number,
  windowMs: number,
): ControlPlaneAdmission {
  let windowStartedAt = Date.now();
  let windowCount = 0;
  return () => {
    const now = Date.now();
    if (now - windowStartedAt >= windowMs) {
      windowStartedAt = now;
      windowCount = 0;
    }
    if (windowCount >= limit) return false;
    windowCount += 1;
    return true;
  };
}

type ControlPlaneQueueAcquire = () => Promise<(() => void) | undefined>;

function createControlPlaneOperationQueue(
  maxQueuedOperations: number,
): ControlPlaneQueueAcquire {
  let queueTail: Promise<void> = Promise.resolve();
  let queued = 0;
  return async () => {
    if (queued >= maxQueuedOperations) return undefined;
    queued += 1;
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = queueTail;
    queueTail = previous.then(() => current);
    await previous;
    queued -= 1;
    return release;
  };
}

function createControlPlaneConcurrencySlots(
  maxConcurrent: number,
  maxWaiting: number,
): ControlPlaneQueueAcquire {
  let active = 0;
  const waiting: Array<(release: () => void) => void> = [];
  const createRelease = (): (() => void) => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = waiting.shift();
      if (next) {
        next(createRelease());
        return;
      }
      active -= 1;
    };
  };
  return () => {
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve(createRelease());
    }
    if (waiting.length >= maxWaiting) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      waiting.push(resolve);
    });
  };
}

type OperatorAuthenticationResult = {
  readonly authorizer?: HostedControlPlaneAuthorizer;
  readonly unauthorized: boolean;
};

async function authenticateControlPlaneOperator(
  options: AdtServerControlPlaneOptions,
  route: ControlPlaneRoute,
  request: http.IncomingMessage,
): Promise<OperatorAuthenticationResult> {
  if (!route.operatorAuthenticated) {
    // Runtime heartbeat/recovery evidence is instance-credential authenticated
    // inside the service core. The operator hook cannot widen that path.
    return {
      authorizer: Object.freeze({ authorize: () => undefined }),
      unauthorized: false,
    };
  }
  let identity: HostedControlPlaneOperatorIdentity | undefined;
  try {
    identity = await options.operatorAuthorizer.authorize(request);
  } catch {
    identity = undefined;
  }
  if (!identity) return { unauthorized: true };
  return {
    authorizer: Object.freeze({ authorize: () => identity }),
    unauthorized: false,
  };
}

type PreparedControlPlaneRoute = {
  readonly service: HostedControlPlaneService;
  readonly route: ControlPlaneRoute;
  readonly body: unknown;
  readonly artifactDigest: string;
};

async function prepareControlPlaneRoute(
  options: AdtServerControlPlaneOptions,
  limits: {
    readonly maxBodyBytes: number;
    readonly requestTimeoutMs: number;
    readonly acquireBodyRead: ControlPlaneQueueAcquire;
  },
  request: http.IncomingMessage,
  response: http.ServerResponse,
): Promise<PreparedControlPlaneRoute | undefined> {
  const resolved = resolveControlPlaneRoute(request.method, request.url);
  if (!resolved) {
    writeProblem(response, { status: 404, title: 'Not found' });
    return undefined;
  }
  const authentication = await authenticateControlPlaneOperator(
    options,
    resolved.route,
    request,
  );
  if (authentication.unauthorized || !authentication.authorizer) {
    writeProblem(response, { status: 401, title: 'Unauthorized' });
    return undefined;
  }
  let body: unknown;
  if (resolved.route.body) {
    const releaseBodyRead = await limits.acquireBodyRead();
    if (!releaseBodyRead) {
      writeProblem(response, {
        status: 503,
        title: 'Control-plane body-read queue full',
      });
      return undefined;
    }
    try {
      body = await readJsonBody(request, {
        maxBodyBytes: limits.maxBodyBytes,
        timeoutMs: limits.requestTimeoutMs,
      });
    } finally {
      releaseBodyRead();
    }
  }
  return {
    service: options.createService(authentication.authorizer),
    route: resolved.route,
    body,
    artifactDigest: resolved.artifactDigest,
  };
}

type ControlPlaneExecutionContext = {
  readonly options: AdtServerControlPlaneOptions;
  readonly limits: {
    readonly maxBodyBytes: number;
    readonly requestTimeoutMs: number;
    readonly acquireBodyRead: ControlPlaneQueueAcquire;
  };
  readonly acquire: ControlPlaneQueueAcquire;
};

async function executeControlPlaneRoute(
  context: ControlPlaneExecutionContext,
  request: http.IncomingMessage,
  response: http.ServerResponse,
): Promise<void> {
  const { options, limits, acquire } = context;
  // Bounded route resolution, operator authentication, and request-body reads
  // are preflight work. Incomplete bodies must not occupy the serialized
  // service-operation runner before their content is even available.
  const prepared = await prepareControlPlaneRoute(
    options,
    limits,
    request,
    response,
  );
  if (!prepared) return;
  const release = await acquire();
  if (!release) {
    writeProblem(response, {
      status: 503,
      title: 'Control-plane operation queue full',
    });
    return;
  }
  try {
    const result = await prepared.route.operation(
      prepared.service,
      prepared.body,
      prepared.artifactDigest,
    );
    sendJson(response, result);
  } finally {
    release();
  }
}

function writeControlPlaneFailure(
  response: http.ServerResponse,
  error: unknown,
): void {
  try {
    writeControlPlaneError(response, error);
  } catch {
    if (!response.headersSent) {
      writeProblem(response, {
        status: 500,
        title: 'Internal server error',
      });
    } else {
      response.end();
    }
  }
}

/** Create the bounded optional control-plane adapter; unconfigured use is a 404. */
export function createControlPlaneHttpHandler(
  options: AdtServerControlPlaneOptions | undefined,
): (
  request: http.IncomingMessage,
  response: http.ServerResponse,
) => Promise<void> {
  if (!options) {
    return async (_request, response) => {
      writeProblem(response, { status: 404, title: 'Not found' });
    };
  }
  const maxBodyBytes = boundedPositiveInteger({
    value: options.maxBodyBytes,
    fallback: DEFAULT_MAX_BODY_BYTES,
    maximum: MAX_MAX_BODY_BYTES,
    name: 'controlPlane.maxBodyBytes',
  });
  const admissionLimit = boundedPositiveInteger({
    value: options.admissionLimit,
    fallback: DEFAULT_ADMISSION_LIMIT,
    maximum: MAX_ADMISSION_LIMIT,
    name: 'controlPlane.admissionLimit',
  });
  const admissionWindowMs = boundedPositiveInteger({
    value: options.admissionWindowMs,
    fallback: DEFAULT_ADMISSION_WINDOW_MS,
    maximum: MAX_ADMISSION_WINDOW_MS,
    name: 'controlPlane.admissionWindowMs',
  });
  const maxQueuedOperations = boundedPositiveInteger({
    value: options.maxQueuedOperations,
    fallback: DEFAULT_MAX_QUEUED_OPERATIONS,
    maximum: MAX_QUEUED_OPERATIONS_LIMIT,
    name: 'controlPlane.maxQueuedOperations',
  });
  const maxConcurrentBodyReads = boundedPositiveInteger({
    value: options.maxConcurrentBodyReads,
    fallback: DEFAULT_MAX_CONCURRENT_BODY_READS,
    maximum: MAX_CONCURRENT_BODY_READS_LIMIT,
    name: 'controlPlane.maxConcurrentBodyReads',
  });
  const requestTimeoutMs = boundedPositiveInteger({
    value: options.requestTimeoutMs,
    fallback: DEFAULT_REQUEST_TIMEOUT_MS,
    maximum: MAX_REQUEST_TIMEOUT_MS,
    name: 'controlPlane.requestTimeoutMs',
  });
  const admit = createControlPlaneAdmission(admissionLimit, admissionWindowMs);
  const acquire = createControlPlaneOperationQueue(maxQueuedOperations);
  const acquireBodyRead = createControlPlaneConcurrencySlots(
    maxConcurrentBodyReads,
    maxQueuedOperations,
  );

  return async (request, response) => {
    if (!admit()) {
      writeProblem(response, {
        status: 429,
        title: 'Control-plane admission limit exceeded',
      });
      return;
    }
    try {
      await executeControlPlaneRoute(
        {
          options,
          limits: { maxBodyBytes, requestTimeoutMs, acquireBodyRead },
          acquire,
        },
        request,
        response,
      );
    } catch (error) {
      writeControlPlaneFailure(response, error);
    }
  };
}
