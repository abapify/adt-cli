/**
 * DMEE (format tree) abapGit handler tests.
 *
 * The handler serializes the raw SAP XML document returned by the OData
 * download into a deterministic, diffable `<name>.dmee.xml` file:
 * element-only containers break onto indented lines, leaf elements stay
 * single-line, and formatting is idempotent.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import type { FileTree, ImportContext } from '@abapify/adt-plugin';
import { getHandler } from '../../src/lib/handlers/base.ts';
import '../../src/lib/handlers/objects/index.ts';
import { formatDmeeXml } from '../../src/lib/handlers/objects/dmee.ts';
import { abapgitFormatPlugin } from '../../src/lib/format-plugin.ts';
import { abapGitPlugin } from '../../src/lib/abapgit.ts';
import { deserialize } from '../../src/lib/deserializer.ts';

const SINGLE_LINE_XML =
  '<?xml version="1.0"?>' +
  '<DMEEX><Environment><TreeID>Z_DEMO_XML_CT</TreeID><TreeType>PAYM</TreeType>' +
  '<version>000</version><XML>X</XML><EngineVersion>0000000001</EngineVersion></Environment>' +
  '<Tree version="000">' +
  '<Item><NODE_ID>N_0039920098</NODE_ID><FUNC method="TT_TREE_DB_FUNC"/></Item>' +
  '<Item><NODE_ID>N_2</NODE_ID><TEXT>  padded text  </TEXT></Item>' +
  '</Tree></DMEEX>';

const PRETTY_XML = `<?xml version="1.0"?>
<DMEEX>
  <Environment>
    <TreeID>Z_DEMO_XML_CT</TreeID>
    <TreeType>PAYM</TreeType>
    <version>000</version>
    <XML>X</XML>
    <EngineVersion>0000000001</EngineVersion>
  </Environment>
  <Tree version="000">
    <Item>
      <NODE_ID>N_0039920098</NODE_ID>
      <FUNC method="TT_TREE_DB_FUNC"/>
    </Item>
    <Item>
      <NODE_ID>N_2</NODE_ID>
      <TEXT>  padded text  </TEXT>
    </Item>
  </Tree>
</DMEEX>
`;

/** Minimal in-memory FileTree over a fixed path→content map. */
function memoryFileTree(files: Record<string, string>): FileTree {
  const entries = new Map(Object.entries(files));
  return {
    root: '/',
    glob: async (pattern: string) => {
      const suffix = pattern.replace(/^\*\*\//, '');
      return [...entries.keys()].filter((path) =>
        suffix.startsWith('*')
          ? path.endsWith(suffix.slice(1))
          : path === suffix,
      );
    },
    read: async (path: string) => {
      const content = entries.get(path);
      if (content === undefined) throw new Error(`File not found: ${path}`);
      return content;
    },
    readBuffer: async (path: string) => {
      const content = entries.get(path);
      if (content === undefined) throw new Error(`File not found: ${path}`);
      return Buffer.from(content, 'utf-8');
    },
    exists: async (path: string) => entries.has(path),
    readdir: async () => [],
  };
}

function dmeeObject(xmlContent: string = SINGLE_LINE_XML) {
  return {
    name: 'PAYMZ_DEMO_XML_CT',
    dataSync: {
      name: 'PAYMZ_DEMO_XML_CT',
      type: 'DMEE',
      treeType: 'PAYM',
      treeId: 'Z_DEMO_XML_CT',
      xmlContent,
    },
  } as never;
}

describe('DMEE format.import package resolution', () => {
  for (const folderLogic of ['full', 'prefix'] as const) {
    it(`materializes a packageless DMEE flat at the src root with folderLogic=${folderLogic}`, async () => {
      const target = mkdtempSync(join(tmpdir(), 'abapgit-dmee-import-'));
      try {
        const resolvedPackages: string[] = [];
        const context: ImportContext = {
          resolvePackagePath: async (packageName) => {
            resolvedPackages.push(packageName);
            return [packageName];
          },
          formatOptions: { folderLogic },
        };
        const imported = await abapGitPlugin.format.import(
          {
            name: 'PAYMZ_DEMO_XML_CT',
            type: 'DMEE',
            package: '',
            dataSync: {
              name: 'PAYMZ_DEMO_XML_CT',
              type: 'DMEE',
              treeType: 'PAYM',
              treeId: 'Z_DEMO_XML_CT',
              xmlContent: SINGLE_LINE_XML,
            },
          } as never,
          target,
          context,
        );
        assert.equal(
          imported.success,
          true,
          imported.errors?.join(', ') ?? 'Import failed',
        );
        assert.deepEqual(
          imported.filesCreated.map((file) => file.slice(target.length + 1)),
          [join('src', 'paymz_demo_xml_ct.dmee.xml')],
        );
        assert.equal(
          existsSync(join(target, 'src/paymz_demo_xml_ct.dmee.xml')),
          true,
        );
        assert.equal(
          existsSync(
            join(target, 'src/paymz_demo_xml_ct/paymz_demo_xml_ct.dmee.xml'),
          ),
          false,
          'nested src/<name>/<name>.dmee.xml must not be produced',
        );
        assert.equal(
          resolvedPackages.length,
          0,
          `resolvePackagePath must not be called, got: ${resolvedPackages.join(', ')}`,
        );
        assert.equal(
          resolvedPackages.includes('PAYMZ_DEMO_XML_CT'),
          false,
          'the object name must never be invented as a package',
        );
      } finally {
        rmSync(target, { recursive: true, force: true });
      }
    });
  }
});

describe('DMEE abapGit handler', () => {
  it('is registered for type "DMEE"', () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    assert.strictEqual(handler.type, 'DMEE');
    assert.strictEqual(handler.fileExtension, 'dmee');
    assert.strictEqual(handler.supportsExplicitSources, true);
  });

  it('serializes to a single .dmee.xml file with pretty-printed SAP XML', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    const files = await handler.serialize(dmeeObject());
    assert.deepEqual(
      files.map((file) => file.path),
      ['paymz_demo_xml_ct.dmee.xml'],
    );
    assert.strictEqual(files[0]?.content, PRETTY_XML);
  });

  it('uses the explicit xml source instead of the loaded model', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    const files = await handler.serialize(
      { name: 'PAYMZ_DEMO_XML_CT' } as never,
      { sources: { xml: SINGLE_LINE_XML } },
    );
    assert.strictEqual(files[0]?.content, PRETTY_XML);
  });

  it('rejects explicit source components other than xml', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    await assert.rejects(
      handler.serialize(dmeeObject(), {
        sources: { xml: SINGLE_LINE_XML, main: 'ignored' },
      }),
      (error: unknown) => {
        assert.equal(
          (error as { code?: string }).code,
          'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        );
        return true;
      },
    );
  });

  it('escapes namespaced names with the legacy # filename form', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    const files = await handler.serialize({
      name: 'PAYM/NS/Z_DEMO',
      dataSync: { name: 'PAYM/NS/Z_DEMO', xmlContent: SINGLE_LINE_XML },
    } as never);
    assert.deepEqual(
      files.map((file) => file.path),
      ['paym#ns#z_demo.dmee.xml'],
    );
  });

  it('fails closed when the model carries no XML content', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    await assert.rejects(
      handler.serialize({ name: 'PAYMZ_DEMO_XML_CT' } as never),
      (error: unknown) => {
        assert.ok(error instanceof FormatMaterializationError);
        assert.equal(error.code, 'FORMAT_MATERIALIZATION_UNSUPPORTED');
        return true;
      },
    );
  });

  it('materializes through the format plugin explicit-source path', async () => {
    const result = await abapgitFormatPlugin.materialize!({
      object: { name: 'PAYMZ_DEMO_XML_CT' },
      objectType: 'DMEE',
      packagePath: ['ZROOT'],
      sources: { xml: SINGLE_LINE_XML },
    });
    assert.equal(result.files.length, 1);
    assert.equal(result.files[0]?.path, 'src/paymz_demo_xml_ct.dmee.xml');
    assert.equal(result.files[0]?.role, 'metadata');
    assert.strictEqual(result.files[0]?.content, PRETTY_XML);
  });

  it('maps abapGit values back to xmlContent in fromAbapGit', () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    assert.ok(handler.fromAbapGit);
    const payload = handler.fromAbapGit({
      xmlContent: SINGLE_LINE_XML,
    } as never);
    assert.equal(payload.xmlContent, SINGLE_LINE_XML);
  });

  it('round-trips serialize → public deserialize() with exact name and xmlContent', async () => {
    const handler = getHandler('DMEE');
    assert.ok(handler);
    const files = await handler.serialize(dmeeObject());
    assert.equal(files.length, 1);
    const serialized = files[0];
    assert.ok(serialized);

    const fileTree = memoryFileTree({ [serialized.path]: serialized.content });
    const objects = [];
    for await (const object of deserialize(fileTree, {} as never)) {
      objects.push(object);
    }

    assert.equal(objects.length, 1);
    assert.equal(objects[0]?.name, 'PAYMZ_DEMO_XML_CT');
    assert.equal(objects[0]?.dataSync.xmlContent, serialized.content);
    assert.equal(objects[0]?.dataSync.xmlContent, PRETTY_XML);
  });
});

describe('formatDmeeXml', () => {
  it('pretty-prints the single-line SAP document', () => {
    assert.strictEqual(formatDmeeXml(SINGLE_LINE_XML), PRETTY_XML);
  });

  it('is idempotent on already formatted input', () => {
    assert.strictEqual(formatDmeeXml(PRETTY_XML), PRETTY_XML);
  });

  it('formats a 50,000-item tree without RangeError and deterministically', () => {
    const item = '<Item><NODE_ID>N</NODE_ID></Item>';
    const xml = `<DMEEX><Tree>${item.repeat(50_000)}</Tree></DMEEX>`;
    const formatted = formatDmeeXml(xml);
    // 1 (root) + 1 (Tree) + 3 lines per Item + 1 + 1 closing lines.
    assert.equal(formatted.split('\n').length, 150_005);
    assert.equal(formatted.match(/<Item>/g)?.length, 50_000);
    assert.ok(formatted.startsWith('<DMEEX>\n  <Tree>\n'));
    assert.ok(formatted.endsWith('  </Tree>\n</DMEEX>\n'));
    assert.strictEqual(formatDmeeXml(formatted), formatted);
  });

  it('keeps clean single-node diffs stable', () => {
    const changed = SINGLE_LINE_XML.replace('N_2', 'N_99');
    const before = formatDmeeXml(SINGLE_LINE_XML).split('\n');
    const after = formatDmeeXml(changed).split('\n');
    assert.equal(before.length, after.length);
    const differing = before
      .map((line, index) => (line === after[index] ? -1 : index))
      .filter((index) => index >= 0);
    assert.deepEqual(differing, [
      before.indexOf('      <NODE_ID>N_2</NODE_ID>'),
    ]);
  });

  it('escapes carriage returns in leaf text', () => {
    const formatted = formatDmeeXml(
      '<DMEE><Tree><TEXT>a\rb</TEXT></Tree></DMEE>',
    );
    assert.ok(formatted.includes('<TEXT>a&#13;b</TEXT>'));
    assert.ok(!formatted.includes('a\rb'));
  });

  it('keeps explicit empty elements compact and consistent', () => {
    const formatted = formatDmeeXml(
      '<DMEEX><Tree><FUNC method="M"></FUNC><EMPTY/></Tree></DMEEX>',
    );
    assert.ok(formatted.includes('<FUNC method="M"></FUNC>'));
    assert.ok(formatted.includes('<EMPTY/>'));
  });

  it('preserves comments and CDATA inside the tree', () => {
    const formatted = formatDmeeXml(
      '<DMEEX><!-- note --><Tree><RAW><![CDATA[<x>]]></RAW></Tree></DMEEX>',
    );
    assert.ok(formatted.includes('<!-- note -->'));
    assert.ok(formatted.includes('<RAW><![CDATA[<x>]]></RAW>'));
  });

  for (const { title, xml } of [
    { title: 'empty input', xml: '   ' },
    { title: 'plain text', xml: 'not xml at all' },
    { title: 'wrong root element', xml: '<OTHER><Tree/></OTHER>' },
    { title: 'unclosed element', xml: '<DMEEX><Tree>' },
    { title: 'mismatched closing tag', xml: '<DMEEX><Tree></DMEEX>' },
    { title: 'unterminated tag', xml: '<DMEEX><Tree' },
  ]) {
    it(`fails closed on ${title}`, () => {
      assert.throws(
        () => formatDmeeXml(xml),
        (error: unknown) => {
          assert.ok(error instanceof FormatMaterializationError);
          assert.equal(
            (error as FormatMaterializationError).code,
            'FORMAT_MATERIALIZATION_UNSUPPORTED',
          );
          return true;
        },
      );
    });
  }
});
