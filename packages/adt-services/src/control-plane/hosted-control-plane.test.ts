import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertBoundedHostedControlPlaneInput,
  ControlPlaneAuditProducer,
  createDigestHostedControlPlaneAuthorizer,
  digestControlPlaneJson,
  emptyHostedControlPlaneState,
  hostedControlPlaneSha256,
  HOSTED_CONTROL_PLANE_BACKUP_ENVELOPE_NODE_RESERVE,
  HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS,
  HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
  HostedControlPlaneService,
  JsonFileHostedControlPlaneStateStore,
  requireHostedControlPlaneOperator,
  requireStructurallyValidControlPlaneBundle,
  validateHostedControlPlaneState,
  type CentralizedAuditEnvelope,
  type HostedControlPlaneBackup,
  type HostedControlPlaneOperatorIdentity,
  type HostedControlPlaneOperatorRole,
  type HostedControlPlaneState,
  type ControlPlaneBundle,
} from './index';
import { InMemoryHostedControlPlaneStateStore } from './hosted-control-plane-memory-store';
import {
  CONTROL_PLANE_FIXTURE_NOW,
  createControlPlaneTestFixture,
} from './fixtures';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'hosted-control-plane-'));
  temporaryDirectories.push(directory);
  return directory;
}

function digest(value: string): string {
  return hostedControlPlaneSha256(value);
}

function identity(
  tenantId: string,
  roles: readonly HostedControlPlaneOperatorRole[],
): HostedControlPlaneOperatorIdentity {
  return {
    operatorIdDigest: digest('operator-one'),
    tenantBindings: [
      {
        tenantId,
        roles,
        bindingDigest: digest(`binding:${tenantId}`),
      },
    ],
  };
}

function authorizerFor(operatorIdentity: HostedControlPlaneOperatorIdentity) {
  return {
    authorize: () => operatorIdentity,
  };
}

function stateWithArtifact(tenantId: string): HostedControlPlaneState {
  const fixture = createControlPlaneTestFixture();
  const signedBundle = fixture.bundle as ControlPlaneBundle;
  return {
    ...emptyHostedControlPlaneState(tenantId, 'deployment-one'),
    bundleArtifacts: [
      {
        tenantId,
        artifactDigest: signedBundle.canonicalDigest.value,
        bundleId: signedBundle.bundleId,
        generation: signedBundle.generation,
        issuedAt: signedBundle.issuedAt,
        activationAt: signedBundle.activationAt,
        expiresAt: signedBundle.expiresAt,
        validationReportDigest: digest('validation-report'),
        signedBundle,
        evidenceClass: 'static',
      },
    ],
  };
}

function jsonNodeCount(value: unknown): number {
  if (Array.isArray(value)) {
    return value.reduce<number>(
      (count, item) => count + jsonNodeCount(item),
      1,
    );
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).reduce<number>(
      (count, item) => count + jsonNodeCount(item),
      1,
    );
  }
  return 1;
}

describe('hosted control-plane operator authorization foundation', () => {
  it('rejects self-asserted identity, role, tenant, and credential claims before authorization', async () => {
    const payload = {
      operatorId: 'self-asserted-root',
      roles: ['operator_admin'],
      tenantId: 'tenant-one',
      credentials: { secret: 'must-not-be-echoed' },
    };
    const promise = requireHostedControlPlaneOperator({
      operation: 'foundation.test',
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
      requiredRoles: ['operator_admin'],
      authorizer: authorizerFor(identity('tenant-one', ['operator_admin'])),
      operationPayload: payload,
    });
    await expect(promise).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_SELF_ASSERTED_CLAIM',
    });
    await expect(promise).rejects.not.toThrowError(
      /self-asserted-root|must-not-be-echoed/u,
    );
  });

  it('fails closed when the injected authorizer is missing', async () => {
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_AUTHORIZER_MISSING',
    });
  });

  it('denies cross-tenant authorization without disclosing resource existence', async () => {
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-two',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer: authorizerFor(identity('tenant-one', ['operator_admin'])),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_TENANT_BINDING_MISSING',
      message: 'hosted control-plane operation is not authorized',
    });
  });

  it('denies a tenant-bound operator missing the required role', async () => {
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer: authorizerFor(identity('tenant-one', ['support_reader'])),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING',
    });
  });

  it('accepts typed authorizer identity bound to the tenant and required role', async () => {
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer: authorizerFor(identity('tenant-one', ['operator_admin'])),
      }),
    ).resolves.toMatchObject({ tenantId: 'tenant-one' });
  });
});

describe('reference digest operator authorizer', () => {
  function digestAuthorizer(credential: () => string | undefined) {
    return createDigestHostedControlPlaneAuthorizer({
      credential,
      entries: [
        {
          operatorIdDigest: digest('operator-one'),
          credentialDigest: digest('correct-reference-credential'),
          tenantBindings: [
            {
              tenantId: 'tenant-one',
              roles: ['operator_admin'],
              bindingDigest: digest('binding:tenant-one'),
            },
          ],
        },
      ],
    });
  }

  it('accepts the configured credential digest without exposing raw credential material', async () => {
    const authorizer = digestAuthorizer(() => 'correct-reference-credential');
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer,
      }),
    ).resolves.toMatchObject({ tenantId: 'tenant-one' });
    expect(JSON.stringify(authorizer)).not.toContain(
      'correct-reference-credential',
    );
  });

  it('rejects ambiguous duplicate authority at configuration time', () => {
    const entry = {
      operatorIdDigest: digest('operator-one'),
      credentialDigest: digest('shared-reference-credential'),
      tenantBindings: [
        {
          tenantId: 'tenant-one',
          roles: ['operator_admin'] as const,
          bindingDigest: digest('binding:tenant-one'),
        },
      ],
    };
    expect(() =>
      createDigestHostedControlPlaneAuthorizer({
        credential: () => undefined,
        entries: [
          entry,
          {
            ...entry,
            operatorIdDigest: digest('operator-two'),
          },
        ],
      }),
    ).toThrowError(
      expect.objectContaining({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' }),
    );
  });

  it('denies wrong or missing credentials fail-closed', async () => {
    for (const credential of [
      () => 'wrong-reference-credential',
      () => undefined,
    ]) {
      await expect(
        requireHostedControlPlaneOperator({
          operation: 'foundation.test',
          tenantId: 'tenant-one',
          deploymentId: 'deployment-one',
          requiredRoles: ['operator_admin'],
          authorizer: digestAuthorizer(credential),
        }),
      ).rejects.toMatchObject({
        reasonCode: 'HOSTED_OPERATOR_IDENTITY_MISSING',
        message: 'hosted control-plane operation is not authorized',
      });
    }

    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer: digestAuthorizer(() => 'x'.repeat(257)),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_IDENTITY_MISSING',
    });
  });

  it('enforces the operator credential byte boundary with a matching digest', async () => {
    const validCredential = `${'€'.repeat(85)}x`;
    const oversizedCredential = `${validCredential}x`;
    expect(Buffer.byteLength(validCredential, 'utf8')).toBe(256);
    expect(validCredential).toHaveLength(86);
    expect(Buffer.byteLength(oversizedCredential, 'utf8')).toBe(257);
    const authorizer = createDigestHostedControlPlaneAuthorizer({
      credential: () => validCredential,
      entries: [
        {
          operatorIdDigest: digest('operator-one'),
          credentialDigest: digest(validCredential),
          tenantBindings: [
            {
              tenantId: 'tenant-one',
              roles: ['operator_admin'],
              bindingDigest: digest('binding:tenant-one'),
            },
          ],
        },
      ],
    });
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer,
      }),
    ).resolves.toMatchObject({ tenantId: 'tenant-one' });

    const oversizedAuthorizer = createDigestHostedControlPlaneAuthorizer({
      credential: () => oversizedCredential,
      entries: [
        {
          operatorIdDigest: digest('operator-one'),
          credentialDigest: digest(oversizedCredential),
          tenantBindings: [
            {
              tenantId: 'tenant-one',
              roles: ['operator_admin'],
              bindingDigest: digest('binding:tenant-one'),
            },
          ],
        },
      ],
    });
    await expect(
      requireHostedControlPlaneOperator({
        operation: 'foundation.test',
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
        requiredRoles: ['operator_admin'],
        authorizer: oversizedAuthorizer,
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_IDENTITY_MISSING',
    });
  });

  it('bounds configured operator entries', () => {
    expect(() =>
      createDigestHostedControlPlaneAuthorizer({
        credential: () => undefined,
        entries: Array.from(
          { length: HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS + 1 },
          (_value, index) => ({
            operatorIdDigest: digest(`operator-${index}`),
            credentialDigest: digest(`credential-${index}`),
            tenantBindings: [
              {
                tenantId: 'tenant-one',
                roles: ['operator_admin'] as const,
                bindingDigest: digest(`binding-${index}`),
              },
            ],
          }),
        ),
      }),
    ).toThrowError(
      expect.objectContaining({
        reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      }),
    );
  });
});

describe('hosted control-plane bounded validation', () => {
  it('rejects accessor properties before reading hostile input', () => {
    const hostile: Record<string, unknown> = {};
    let reads = 0;
    Object.defineProperty(hostile, 'mutating', {
      enumerable: true,
      get: () => {
        reads += 1;
        return reads;
      },
    });
    expect(() => {
      assertBoundedHostedControlPlaneInput(hostile, 'hostile');
    }).toThrowError(
      expect.objectContaining({
        code: 'CP_HOSTED_CONTRACT_INPUT_INVALID',
        reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID',
      }),
    );
    expect(reads).toBe(0);
  });

  it('rejects collections beyond the bounded item count', () => {
    expect(() => {
      assertBoundedHostedControlPlaneInput(
        { items: Array.from({ length: 257 }, () => 'x') },
        'hostile',
      );
    }).toThrowError(
      expect.objectContaining({
        reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      }),
    );
  });

  it('rejects invalid node-limit overrides at the public boundary', () => {
    for (const maxNodes of [Number.NaN, Number.POSITIVE_INFINITY, 0, 4097]) {
      expect(() => {
        assertBoundedHostedControlPlaneInput(null, 'hostile', maxNodes);
      }).toThrowError(
        expect.objectContaining({
          reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID',
        }),
      );
    }
  });

  it('rejects deeply nested input with bounded traversal work', () => {
    let hostile: unknown = { leaf: true };
    for (let index = 0; index < 40; index += 1) {
      hostile = { next: hostile };
    }
    expect(() => {
      assertBoundedHostedControlPlaneInput(hostile, 'hostile');
    }).toThrowError(
      expect.objectContaining({
        reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      }),
    );
  });

  it('rejects prototype-pollution keys in validated state', () => {
    const state = structuredClone(
      emptyHostedControlPlaneState('tenant-one', 'deployment-one'),
    ) as unknown as Record<string, unknown>;
    Object.defineProperty(state, '__proto__', {
      enumerable: true,
      value: { polluted: true },
    });
    expect(() => {
      validateHostedControlPlaneState(state);
    }).toThrowError(
      expect.objectContaining({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' }),
    );
  });

  it('rejects artifact evidence inconsistent with its signed bundle or assignment references', () => {
    const state = stateWithArtifact('tenant-one');
    const artifact = state.bundleArtifacts.at(0);
    if (artifact === undefined) throw new Error('artifact fixture missing');
    expect(() => {
      validateHostedControlPlaneState({
        ...state,
        bundleArtifacts: [{ ...artifact, generation: artifact.generation + 1 }],
      });
    }).toThrowError(/exactly match artifact metadata/u);
    expect(() => {
      validateHostedControlPlaneState({
        ...state,
        activationAssignments: [
          {
            tenantId: 'tenant-one',
            activationId: 'activation-missing',
            artifactDigest: digest('missing-artifact'),
            generation: artifact.generation,
            assignedAt: CONTROL_PLANE_FIXTURE_NOW,
            assignedByOperatorDigest: digest('operator-one'),
          },
        ],
      });
    }).toThrowError(/missing or mismatched artifact evidence/u);
  });

  it('rejects artifact signed-bundle payload digest inconsistency', () => {
    const state = stateWithArtifact('tenant-one');
    const artifact = state.bundleArtifacts[0];
    const tamperedSignedBundle = {
      ...artifact.signedBundle,
      bundleId: 'tampered-payload-bundle',
    };
    expect(() => {
      validateHostedControlPlaneState({
        ...state,
        bundleArtifacts: [
          {
            ...artifact,
            bundleId: tamperedSignedBundle.bundleId,
            signedBundle: tamperedSignedBundle,
          },
        ],
      });
    }).toThrowError(/must exactly match artifact metadata/u);
  });

  it('rejects non-monotonic activation authority evidence', () => {
    const state = stateWithArtifact('tenant-one');
    const artifact = state.bundleArtifacts[0];
    const assignments = [
      {
        tenantId: 'tenant-one',
        activationId: 'activation-high',
        artifactDigest: artifact.artifactDigest,
        generation: artifact.generation,
        assignedAt: CONTROL_PLANE_FIXTURE_NOW,
        assignedByOperatorDigest: digest('operator-one'),
      },
      {
        tenantId: 'tenant-one',
        activationId: 'activation-low',
        artifactDigest: artifact.artifactDigest,
        generation: artifact.generation - 1,
        assignedAt: CONTROL_PLANE_FIXTURE_NOW,
        assignedByOperatorDigest: digest('operator-one'),
      },
    ];
    expect(() => {
      validateHostedControlPlaneState({
        ...state,
        activationAssignments: assignments,
      });
    }).toThrowError(/duplicate activation authority/u);
    const fixture = createControlPlaneTestFixture();
    const lowerSignedBundle = requireStructurallyValidControlPlaneBundle(
      fixture.signBundle({
        ...fixture.unsignedBundle,
        bundleId: 'lower-artifact-bundle',
        generation: artifact.generation - 1,
      }),
    );
    const lowerArtifact = {
      tenantId: 'tenant-one',
      artifactDigest: lowerSignedBundle.canonicalDigest.value,
      bundleId: lowerSignedBundle.bundleId,
      generation: lowerSignedBundle.generation,
      issuedAt: lowerSignedBundle.issuedAt,
      activationAt: lowerSignedBundle.activationAt,
      expiresAt: lowerSignedBundle.expiresAt,
      validationReportDigest: digest('lower-validation-report'),
      signedBundle: lowerSignedBundle,
      evidenceClass: 'static' as const,
    };
    expect(() => {
      validateHostedControlPlaneState({
        ...state,
        bundleArtifacts: [artifact, lowerArtifact],
        activationAssignments: [
          assignments[0],
          { ...assignments[1], artifactDigest: lowerArtifact.artifactDigest },
        ],
      });
    }).toThrowError(/non-monotonic activation authority/u);
  });

  it('rejects child records that escape the state tenant scope', () => {
    const state = stateWithArtifact('tenant-one');
    const escaped: HostedControlPlaneState = {
      ...state,
      bundleArtifacts: [
        {
          ...state.bundleArtifacts[0],
          tenantId: 'tenant-two',
        },
      ],
    };
    expect(() => {
      validateHostedControlPlaneState(escaped);
    }).toThrowError(
      expect.objectContaining({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' }),
    );
  });
});

describe('hosted control-plane JSON reference store', () => {
  it('roundtrips canonical tenant state atomically within one process', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    const store = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    const state = stateWithArtifact('tenant-one');
    await store.write(state);
    await expect(store.read()).resolves.toEqual(state);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally inspects bounded temporary files under mkdtemp.
    expect(readdirSync(directory)).toEqual(['state.json']);
  });

  it('rejects a corrupted persistence file fail-closed', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes bounded temporary files under mkdtemp.
    writeFileSync(filePath, '{"schemaVersion":', 'utf8');
    const store = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    await expect(store.read()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_CORRUPT',
    });
  });

  it('rejects digest mismatch as corruption', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    const store = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    const state = emptyHostedControlPlaneState('tenant-one', 'deployment-one');
    await store.write(state);

    const corrupted = `{"schemaVersion":"hosted-control-plane-store/v1","tenantId":"tenant-one","stateDigest":"${'0'.repeat(64)}","state":${JSON.stringify(state)}}`;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes bounded temporary files under mkdtemp.
    writeFileSync(filePath, corrupted, 'utf8');
    await expect(store.read()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_CORRUPT',
    });

    const unexpectedKeyDocument = {
      schemaVersion: 'hosted-control-plane-store/v1',
      tenantId: 'tenant-one',
      stateDigest: digestControlPlaneJson(state),
      state,
      unexpected: true,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes bounded temporary files under mkdtemp.
    writeFileSync(filePath, JSON.stringify(unexpectedKeyDocument), 'utf8');
    await expect(store.read()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_CORRUPT',
    });
  });

  it('rejects cross-tenant and cross-deployment state writes', async () => {
    const directory = temporaryDirectory();
    const store = new JsonFileHostedControlPlaneStateStore(
      join(directory, 'state.json'),
      {
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
      },
    );
    await expect(
      store.write(emptyHostedControlPlaneState('tenant-two', 'deployment-one')),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_STORE_TENANT_MISMATCH' });
    await expect(
      store.write(emptyHostedControlPlaneState('tenant-one', 'deployment-two')),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_STORE_TENANT_MISMATCH' });
  });

  it('continues serializing store operations after a rejected write', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    const store = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    const state = emptyHostedControlPlaneState('tenant-one', 'deployment-one');
    await expect(
      store.write(emptyHostedControlPlaneState('tenant-two', 'deployment-one')),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_STORE_TENANT_MISMATCH' });
    await expect(store.write(state)).resolves.toBeUndefined();
    await expect(store.read()).resolves.toEqual(state);
  });

  it('rejects a persisted deployment scope mismatch on read', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    const writer = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    await writer.write(
      emptyHostedControlPlaneState('tenant-one', 'deployment-one'),
    );
    const reader = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-two',
    });
    await expect(reader.read()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_TENANT_MISMATCH',
    });
  });

  it('rejects embedded state tenant evidence that escapes the store scope', async () => {
    const directory = temporaryDirectory();
    const filePath = join(directory, 'state.json');
    const state = emptyHostedControlPlaneState('tenant-two', 'deployment-one');
    const document = {
      schemaVersion: 'hosted-control-plane-store/v1',
      tenantId: 'tenant-one',
      stateDigest: digestControlPlaneJson(state),
      state,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes bounded temporary files under mkdtemp.
    writeFileSync(filePath, JSON.stringify(document), 'utf8');
    const store = new JsonFileHostedControlPlaneStateStore(filePath, {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-one',
    });
    await expect(store.read()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_TENANT_MISMATCH',
    });
  });
  it('creates temporary writes in the resolved destination directory', async () => {
    const directory = temporaryDirectory();
    const child = join(directory, 'actual', 'child');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test creates bounded temporary directories under mkdtemp.
    mkdirSync(child, { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test creates a bounded temporary symlink under mkdtemp.
    symlinkSync(child, join(directory, 'link'), 'dir');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test chmods only its bounded mkdtemp directory.
    chmodSync(directory, 0o555);
    try {
      const filePath = `${join(directory, 'link')}/../state.json`;
      const store = new JsonFileHostedControlPlaneStateStore(filePath, {
        tenantId: 'tenant-one',
        deploymentId: 'deployment-one',
      });
      const state = emptyHostedControlPlaneState(
        'tenant-one',
        'deployment-one',
      );
      await expect(store.write(state)).resolves.toBeUndefined();
      await expect(store.read()).resolves.toEqual(state);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test reads only its bounded mkdtemp directory.
      expect(readdirSync(join(directory, 'actual'))).toContain('state.json');
    } finally {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test restores permissions only on its bounded mkdtemp directory.
      chmodSync(directory, 0o700);
    }
  });

  it('rejects enrollment evidence with non-monotonic expiry timestamps', () => {
    const state = emptyHostedControlPlaneState(
      'tenant-one',
      'deployment-fixture',
    );
    const enrollment = {
      tenantId: 'tenant-one',
      instanceId: 'instance-one',
      enrolledAt: '2026-12-14T12:00:00Z',
      enrollmentExpiresAt: '2026-12-14T11:59:59Z',
      leaseExpiresAt: '2026-12-14T11:59:59Z',
      enrollmentDigest: digest('enrollment'),
      instanceCredentialDigest: digest('credential'),
    };
    expect(() => {
      validateHostedControlPlaneState({ ...state, enrollments: [enrollment] });
    }).toThrowError(/timestamps are not in the required order/u);
  });
});

describe('hosted control-plane service operations', () => {
  const allRoles: readonly HostedControlPlaneOperatorRole[] = [
    'bundle_publisher',
    'activation_manager',
    'enrollment_admin',
    'recovery_observer',
    'support_reader',
    'backup_operator',
    'operator_admin',
  ];

  function harness(options?: {
    roles?: readonly HostedControlPlaneOperatorRole[];
    trustAnchors?: ReturnType<
      typeof createControlPlaneTestFixture
    >['validationInput']['trustAnchors'];
    store?: InMemoryHostedControlPlaneStateStore;
    heartbeatLeaseSeconds?: number;
    enrollmentTtlSeconds?: number;
  }) {
    const fixture = createControlPlaneTestFixture();
    let now = CONTROL_PLANE_FIXTURE_NOW;
    const store =
      options?.store ??
      new InMemoryHostedControlPlaneStateStore(
        'tenant-one',
        'deployment-fixture',
      );
    const authorizer = authorizerFor(
      identity('tenant-one', options?.roles ?? allRoles),
    );
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors:
        options?.trustAnchors ?? fixture.validationInput.trustAnchors,
      store,
      authorizer,
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      heartbeatLeaseSeconds: options?.heartbeatLeaseSeconds ?? 60,
      enrollmentTtlSeconds: options?.enrollmentTtlSeconds ?? 3600,
      now: () => now,
    });
    return {
      fixture,
      service,
      store,
      setNow(value: string) {
        now = value;
      },
    };
  }

  it('continues serializing service mutations after a rejected publication', async () => {
    const { fixture, service } = harness();
    await expect(
      service.publishBundle({ bundle: { malformed: true } }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BUNDLE_VALIDATION_FAILED' });
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.validationReport.status).toBe('pass');
  });

  it('reserves the measured worst-case backup envelope node overhead', async () => {
    const { fixture, service, store } = harness();
    for (
      let index = 0;
      index < HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS;
      index += 1
    ) {
      const unsigned = structuredClone(fixture.unsignedBundle);
      unsigned.bundleId = `fixture-bundle-${index}`;
      unsigned.generation =
        (fixture.unsignedBundle.generation as number) + index;
      await service.publishBundle({ bundle: fixture.signBundle(unsigned) });
    }
    const exported = await service.exportBackup();
    const state = await store.read();
    expect(jsonNodeCount(exported.backup) - jsonNodeCount(state)).toBe(
      HOSTED_CONTROL_PLANE_BACKUP_ENVELOPE_NODE_RESERVE,
    );
  });

  it('rejects stored state outside the configured service tenant scope', async () => {
    const store = new InMemoryHostedControlPlaneStateStore(
      'tenant-one',
      'deployment-fixture',
    );
    await store.write(
      emptyHostedControlPlaneState('tenant-two', 'deployment-fixture'),
    );
    const { service } = harness({ store });
    await expect(service.supportStatus()).rejects.toMatchObject({
      reasonCode: 'HOSTED_STORE_TENANT_MISMATCH',
    });
  });

  it('clamps initial and renewed heartbeat leases to enrollment expiry', async () => {
    const control = harness({
      heartbeatLeaseSeconds: 60,
      enrollmentTtlSeconds: 30,
    });
    const enrolled = await control.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    expect(enrolled.enrollment.leaseExpiresAt).toBe(
      enrolled.enrollment.enrollmentExpiresAt,
    );
    control.setNow('2026-12-14T12:00:20Z');
    const heartbeat = await control.service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
      heartbeatId: 'heartbeat-clamped',
    });
    expect(heartbeat.heartbeat.status).toBe('accepted');
    expect(heartbeat.heartbeat.leaseExpiresAt).toBe(
      enrolled.enrollment.enrollmentExpiresAt,
    );
  });

  it('publishes, inspects, and assigns a validated signed bundle without storing raw bundle content', async () => {
    const { fixture, service, store } = harness();
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.validationReport.status).toBe('pass');
    expect(published.artifact.generation).toBeGreaterThan(0);
    expect(published.artifact.validationReportDigest).toBe(
      published.validationReportDigest,
    );
    expect(JSON.stringify(await store.read())).not.toContain(
      'safeBaselineOverlay',
    );

    const inspected = await service.inspectBundle({
      artifactDigest: published.artifact.artifactDigest,
    });
    expect(inspected.artifact).toEqual(published.artifact);

    const assigned = await service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    expect(assigned.assignment.artifactDigest).toBe(
      published.artifact.artifactDigest,
    );
    expect(assigned.assignment.assignedByOperatorDigest).toBe(
      digest('operator-one'),
    );
  });

  it('keeps artifact evidence immutable when the same bundle is republished', async () => {
    const { fixture, service, store } = harness();
    const first = await service.publishBundle({ bundle: fixture.bundle });
    const second = await service.publishBundle({ bundle: fixture.bundle });
    const state = await store.read();
    expect(state.bundleArtifacts).toHaveLength(1);
    expect(state.bundleArtifacts[0]).toEqual(first.artifact);
    expect(second.artifact).toEqual(first.artifact);
  });

  it('rejects flat self-asserted operator claims before mutation', async () => {
    const { fixture, service, store } = harness();
    const before = await store.read();
    await expect(
      service.publishBundle({
        bundle: fixture.bundle,
        operatorId: 'self-asserted-root',
      } as never),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_SELF_ASSERTED_CLAIM',
    });
    expect(await store.read()).toEqual(before);
  });

  it('rejects missing and unknown operation fields with stable hosted errors', async () => {
    const { service } = harness();
    await expect(service.publishBundle({} as never)).rejects.toMatchObject({
      reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID',
    });
    await expect(
      service.publishBundle({ bundle: {}, unexpected: true } as never),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' });
    await expect(service.rehearseRestore(null as never)).rejects.toMatchObject({
      reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID',
    });
    await expect(
      service.rehearseRestore({ backup: {}, unexpected: true } as never),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' });
  });

  it('rejects sparse hostile operation input with a stable hosted error', async () => {
    const { service } = harness();
    const sparse: unknown[] = [];
    sparse.length = 1;
    await expect(
      service.publishBundle({ bundle: sparse }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_INVALID' });
  });

  it('retains an immutable copy of deployment trust anchors', async () => {
    const fixture = createControlPlaneTestFixture();
    const anchors = fixture.validationInput.trustAnchors.map((anchor) => ({
      ...anchor,
    }));
    const { service } = harness({ trustAnchors: anchors });
    (anchors[0] as { publicKeySpkiBase64: string }).publicKeySpkiBase64 =
      'mutated-after-construction';
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.validationReport.status).toBe('pass');
  });

  it('rejects an expired bundle at publication without mutation', async () => {
    const control = harness();
    const { fixture, service, store } = control;
    control.setNow('2026-12-14T14:00:00Z');
    await expect(
      service.publishBundle({ bundle: fixture.bundle }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BUNDLE_VALIDATION_FAILED',
    });
    expect((await store.read()).bundleArtifacts).toHaveLength(0);
  });

  it('bounds service configuration collections and environment fingerprints', () => {
    const fixture = createControlPlaneTestFixture();
    const store = new InMemoryHostedControlPlaneStateStore(
      'tenant-one',
      'deployment-fixture',
    );
    const base = {
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http' as const,
      environmentClass: 'test' as const,
      trustAnchors: fixture.validationInput.trustAnchors,
      store,
      authorizer: authorizerFor(identity('tenant-one', ['operator_admin'])),
    };
    expect(
      () =>
        new HostedControlPlaneService({
          ...base,
          trustAnchors: Array.from(
            { length: HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS + 1 },
            () => fixture.validationInput.trustAnchors[0],
          ),
        }),
    ).toThrowError(
      expect.objectContaining({
        reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      }),
    );
    expect(
      () =>
        new HostedControlPlaneService({
          ...base,
          environmentFingerprint: 'x'.repeat(257),
        }),
    ).toThrowError(
      expect.objectContaining({
        reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      }),
    );
  });

  it('rejects activation assignment when configured trust is no longer valid', async () => {
    const fixture = createControlPlaneTestFixture();
    const expiringAnchors = fixture.validationInput.trustAnchors.map(
      (anchor) => ({
        ...anchor,
        validUntil: '2026-12-14T12:30:00Z',
      }),
    );
    const control = harness({ trustAnchors: expiringAnchors });
    const { service } = control;
    const published = await service.publishBundle({ bundle: fixture.bundle });
    control.setNow('2026-12-14T12:40:00Z');
    await expect(
      service.assignActivation({
        artifactDigest: published.artifact.artifactDigest,
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BUNDLE_VALIDATION_FAILED' });
    expect(
      (await service.reconcileRecovery()).currentAssignment,
    ).toBeUndefined();
  });

  it('rejects activation of a lower generation after a higher generation is published', async () => {
    const { fixture, service } = harness();
    const first = await service.publishBundle({ bundle: fixture.bundle });
    const unsigned = structuredClone(fixture.unsignedBundle) as {
      generation: number;
      bundleId: string;
    };
    unsigned.generation = first.artifact.generation + 1;
    unsigned.bundleId = 'fixture-bundle-newer';
    const newer = await service.publishBundle({
      bundle: fixture.signBundle(unsigned as Record<string, unknown>),
    });
    expect(newer.artifact.generation).toBe(first.artifact.generation + 1);
    await expect(
      service.assignActivation({
        artifactDigest: first.artifact.artifactDigest,
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_ACTIVATION_TARGET_MISMATCH',
    });
  });

  it('rejects cross-anchor tenant replay without mutating stored authority', async () => {
    const fixtureOne = createControlPlaneTestFixture();
    const fixtureTwo = createControlPlaneTestFixture();
    const { service, store } = harness({
      trustAnchors: fixtureTwo.validationInput.trustAnchors,
    });
    await expect(
      service.publishBundle({ bundle: fixtureOne.bundle }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BUNDLE_VALIDATION_FAILED',
    });
    expect((await store.read()).bundleArtifacts).toHaveLength(0);
  });

  it('rejects new artifacts and enrollments at bounded collection capacity', async () => {
    const artifactHarness = harness();
    const capacityArtifacts = Array.from(
      { length: HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS },
      (_, index) => {
        const signedBundle = requireStructurallyValidControlPlaneBundle(
          artifactHarness.fixture.signBundle({
            ...artifactHarness.fixture.unsignedBundle,
            bundleId: `capacity-bundle-${index + 1}`,
            generation: index + 1,
          }),
        );
        return {
          tenantId: 'tenant-one',
          artifactDigest: signedBundle.canonicalDigest.value,
          bundleId: signedBundle.bundleId,
          generation: signedBundle.generation,
          issuedAt: signedBundle.issuedAt,
          activationAt: signedBundle.activationAt,
          expiresAt: signedBundle.expiresAt,
          validationReportDigest: digest(`validation-report-${index}`),
          signedBundle,
          evidenceClass: 'static' as const,
        };
      },
    );
    await artifactHarness.store.write({
      ...emptyHostedControlPlaneState('tenant-one', 'deployment-fixture'),
      bundleArtifacts: capacityArtifacts,
    });
    const higherGenerationBundle = artifactHarness.fixture.signBundle({
      ...artifactHarness.fixture.unsignedBundle,
      bundleId: `capacity-bundle-${HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS + 1}`,
      generation: HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS + 1,
    });
    await expect(
      artifactHarness.service.publishBundle({
        bundle: higherGenerationBundle,
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE' });

    const enrollmentHarness = harness();
    const timestamp = CONTROL_PLANE_FIXTURE_NOW;
    await enrollmentHarness.store.write({
      ...emptyHostedControlPlaneState('tenant-one', 'deployment-fixture'),
      enrollments: Array.from(
        { length: HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS },
        (_, index) => ({
          tenantId: 'tenant-one',
          instanceId: `bounded-instance-${index}`,
          enrolledAt: timestamp,
          enrollmentExpiresAt: '2026-12-14T12:00:01Z',
          leaseExpiresAt: '2026-12-14T12:00:01Z',
          enrollmentDigest: digest(`enrollment-${index}`),
          instanceCredentialDigest: digest(`credential-${index}`),
        }),
      ),
    });
    await expect(
      enrollmentHarness.service.enrollInstance({
        instanceId: 'one-more-instance',
        instanceCredential: 'instance-credential',
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE' });
  });

  it('denies publication for an operator missing the publisher role before mutation', async () => {
    const { fixture, service, store } = harness({ roles: ['support_reader'] });
    await expect(
      service.publishBundle({ bundle: fixture.bundle }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING' });
    expect((await store.read()).bundleArtifacts).toHaveLength(0);
  });

  it('enrolls instances, accepts heartbeats, rejects replay without renewal, and expires leases', async () => {
    const control = harness();
    const { fixture, service } = control;
    const published = await service.publishBundle({ bundle: fixture.bundle });
    await service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    const credential = 'instance-credential';
    const enrolled = await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });

    const first = await service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: credential,
      heartbeatId: 'heartbeat-one',
      generation: published.artifact.generation,
      digest: published.artifact.artifactDigest,
    });
    expect(first.heartbeat.status).toBe('accepted');
    expect(first.recovery?.classification).toBe('matches-authority');
    expect(JSON.stringify(first.assignment)).not.toContain(
      digest('operator-one'),
    );

    const replay = await service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: credential,
      heartbeatId: 'heartbeat-one',
    });
    expect(replay.heartbeat.status).toBe('rejected');
    expect(replay.heartbeat.leaseExpiresAt).toBe(
      first.heartbeat.leaseExpiresAt,
    );
    expect(replay.assignment).toBeUndefined();

    control.setNow('2026-12-14T12:02:00Z');
    const expired = await service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: credential,
      heartbeatId: 'heartbeat-two',
    });
    expect(expired.heartbeat.status).toBe('expired');
    expect(expired.heartbeat.leaseExpiresAt).toBe(
      enrolled.enrollment.leaseExpiresAt,
    );
    expect(expired.assignment).toBeUndefined();
  });

  it('does not expose or match expired activation authority', async () => {
    const control = harness();
    const { fixture, service } = control;
    const longLivedBundle = fixture.signBundle({
      ...fixture.unsignedBundle,
      bundleId: 'long-lived-authority-bundle',
      expiresAt: '2026-12-14T15:30:00Z',
    });
    const published = await service.publishBundle({ bundle: longLivedBundle });
    await service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    const credential = 'instance-credential';
    control.setNow('2026-12-14T15:40:00Z');
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });
    const heartbeat = await service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: credential,
      heartbeatId: 'heartbeat-after-authority-expiry',
      generation: published.artifact.generation,
      digest: published.artifact.artifactDigest,
    });
    expect(heartbeat.heartbeat.status).toBe('accepted');
    expect(heartbeat.assignment).toBeUndefined();
    expect(heartbeat.recovery?.classification).toBe('not-current-authority');
    const posture = await service.reconcileRecovery();
    expect(posture.currentAssignment).toBeUndefined();
    const status = await service.supportStatus();
    expect(status.currentAssignment).toBeUndefined();
  });

  it('rejects invalid instance credential evidence before mutation', async () => {
    const { service, store } = harness();
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    const before = await store.read();
    expect(JSON.stringify(before)).not.toContain('instance-credential');
    expect(JSON.stringify(before)).toContain(digest('instance-credential'));
    await expect(
      service.heartbeat({
        instanceId: 'instance-one',
        instanceCredential: 'wrong-instance-credential',
        heartbeatId: 'heartbeat-one',
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_INSTANCE_EVIDENCE_INVALID' });
    expect(await store.read()).toEqual(before);
  });

  it('fails closed for direct recovery recording at the collection bound', async () => {
    const { service, store } = harness();
    const credential = 'instance-credential';
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });
    const state = await store.read();
    await store.write({
      ...state,
      recoveryObservations: Array.from({ length: 256 }, (_, index) => ({
        tenantId: 'tenant-one',
        instanceId: 'instance-one',
        observedAt: CONTROL_PLANE_FIXTURE_NOW,
        generation: index + 1,
        digest: digest(`recovery-${index}`),
        classification: 'generation-gap' as const,
      })),
    });
    await expect(
      service.recordRecoveryObservation({
        instanceId: 'instance-one',
        instanceCredential: credential,
        generation: 1,
        digest: digest('new-recovery'),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE' });
  });

  it('renews an accepted heartbeat when recovery telemetry reaches its bound', async () => {
    const { service, store } = harness();
    const credential = 'instance-credential';
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });
    const state = await store.read();
    await store.write({
      ...state,
      recoveryObservations: Array.from({ length: 256 }, (_, index) => ({
        tenantId: 'tenant-one',
        instanceId: 'instance-one',
        observedAt: CONTROL_PLANE_FIXTURE_NOW,
        generation: index + 1,
        digest: digest(`recovery-${index}`),
        classification: 'generation-gap' as const,
      })),
    });

    const result = await service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: credential,
      heartbeatId: 'heartbeat-at-recovery-bound',
      generation: 300,
      digest: digest('heartbeat-recovery'),
    });

    expect(result.heartbeat.status).toBe('accepted');
    expect(result.recovery).toMatchObject({
      generation: 300,
      digest: digest('heartbeat-recovery'),
    });
    expect(result.recoveryPersistence).toBe('not-retained-capacity-bound');
    const after = await store.read();
    expect(after.recoveryObservations).toHaveLength(256);
    expect(after.recoveryObservations[0]?.generation).toBe(1);
    expect(after.recoveryObservations.at(-1)?.generation).toBe(256);
    expect(after.enrollments[0]?.leaseExpiresAt).toBe(
      result.heartbeat.leaseExpiresAt,
    );
  });

  it('does not treat published but unassigned artifacts as current authority', async () => {
    const { fixture, service } = harness();
    const published = await service.publishBundle({ bundle: fixture.bundle });
    const credential = 'instance-credential';
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });
    const unassigned = await service.recordRecoveryObservation({
      instanceId: 'instance-one',
      instanceCredential: credential,
      generation: published.artifact.generation,
      digest: published.artifact.artifactDigest,
    });
    expect(unassigned.classification).toBe('not-current-authority');
    await service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    const assigned = await service.recordRecoveryObservation({
      instanceId: 'instance-one',
      instanceCredential: credential,
      generation: published.artifact.generation,
      digest: published.artifact.artifactDigest,
    });
    expect(assigned.classification).toBe('matches-authority');

    const higherUnsigned = {
      ...fixture.unsignedBundle,
      bundleId: 'higher-published-bundle',
      generation: published.artifact.generation + 2,
    };
    await service.publishBundle({
      bundle: fixture.signBundle(higherUnsigned),
    });
    const missingIntermediate = await service.recordRecoveryObservation({
      instanceId: 'instance-one',
      instanceCredential: credential,
      generation: published.artifact.generation + 1,
      digest: digest('missing-intermediate'),
    });
    expect(missingIntermediate.classification).toBe('generation-gap');
  });

  it('records unknown higher generations and digest conflicts as evidence rather than authority', async () => {
    const { fixture, service } = harness();
    const published = await service.publishBundle({ bundle: fixture.bundle });
    const credential = 'instance-credential';
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: credential,
    });

    const unknown = await service.recordRecoveryObservation({
      instanceId: 'instance-one',
      instanceCredential: credential,
      generation: published.artifact.generation + 1,
      digest: digest('unknown-generation'),
    });
    expect(unknown.classification).toBe('unknown-higher-generation');

    const conflict = await service.recordRecoveryObservation({
      instanceId: 'instance-one',
      instanceCredential: credential,
      generation: published.artifact.generation,
      digest: digest('conflicting-digest'),
    });
    expect(conflict.classification).toBe('digest-conflict');

    const posture = await service.reconcileRecovery();
    expect(posture.highestObserved?.canonicalDigest).toBe(
      published.artifact.artifactDigest,
    );
    expect(posture.observations.map((item) => item.classification)).toEqual([
      'unknown-higher-generation',
      'digest-conflict',
    ]);
  });
});

describe('hosted control-plane backup/restore rehearsal and support evidence', () => {
  const operatorRoles: readonly HostedControlPlaneOperatorRole[] = [
    'bundle_publisher',
    'activation_manager',
    'enrollment_admin',
    'recovery_observer',
    'support_reader',
    'backup_operator',
    'operator_admin',
  ];

  function harness(options?: {
    roles?: readonly HostedControlPlaneOperatorRole[];
    fixture?: ReturnType<typeof createControlPlaneTestFixture>;
    trustAnchors?: ReturnType<
      typeof createControlPlaneTestFixture
    >['validationInput']['trustAnchors'];
    store?: InMemoryHostedControlPlaneStateStore;
  }) {
    const fixture = options?.fixture ?? createControlPlaneTestFixture();
    let now = CONTROL_PLANE_FIXTURE_NOW;
    const store =
      options?.store ??
      new InMemoryHostedControlPlaneStateStore(
        'tenant-one',
        'deployment-fixture',
      );
    const authorizer = authorizerFor(
      identity('tenant-one', options?.roles ?? operatorRoles),
    );
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors:
        options?.trustAnchors ?? fixture.validationInput.trustAnchors,
      store,
      authorizer,
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      heartbeatLeaseSeconds: 60,
      enrollmentTtlSeconds: 3600,
      now: () => now,
    });
    return {
      fixture,
      service,
      store,
      setNow(value: string) {
        now = value;
      },
    };
  }

  function resignBackup(
    backup: HostedControlPlaneBackup,
    patch: Record<string, unknown> = {},
  ): Record<string, unknown> {
    const mutated: Record<string, unknown> = {
      ...(structuredClone(backup) as unknown as Record<string, unknown>),
      ...patch,
    };
    delete mutated.backupDigest;
    return { ...mutated, backupDigest: digestControlPlaneJson(mutated) };
  }

  async function populate(
    harnessInstance: ReturnType<typeof harness>,
  ): Promise<{ artifactDigest: string; generation: number }> {
    const published = await harnessInstance.service.publishBundle({
      bundle: harnessInstance.fixture.bundle,
    });
    await harnessInstance.service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    await harnessInstance.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    await harnessInstance.service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
      heartbeatId: 'heartbeat-one',
      generation: published.artifact.generation,
      digest: published.artifact.artifactDigest,
    });
    return {
      artifactDigest: published.artifact.artifactDigest,
      generation: published.artifact.generation,
    };
  }

  it('roundtrips backup through validation-only rehearsal and explicit restore', async () => {
    const source = harness();
    const { artifactDigest } = await populate(source);
    const originalState = await source.store.read();

    const exported = await source.service.exportBackup();
    expect(exported.backup.schemaVersion).toBe(
      'hosted-control-plane-backup/v1',
    );
    expect(exported.backup.tenantId).toBe('tenant-one');
    expect(exported.backup.deploymentId).toBe('deployment-fixture');
    expect(exported.backup.generatedAt).toBe(CONTROL_PLANE_FIXTURE_NOW);
    expect(exported.backup.stateDigest).toBe(
      digestControlPlaneJson(originalState),
    );
    expect(exported.backup.artifactMetadata).toHaveLength(1);
    expect(exported.backup.artifactMetadata[0]?.artifactDigest).toBe(
      artifactDigest,
    );
    expect(exported.backup.counts).toMatchObject({
      bundleArtifacts: 1,
      activationAssignments: 1,
      enrollments: 1,
      heartbeats: 1,
    });
    const second = await source.service.exportBackup();
    expect(second.canonicalJson).toBe(exported.canonicalJson);
    expect(second.backupDigest).toBe(exported.backupDigest);

    const rehearsal = await source.service.rehearseRestore({
      backup: structuredClone(exported.backup),
    });
    expect(rehearsal.valid).toBe(true);
    expect(rehearsal.artifactDigests).toEqual([artifactDigest]);
    expect(await source.store.read()).toEqual(originalState);

    const target = harness({ fixture: source.fixture });
    expect(
      (
        await target.service.rehearseRestore({
          backup: structuredClone(exported.backup),
        })
      ).valid,
    ).toBe(true);
    expect((await target.store.read()).bundleArtifacts).toHaveLength(0);

    const restored = await target.service.restoreBackup({
      backup: structuredClone(exported.backup),
    });
    expect(restored.restored).toBe(true);
    expect(restored.backupDigest).toBe(exported.backupDigest);
    expect(await target.store.read()).toEqual(originalState);
  });

  it('rejects active backup authority when its trust anchor is no longer valid', async () => {
    const initial = harness();
    const published = await initial.service.publishBundle({
      bundle: initial.fixture.bundle,
    });
    await initial.service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    const exported = await initial.service.exportBackup();
    const expiredAnchors = initial.fixture.validationInput.trustAnchors.map(
      (anchor) => ({
        ...anchor,
        validUntil: CONTROL_PLANE_FIXTURE_NOW,
      }),
    );
    const rotated = harness({
      store: initial.store,
      trustAnchors: expiredAnchors,
    });
    await expect(
      rotated.service.rehearseRestore({ backup: exported.backup }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_VALIDATION_FAILED',
    });
  });

  it('rejects corrupted backup and state digests as atomic no-mutations', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    const before = await source.store.read();

    const corruptedDigest = structuredClone(
      exported.backup,
    ) as unknown as Record<string, unknown>;
    corruptedDigest.backupDigest = '0'.repeat(64);
    await expect(
      source.service.rehearseRestore({ backup: corruptedDigest }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_DIGEST_MISMATCH' });

    const corruptedState = resignBackup(exported.backup, {
      stateDigest: '0'.repeat(64),
    });
    await expect(
      source.service.rehearseRestore({ backup: corruptedState }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_DIGEST_MISMATCH' });

    await expect(
      source.service.restoreBackup({ backup: corruptedState }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_DIGEST_MISMATCH' });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects backup state escaping the configured tenant even when digests are consistent', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    const before = await source.store.read();
    const tamperedState = structuredClone(
      exported.backup.state,
    ) as unknown as Record<string, unknown>;
    tamperedState.tenantId = 'tenant-two';
    const patch: Record<string, unknown> = {
      state: tamperedState,
      stateDigest: digestControlPlaneJson(tamperedState),
    };
    const resigned = resignBackup(exported.backup, patch);
    await expect(
      source.service.restoreBackup({ backup: resigned }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_TENANT_MISMATCH' });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects incompatible backup schema versions', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    const incompatible = resignBackup(exported.backup, {
      schemaVersion: 'hosted-control-plane-backup/v0',
    });
    await expect(
      source.service.rehearseRestore({ backup: incompatible }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_SCHEMA_INCOMPATIBLE',
    });
  });

  it('rejects cross-tenant backup material', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    const crossTenant = resignBackup(exported.backup, {
      tenantId: 'tenant-two',
    });
    await expect(
      source.service.rehearseRestore({ backup: crossTenant }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_TENANT_MISMATCH' });
  });

  it('does not resurrect expired authority as active authority', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    source.setNow('2026-12-14T14:00:00Z');
    const before = await source.store.read();
    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('retains expired unassigned artifacts as anti-downgrade evidence', async () => {
    const source = harness();
    const published = await source.service.publishBundle({
      bundle: source.fixture.bundle,
    });
    const exported = await source.service.exportBackup();
    source.setNow('2026-12-14T14:00:00Z');

    const rehearsal = await source.service.rehearseRestore({
      backup: structuredClone(exported.backup),
    });
    expect(rehearsal.valid).toBe(true);
    expect(rehearsal.artifactDigests).toEqual([
      published.artifact.artifactDigest,
    ]);

    const target = harness({ fixture: source.fixture });
    target.setNow('2026-12-14T14:00:00Z');
    await expect(
      target.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).resolves.toMatchObject({ restored: true });
  });

  it('does not resurrect authority superseded by a higher observed generation', async () => {
    const source = harness();
    const first = await populate(source);
    const exported = await source.service.exportBackup();

    const unsigned = structuredClone(source.fixture.unsignedBundle) as Record<
      string,
      unknown
    >;
    unsigned.generation = first.generation + 1;
    unsigned.bundleId = 'fixture-bundle-newer';
    await source.service.publishBundle({
      bundle: source.fixture.signBundle(unsigned),
    });
    const before = await source.store.read();

    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('returns redacted support evidence without bundle, key, or credential material', async () => {
    const source = harness();
    const { artifactDigest, generation } = await populate(source);
    const status = await source.service.supportStatus();
    expect(status.counts).toMatchObject({
      bundleArtifacts: 1,
      activationAssignments: 1,
      enrollments: 1,
      heartbeats: 1,
    });
    expect(status.artifacts[0]?.artifactDigest).toBe(artifactDigest);
    expect(status.artifacts[0]?.generation).toBe(generation);
    expect(status.artifacts[0]?.expiresAt).toBe('2026-12-14T13:30:00Z');
    expect(status.currentAssignment?.artifactDigest).toBe(artifactDigest);
    expect(status.enrollments[0]?.instanceId).toBe('instance-one');
    expect(status.auditSupport.auditCapture).toBe('not_configured');
    expect(status.nonClaims.length).toBeGreaterThan(0);

    const json = JSON.stringify(status);
    const signedBundle = source.fixture.bundle as {
      signature: { value: string };
    };
    expect(json).not.toContain('signedBundle');
    expect(json).not.toContain(signedBundle.signature.value);
    expect(json).not.toContain(source.fixture.publicKeySpkiBase64);
    expect(json).not.toContain(digest('instance-credential'));
    expect(json).not.toContain('instance-credential');
  });

  it('keeps raw credentials out of backups and never echoes secret material in errors', async () => {
    const source = harness();
    await populate(source);
    const exported = await source.service.exportBackup();
    const backupJson = JSON.stringify(exported.backup);
    expect(backupJson).toContain(digest('instance-credential'));
    expect(backupJson).not.toContain('instance-credential');
    expect(backupJson).not.toContain('privateKey');
    const signedBundle = source.fixture.bundle as {
      signature: { value: string };
    };
    const statusJson = JSON.stringify(await source.service.supportStatus());
    expect(statusJson).not.toContain(signedBundle.signature.value);

    await expect(
      source.service.rehearseRestore({
        backup: { schemaVersion: 'x', canary: 'secret-canary-value' },
      }),
    ).rejects.not.toThrowError(/secret-canary-value/u);
  });

  it('enforces backup, restore-admin, and support role separation', async () => {
    const supportOnly = harness({ roles: ['support_reader'] });
    await expect(supportOnly.service.exportBackup()).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING',
    });
    await expect(
      supportOnly.service.rehearseRestore({ backup: {} }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING' });
    await expect(
      supportOnly.service.restoreBackup({ backup: {} }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING' });
    await expect(supportOnly.service.supportStatus()).resolves.toMatchObject({
      tenantId: 'tenant-one',
    });

    const backupOnly = harness({ roles: ['backup_operator'] });
    await expect(backupOnly.service.supportStatus()).rejects.toMatchObject({
      reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING',
    });
    await expect(
      backupOnly.service.restoreBackup({ backup: {} }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_OPERATOR_ROLE_MISSING' });
  });
});

describe('hosted control-plane backup anti-resurrection and metadata exactness', () => {
  const operatorRoles: readonly HostedControlPlaneOperatorRole[] = [
    'bundle_publisher',
    'activation_manager',
    'enrollment_admin',
    'recovery_observer',
    'support_reader',
    'backup_operator',
    'operator_admin',
  ];

  function harness() {
    const fixture = createControlPlaneTestFixture();
    let now = CONTROL_PLANE_FIXTURE_NOW;
    const store = new InMemoryHostedControlPlaneStateStore(
      'tenant-one',
      'deployment-fixture',
    );
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors: fixture.validationInput.trustAnchors,
      store,
      authorizer: authorizerFor(identity('tenant-one', operatorRoles)),
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      now: () => now,
    });
    return {
      fixture,
      service,
      store,
      setNow: (value: string) => (now = value),
    };
  }

  function resignBackup(
    backup: HostedControlPlaneBackup,
    patch: Record<string, unknown> = {},
  ): Record<string, unknown> {
    const mutated: Record<string, unknown> = {
      ...(structuredClone(backup) as unknown as Record<string, unknown>),
      ...patch,
    };
    delete mutated.backupDigest;
    return { ...mutated, backupDigest: digestControlPlaneJson(mutated) };
  }

  async function publishAndAssign(
    harnessInstance: ReturnType<typeof harness>,
  ): Promise<number> {
    const published = await harnessInstance.service.publishBundle({
      bundle: harnessInstance.fixture.bundle,
    });
    await harnessInstance.service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    return published.artifact.generation;
  }

  it('accepts publication-before-activation as valid transitional backup state', async () => {
    const source = harness();
    const generation = await publishAndAssign(source);
    const unsigned = structuredClone(source.fixture.unsignedBundle) as Record<
      string,
      unknown
    >;
    unsigned.generation = generation + 1;
    unsigned.bundleId = 'fixture-bundle-newer';
    await source.service.publishBundle({
      bundle: source.fixture.signBundle(unsigned),
    });
    const exported = await source.service.exportBackup();
    const before = await source.store.read();

    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).resolves.toMatchObject({ valid: true });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).resolves.toMatchObject({ restored: true });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects an empty backup that would erase highest-observed evidence', async () => {
    const source = harness();
    const emptyExport = await source.service.exportBackup();
    await publishAndAssign(source);
    const before = await source.store.read();

    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(emptyExport.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(emptyExport.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects restore evidence that reactivates an expired heartbeat lease', async () => {
    const source = harness();
    await source.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    source.setNow('2026-12-14T12:00:30Z');
    await source.service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
      heartbeatId: 'heartbeat-renewal',
    });
    const exported = await source.service.exportBackup();
    source.setNow('2026-12-14T12:01:31Z');
    const expired = await source.service.heartbeat({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
      heartbeatId: 'heartbeat-after-expiry',
    });
    expect(expired.heartbeat.status).toBe('expired');
    const before = await source.store.read();
    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects restore evidence that would resurrect a rotated instance credential', async () => {
    const source = harness();
    await source.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential-before-rotation',
    });
    const exported = await source.service.exportBackup();
    source.setNow('2026-12-14T12:00:01Z');
    await source.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential-after-rotation',
    });
    const before = await source.store.read();
    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects a backup that omits current enrollment authority evidence', async () => {
    const source = harness();
    const emptyExport = await source.service.exportBackup();
    await source.service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    const before = await source.store.read();
    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(emptyExport.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('rejects restore evidence that rolls back a superseded activation assignment', async () => {
    const source = harness();
    const firstGeneration = await publishAndAssign(source);
    const unsigned = structuredClone(source.fixture.unsignedBundle) as Record<
      string,
      unknown
    >;
    unsigned.generation = firstGeneration + 1;
    unsigned.bundleId = 'fixture-bundle-newer';
    const second = await source.service.publishBundle({
      bundle: source.fixture.signBundle(unsigned),
    });
    const exported = await source.service.exportBackup();
    await source.service.assignActivation({
      artifactDigest: second.artifact.artifactDigest,
    });
    const before = await source.store.read();
    await expect(
      source.service.rehearseRestore({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    await expect(
      source.service.restoreBackup({
        backup: structuredClone(exported.backup),
      }),
    ).rejects.toMatchObject({
      reasonCode: 'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    });
    expect(await source.store.read()).toEqual(before);
  });

  it('classifies malformed backup envelopes as stable backup errors', async () => {
    const source = harness();
    const exported = await source.service.exportBackup();
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { unexpected: true }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });
    const invalidTimestamp = resignBackup(exported.backup, {
      generatedAt: 'not-a-timestamp',
    });
    await expect(
      source.service.rehearseRestore({ backup: invalidTimestamp }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });
  });

  it('rejects artifact metadata that does not exactly match artifact evidence', async () => {
    const source = harness();
    await publishAndAssign(source);
    const exported = await source.service.exportBackup();

    const wrongClass = structuredClone(
      exported.backup.artifactMetadata,
    ) as unknown as Record<string, unknown>[];
    wrongClass[0] = { ...wrongClass[0], evidenceClass: 'deployment_rehearsal' };
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, {
          artifactMetadata: wrongClass,
        }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const extraKey = structuredClone(
      exported.backup.artifactMetadata,
    ) as unknown as Record<string, unknown>[];
    extraKey[0] = { ...extraKey[0], operatorNote: 'unexpected' };
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { artifactMetadata: extraKey }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const wrongExpiry = structuredClone(
      exported.backup.artifactMetadata,
    ) as unknown as Record<string, unknown>[];
    wrongExpiry[0] = {
      ...wrongExpiry[0],
      expiresAt: '2026-12-14T13:31:00Z',
    };
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, {
          artifactMetadata: wrongExpiry,
        }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });
  });

  it('rejects counts and document non-claims that are not exact', async () => {
    const source = harness();
    await publishAndAssign(source);
    const exported = await source.service.exportBackup();

    const extraCounts = {
      ...(structuredClone(exported.backup.counts) as unknown as Record<
        string,
        unknown
      >),
      extra: 1,
    };
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { counts: extraCounts }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const wrongCounts = {
      ...(structuredClone(exported.backup.counts) as unknown as Record<
        string,
        unknown
      >),
      bundleArtifacts: 99,
    };
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { counts: wrongCounts }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const fewerNonClaims = [...exported.backup.nonClaims].slice(1);
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { nonClaims: fewerNonClaims }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const extraNonClaims = [...exported.backup.nonClaims, 'invented-claim'];
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, { nonClaims: extraNonClaims }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });

    const duplicateNonClaims = [
      exported.backup.nonClaims[0],
      exported.backup.nonClaims[0],
      ...exported.backup.nonClaims.slice(2),
    ];
    expect(duplicateNonClaims).toHaveLength(exported.backup.nonClaims.length);
    await expect(
      source.service.rehearseRestore({
        backup: resignBackup(exported.backup, {
          nonClaims: duplicateNonClaims,
        }),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_BACKUP_STATE_INVALID' });
  });
});

describe('hosted control-plane best-effort audit capture', () => {
  const auditRoles: readonly HostedControlPlaneOperatorRole[] = [
    'bundle_publisher',
    'activation_manager',
    'enrollment_admin',
    'recovery_observer',
    'support_reader',
    'backup_operator',
    'operator_admin',
  ];

  function auditHarness(options?: { readonly sinkThrows?: boolean }) {
    const fixture = createControlPlaneTestFixture();
    const store = new InMemoryHostedControlPlaneStateStore(
      'tenant-one',
      'deployment-fixture',
    );
    const envelopes: CentralizedAuditEnvelope[] = [];
    const sinkControl = { throws: options?.sinkThrows === true };
    const capture = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'hosted-service-test',
        streamId: 'hosted-audit-test',
      },
      sink: {
        append(envelope) {
          if (sinkControl.throws) throw new Error('sink unavailable');
          envelopes.push(envelope);
        },
      },
    });
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors: fixture.validationInput.trustAnchors,
      store,
      authorizer: authorizerFor(identity('tenant-one', auditRoles)),
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      auditCapture: capture,
      now: () => CONTROL_PLANE_FIXTURE_NOW,
    });
    return { fixture, service, store, envelopes, sinkControl };
  }

  it('captures publication, activation, enrollment, backup, and restore evidence without sensitive material', async () => {
    const { fixture, service, store, envelopes } = auditHarness();
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.audit).toMatchObject({ status: 'captured' });
    const assigned = await service.assignActivation({
      artifactDigest: published.artifact.artifactDigest,
    });
    expect(assigned.audit).toMatchObject({ status: 'captured' });
    const enrolled = await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    expect(enrolled.audit).toMatchObject({ status: 'captured' });
    const exported = await service.exportBackup();
    expect(exported.audit).toMatchObject({ status: 'captured' });
    const restored = await service.restoreBackup({
      backup: structuredClone(exported.backup),
    });
    expect(restored.audit).toMatchObject({ status: 'captured' });

    expect(envelopes.map((envelope) => envelope.payloadFamily)).toEqual([
      'bundle-lifecycle',
      'operator-administration',
      'operator-administration',
      'operator-administration',
      'operator-administration',
    ]);
    expect(envelopes[0]?.payload).toMatchObject({
      action: 'publication',
      bundleDigest: published.artifact.artifactDigest,
      reportDigest: published.validationReportDigest,
    });
    expect(envelopes[1]?.payload).toMatchObject({
      action: 'configuration_change',
      operationId: 'hosted.activation.assign',
    });
    expect(envelopes[1]?.payload).not.toHaveProperty('mutatedRuntime');
    expect(envelopes.slice(2).map((envelope) => envelope.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ operationId: 'hosted.enrollment.enroll' }),
        expect.objectContaining({
          action: 'export_configuration',
          operationId: 'hosted.backup.export',
        }),
        expect.objectContaining({ operationId: 'hosted.backup.restore' }),
      ]),
    );
    const serializedAudit = JSON.stringify(envelopes);
    const signed = fixture.bundle as Record<string, unknown>;
    const signature = (signed.signature as { value: string }).value;
    expect(serializedAudit).not.toContain('instance-credential');
    expect(serializedAudit).not.toContain(fixture.publicKeySpkiBase64);
    expect(serializedAudit).not.toContain(signature);
    expect(serializedAudit).not.toContain('signedBundle');
    expect((await store.read()).auditSupport.auditCapture).toBe('captured');
  });

  it('does not erase later audit capture evidence when restoring an older backup', async () => {
    const { fixture, service, store, sinkControl } = auditHarness();
    await service.publishBundle({ bundle: fixture.bundle });
    await service.enrollInstance({
      instanceId: 'instance-one',
      instanceCredential: 'instance-credential',
    });
    const exported = await service.exportBackup();
    sinkControl.throws = true;
    // Backup export is non-mutating authority-wise, but its capture failure is
    // later audit evidence that restore must not erase.
    await service.exportBackup();
    expect((await store.read()).auditSupport.auditCapture).toBe(
      'capture_failed',
    );
    sinkControl.throws = false;
    await service.restoreBackup({ backup: structuredClone(exported.backup) });
    expect((await store.read()).auditSupport.auditCapture).toBe(
      'capture_failed',
    );
  });

  it('reports capture failure explicitly without changing mutation outcome', async () => {
    const { fixture, service, store, envelopes } = auditHarness({
      sinkThrows: true,
    });
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.audit).toMatchObject({
      status: 'capture-failed',
      errorCode: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
    });
    expect(envelopes).toHaveLength(0);
    expect((await store.read()).bundleArtifacts).toHaveLength(1);
    expect((await store.read()).auditSupport.auditCapture).toBe(
      'capture_failed',
    );
  });

  it('does not roll back a committed operation when audit-support metadata persistence fails', async () => {
    const fixture = createControlPlaneTestFixture();
    class MetadataFailingStore extends InMemoryHostedControlPlaneStateStore {
      writes = 0;

      override async write(state: HostedControlPlaneState): Promise<void> {
        this.writes += 1;
        if (this.writes === 2) throw new Error('metadata write unavailable');
        await super.write(state);
      }
    }
    const store = new MetadataFailingStore('tenant-one', 'deployment-fixture');
    const envelopes: CentralizedAuditEnvelope[] = [];
    const capture = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'hosted-service-test',
        streamId: 'hosted-audit-test',
      },
      sink: { append: (envelope) => void envelopes.push(envelope) },
    });
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors: fixture.validationInput.trustAnchors,
      store,
      authorizer: authorizerFor(identity('tenant-one', auditRoles)),
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      auditCapture: capture,
      now: () => CONTROL_PLANE_FIXTURE_NOW,
    });

    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.audit).toMatchObject({
      status: 'captured',
      auditSupport: 'update-failed',
    });
    expect(envelopes).toHaveLength(1);
    expect((await store.read()).bundleArtifacts).toHaveLength(1);
    expect((await store.read()).auditSupport.auditCapture).toBe(
      'not_configured',
    );
  });

  it('reports not_configured explicitly when no audit capture is configured', async () => {
    const fixture = createControlPlaneTestFixture();
    const store = new InMemoryHostedControlPlaneStateStore(
      'tenant-one',
      'deployment-fixture',
    );
    const service = new HostedControlPlaneService({
      tenantId: 'tenant-one',
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      trustAnchors: fixture.validationInput.trustAnchors,
      store,
      authorizer: authorizerFor(identity('tenant-one', auditRoles)),
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      now: () => CONTROL_PLANE_FIXTURE_NOW,
    });
    const published = await service.publishBundle({ bundle: fixture.bundle });
    expect(published.audit).toEqual({
      status: 'not_configured',
      auditSupport: 'not_configured',
    });
    expect((await store.read()).auditSupport.auditCapture).toBe(
      'not_configured',
    );
  });

  it('bounds hostile backup documents and heartbeat observations with stable errors', async () => {
    const { fixture, service } = auditHarness();
    const deep: unknown = Array.from({ length: 20 }).reduce<unknown>(
      (child) => ({ child }),
      'x',
    );
    await expect(
      service.rehearseRestore({ backup: deep }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE' });
    await expect(
      service.heartbeat({
        instanceId: 'instance-one',
        instanceCredential: 'instance-credential',
        heartbeatId: 'x'.repeat(2048),
      }),
    ).rejects.toMatchObject({ reasonCode: 'HOSTED_CONTRACT_INPUT_TOO_LARGE' });
    expect(fixture.bundle).toBeDefined();
  });
});
