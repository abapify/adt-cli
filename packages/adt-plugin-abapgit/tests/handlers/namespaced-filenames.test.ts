/**
 * Namespaced object filename round-trip tests.
 *
 * Upstream abapGit escapes `/` in SAP namespace names as `#` in legacy
 * abapGit filenames (`/NS/CL_DEMO` -> `#ns#cl_demo.clas.abap`), and the
 * filename parser decodes `#` back to `/`. AFF handlers encode namespaced
 * names as `(ns)name` and must never receive the legacy-escaped name.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Import handlers to trigger registration
import '../../src/lib/handlers/objects/clas.ts';
import '../../src/lib/handlers/objects/ddls.ts';
import '../../src/lib/handlers/objects/bdef.ts';
import '../../src/lib/handlers/objects/srvb.ts';
import '../../src/lib/handlers/objects/desd.ts';
import '../../src/lib/handlers/objects/dsfi.ts';
import '../../src/lib/handlers/objects/evtb.ts';
import '../../src/lib/handlers/objects/fugr.ts';
import { getHandler } from '../../src/lib/handlers/base.ts';
import { abapGitPlugin } from '../../src/lib/abapgit.ts';
import { parseAbapGitFilename } from '../../src/lib/filename-parser.ts';
import { classifyFile } from '../../src/lib/format-plugin.ts';
import { collectBinaryCompanions } from '../../src/lib/deserializer.ts';

function namespacedClassMock() {
  return {
    name: '/NS/CL_DEMO',
    type: 'CLAS',
    kind: 'Class',
    dataSync: {
      include: [{ includeType: 'main' }, { includeType: 'implementations' }],
    },
    getIncludeSource: () => Promise.resolve('SOURCE'),
  };
}

describe('namespaced abapGit filenames', () => {
  let handler: ReturnType<typeof getHandler>;

  before(() => {
    handler = getHandler('CLAS');
    assert.ok(handler, 'CLAS handler should be registered');
  });

  it('escapes / as # in legacy abapGit source and metadata filenames', async () => {
    const files = await handler!.serialize(namespacedClassMock() as never);
    const paths = files.map((file) => file.path);

    assert.ok(paths.includes('#ns#cl_demo.clas.abap'));
    assert.ok(paths.includes('#ns#cl_demo.clas.locals_imp.abap'));
    assert.ok(paths.includes('#ns#cl_demo.clas.xml'));
    // No raw namespace slash may leak into a filename segment.
    assert.ok(paths.every((path) => !path.includes('/')));
  });

  it('round-trips escaped filenames back through the filename parser', () => {
    assert.deepEqual(parseAbapGitFilename('#ns#cl_demo.clas.abap'), {
      name: '/NS/CL_DEMO',
      type: 'CLAS',
      suffix: undefined,
      extension: 'abap',
    });
    assert.deepEqual(parseAbapGitFilename('#ns#cl_demo.clas.locals_imp.abap'), {
      name: '/NS/CL_DEMO',
      type: 'CLAS',
      suffix: 'locals_imp',
      extension: 'abap',
    });
    assert.deepEqual(parseAbapGitFilename('#ns#cl_demo.clas.xml'), {
      name: '/NS/CL_DEMO',
      type: 'CLAS',
      suffix: undefined,
      extension: 'xml',
    });
    assert.deepEqual(parseAbapGitFilename('#ns#zdom.doma.xml'), {
      name: '/NS/ZDOM',
      type: 'DOMA',
      suffix: undefined,
      extension: 'xml',
    });
  });

  it('keeps %20 space decoding for space-padded keys while decoding #', () => {
    const parsed = parseAbapGitFilename(
      '#ns#zsvc%20%20%20005056aabbccddeeff00112233.sicf.xml',
    );
    assert.equal(parsed?.name, '/NS/ZSVC   005056AABBCCDDEEFF00112233');
    assert.equal(parsed?.type, 'SICF');
  });

  it('removes both #ns# legacy and (ns) AFF files for a namespaced object on format.delete', async () => {
    const target = mkdtempSync(join(tmpdir(), 'abapgit-ns-delete-'));
    try {
      const srcDir = join(target, 'src');
      mkdirSync(srcDir, { recursive: true });
      const legacyFiles = [
        join(srcDir, '#ns#zcl_demo.clas.abap'),
        join(srcDir, '#ns#zcl_demo.clas.xml'),
      ];
      const affFiles = [
        join(srcDir, '(ns)zbdef_demo.bdef.abdl'),
        join(srcDir, '(ns)zbdef_demo.bdef.json'),
      ];
      for (const file of [...legacyFiles, ...affFiles]) {
        writeFileSync(file, 'content');
      }

      // Legacy abapGit files: `#ns#zcl_demo.clas.*` for `/NS/ZCL_DEMO`.
      const legacyDeletion = await abapGitPlugin.format.delete!(
        { pgmid: 'R3TR', type: 'CLAS', name: '/NS/ZCL_DEMO' },
        target,
        {} as never,
      );
      assert.equal(legacyDeletion.success, true);
      assert.deepEqual(
        [...legacyDeletion.filesRemoved].sort(),
        legacyFiles.map((file) => file.slice(target.length + 1)).sort(),
      );
      for (const file of legacyFiles) {
        assert.equal(existsSync(file), false, `${file} should be removed`);
      }

      // AFF files: `(ns)zbdef_demo.bdef.*` for `/NS/ZBDEF_DEMO`.
      const affDeletion = await abapGitPlugin.format.delete!(
        { pgmid: 'R3TR', type: 'BDEF', name: '/NS/ZBDEF_DEMO' },
        target,
        {} as never,
      );
      assert.equal(affDeletion.success, true);
      assert.deepEqual(
        [...affDeletion.filesRemoved].sort(),
        affFiles.map((file) => file.slice(target.length + 1)).sort(),
      );
      for (const file of affFiles) {
        assert.equal(existsSync(file), false, `${file} should be removed`);
      }
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
});

describe('namespaced AFF metadata filenames', () => {
  async function assertAffFilenames(
    type: string,
    object: Record<string, unknown>,
    expected: string[],
    options?: Record<string, unknown>,
  ) {
    const affHandler = getHandler(type);
    assert.ok(affHandler, `${type} handler should be registered`);
    const files = await affHandler.serialize(object as never, options as never);
    assert.deepEqual(
      files.map((file) => file.path),
      expected,
    );
    // No raw namespace slash may leak into an AFF filename segment.
    assert.ok(files.every((file) => !file.path.includes('/')));
  }

  it('encodes (ns)name for a dual-format CDS AFF source handler (DDLS)', async () => {
    await assertAffFilenames(
      'DDLS',
      { name: '/NS/ZDDLS_DEMO', getSource: () => 'DDL SOURCE' },
      ['(ns)zddls_demo.ddls.acds', '(ns)zddls_demo.ddls.json'],
    );
  });

  it('encodes (ns)name for a dual-format behavior definition (BDEF)', async () => {
    await assertAffFilenames(
      'BDEF',
      { name: '/NS/ZBDEF_DEMO', getSource: () => 'BDEF SOURCE' },
      ['(ns)zbdef_demo.bdef.abdl', '(ns)zbdef_demo.bdef.json'],
    );
  });

  it('encodes (ns)name for SRVB with the explicit AFF format option', async () => {
    await assertAffFilenames(
      'SRVB',
      {
        name: '/NS/ZSRVB_DEMO',
        description: 'Demo binding',
        bindingType: 'odataV4',
        bindingTypeCategory: 'ui',
      },
      ['(ns)zsrvb_demo.srvb.json'],
      { format: 'aff' },
    );
  });

  it('encodes (ns)name for the DESD AFF JSON handler', async () => {
    await assertAffFilenames(
      'DESD',
      { name: '/NS/ZDESD_DEMO', description: 'Demo schema' },
      ['(ns)zdesd_demo.desd.json'],
    );
  });

  it('encodes (ns)name for the DSFI AFF JSON handler', async () => {
    await assertAffFilenames(
      'DSFI',
      {
        name: '/NS/ZDSFI_DEMO',
        getSource: () =>
          JSON.stringify({
            formatVersion: '1',
            header: { description: 'Demo', originalLanguage: 'en' },
            scalarFunctionName: 'ZSF_DEMO',
            engine: 'sqlEngine',
          }),
      },
      ['(ns)zdsfi_demo.dsfi.json'],
    );
  });

  it('encodes (ns)name for an AFF-first JSON handler (EVTB)', async () => {
    await assertAffFilenames('EVTB', { name: '/NS/ZENTB_DEMO' }, [
      '(ns)zentb_demo.evtb.json',
    ]);
  });
});

describe('namespaced FUGR serialization and classification', () => {
  let fugrHandler: ReturnType<typeof getHandler>;

  before(() => {
    fugrHandler = getHandler('FUGR');
    assert.ok(fugrHandler, 'FUGR handler should be registered');
  });

  function namespacedFugrMock() {
    return {
      name: '/NS/FG_DEMO',
      dataSync: {},
      getSource: () => Promise.resolve('TOP SOURCE'),
      client: {
        adt: {
          functions: {
            groups: {
              objectstructure: async () =>
                '<objectStructureElement type="FUGR/FF" adtcore:name="/NS/FM_DEMO"/>',
              fmodules: {
                get: async () => ({
                  abapFunctionModule: { description: 'Demo FM' },
                }),
                source: { main: { get: async () => 'FM SOURCE' } },
              },
            },
          },
        },
      },
    };
  }

  it('escapes / as # in FUGR FM and include filenames', async () => {
    const files = await fugrHandler!.serialize(namespacedFugrMock() as never);
    const paths = files.map((file) => file.path);

    assert.ok(paths.includes('#ns#fg_demo.fugr.xml'));
    assert.ok(paths.includes('#ns#fg_demo.fugr.l#ns#fg_demotop.abap'));
    assert.ok(paths.includes('#ns#fg_demo.fugr.l#ns#fg_demotop.xml'));
    assert.ok(paths.includes('#ns#fg_demo.fugr.sapl#ns#fg_demo.abap'));
    assert.ok(paths.includes('#ns#fg_demo.fugr.#ns#fm_demo.abap'));
    // No raw namespace slash may leak into a filename segment.
    assert.ok(paths.every((path) => !path.includes('/')));
  });

  it('classifies the namespaced TOP include as main and decodes FM suffixes', () => {
    assert.deepEqual(
      classifyFile(
        parseAbapGitFilename('#ns#fg_demo.fugr.l#ns#fg_demotop.abap')!,
        fugrHandler!,
      ),
      { role: 'source', sourceComponent: 'main' },
    );
    assert.deepEqual(
      classifyFile(
        parseAbapGitFilename('#ns#fg_demo.fugr.#ns#fm_demo.abap')!,
        fugrHandler!,
      ),
      { role: 'source', sourceComponent: '/ns/fm_demo' },
    );
  });

  it('decodes # in deserialized FUGR source suffix keys back to ADT identity', () => {
    // Round-trip: classifyFile decodes `#ns#fm_demo` -> `/ns/fm_demo`, and
    // setSources must accept the same escaped filename suffix keys and
    // store them under their decoded ADT identity.
    const obj: Record<string, unknown> = { name: '/NS/FG_DEMO' };
    fugrHandler!.setSources?.(
      obj as never,
      {
        'l#ns#fg_demotop': 'TOP SOURCE',
        '#ns#fm_demo': 'FM SOURCE',
      } as never,
    );
    assert.equal(obj._pendingSource, 'TOP SOURCE');
    assert.deepEqual(obj._pendingFmSources, { '/ns/fm_demo': 'FM SOURCE' });
  });
});

describe('namespaced binary companions', () => {
  it('decodes #-escaped SMIM companion filenames back to /NS/ identities', () => {
    const objectMap = new Map<
      string,
      { name: string; type: string; sourceFiles: unknown[] }
    >([
      ['/NS/ZMIME:SMIM', { name: '/NS/ZMIME', type: 'SMIM', sourceFiles: [] }],
    ]);
    collectBinaryCompanions(
      ['src/#ns#zmime.smim.photo.png'],
      objectMap as never,
    );
    assert.deepEqual(objectMap.get('/NS/ZMIME:SMIM')!.sourceFiles, [
      {
        path: 'src/#ns#zmime.smim.photo.png',
        suffix: 'photo.png',
        binary: true,
      },
    ]);
  });

  it('keeps an escaped companion unmatched when only the raw name is registered', () => {
    const objectMap = new Map<
      string,
      { name: string; type: string; sourceFiles: unknown[] }
    >([
      ['#NS/ZMIME:SMIM', { name: '#NS/ZMIME', type: 'SMIM', sourceFiles: [] }],
    ]);
    collectBinaryCompanions(
      ['src/#ns#zmime.smim.photo.png'],
      objectMap as never,
    );
    assert.deepEqual(objectMap.get('#NS/ZMIME:SMIM')!.sourceFiles, []);
  });
});
