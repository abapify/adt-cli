/**
 * Evidence-bound ENHO subtype URI mapping coverage for `adt ls`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lsCommand } from '../src/lib/commands/ls';

interface ListedObject {
  uri: string;
  type: string;
  name: string;
  path: string;
}

interface CommandCapture {
  objects: ListedObject[];
  errors: string[];
}

const directories: string[] = [];

async function makeRepository(format: 'abapgit' | 'aff'): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'adt-ls-enho-'));
  directories.push(directory);
  await mkdir(join(directory, 'src'), { recursive: true });
  if (format === 'abapgit') {
    await writeFile(join(directory, '.abapgit.xml'), '<abapgit/>\n', 'utf8');
  }
  return directory;
}

async function writeAbapgitEnho(
  directory: string,
  fileName: string,
  body: string,
): Promise<void> {
  await writeFile(join(directory, 'src', fileName), body, 'utf8');
}

function abapgitEnhoXml(tool: string | undefined): string {
  const toolXml = tool === undefined ? '' : `   <TOOL>${tool}</TOOL>\n`;
  return `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_ENHO" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
${toolXml}   <SHORTTEXT>Enhancement implementation</SHORTTEXT>
  </asx:values>
 </asx:abap>
</abapGit>
`;
}

function affHeader(): Record<string, string> {
  return { description: 'Enhancement implementation', originalLanguage: 'en' };
}

function affEnvelope(body: Record<string, unknown>): string {
  return `${JSON.stringify(body, null, 2)}\n`;
}

function affV2(kind: 'sourceCodePlugin' | 'badiImplementation'): string {
  const specific =
    kind === 'sourceCodePlugin'
      ? {
          enhancedObject: {
            mainObject: { objectType: 'PROG', objectName: 'Z_AFF_PROG' },
          },
          sourceCodePlugins: [],
        }
      : {
          badiInformation: { enhancementSpot: 'Z_AFF_ENHS' },
          badiImplementations: [],
        };
  return affEnvelope({
    formatVersion: '2',
    header: affHeader(),
    generalInformation: { kind },
    ...specific,
  });
}

async function listObjects(directory: string): Promise<CommandCapture> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await lsCommand.parseAsync(['--json', '--dir', directory], { from: 'user' });

  expect(log).toHaveBeenCalledTimes(1);
  return {
    objects: JSON.parse(String(log.mock.calls[0]?.[0])) as ListedObject[],
    errors: error.mock.calls.map((call) => String(call[0])),
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('adt ls abapGit ENHO subtype evidence', () => {
  it('maps evidenced HOOK_IMPL metadata to enhoxhh without source-sidecar duplicates', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zhook_sample.enho.xml',
      `\ufeff${abapgitEnhoXml('HOOK_IMPL')}`,
    );
    await writeAbapgitEnho(
      directory,
      'zhook_sample.enho.d773c878.abap',
      'ENHANCEMENT 1 ZHOOK_SAMPLE.\nENDENHANCEMENT.\n',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhh/zhook_sample',
        type: 'ENHO',
        name: 'ZHOOK_SAMPLE',
        path: 'src/zhook_sample.enho.xml',
      },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('maps evidenced BADI_IMPL metadata to enhoxhb and never enhobjects', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zbadi_sample.enho.xml',
      abapgitEnhoXml('BADI_IMPL'),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhb/zbadi_sample',
        type: 'ENHO',
        name: 'ZBADI_SAMPLE',
        path: 'src/zbadi_sample.enho.xml',
      },
    ]);
    expect(JSON.stringify(result.objects)).not.toContain('enhobjects');
    expect(result.errors).toEqual([]);
  });

  it('encodes namespaced abapGit object names in the subtype URI', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      '#ns#zenho_hook.enho.xml',
      abapgitEnhoXml('HOOK_IMPL'),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhh/%2Fns%2Fzenho_hook',
        type: 'ENHO',
        name: '/NS/ZENHO_HOOK',
        path: 'src/#ns#zenho_hook.enho.xml',
      },
    ]);
  });

  it('fails closed with a diagnostic for unsupported tool evidence', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zclass_enh.enho.xml',
      abapgitEnhoXml('CLASENH'),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zclass_enh.enho.xml: unsupported subtype evidence',
    ]);
  });

  it('fails closed with a diagnostic for missing or duplicate tool evidence', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zmissing_tool.enho.xml',
      abapgitEnhoXml(undefined),
    );
    await writeAbapgitEnho(
      directory,
      'zduplicate_tool.enho.xml',
      abapgitEnhoXml('HOOK_IMPL').replace(
        '</asx:values>',
        '   <TOOL>BADI_IMPL</TOOL>\n  </asx:values>',
      ),
    );
    await writeAbapgitEnho(
      directory,
      'zforeign_tool.enho.xml',
      abapgitEnhoXml(undefined).replace(
        '</asx:values>',
        '   <x:TOOL xmlns:x="urn:foreign">HOOK_IMPL</x:TOOL>\n  </asx:values>',
      ),
    );
    await writeAbapgitEnho(
      directory,
      'znested_tool.enho.xml',
      abapgitEnhoXml(undefined).replace(
        '</asx:values>',
        '   <TOOL>HOOK_IMPL<nested/></TOOL>\n  </asx:values>',
      ),
    );
    await writeAbapgitEnho(
      directory,
      'zpadded_tool.enho.xml',
      abapgitEnhoXml(undefined).replace(
        '</asx:values>',
        '   <TOOL> HOOK_IMPL </TOOL>\n  </asx:values>',
      ),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zduplicate_tool.enho.xml: duplicate subtype evidence',
      '⚠️ Skipping ENHO src/zforeign_tool.enho.xml: missing subtype evidence',
      '⚠️ Skipping ENHO src/zmissing_tool.enho.xml: missing subtype evidence',
      '⚠️ Skipping ENHO src/znested_tool.enho.xml: missing subtype evidence',
      '⚠️ Skipping ENHO src/zpadded_tool.enho.xml: unsupported subtype evidence',
    ]);
  });

  it('counts malformed direct tool elements as duplicate evidence', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zmixed_tools.enho.xml',
      abapgitEnhoXml('HOOK_IMPL<nested/></TOOL>\n   <TOOL>BADI_IMPL'),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zmixed_tools.enho.xml: duplicate subtype evidence',
    ]);
  });

  it('rejects duplicate abapXML envelope elements', async () => {
    const directory = await makeRepository('abapgit');
    const validHook = abapgitEnhoXml('HOOK_IMPL');
    await writeAbapgitEnho(
      directory,
      'zduplicate_values.enho.xml',
      validHook.replace(
        '</asx:values>',
        '</asx:values>\n  <asx:values><TOOL>BADI_IMPL</TOOL></asx:values>',
      ),
    );
    await writeAbapgitEnho(
      directory,
      'zduplicate_abap.enho.xml',
      validHook.replace(
        '</abapGit>',
        '<asx:abap xmlns:asx="http://www.sap.com/abapxml"><asx:values><TOOL>BADI_IMPL</TOOL></asx:values></asx:abap>\n</abapGit>',
      ),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zduplicate_abap.enho.xml: duplicate subtype evidence',
      '⚠️ Skipping ENHO src/zduplicate_values.enho.xml: duplicate subtype evidence',
    ]);
  });

  it('fails closed with a diagnostic for malformed XML', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(
      directory,
      'zbroken.enho.xml',
      '<abapGit><asx:abap><asx:values><TOOL>HOOK_IMPL</TOOL>',
    );
    await writeAbapgitEnho(
      directory,
      'zunquoted.enho.xml',
      abapgitEnhoXml('HOOK_IMPL').replace('version="v1.0.0"', 'version=v1.0.0'),
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zbroken.enho.xml: malformed XML metadata',
      '⚠️ Skipping ENHO src/zunquoted.enho.xml: malformed XML metadata',
    ]);
  });

  it('fails closed for an empty abapGit object filename', async () => {
    const directory = await makeRepository('abapgit');
    await writeAbapgitEnho(directory, '.enho.xml', abapgitEnhoXml('HOOK_IMPL'));

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/.enho.xml: invalid object filename',
    ]);
  });

  it('reports abapGit ENHO source sidecars without object metadata', async () => {
    const directory = await makeRepository('abapgit');
    await writeFile(
      join(directory, 'src', 'zmissing_class_metadata.enho.abap'),
      'CLASS zcl_missing_class_metadata DEFINITION.\n',
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zmissing_hook_metadata.enho.d773c878.abap'),
      'ENHANCEMENT 1 ZMISSING_HOOK_METADATA.\nENDENHANCEMENT.\n',
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zmissing_class_metadata.enho.abap: missing or unreadable object metadata',
      '⚠️ Skipping ENHO src/zmissing_hook_metadata.enho.d773c878.abap: missing or unreadable object metadata',
    ]);
  });

  it('keeps existing non-ENHO abapGit mappings unchanged', async () => {
    const directory = await makeRepository('abapgit');
    await writeFile(
      join(directory, 'src', 'zcl_sample.clas.abap'),
      'CLASS zcl_sample DEFINITION.\nENDCLASS.\n',
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/zcl_sample',
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
        path: 'src/zcl_sample.clas.abap',
      },
    ]);
  });
});

describe('adt ls AFF ENHO subtype evidence', () => {
  it('maps AFF v2 sourceCodePlugin metadata to enhoxhh', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_hook.enho.json'),
      affV2('sourceCodePlugin'),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhh/zaff_hook',
        type: 'ENHO',
        name: 'ZAFF_HOOK',
        path: 'src/zaff_hook.enho.json',
      },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('maps AFF v2 badiImplementation metadata to enhoxhb', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_badi.enho.json'),
      affV2('badiImplementation'),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhb/zaff_badi',
        type: 'ENHO',
        name: 'ZAFF_BADI',
        path: 'src/zaff_badi.enho.json',
      },
    ]);
  });

  it('maps coherent AFF v1 BAdI-only metadata to enhoxhb', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_v1_badi.enho.json'),
      affEnvelope({
        formatVersion: '1',
        header: affHeader(),
        generalInformation: { enhancementSpot: 'Z_AFF_ENHS' },
        badiImplementations: [],
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhb/zaff_v1_badi',
        type: 'ENHO',
        name: 'ZAFF_V1_BADI',
        path: 'src/zaff_v1_badi.enho.json',
      },
    ]);
  });

  it('maps legacy AFF v1 BAdI-only metadata to enhoxhb', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_legacy_v1.enho.json'),
      affEnvelope({
        formatVersion: '1',
        header: affHeader(),
        enhancementSpot: 'Z_AFF_ENHS',
        badiImplementations: [],
        referencedObjects: [
          {
            objectType: 'ENHS',
            objectName: 'Z_AFF_ENHS',
            programId: 'R3TR',
            elementUsage: 'enhancedObject',
            mainObjectType: 'ENHS',
            mainObjectName: 'Z_AFF_ENHS',
          },
        ],
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhb/zaff_legacy_v1',
        type: 'ENHO',
        name: 'ZAFF_LEGACY_V1',
        path: 'src/zaff_legacy_v1.enho.json',
      },
    ]);
  });

  it('decodes AFF bracket namespaces and encodes the subtype URI segment', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', '(ns)zaff_hook.enho.json'),
      affV2('sourceCodePlugin'),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhh/%2Fns%2Fzaff_hook',
        type: 'ENHO',
        name: '/NS/ZAFF_HOOK',
        path: 'src/(ns)zaff_hook.enho.json',
      },
    ]);
  });

  it('fails closed for contradictory AFF v2 kind-specific sections', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_contradictory.enho.json'),
      affEnvelope({
        formatVersion: '2',
        header: affHeader(),
        generalInformation: { kind: 'sourceCodePlugin' },
        enhancedObject: {
          mainObject: { objectType: 'PROG', objectName: 'Z_AFF_PROG' },
        },
        badiInformation: { enhancementSpot: 'Z_AFF_ENHS' },
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_contradictory.enho.json: missing or unsupported subtype evidence',
    ]);
  });

  it('fails closed for AFF v2 metadata contaminated by legacy v1 root evidence', async () => {
    const directory = await makeRepository('aff');
    for (const [kind, fileName] of [
      ['sourceCodePlugin', 'zaff_hook_legacy.enho.json'],
      ['badiImplementation', 'zaff_badi_legacy.enho.json'],
    ] as const) {
      const metadata = JSON.parse(affV2(kind)) as Record<string, unknown>;
      metadata.enhancementSpot = 'Z_AFF_ENHS';
      metadata.referencedObjects = [];
      await writeFile(
        join(directory, 'src', fileName),
        affEnvelope(metadata),
        'utf8',
      );
    }

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_badi_legacy.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_hook_legacy.enho.json: missing or unsupported subtype evidence',
    ]);
  });

  it('rejects duplicate JSON subtype keys', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_duplicate_kind.enho.json'),
      affV2('sourceCodePlugin').replace(
        '"kind": "sourceCodePlugin"',
        '"kind": "sourceCodePlugin", "kind": "badiImplementation"',
      ),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_duplicate_kind.enho.json: duplicate subtype evidence',
    ]);
  });

  it('detects legacy AFF metadata with the format version in the header', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zlegacy_sample.clas.json'),
      affEnvelope({
        header: { ...affHeader(), formatVersion: '1' },
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/zlegacy_sample',
        type: 'CLAS',
        name: 'ZLEGACY_SAMPLE',
        path: 'src/zlegacy_sample.clas.json',
      },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('parses uppercase AFF ENHO object-type metadata through the same dispatch', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zupper_hook.ENHO.json'),
      affV2('sourceCodePlugin'),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/enhancements/enhoxhh/zupper_hook',
        type: 'ENHO',
        name: 'ZUPPER_HOOK',
        path: 'src/zupper_hook.ENHO.json',
      },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('fails closed for present non-string AFF format version fields', async () => {
    const directory = await makeRepository('aff');
    const legacyV1Evidence = {
      header: affHeader(),
      enhancementSpot: 'Z_AFF_ENHS',
      referencedObjects: [],
    };
    await writeFile(
      join(directory, 'src', 'zformat_marker.xsec.json'),
      affEnvelope({ formatVersion: '1', header: affHeader() }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_invalid_root.enho.json'),
      affEnvelope({
        ...legacyV1Evidence,
        formatVersion: 2,
        header: { ...affHeader(), formatVersion: '1' },
      }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_invalid_header.enho.json'),
      affEnvelope({
        ...legacyV1Evidence,
        formatVersion: '1',
        header: { ...affHeader(), formatVersion: 2 },
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_invalid_header.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_invalid_root.enho.json: missing or unsupported subtype evidence',
    ]);
  });

  it('keeps existing non-ENHO AFF mappings unchanged', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_sample.clas.json'),
      affEnvelope({
        formatVersion: '1',
        header: { description: 'Class', originalLanguage: 'en' },
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/zaff_sample',
        type: 'CLAS',
        name: 'ZAFF_SAMPLE',
        path: 'src/zaff_sample.clas.json',
      },
    ]);
  });

  it('normalizes and URI-encodes non-ENHO AFF namespaces', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', '(ns)zaff_sample.clas.json'),
      affEnvelope({
        formatVersion: '1',
        header: { description: 'Class', originalLanguage: 'en' },
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/%2Fns%2Fzaff_sample',
        type: 'CLAS',
        name: '/NS/ZAFF_SAMPLE',
        path: 'src/(ns)zaff_sample.clas.json',
      },
    ]);
  });

  it('fails closed for an empty AFF object filename', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', '.enho.json'),
      affV2('badiImplementation'),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/.enho.json: invalid object filename',
    ]);
  });

  it('reports an AFF ENHO source sidecar without object metadata', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_sample.clas.json'),
      affEnvelope({ formatVersion: '1', header: affHeader() }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_missing_metadata.enho.abap'),
      'CLASS zcl_aff_missing_metadata DEFINITION.\n',
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/zaff_sample',
        type: 'CLAS',
        name: 'ZAFF_SAMPLE',
        path: 'src/zaff_sample.clas.json',
      },
    ]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_missing_metadata.enho.abap: missing or unreadable object metadata',
    ]);
  });

  it('fails closed for unsupported, incomplete, and malformed AFF metadata', async () => {
    const directory = await makeRepository('aff');
    await writeFile(
      join(directory, 'src', 'zaff_unknown.enho.json'),
      affEnvelope({
        formatVersion: '2',
        header: affHeader(),
        generalInformation: { kind: 'classEnhancement' },
      }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_missing.enho.json'),
      affEnvelope({
        formatVersion: '2',
        header: affHeader(),
        generalInformation: {},
      }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_incomplete.enho.json'),
      affEnvelope({
        formatVersion: '2',
        header: affHeader(),
        generalInformation: { kind: 'sourceCodePlugin' },
        enhancedObject: {},
      }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_no_header.enho.json'),
      affEnvelope({
        formatVersion: '2',
        generalInformation: { kind: 'sourceCodePlugin' },
      }),
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_broken.enho.json'),
      '{"formatVersion":"2",',
      'utf8',
    );
    await writeFile(
      join(directory, 'src', 'zaff_v1_contradictory.enho.json'),
      affEnvelope({
        formatVersion: '1',
        header: affHeader(),
        generalInformation: {
          enhancementSpot: 'Z_AFF_ENHS',
          kind: 'sourceCodePlugin',
        },
        sourceCodePlugins: [],
      }),
      'utf8',
    );

    const result = await listObjects(directory);

    expect(result.objects).toEqual([]);
    expect(result.errors).toEqual([
      '⚠️ Skipping ENHO src/zaff_broken.enho.json: malformed JSON metadata',
      '⚠️ Skipping ENHO src/zaff_incomplete.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_missing.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_no_header.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_unknown.enho.json: missing or unsupported subtype evidence',
      '⚠️ Skipping ENHO src/zaff_v1_contradictory.enho.json: missing or unsupported subtype evidence',
    ]);
  });
});
