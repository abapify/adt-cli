import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import { createAdtFlowService } from '../src/service';

const TRANSPORT = 'DEVK900001';
const PACKAGE = 'ZPACKAGE';
const DMEE_NAME = 'PAYMZ_DEMO_XML_CT';

const SINGLE_LINE_XML =
  '<?xml version="1.0"?>' +
  '<DMEEX><Environment><TreeID>Z_DEMO_XML_CT</TreeID><TreeType>PAYM</TreeType></Environment>' +
  '<Tree version="000"><Item><NODE_ID>N_1</NODE_ID></Item></Tree></DMEEX>';

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(
    workspaces
      .splice(0)
      .map((workspace) => rm(workspace, { recursive: true, force: true })),
  );
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'adt-flow-dmee-'));
  workspaces.push(root);
  return root;
}

function dmeeManifest(): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: [
      {
        pgmid: 'R3TR',
        type: 'DMEE',
        name: DMEE_NAME,
        wbtype: 'DMEE',
        objFunc: '',
        sourceTransport: TRANSPORT,
      },
    ],
    inventoryResolutions: [
      {
        outcome: 'resolved',
        object: { pgmid: 'R3TR', type: 'DMEE', name: DMEE_NAME },
        sourceTransport: TRANSPORT,
        repositoryObject: { pgmid: 'R3TR', type: 'DMEE', name: DMEE_NAME },
      },
    ],
    entries: [
      {
        object: { pgmid: 'R3TR', type: 'DMEE', name: DMEE_NAME },
        component: { id: 'metadata' },
        sourceTransport: TRANSPORT,
        changeKind: 'metadata-snapshot',
        exact: false,
        diagnostic: {
          code: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
          message:
            'The object exposes no immutable source versions; only active head metadata can be materialized as an inexact snapshot.',
        },
      },
    ],
  };
}

function deletedDmeeManifest(): TransportSourceManifest {
  return {
    ...dmeeManifest(),
    entries: [
      {
        object: { pgmid: 'R3TR', type: 'DMEE', name: DMEE_NAME },
        component: { id: 'object' },
        sourceTransport: TRANSPORT,
        changeKind: 'unsupported',
        exact: false,
        diagnostic: {
          code: 'DELETED_SOURCE_BASE_UNAVAILABLE',
          message:
            'The deleted metadata-only object has no recoverable historical source.',
        },
      },
    ],
  };
}

function dependencies(
  loadObject: ReturnType<typeof vi.fn>,
  manifest: TransportSourceManifest = dmeeManifest(),
): Parameters<typeof createAdtFlowService>[0] {
  return {
    format: abapgitFormatPlugin,
    buildManifest: vi.fn(async () => manifest),
    readSource: vi.fn(async () => {
      throw new Error('DMEE snapshots must not read immutable source');
    }),
    loadObject,
  } as Parameters<typeof createAdtFlowService>[0];
}

const config = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

function httpError(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

describe('DMEE format-tree checkout', () => {
  it('materializes the active XML tree as a diffable .dmee.xml at head', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => ({
      object: {
        name: DMEE_NAME,
        dataSync: {
          name: DMEE_NAME,
          type: 'DMEE',
          treeType: 'PAYM',
          treeId: 'Z_DEMO_XML_CT',
          xmlContent: SINGLE_LINE_XML,
        },
      },
      packagePath: [PACKAGE],
      metadataCalls: 1,
    }));
    const service = createAdtFlowService(dependencies(loadObject));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(loadObject).toHaveBeenCalledTimes(1);
    expect(result.skipped).toEqual([]);
    expect(result.caveats).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    const content = await readFile(
      join(root, 'src/paymz_demo_xml_ct.dmee.xml'),
      'utf8',
    );
    expect(content).toContain('<TreeID>Z_DEMO_XML_CT</TreeID>');
    expect(content).toContain('    <NODE_ID>N_1</NODE_ID>');
    expect(content.endsWith('\n')).toBe(true);
    expect(content).not.toContain('<abapGit');
  });

  it.each([403, 404, 405, 501])(
    'classifies HTTP %s from the OData service as DMEE_FORMAT_TREE_UNSUPPORTED instead of crashing',
    async (status) => {
      const root = await workspace();
      const loadObject = vi.fn(async () => {
        throw httpError(status);
      });
      const service = createAdtFlowService(dependencies(loadObject));

      const result = await service.checkout({
        root,
        transports: [TRANSPORT],
        mode: 'head',
        verifyInventory: true,
        config,
      });

      expect(result.skipped).toEqual([
        {
          object: `DMEE/${DMEE_NAME}`,
          component: 'metadata',
          diagnostic: 'DMEE_FORMAT_TREE_UNSUPPORTED',
          sourceTransport: TRANSPORT,
        },
      ]);
      expect(result.caveats ?? []).toEqual([]);
    },
  );

  it('classifies a typed not-found load failure with not-found semantics', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => {
      throw Object.assign(new Error('DMEE format tree could not be loaded'), {
        code: 'DMEE_TREE_NOT_FOUND',
      });
    });
    const service = createAdtFlowService(dependencies(loadObject));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'metadata',
        diagnostic: 'OBJECT_METADATA_NOT_FOUND',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('classifies HTTP 500 as OBJECT_METADATA_HTTP_ERROR', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => {
      throw httpError(500);
    });
    const service = createAdtFlowService(dependencies(loadObject));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'metadata',
        diagnostic: 'OBJECT_METADATA_HTTP_ERROR',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('keeps unrelated load failures fail-closed', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => {
      throw new Error('programming error');
    });
    const service = createAdtFlowService(dependencies(loadObject));

    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT],
        mode: 'head',
        verifyInventory: true,
        config,
      }),
    ).rejects.toThrow('programming error');
  });

  it('classifies a network ECONNRESET failure as OBJECT_METADATA_HTTP_ERROR', async () => {
    const root = await workspace();
    const cause = Object.assign(new Error('socket hang up'), {
      code: 'ECONNRESET',
    });
    const loadObject = vi.fn(async () => {
      throw new TypeError('fetch failed', { cause });
    });
    const service = createAdtFlowService(dependencies(loadObject));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'metadata',
        diagnostic: 'OBJECT_METADATA_HTTP_ERROR',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('never materializes a DMEE snapshot at the base boundary', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => ({
      object: {
        name: DMEE_NAME,
        dataSync: {
          name: DMEE_NAME,
          type: 'DMEE',
          treeType: 'PAYM',
          treeId: 'Z_DEMO_XML_CT',
          xmlContent: SINGLE_LINE_XML,
        },
      },
      packagePath: [PACKAGE],
      metadataCalls: 1,
    }));
    const service = createAdtFlowService(dependencies(loadObject));

    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT],
        mode: 'base',
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'manifest_inexact' });

    const partial = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'base',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(partial.skipped).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(partial.caveats ?? []).toEqual([]);
    expect(loadObject).not.toHaveBeenCalled();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('reports a deleted DMEE tree as unavailable without loading it', async () => {
    const root = await workspace();
    const loadObject = vi.fn(async () => ({
      object: { name: DMEE_NAME },
      packagePath: [PACKAGE],
      metadataCalls: 1,
    }));
    const service = createAdtFlowService(
      dependencies(loadObject, deletedDmeeManifest()),
    );

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: `DMEE/${DMEE_NAME}`,
        component: 'object',
        diagnostic: 'DELETED_SOURCE_BASE_UNAVAILABLE',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(loadObject).not.toHaveBeenCalled();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
