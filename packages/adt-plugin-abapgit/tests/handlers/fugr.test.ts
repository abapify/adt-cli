/**
 * FUGR custom embedded include (FUGR/I) serialization tests.
 *
 * Custom includes arrive as `include:<name_lower>` explicit sources and
 * must serialize distinctly from function modules: listed under
 * <INCLUDES> in the main XML (never under <FUNCTIONS>) with their own
 * `.fugr.<include>.abap` + PROGDIR `.xml` files.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

import type { FileTree } from '@abapify/adt-plugin';
import { abapgitFormatPlugin } from '../../src/lib/format-plugin.ts';
import { deserialize } from '../../src/lib/deserializer.ts';
import { AdkFunctionInclude } from '../../src/lib/handlers/adk.ts';
import { getHandler } from '../../src/lib/handlers/registry.ts';
import { discoverFunctionGroupIncludes } from '../../src/lib/handlers/objects/fugr.ts';
import '../../src/lib/handlers/objects/fugr.ts';

/** Narrow a materialized file to its source variant and compare components. */
function assertSourceComponent(
  file: { role: string; sourceComponent?: string } | undefined,
  expected: string,
): void {
  assert.ok(file, 'expected a materialized file');
  assert.equal(file.role, 'source');
  if (file.role !== 'source') return;
  assert.equal(file.sourceComponent, expected);
}

function treeFromFiles(
  files: readonly { path: string; content: string }[],
): FileTree {
  const contents = new Map(files.map((file) => [file.path, file.content]));
  const matches = (filePath: string, pattern: string) => {
    const suffix = pattern.startsWith('**/') ? pattern.slice(3) : pattern;
    return suffix.startsWith('*')
      ? filePath.endsWith(suffix.slice(1))
      : filePath.includes(suffix);
  };
  return {
    root: '',
    glob: async (pattern: string) =>
      Array.from(contents.keys()).filter((filePath) =>
        matches(filePath, pattern),
      ),
    read: async (filePath: string) => {
      const content = contents.get(filePath);
      if (content === undefined) throw new Error(`File not found: ${filePath}`);
      return content;
    },
    readBuffer: async (filePath: string) => {
      const content = contents.get(filePath);
      if (content === undefined) throw new Error(`File not found: ${filePath}`);
      return Buffer.from(content);
    },
    exists: async (filePath: string) => contents.has(filePath),
    readdir: async (dirPath: string) => {
      const prefix = dirPath ? `${dirPath}/` : '';
      const entries = new Set<string>();
      for (const filePath of contents.keys()) {
        if (filePath.startsWith(prefix)) {
          entries.add(filePath.slice(prefix.length).split('/')[0]);
        }
      }
      return Array.from(entries);
    },
  };
}

const TOP_SOURCE = 'DATA demo_top TYPE i.';
const FM_SOURCE = 'FUNCTION zfm_demo_calc. ENDFUNCTION.';
const INCLUDE_SOURCE = 'FORM demo_include. ENDFORM.';

function fugrObject(name: string) {
  return {
    name,
    description: 'Demo function group',
    dataSync: {
      name,
      description: 'Demo function group',
      fixPointArithmetic: false,
    },
    getSource: async () => {
      throw new Error('TOP source must come from explicit sources');
    },
  };
}

describe('FUGR custom embedded includes', () => {
  let fugrHandler: ReturnType<typeof getHandler>;

  before(() => {
    fugrHandler = getHandler('FUGR');
    assert.ok(fugrHandler, 'FUGR handler should be registered');
  });

  it('serializes custom includes under INCLUDES, never FUNCTIONS', async () => {
    const result = await abapgitFormatPlugin.materialize!({
      object: fugrObject('ZFG_DEMO'),
      objectType: 'FUGR',
      packagePath: ['ZPACKAGE'],
      sources: {
        main: TOP_SOURCE,
        zfm_demo_calc: FM_SOURCE,
        'include:lzfg_demof01': INCLUDE_SOURCE,
      },
      formatOptions: { folderLogic: 'prefix' },
    });

    const byPath = new Map(result.files.map((file) => [file.path, file]));
    const mainXml = byPath.get('src/zfg_demo.fugr.xml');
    assert.ok(mainXml, 'main FUGR XML should be written');
    assert.ok(
      mainXml.content.includes('<SOBJ_NAME>LZFG_DEMOF01</SOBJ_NAME>'),
      'custom include must be listed under <INCLUDES>',
    );
    assert.ok(
      mainXml.content.includes('<FUNCNAME>ZFM_DEMO_CALC</FUNCNAME>'),
      'function module must stay under <FUNCTIONS>',
    );
    assert.ok(
      !mainXml.content.includes('<FUNCNAME>LZFG_DEMOF01</FUNCNAME>'),
      'custom include must never appear under <FUNCTIONS>',
    );

    const includeAbap = byPath.get('src/zfg_demo.fugr.lzfg_demof01.abap');
    assert.ok(includeAbap, 'custom include source file should be written');
    assert.equal(includeAbap.content, INCLUDE_SOURCE);
    assertSourceComponent(includeAbap, 'include:lzfg_demof01');

    const includeXml = byPath.get('src/zfg_demo.fugr.lzfg_demof01.xml');
    assert.ok(includeXml, 'custom include PROGDIR XML should be written');
    assert.ok(includeXml.content.includes('<NAME>LZFG_DEMOF01</NAME>'));
    assert.ok(includeXml.content.includes('<SUBC>I</SUBC>'));

    const fmAbap = byPath.get('src/zfg_demo.fugr.zfm_demo_calc.abap');
    assert.ok(fmAbap, 'function module source file should be written');
    assert.equal(fmAbap.content, FM_SOURCE);
    assertSourceComponent(fmAbap, 'zfm_demo_calc');

    const topAbap = byPath.get('src/zfg_demo.fugr.lzfg_demotop.abap');
    assert.ok(topAbap, 'TOP include source file should be written');
    assertSourceComponent(topAbap, 'main');
  });

  it('preserves namespaced # escaping for custom include files', async () => {
    const result = await abapgitFormatPlugin.materialize!({
      object: fugrObject('/NS/FG_DEMO'),
      objectType: 'FUGR',
      packagePath: ['ZPACKAGE'],
      sources: {
        main: TOP_SOURCE,
        'include:/ns/lfgf01': INCLUDE_SOURCE,
      },
      formatOptions: { folderLogic: 'prefix' },
    });

    const byPath = new Map(result.files.map((file) => [file.path, file]));
    const includeAbap = byPath.get('src/#ns#fg_demo.fugr.#ns#lfgf01.abap');
    assert.ok(includeAbap, 'namespaced include source file should exist');
    assert.equal(includeAbap.content, INCLUDE_SOURCE);
    assertSourceComponent(includeAbap, 'include:/ns/lfgf01');
    assert.ok(
      byPath.has('src/#ns#fg_demo.fugr.#ns#lfgf01.xml'),
      'namespaced include PROGDIR XML should exist',
    );

    const mainXml = byPath.get('src/#ns#fg_demo.fugr.xml');
    assert.ok(mainXml, 'namespaced main FUGR XML should exist');
    assert.ok(
      mainXml.content.includes('<SOBJ_NAME>/NS/LFGF01</SOBJ_NAME>'),
      'namespaced include must be listed decoded under <INCLUDES>',
    );
    assert.ok(
      !mainXml.content.includes('<FUNCNAME>/NS/LFGF01</FUNCNAME>'),
      'namespaced include must never appear under <FUNCTIONS>',
    );
  });

  it('keeps include sources out of the FM source map on setSources', () => {
    const obj: Record<string, unknown> = {
      name: 'ZFG_DEMO',
      _includeNames: ['LZFG_DEMOF01'],
    };
    fugrHandler!.setSources?.(
      obj as never,
      {
        lzfg_demof01: INCLUDE_SOURCE,
        zfm_demo_calc: FM_SOURCE,
        lzfg_demotop: TOP_SOURCE,
        'include:lzothf01': 'FORM other_include. ENDFORM.',
      } as never,
    );

    assert.equal(obj._pendingSource, TOP_SOURCE);
    assert.deepEqual(obj._pendingFmSources, {
      zfm_demo_calc: FM_SOURCE,
    });
    assert.deepEqual(obj._pendingIncludeSources, {
      lzfg_demof01: INCLUDE_SOURCE,
      lzothf01: 'FORM other_include. ENDFORM.',
    });
  });

  it('stores include sources under lowercase keys and preserves empty sources', () => {
    const obj: Record<string, unknown> = {
      name: 'ZFG_DEMO',
      _includeNames: ['LZFG_DEMOF01'],
    };
    fugrHandler!.setSources?.(
      obj as never,
      {
        Lzfg_DemoF01: '',
        lzfg_demotop: TOP_SOURCE,
      } as never,
    );

    assert.equal(obj._pendingSource, TOP_SOURCE);
    assert.deepEqual(obj._pendingIncludeSources, { lzfg_demof01: '' });
  });

  it('propagates include discovery failures instead of returning an empty list', async () => {
    await assert.rejects(
      discoverFunctionGroupIncludes({
        name: 'ZFG_DEMO',
        client: {
          adt: {
            functions: {
              groups: {
                objectstructure: async () => {
                  throw new Error('objectstructure unavailable');
                },
              },
            },
          },
        },
      } as never),
      /objectstructure unavailable/,
    );
  });

  it('discovery skips the system TOP and SAPL includes', async () => {
    const objectStructure = [
      '<objectStructureElement type="FUGR/I" adtcore:name="LZFG_DEMOTOP"/>',
      '<objectStructureElement adtcore:name="SAPLZFG_DEMO" type="FUGR/I"/>',
      '<objectStructureElement type="FUGR/I" adtcore:name="LZFG_DEMOF01"/>',
      '<objectStructureElement type="FUGR/FF" adtcore:name="ZFM_DEMO_CALC"/>',
    ].join('');
    const discovered = await discoverFunctionGroupIncludes({
      name: 'ZFG_DEMO',
      client: {
        adt: {
          functions: {
            groups: {
              objectstructure: async () => objectStructure,
            },
          },
        },
      },
    } as never);

    assert.deepEqual(
      discovered.map((include) => include.name),
      ['lzfg_demof01'],
    );
  });

  it('round-trips a custom include through deserialize with ABAP source intact', async () => {
    const serialized = await fugrHandler!.serialize(
      fugrObject('ZFG_DEMO') as never,
      {
        sources: {
          main: TOP_SOURCE,
          zfm_demo_calc: FM_SOURCE,
          'include:lzfg_demof01': INCLUDE_SOURCE,
        },
      },
    );
    // Both the include ABAP source and its PROGDIR XML companion exist;
    // the XML must never clobber the ABAP source during deserialize.
    assert.ok(
      serialized.some(
        (file) => file.path === 'zfg_demo.fugr.lzfg_demof01.abap',
      ),
    );
    assert.ok(
      serialized.some((file) => file.path === 'zfg_demo.fugr.lzfg_demof01.xml'),
    );

    const objects = [];
    for await (const obj of deserialize(
      treeFromFiles(serialized),
      {} as never,
    )) {
      objects.push(obj);
    }

    const include = objects.find((obj) => obj instanceof AdkFunctionInclude);
    assert.ok(include, 'deserializer should yield the FUGR/I child');
    assert.equal(include.name, 'LZFG_DEMOF01');
    assert.equal((include as AdkFunctionInclude).groupName, 'ZFG_DEMO');
    const includeSource = (include as unknown as { _pendingSource?: string })
      ._pendingSource;
    assert.equal(includeSource, INCLUDE_SOURCE);
    assert.ok(
      !includeSource?.includes('<PROGDIR>'),
      'PROGDIR XML must not overwrite the include ABAP source',
    );

    const group = objects.find((obj) => obj.name === 'ZFG_DEMO');
    assert.ok(group, 'deserializer should yield the function group');
    assert.equal(
      (group as unknown as { _pendingSource?: string })._pendingSource,
      TOP_SOURCE,
    );
  });

  it('preserves an empty include source through deserialize', async () => {
    const serialized = await fugrHandler!.serialize(
      fugrObject('ZFG_DEMO') as never,
      {
        sources: {
          main: TOP_SOURCE,
          'include:lzfg_demof01': '',
        },
      },
    );
    assert.ok(
      serialized.some(
        (file) =>
          file.path === 'zfg_demo.fugr.lzfg_demof01.abap' &&
          file.content === '',
      ),
      'empty include source file should be written',
    );

    const objects = [];
    for await (const obj of deserialize(
      treeFromFiles(serialized),
      {} as never,
    )) {
      objects.push(obj);
    }
    const include = objects.find((obj) => obj instanceof AdkFunctionInclude);
    assert.ok(include, 'deserializer should yield the FUGR/I child');
    assert.equal(
      (include as unknown as { _pendingSource?: string })._pendingSource,
      '',
    );
  });
});
