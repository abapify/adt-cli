import assert from 'node:assert/strict';
import net from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { afterEach, describe, it } from 'vitest';
import {
  HostedControlPlaneService,
  type HostedControlPlaneOperatorIdentity,
  type HostedControlPlaneOperatorRole,
} from '@abapify/adt-services';
import { startAdtServer } from '../src/server';
import {
  CONTROL_PLANE_FIXTURE_NOW,
  createControlPlaneTestFixture,
  InMemoryHostedControlPlaneStateStore,
  type ControlPlaneTestFixture,
} from '@abapify/adt-services/testing';

const operations = {
  async listDestinations() {
    return [];
  },
  async listTransports() {
    return [];
  },
  async searchPackages() {
    return [];
  },
  async searchObjects() {
    return [];
  },
};

const servers: Array<{ close(): Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function identity(
  tenantId: string,
  roles: readonly HostedControlPlaneOperatorRole[],
  operator: string,
): HostedControlPlaneOperatorIdentity {
  return {
    operatorIdDigest: sha256(operator),
    tenantBindings: [
      {
        tenantId,
        roles,
        bindingDigest: sha256(`binding:${tenantId}:${operator}`),
      },
    ],
  };
}

interface TestControlPlaneServer {
  readonly url: string;
  readonly tokens: Record<string, string>;
  readonly instanceCredential: string;
  readonly fixture: ControlPlaneTestFixture;
}

async function startControlPlaneTestServer(options?: {
  readonly admissionLimit?: number;
  readonly maxConcurrentBodyReads?: number;
  readonly requestTimeoutMs?: number;
}): Promise<TestControlPlaneServer> {
  const fixture = createControlPlaneTestFixture();
  const tenantId = 'tenant-one';
  const deploymentId = 'deployment-fixture';
  const store = new InMemoryHostedControlPlaneStateStore(
    tenantId,
    deploymentId,
  );
  const tokens = {
    publisher: randomUUID(),
    activation: randomUUID(),
    enrollment: randomUUID(),
    recovery: randomUUID(),
    backup: randomUUID(),
    operatorAdmin: randomUUID(),
    support: randomUUID(),
    crossTenant: randomUUID(),
  } as const;
  const identities = new Map<string, HostedControlPlaneOperatorIdentity>([
    [tokens.publisher, identity(tenantId, ['bundle_publisher'], 'publisher')],
    [
      tokens.activation,
      identity(tenantId, ['activation_manager'], 'activation'),
    ],
    [tokens.enrollment, identity(tenantId, ['enrollment_admin'], 'enroll')],
    [tokens.recovery, identity(tenantId, ['recovery_observer'], 'recovery')],
    [tokens.backup, identity(tenantId, ['backup_operator'], 'backup')],
    [
      tokens.operatorAdmin,
      identity(tenantId, ['operator_admin'], 'operator-admin'),
    ],
    [tokens.support, identity(tenantId, ['support_reader'], 'support')],
    [
      tokens.crossTenant,
      identity('tenant-two', ['operator_admin'], 'cross-tenant'),
    ],
  ]);
  const server = await startAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    controlPlane: {
      ...(options?.admissionLimit
        ? { admissionLimit: options.admissionLimit }
        : {}),
      ...(options?.maxConcurrentBodyReads
        ? { maxConcurrentBodyReads: options.maxConcurrentBodyReads }
        : {}),
      ...(options?.requestTimeoutMs
        ? { requestTimeoutMs: options.requestTimeoutMs }
        : {}),
      operatorAuthorizer: {
        authorize(request) {
          const authorization = request.headers.authorization;
          if (!authorization?.startsWith('Bearer ')) return undefined;
          return identities.get(authorization.slice('Bearer '.length));
        },
      },
      createService: (operatorAuthorizer) =>
        new HostedControlPlaneService({
          tenantId,
          deploymentId,
          deploymentClass: 'mcp_http',
          environmentClass: 'test',
          trustAnchors: fixture.validationInput.trustAnchors,
          implementationCeilingMaxima:
            fixture.validationInput.implementationCeilingMaxima,
          store,
          authorizer: operatorAuthorizer,
          now: () => CONTROL_PLANE_FIXTURE_NOW,
        }),
    },
  });
  servers.push(server);
  return {
    url: server.url,
    tokens,
    instanceCredential: randomUUID(),
    fixture,
  };
}

async function request(
  server: TestControlPlaneServer,
  method: string,
  path: string,
  options: {
    readonly token?: string;
    readonly body?: unknown;
    readonly rawBody?: string;
  } = {},
): Promise<{ status: number; text: string; json: unknown }> {
  // Test-only helper targets the ephemeral loopback server started by this test.
  // nosemgrep
  const response = await fetch(`${server.url}${path}`, {
    method,
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body !== undefined || options.rawBody !== undefined
        ? { 'content-type': 'application/json' }
        : {}),
    },
    body:
      options.rawBody ??
      (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, text, json };
}

describe('optional hosted control-plane HTTP exposure', () => {
  it('is closed by default when controlPlane config is absent', async () => {
    const server = await startAdtServer({
      operations,
      host: '127.0.0.1',
      port: 0,
    });
    servers.push(server);
    const response = await fetch(`${server.url}/v1/control-plane/status`);
    assert.strictEqual(response.status, 404);
    const openApiResponse = await fetch(`${server.url}/openapi.json`);
    const openApi = (await openApiResponse.json()) as {
      paths: Record<string, unknown>;
    };
    assert.strictEqual('/v1/control-plane/status' in openApi.paths, false);
  });

  it('denies missing auth, wrong role, and cross-tenant authority without credential echo', async () => {
    const server = await startControlPlaneTestServer();
    const missing = await request(server, 'GET', '/v1/control-plane/status');
    assert.strictEqual(missing.status, 401);
    assert.strictEqual(missing.text.includes('Bearer'), false);

    const wrongRole = await request(
      server,
      'POST',
      '/v1/control-plane/bundles',
      { token: server.tokens.support, body: { bundle: {} } },
    );
    assert.strictEqual(wrongRole.status, 403);
    assert.deepStrictEqual(wrongRole.json, { title: 'Forbidden', status: 403 });

    const crossTenant = await request(
      server,
      'POST',
      '/v1/control-plane/bundles',
      { token: server.tokens.crossTenant, body: { bundle: {} } },
    );
    assert.strictEqual(crossTenant.status, 403);
    assert.deepStrictEqual(crossTenant.json, wrongRole.json);
  });

  it('rejects malformed and oversized input with bounded errors', async () => {
    const server = await startControlPlaneTestServer();
    const malformed = await request(
      server,
      'POST',
      '/v1/control-plane/bundles',
      { token: server.tokens.publisher, rawBody: '{' },
    );
    assert.strictEqual(malformed.status, 400);

    const invalid = await request(server, 'POST', '/v1/control-plane/bundles', {
      token: server.tokens.publisher,
      body: {},
    });
    assert.strictEqual(invalid.status, 400);
    assert.match(invalid.text, /Invalid control-plane request/u);
  });

  it('bounds incomplete JSON body reads with a stable timeout error', async () => {
    const server = await startControlPlaneTestServer({ requestTimeoutMs: 25 });
    const port = Number(new URL(server.url).port);
    const responseText = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1');
      let text = '';
      socket.on('connect', () => {
        socket.write(
          `POST /v1/control-plane/bundles HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${server.tokens.publisher}\r\nContent-Type: application/json\r\nContent-Length: 100\r\nConnection: close\r\n\r\n{"bundle":`,
        );
      });
      socket.on('data', (chunk) => {
        text += chunk.toString('utf8');
      });
      socket.on('error', reject);
      socket.on('close', () => resolve(text));
      setTimeout(() => socket.destroy(), 2_000).unref();
    });
    assert.match(responseText, /HTTP\/1\.1 408/u);
    assert.match(responseText, /Control-plane request timeout/u);
  });

  it('does not hold the service-operation queue while reading incomplete bodies', async () => {
    const server = await startControlPlaneTestServer({
      requestTimeoutMs: 1_000,
    });
    const port = Number(new URL(server.url).port);
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => undefined);
    await new Promise<void>((resolve) => {
      socket.on('connect', () => {
        socket.write(
          'POST /v1/control-plane/heartbeats HTTP/1.1\r\n' +
            'Host: 127.0.0.1\r\n' +
            'Content-Type: application/json\r\n' +
            'Content-Length: 100\r\n' +
            'Connection: close\r\n' +
            '\r\n' +
            '{"instanceId":',
        );
        resolve();
      });
    });
    try {
      const result = await Promise.race([
        request(server, 'GET', '/v1/control-plane/status', {
          token: server.tokens.support,
        }),
        new Promise<'pending'>((resolve) => {
          setTimeout(() => resolve('pending'), 150);
        }),
      ]);
      assert.notStrictEqual(result, 'pending');
      if (result !== 'pending') assert.strictEqual(result.status, 200);
    } finally {
      socket.destroy();
    }
  });

  it('bounds concurrent body reads independently of the service-operation queue', async () => {
    const server = await startControlPlaneTestServer({
      maxConcurrentBodyReads: 1,
      requestTimeoutMs: 1_000,
    });
    const port = Number(new URL(server.url).port);
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => undefined);
    await new Promise<void>((resolve) => {
      socket.on('connect', () => {
        socket.write(
          'POST /v1/control-plane/heartbeats HTTP/1.1\r\n' +
            'Host: 127.0.0.1\r\n' +
            'Content-Type: application/json\r\n' +
            'Content-Length: 100\r\n' +
            'Connection: close\r\n' +
            '\r\n' +
            '{"instanceId":',
        );
        resolve();
      });
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
    const queued = request(server, 'POST', '/v1/control-plane/heartbeats', {
      body: {
        instanceId: 'instance-one',
        instanceCredential: 'credential-one',
        heartbeatId: 'heartbeat-one',
      },
    });
    const early = await Promise.race([
      queued.then(() => 'done' as const),
      new Promise<'pending'>((resolve) => {
        setTimeout(() => resolve('pending'), 75);
      }),
    ]);
    assert.strictEqual(early, 'pending');
    socket.destroy();
    const completed = await queued;
    assert.strictEqual(completed.status, 401);
  });

  it('applies the bounded fixed-window admission limiter', async () => {
    const server = await startControlPlaneTestServer({ admissionLimit: 2 });
    const statuses = [];
    for (let index = 0; index < 3; index += 1) {
      statuses.push(
        (
          await request(server, 'GET', '/v1/control-plane/status', {
            token: server.tokens.support,
          })
        ).status,
      );
    }
    assert.deepStrictEqual(statuses, [200, 200, 429]);
  });
});

describe('hosted control-plane HTTP operations', () => {
  async function publishAndAssign(server: TestControlPlaneServer) {
    const publish = await request(server, 'POST', '/v1/control-plane/bundles', {
      token: server.tokens.publisher,
      body: { bundle: server.fixture.bundle },
    });
    assert.strictEqual(publish.status, 200, publish.text);
    const publishBody = publish.json as {
      artifact: { artifactDigest: string; generation: number };
    };
    assert.ok(/^[0-9a-f]{64}$/u.test(publishBody.artifact.artifactDigest));
    assert.strictEqual(
      JSON.stringify(publish.json).includes('signedBundle'),
      false,
    );
    assert.strictEqual(
      JSON.stringify(publish.json).includes('validationReport":'),
      false,
    );

    const digest = publishBody.artifact.artifactDigest;
    const inspect = await request(
      server,
      'GET',
      `/v1/control-plane/bundles/${digest}`,
      { token: server.tokens.support },
    );
    assert.strictEqual(inspect.status, 200, inspect.text);
    assert.strictEqual(
      JSON.stringify(inspect.json).includes('signedBundle'),
      false,
    );

    const assign = await request(
      server,
      'POST',
      '/v1/control-plane/activation-assignments',
      { token: server.tokens.activation, body: { artifactDigest: digest } },
    );
    assert.strictEqual(assign.status, 200, assign.text);
    return {
      artifactDigest: digest,
      generation: publishBody.artifact.generation,
    };
  }

  it('covers publication, inspection, and activation assignment happy paths with redacted artifacts', async () => {
    const server = await startControlPlaneTestServer();
    const openApi = await request(server, 'GET', '/openapi.json');
    assert.strictEqual(openApi.status, 200);
    assert.strictEqual(
      '/v1/control-plane/status' in
        (openApi.json as { paths: Record<string, unknown> }).paths,
      true,
    );
    await publishAndAssign(server);
  });

  it('returns uniform not-found for missing artifacts after valid support authorization', async () => {
    const server = await startControlPlaneTestServer();
    const missingDigest = sha256('missing-artifact');
    const response = await request(
      server,
      'GET',
      `/v1/control-plane/bundles/${missingDigest}`,
      { token: server.tokens.support },
    );
    assert.strictEqual(response.status, 404);
    assert.deepStrictEqual(response.json, { title: 'Not found', status: 404 });
  });

  it('covers enrollment, heartbeat, recovery observation, and recovery posture', async () => {
    const server = await startControlPlaneTestServer();
    const { artifactDigest, generation } = await publishAndAssign(server);
    const enrollment = await request(
      server,
      'POST',
      '/v1/control-plane/enrollments',
      {
        token: server.tokens.enrollment,
        body: {
          instanceId: 'instance-one',
          instanceCredential: server.instanceCredential,
        },
      },
    );
    assert.strictEqual(enrollment.status, 200, enrollment.text);
    assert.strictEqual(
      enrollment.text.includes(server.instanceCredential),
      false,
    );
    assert.strictEqual(
      enrollment.text.includes('instanceCredentialDigest'),
      false,
    );
    assert.strictEqual(enrollment.text.includes('enrollmentDigest'), false);

    const heartbeat = await request(
      server,
      'POST',
      '/v1/control-plane/heartbeats',
      {
        body: {
          instanceId: 'instance-one',
          instanceCredential: server.instanceCredential,
          heartbeatId: randomUUID(),
          generation,
          digest: artifactDigest,
        },
      },
    );
    assert.strictEqual(heartbeat.status, 200, heartbeat.text);
    assert.strictEqual(
      heartbeat.text.includes(server.instanceCredential),
      false,
    );
    const heartbeatBody = heartbeat.json as {
      heartbeat: { status: string };
      recovery?: { classification: string };
    };
    assert.strictEqual(heartbeatBody.heartbeat.status, 'accepted');
    assert.strictEqual(
      heartbeatBody.recovery?.classification,
      'matches-authority',
    );

    const badCredential = randomUUID();
    const deniedHeartbeat = await request(
      server,
      'POST',
      '/v1/control-plane/heartbeats',
      {
        body: {
          instanceId: 'instance-one',
          instanceCredential: badCredential,
          heartbeatId: randomUUID(),
        },
      },
    );
    assert.strictEqual(deniedHeartbeat.status, 401);
    assert.deepStrictEqual(deniedHeartbeat.json, {
      title: 'Unauthorized',
      status: 401,
    });
    assert.strictEqual(deniedHeartbeat.text.includes(badCredential), false);

    const unknownInstance = await request(
      server,
      'POST',
      '/v1/control-plane/heartbeats',
      {
        body: {
          instanceId: 'instance-unknown',
          instanceCredential: badCredential,
          heartbeatId: randomUUID(),
        },
      },
    );
    assert.strictEqual(unknownInstance.status, deniedHeartbeat.status);
    assert.deepStrictEqual(unknownInstance.json, deniedHeartbeat.json);

    const observation = await request(
      server,
      'POST',
      '/v1/control-plane/recovery-observations',
      {
        body: {
          instanceId: 'instance-one',
          instanceCredential: server.instanceCredential,
          generation,
          digest: artifactDigest,
        },
      },
    );
    assert.strictEqual(observation.status, 200, observation.text);

    const posture = await request(
      server,
      'GET',
      '/v1/control-plane/recovery-posture',
      { token: server.tokens.recovery },
    );
    assert.strictEqual(posture.status, 200, posture.text);
    assert.match(posture.text, /matches-authority/u);
  });

  it('covers backup export, restore rehearsal, explicit restore, and digest failure', async () => {
    const server = await startControlPlaneTestServer();
    await publishAndAssign(server);
    const exported = await request(
      server,
      'POST',
      '/v1/control-plane/backups:export',
      { token: server.tokens.backup },
    );
    assert.strictEqual(exported.status, 200, exported.text);
    const exportedBody = exported.json as {
      backup: Record<string, unknown>;
      backupDigest: string;
    };
    assert.strictEqual(exportedBody.backup.tenantId, 'tenant-one');
    assert.strictEqual(exported.text.includes('privateKey'), false);
    assert.strictEqual(exported.text.includes(server.tokens.backup), false);

    const corrupted = structuredClone(exportedBody.backup);
    corrupted.backupDigest = sha256('corrupted');
    const corruptRehearsal = await request(
      server,
      'POST',
      '/v1/control-plane/restore-rehearsals',
      { token: server.tokens.backup, body: { backup: corrupted } },
    );
    assert.strictEqual(corruptRehearsal.status, 422);
    assert.match(corruptRehearsal.text, /HOSTED_BACKUP_DIGEST_MISMATCH/u);

    const rehearsal = await request(
      server,
      'POST',
      '/v1/control-plane/restore-rehearsals',
      { token: server.tokens.backup, body: { backup: exportedBody.backup } },
    );
    assert.strictEqual(rehearsal.status, 200, rehearsal.text);
    assert.match(rehearsal.text, /"valid":true/u);

    const backupOnlyRestore = await request(
      server,
      'POST',
      '/v1/control-plane/restores',
      {
        token: server.tokens.backup,
        body: { backup: exportedBody.backup },
      },
    );
    assert.strictEqual(backupOnlyRestore.status, 403, backupOnlyRestore.text);

    const restore = await request(
      server,
      'POST',
      '/v1/control-plane/restores',
      {
        token: server.tokens.operatorAdmin,
        body: { backup: exportedBody.backup },
      },
    );
    assert.strictEqual(restore.status, 200, restore.text);
    assert.match(restore.text, /"restored":true/u);
  });

  it('support status is redacted and role-separated', async () => {
    const server = await startControlPlaneTestServer();
    await publishAndAssign(server);
    const denied = await request(server, 'GET', '/v1/control-plane/status', {
      token: server.tokens.publisher,
    });
    assert.strictEqual(denied.status, 403);
    const status = await request(server, 'GET', '/v1/control-plane/status', {
      token: server.tokens.support,
    });
    assert.strictEqual(status.status, 200, status.text);
    assert.strictEqual(status.text.includes('signedBundle'), false);
    assert.strictEqual(status.text.includes('instanceCredentialDigest'), false);
    assert.match(status.text, /no-production-ha-dr/u);
    assert.match(status.text, /no-live-sap-btp-xsuaa-validation/u);
  });
});
