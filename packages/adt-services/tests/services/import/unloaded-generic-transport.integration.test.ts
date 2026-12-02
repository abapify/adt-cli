import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  AdkGenericObject,
  AdkPackage,
  AdkTransport,
  AdkTransportObjectRef,
} from '@abapify/adk';
import { abapGitPlugin } from '@abapify/adt-plugin-abapgit';
import { messageClass } from '@abapify/adt-schemas';

const { mockTransportGet, mockPackageGet, mockPlugin } = vi.hoisted(() => ({
  mockTransportGet: vi.fn(),
  mockPackageGet: vi.fn(),
  mockPlugin: {
    name: 'abapGit',
    description: 'abapGit import test plugin',
    instance: {
      name: 'abapGit',
      description: 'abapGit import test plugin',
      registry: { isSupported: vi.fn() },
      format: { import: vi.fn(), delete: vi.fn() },
      hooks: {},
    },
  },
}));

vi.mock('../../../src/utils/format-loader', () => ({
  loadFormatPlugin: vi.fn(async () => mockPlugin),
  parseFormatSpec: vi.fn((spec: string) => ({
    package: spec,
    preset: undefined,
  })),
}));

vi.mock('../../../src/utils/destinations', () => ({
  getConfig: vi.fn(async () => ({ raw: {} })),
}));

describe('legacy ImportService generic transport acquisition', () => {
  let outputPath: string;

  beforeEach(async () => {
    outputPath = await mkdtemp(join(tmpdir(), 'legacy-generic-import-'));
    vi.spyOn(AdkPackage, 'get').mockImplementation(mockPackageGet);
    vi.spyOn(AdkTransport, 'get').mockImplementation(mockTransportGet);
    mockPackageGet.mockReset().mockResolvedValue({ superPackage: undefined });
    mockTransportGet.mockReset();
    mockPlugin.instance.registry.isSupported
      .mockReset()
      .mockImplementation((type: string) =>
        abapGitPlugin.registry.isSupported(type),
      );
    mockPlugin.instance.format.import
      .mockReset()
      .mockImplementation((object: unknown, target: string, context: unknown) =>
        abapGitPlugin.format.import(object as never, target, context as never),
      );
    mockPlugin.instance.format.delete
      .mockReset()
      .mockResolvedValue({ success: true, filesRemoved: [] });
  });

  afterEach(async () => {
    await rm(outputPath, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('names the aggregate transport scope in every sidecar for a bulk import', async () => {
    const scope = ['S0DK958192', 'S0DK958193'];
    const ref = new AdkTransportObjectRef({ client: { adt: {} } } as never, {
      pgmid: 'R3TR',
      type: 'TOBJ',
      name: 'ZUNAVAILABLE',
      obj_func: '',
    });
    mockTransportGet.mockImplementation(async (number: string) => ({
      number,
      owner: 'DEV',
      description: 'Synthetic scope',
      status: 'D',
      statusText: 'Modifiable',
      target: 'PRD',
      tasks: [],
      objects: number === scope[1] ? [ref] : [],
    }));
    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: 's0dk958192, S0DK958193, s0dk958192',
      outputPath,
      format: 'abapgit',
      saveTrMetadata: true,
    });
    expect(result.results.failed).toBe(1);
    for (const number of scope) {
      const metadata = JSON.parse(
        await readFile(
          join(outputPath, '.adt', 'tr', `${number}.json`),
          'utf8',
        ),
      );
      expect(metadata.import).toMatchObject({
        transports: scope,
        failed: 1,
        acquisitionDiagnostics: {
          schemaVersion: 1,
          omissions: [
            {
              object: { pgmid: 'R3TR', type: 'TOBJ', name: 'ZUNAVAILABLE' },
              diagnostic: 'SOURCE_UNAVAILABLE_UNLOADED_GENERIC',
            },
          ],
        },
      });
    }
  });

  it('fails unloaded saved TOBJ and PDTS entries while importing the typed CLAS method owner', async () => {
    const className = 'ZCL_VIM_DI3_UTILS';
    const classSource =
      'CLASS zcl_vim_di3_utils DEFINITION PUBLIC.\nPUBLIC SECTION.\nMETHODS get_po_items_for_docid.\nENDCLASS.\nCLASS zcl_vim_di3_utils IMPLEMENTATION.\nMETHOD get_po_items_for_docid.\nENDMETHOD.\nENDCLASS.\n';
    const classGet = vi.fn(async (name: string) => ({
      abapClass: {
        name,
        language: 'EN',
        include: [{ includeType: 'main' }],
      },
    }));
    const classSourceGet = vi.fn(async () => classSource);
    const genericReads: string[] = [];
    const adt = new Proxy(
      {
        oo: {
          classes: {
            get: classGet,
            source: { main: { get: classSourceGet } },
          },
        },
      },
      {
        get(target, key, receiver) {
          if (key === 'oo') return Reflect.get(target, key, receiver);
          genericReads.push(String(key));
          return undefined;
        },
      },
    );
    const client = { adt };
    const objects = [
      new AdkTransportObjectRef({ client } as never, {
        pgmid: 'R3TR',
        type: 'TOBJ',
        name: 'ZVIM_DI3_CHKBLNKS',
        obj_func: '',
      }),
      new AdkTransportObjectRef({ client } as never, {
        pgmid: 'R3TR',
        type: 'PDTS',
        wbtype: 'PDTS/MA',
        name: '91000229',
        obj_func: '',
      }),
      new AdkTransportObjectRef({ client } as never, {
        pgmid: 'R3TR',
        type: 'CLAS',
        wbtype: 'CLAS',
        name: className,
        obj_func: '',
      }),
      new AdkTransportObjectRef({ client } as never, {
        pgmid: 'LIMU',
        type: 'METH',
        wbtype: 'CLAS/OM',
        name: `${className.padEnd(30)}GET_PO_ITEMS_FOR_DOCID`,
        obj_func: '',
      }),
    ];
    setTransport(objects);

    const tobjPath = join(outputPath, 'src', 'zvim_di3_chkblnks.tobj.xml');
    const pdtsPath = join(outputPath, 'src', '91000229.pdts.xml');
    await mkdir(join(outputPath, 'src'), { recursive: true });
    await writeFile(tobjPath, 'previous TOBJ bytes');
    await writeFile(pdtsPath, 'previous PDTS bytes');

    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: 'S0DK958193',
      outputPath,
      format: 'abapgit',
      removeMissingObjects: true,
      saveTrMetadata: true,
    });

    expect(result.results).toEqual({
      success: 2,
      skipped: 0,
      failed: 2,
      deleted: 0,
    });
    expect(result.objectsByType).toEqual({ CLAS: 1, METH: 1 });
    expect(classGet).toHaveBeenCalledTimes(1);
    expect(classSourceGet).toHaveBeenCalledTimes(1);
    expect(genericReads).toEqual([]);
    expect(mockPlugin.instance.format.import).toHaveBeenCalledTimes(1);
    expect(mockPlugin.instance.format.delete).not.toHaveBeenCalled();
    expect(await readFile(tobjPath, 'utf8')).toBe('previous TOBJ bytes');
    expect(await readFile(pdtsPath, 'utf8')).toBe('previous PDTS bytes');
    expect(
      await readFile(
        join(outputPath, 'src', 'zcl_vim_di3_utils.clas.abap'),
        'utf8',
      ),
    ).toBe(classSource);

    const files = await listFiles(outputPath);
    const genericFiles = files
      .filter(
        (file) => file.endsWith('.tobj.xml') || file.endsWith('.pdts.xml'),
      )
      .sort();
    expect(genericFiles).toEqual(
      ['src/91000229.pdts.xml', 'src/zvim_di3_chkblnks.tobj.xml'].sort(),
    );

    const metadataPath = join(outputPath, '.adt', 'tr', 'S0DK958193.json');
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8')) as {
      import: {
        success: number;
        skipped: number;
        failed: number;
        deleted: number;
        materialization?: unknown;
      };
    };
    expect(metadata.import).toMatchObject({
      format: 'abapgit',
      transports: ['S0DK958193'],
      success: 2,
      skipped: 0,
      failed: 2,
      deleted: 0,
    });
    const writtenClass = files.filter((file) => file.includes('.clas.')).sort();
    expect(writtenClass.length).toBeGreaterThan(0);
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [
        {
          objectKeys: [objects[3].key, `R3TR/CLAS/${className}`],
          files: await Promise.all(
            writtenClass.map(async (path) => ({
              path,
              sha256: createHash('sha256')
                .update(await readFile(join(outputPath, path)))
                .digest('hex'),
            })),
          ),
        },
      ],
    });
    const diagnostics = {
      schemaVersion: 1,
      omissions: [
        {
          object: { pgmid: 'R3TR', type: 'PDTS', name: '91000229' },
          diagnostic: 'SOURCE_UNAVAILABLE_UNLOADED_GENERIC',
        },
        {
          object: { pgmid: 'R3TR', type: 'TOBJ', name: 'ZVIM_DI3_CHKBLNKS' },
          diagnostic: 'SOURCE_UNAVAILABLE_UNLOADED_GENERIC',
        },
      ],
    };
    expect(metadata.import).toHaveProperty(
      'acquisitionDiagnostics',
      diagnostics,
    );
    expect(result).toHaveProperty('acquisitionDiagnostics', diagnostics);
  });

  it('allows a populated generic fallback object to reach the real serializer', async () => {
    const client = { adt: {} };
    const ref = new AdkTransportObjectRef({ client } as never, {
      pgmid: 'R3TR',
      type: 'TOBJ',
      name: 'ZVIM_DI3_CHKBLNKS',
      obj_func: '',
    });
    const populated = (await ref.load()) as AdkGenericObject;
    expect(populated).toBeInstanceOf(AdkGenericObject);
    populated.setData({
      name: 'ZVIM_DI3_CHKBLNKS',
      description: 'loaded input',
    });
    expect(populated.isLoaded).toBe(true);
    vi.spyOn(ref, 'load').mockResolvedValue(populated);
    setTransport([ref]);

    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: 'S0DK958193',
      outputPath,
      format: 'abapgit',
    });

    expect(result.results).toEqual({
      success: 1,
      skipped: 0,
      failed: 0,
      deleted: 0,
    });
    expect(mockPlugin.instance.format.import).toHaveBeenCalledTimes(1);
    expect(result).not.toHaveProperty('acquisitionDiagnostics');
    const serialized = await readFile(
      join(outputPath, 'src', 'zvim_di3_chkblnks.tobj.xml'),
      'utf8',
    );
    expect(serialized).toContain('ZVIM_DI3_CHKBLNKS');
  });

  it('imports a registered typed DDLS source object without a shared isLoaded flag', async () => {
    const metadataGet = vi.fn(async (name: string) => ({
      ddlSource: {
        description: `${name} test source`,
        masterLanguage: 'EN',
        packageRef: { name: 'ZPKG' },
      },
    }));
    const sourceGet = vi.fn(
      async () => 'define view entity ZI_TEST as select from dummy { key id }',
    );
    const client = {
      adt: {
        ddic: {
          ddl: {
            sources: {
              get: metadataGet,
              source: { main: { get: sourceGet } },
            },
          },
        },
      },
    };
    const ref = new AdkTransportObjectRef({ client } as never, {
      pgmid: 'R3TR',
      type: 'DDLS',
      wbtype: 'DDLS',
      name: 'ZI_TEST',
      obj_func: '',
    });
    const load = ref.load.bind(ref);
    vi.spyOn(ref, 'load').mockImplementation(async () => {
      const object = await load();
      expect(object).toBeDefined();
      expect('isLoaded' in (object as object)).toBe(false);
      return object;
    });
    setTransport([ref]);

    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: 'S0DK958193',
      outputPath,
      format: 'abapgit',
    });

    expect(result.results).toEqual({
      success: 1,
      skipped: 0,
      failed: 0,
      deleted: 0,
    });
    expect(metadataGet).toHaveBeenCalledWith('ZI_TEST');
    expect(sourceGet).toHaveBeenCalled();
    expect(mockPlugin.instance.format.import).toHaveBeenCalledTimes(1);
  });

  function setTransport(objects: AdkTransportObjectRef[]): void {
    const task = {
      number: 'S0DK958193',
      owner: 'DEV',
      description: 'Saved task inventory',
      status: 'D',
      statusText: 'Modifiable',
      objects,
    };
    mockTransportGet.mockResolvedValue({
      number: 'S0DK958193',
      owner: 'DEV',
      description: 'Saved parent scope',
      status: 'D',
      statusText: 'Modifiable',
      target: 'PRD',
      tasks: [task],
      objects,
    });
  }

  async function listFiles(root: string, base = root): Promise<string[]> {
    const entries = await readdir(root, { withFileTypes: true });
    const files = await Promise.all(
      entries.map(async (entry) => {
        const path = join(root, entry.name);
        if (entry.isDirectory()) return listFiles(path, base);
        return [relative(base, path)];
      }),
    );
    return files.flat();
  }

  it('materializes message class numbers and source text from a CTS transport', async () => {
    const number = 'DEVK900001';
    const xml = `<?xml version="1.0"?>
      <mc:messageClass xmlns:mc="http://www.sap.com/adt/MessageClass" xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="ZTEST_MESSAGES" adtcore:type="MSAG/N" adtcore:language="EN"
        adtcore:masterLanguage="EN" adtcore:description="Transport fixture">
        <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
        <mc:messages mc:msgno="001" mc:msgtext="Value &amp;1 &lt; &amp;2"/>
        <mc:messages mc:msgno="010" mc:msgtext="Second message"/>
      </mc:messageClass>`;
    const messageClassGet = vi.fn(async (_name: string) =>
      messageClass.parse(xml),
    );
    mockTransportGet.mockResolvedValue({
      number,
      tasks: [],
      objects: [
        new AdkTransportObjectRef(
          {
            client: { adt: { messageclass: { get: messageClassGet } } },
          } as never,
          {
            pgmid: 'R3TR',
            type: 'MSAG',
            name: 'ZTEST_MESSAGES',
            obj_func: '',
          },
        ),
      ],
    });
    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: number,
      outputPath,
      format: 'abapgit',
      saveTrMetadata: true,
    });
    expect(result.results).toMatchObject({ success: 1, failed: 0 });
    expect(mockPackageGet).toHaveBeenCalledWith('ZTEST_PACKAGE');
    expect(messageClassGet).toHaveBeenCalledTimes(1);
    expect(messageClassGet).toHaveBeenCalledWith('ZTEST_MESSAGES');
    const files = await readdir(outputPath, { recursive: true });
    const msagFiles = files.filter((file) => file.endsWith('.msag.xml'));
    expect(msagFiles).toHaveLength(1);
    const materialized = await readFile(join(outputPath, msagFiles[0]), 'utf8');
    expect(materialized).toContain('<MSGNR>001</MSGNR>');
    expect(materialized).toContain('<TEXT>Value &amp;1 &lt; &amp;2</TEXT>');
    expect(materialized).toContain('<MSGNR>010</MSGNR>');
    expect(materialized).toContain('<TEXT>Second message</TEXT>');
    expect(materialized).toContain('<SPRSL>E</SPRSL>');
  });

  it('omits ambiguous, failed, unsafe and empty writes from the final sidecar', async () => {
    const number = 'DEVK900002';
    const names = ['ZA', 'ZB', 'ZFAILED', 'ZUNSAFE', 'ZEMPTY', 'ZGOOD'];
    const refs = await Promise.all(
      names.map(async (name) => {
        const ref = new AdkTransportObjectRef(
          { client: { adt: {} } } as never,
          {
            pgmid: 'R3TR',
            type: 'TOBJ',
            name,
            obj_func: '',
          },
        );
        const object = (await ref.load()) as AdkGenericObject;
        object.setData({ name });
        vi.spyOn(ref, 'load').mockResolvedValue(object);
        return ref;
      }),
    );
    mockTransportGet.mockResolvedValue({
      number,
      description: 'Transport fixture',
      tasks: [],
      objects: refs,
    });
    await mkdir(join(outputPath, 'src', '.git'), { recursive: true });
    await writeFile(
      join(outputPath, 'src', 'ambiguous.tobj.xml'),
      'ambiguous fixture',
    );
    await writeFile(
      join(outputPath, 'src', '.git', 'unsafe.tobj.xml'),
      'unsafe fixture',
    );
    const digest = createHash('sha256').update('source fixture').digest('hex');
    mockPlugin.instance.format.import.mockImplementation(
      async ({ name }: { name: string }) => {
        const file = {
          ZA: 'src/ambiguous.tobj.xml',
          ZB: 'src/ambiguous.tobj.xml',
          ZFAILED: 'src/partial.tobj.xml',
          ZUNSAFE: 'src/.git/unsafe.tobj.xml',
          ZEMPTY: undefined,
          ZGOOD: 'src/good.tobj.xml',
        }[name];
        if (name === 'ZFAILED')
          await writeFile(join(outputPath, file!), 'partial file');
        if (name === 'ZGOOD')
          await writeFile(join(outputPath, file!), 'source fixture');
        return {
          success: name !== 'ZFAILED',
          filesCreated: file ? [join(outputPath, file)] : [],
        };
      },
    );
    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: number,
      outputPath,
      format: 'abapgit',
      saveTrMetadata: true,
    });
    expect(result.results).toMatchObject({ success: 5, failed: 1 });
    const metadata = JSON.parse(
      await readFile(join(outputPath, `.adt/tr/${number}.json`), 'utf8'),
    );
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [
        {
          objectKeys: ['R3TR/TOBJ/ZGOOD'],
          files: [{ path: 'src/good.tobj.xml', sha256: digest }],
        },
      ],
    });
    expect(
      await readFile(join(outputPath, 'src/partial.tobj.xml'), 'utf8'),
    ).toBe('partial file');
  });

  async function singleTobjRef(name: string): Promise<AdkTransportObjectRef> {
    const ref = new AdkTransportObjectRef({ client: { adt: {} } } as never, {
      pgmid: 'R3TR',
      type: 'TOBJ',
      name,
      obj_func: '',
    });
    const object = (await ref.load()) as AdkGenericObject;
    object.setData({ name });
    vi.spyOn(ref, 'load').mockResolvedValue(object);
    return ref;
  }

  function stubSingleObjectTransport(
    number: string,
    ref: AdkTransportObjectRef,
  ): void {
    mockTransportGet.mockResolvedValue({
      number,
      description: 'Transport fixture',
      tasks: [],
      objects: [ref],
    });
  }

  it('digests absolute reported paths', async () => {
    const number = 'DEVK900003';
    const ref = await singleTobjRef('ZGOOD');
    stubSingleObjectTransport(number, ref);
    await mkdir(join(outputPath, 'src'), { recursive: true });
    await writeFile(join(outputPath, 'src', 'good.tobj.xml'), 'source fixture');
    const digest = createHash('sha256').update('source fixture').digest('hex');
    mockPlugin.instance.format.import.mockImplementation(async () => ({
      success: true,
      filesCreated: [join(outputPath, 'src', 'good.tobj.xml')],
    }));
    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: number,
      outputPath,
      format: 'abapgit',
      saveTrMetadata: true,
    });
    expect(result.results).toMatchObject({ success: 1, failed: 0 });
    const metadata = JSON.parse(
      await readFile(join(outputPath, `.adt/tr/${number}.json`), 'utf8'),
    );
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [
        {
          objectKeys: ['R3TR/TOBJ/ZGOOD'],
          files: [{ path: 'src/good.tobj.xml', sha256: digest }],
        },
      ],
    });
  });

  it('digests cwd-relative reported paths for a relative outputPath', async () => {
    const number = 'DEVK900004';
    const ref = await singleTobjRef('ZGOOD');
    stubSingleObjectTransport(number, ref);
    const previousCwd = process.cwd();
    const workRoot = await mkdtemp(join(tmpdir(), 'relative-output-import-'));
    process.chdir(workRoot);
    try {
      await mkdir(join(workRoot, 'out', 'src'), { recursive: true });
      await writeFile(
        join(workRoot, 'out', 'src', 'good.tobj.xml'),
        'source fixture',
      );
      const digest = createHash('sha256')
        .update('source fixture')
        .digest('hex');
      mockPlugin.instance.format.import.mockImplementation(async () => ({
        success: true,
        filesCreated: ['out/src/good.tobj.xml'],
      }));
      const { ImportService } =
        await import('../../../src/services/import/service');
      const result = await new ImportService().importTransport({
        transportNumber: number,
        outputPath: 'out',
        format: 'abapgit',
        saveTrMetadata: true,
      });
      expect(result.results).toMatchObject({ success: 1, failed: 0 });
      const metadata = JSON.parse(
        await readFile(join(workRoot, 'out', `.adt/tr/${number}.json`), 'utf8'),
      );
      expect(metadata.import.materialization).toEqual({
        schemaVersion: 1,
        objects: [
          {
            objectKeys: ['R3TR/TOBJ/ZGOOD'],
            files: [{ path: 'src/good.tobj.xml', sha256: digest }],
          },
        ],
      });
    } finally {
      process.chdir(previousCwd);
      await rm(workRoot, { recursive: true, force: true });
    }
  });

  it('digests a symlink inside the output root targeting a file inside it', async () => {
    const number = 'DEVK900005';
    const ref = await singleTobjRef('ZGOOD');
    stubSingleObjectTransport(number, ref);
    await mkdir(join(outputPath, 'src'), { recursive: true });
    await writeFile(join(outputPath, 'src', 'real.tobj.xml'), 'source fixture');
    await symlink(
      join(outputPath, 'src', 'real.tobj.xml'),
      join(outputPath, 'src', 'link.tobj.xml'),
    );
    const digest = createHash('sha256').update('source fixture').digest('hex');
    mockPlugin.instance.format.import.mockImplementation(async () => ({
      success: true,
      filesCreated: [join(outputPath, 'src', 'link.tobj.xml')],
    }));
    const { ImportService } =
      await import('../../../src/services/import/service');
    const result = await new ImportService().importTransport({
      transportNumber: number,
      outputPath,
      format: 'abapgit',
      saveTrMetadata: true,
    });
    expect(result.results).toMatchObject({ success: 1, failed: 0 });
    const metadata = JSON.parse(
      await readFile(join(outputPath, `.adt/tr/${number}.json`), 'utf8'),
    );
    // Canonicalization records the resolved target path, not the link name.
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [
        {
          objectKeys: ['R3TR/TOBJ/ZGOOD'],
          files: [{ path: 'src/real.tobj.xml', sha256: digest }],
        },
      ],
    });
  });

  it('fails the batch for a symlink escaping the output root', async () => {
    const number = 'DEVK900006';
    const ref = await singleTobjRef('ZGOOD');
    stubSingleObjectTransport(number, ref);
    const outsideRoot = await mkdtemp(join(tmpdir(), 'outside-output-'));
    try {
      await writeFile(join(outsideRoot, 'secret.tobj.xml'), 'outside bytes');
      await mkdir(join(outputPath, 'src'), { recursive: true });
      await symlink(
        join(outsideRoot, 'secret.tobj.xml'),
        join(outputPath, 'src', 'escape.tobj.xml'),
      );
      mockPlugin.instance.format.import.mockImplementation(async () => ({
        success: true,
        filesCreated: [join(outputPath, 'src', 'escape.tobj.xml')],
      }));
      const { ImportService } =
        await import('../../../src/services/import/service');
      const result = await new ImportService().importTransport({
        transportNumber: number,
        outputPath,
        format: 'abapgit',
        saveTrMetadata: true,
      });
      expect(result.results).toMatchObject({ success: 0, failed: 1 });
      const metadata = JSON.parse(
        await readFile(join(outputPath, `.adt/tr/${number}.json`), 'utf8'),
      );
      expect(metadata.import.materialization).toEqual({
        schemaVersion: 1,
        objects: [],
      });
    } finally {
      await rm(outsideRoot, { recursive: true, force: true });
    }
  });
});
