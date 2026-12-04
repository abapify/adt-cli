import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import {
  noteDescriptorPath,
  normalizeSapNoteNumber,
  sapNoteUrl,
} from '../src/identity';
import {
  noteDescriptorSchema,
  noteTouchedObjectSchema,
  type NoteDescriptor,
  type NoteTouchedObject,
} from '../src/schemas';
import { createAdtFlowService } from '../src/service';
import { AdtFlowError } from '../src/types';

const NOTE = '0001234567';
const BARE_NOTE = '1234567';
const TRANSPORT_A = 'DEVK900001';
const TRANSPORT_B = 'DEVK900002';

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(
    workspaces
      .splice(0)
      .map((workspace) => rm(workspace, { recursive: true, force: true })),
  );
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'adt-flow-notes-'));
  workspaces.push(root);
  return root;
}

function inventoryRow(values: {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  sourceTransport?: string;
}): NonNullable<TransportSourceManifest['inventory']>[number] {
  return {
    ...values,
    objFunc: '',
    sourceTransport: values.sourceTransport ?? TRANSPORT_A,
  };
}

function snoteManifest(options: {
  transports?: string[];
  scopeTransports?: string[];
  inventory: ReturnType<typeof inventoryRow>[];
}): TransportSourceManifest {
  const transports = options.transports ?? [TRANSPORT_A];
  return {
    requestedTransports: transports,
    scopeTransports: options.scopeTransports ?? transports,
    inventory: options.inventory,
    entries: [],
  };
}

function dependencies(manifest: TransportSourceManifest) {
  return {
    format: abapgitFormatPlugin,
    buildManifest: vi.fn(async () => manifest),
    readSource: vi.fn(async () => {
      throw new Error('note descriptors must not read source');
    }),
    loadObject: vi.fn(async () => {
      throw new Error('note descriptors must not load objects');
    }),
  };
}

const config = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

function snoteInventory(transports: {
  note: string;
  noteTransport?: string;
}): ReturnType<typeof inventoryRow>[] {
  const sourceTransport = transports.noteTransport ?? TRANSPORT_A;
  return [
    inventoryRow({
      pgmid: 'R3TR',
      type: 'NOTE',
      name: transports.note,
      sourceTransport,
    }),
    inventoryRow({
      pgmid: 'R3TR',
      type: 'CINS',
      name: '0001234567 001',
      sourceTransport,
    }),
    inventoryRow({
      pgmid: 'R3TR',
      type: 'CINS',
      name: '0001234567 002',
      sourceTransport,
    }),
    inventoryRow({
      pgmid: 'CORR',
      type: 'RELE',
      name: 'RELE',
      sourceTransport,
    }),
    inventoryRow({
      pgmid: 'LIMU',
      type: 'FUNC',
      name: 'Z_DEMO_FUNCTION',
      sourceTransport,
    }),
    inventoryRow({
      pgmid: 'LIMU',
      type: 'METH',
      name: 'CL_DEMO_STANDARD->EXECUTE',
      wbtype: 'CLAS',
      sourceTransport,
    }),
  ];
}

async function readNoteDescriptor(
  root: string,
): Promise<{ descriptor: NoteDescriptor; text: string }> {
  const text = await readFile(join(root, noteDescriptorPath(NOTE)), 'utf8');
  return { descriptor: JSON.parse(text) as NoteDescriptor, text };
}

describe('SAP Note identity helpers', () => {
  it('zero-pads valid note numbers to ten digits', () => {
    expect(normalizeSapNoteNumber('3758104')).toBe('0003758104');
    expect(normalizeSapNoteNumber('0003758104')).toBe('0003758104');
    expect(normalizeSapNoteNumber(' 42 ')).toBe('0000000042');
    expect(normalizeSapNoteNumber('9999999999')).toBe('9999999999');
  });

  it('rejects non-numeric, zero, oversized, and traversal note numbers', () => {
    const invalid = [
      '',
      '   ',
      'abc',
      '12a45',
      '0',
      '0000000000',
      '12345678901',
      '-1',
      '1.5',
      '../../etc/passwd',
    ];
    for (const note of invalid) {
      expect(() => normalizeSapNoteNumber(note)).toThrow(AdtFlowError);
    }
    let error: unknown;
    try {
      normalizeSapNoteNumber('../../etc/passwd');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AdtFlowError);
    expect(error).toMatchObject({ code: 'invalid_input' });
  });

  it('builds the public note URL without leading zeros', () => {
    expect(sapNoteUrl('3758104')).toBe('https://me.sap.com/notes/3758104');
    expect(sapNoteUrl('0003758104')).toBe('https://me.sap.com/notes/3758104');
    expect(() => sapNoteUrl('0')).toThrow(AdtFlowError);
  });

  it('builds the managed descriptor path from the padded note number', () => {
    expect(noteDescriptorPath('3758104')).toBe('.adt/notes/0003758104.json');
    expect(noteDescriptorPath('0003758104')).toBe('.adt/notes/0003758104.json');
    expect(() => noteDescriptorPath('../evil')).toThrow(AdtFlowError);
  });
});

describe('note descriptor schema', () => {
  const validDescriptor: NoteDescriptor = {
    schemaVersion: 1,
    noteNumber: '0001234567',
    url: 'https://me.sap.com/notes/1234567',
    transports: [TRANSPORT_A],
    correctionInstructions: ['0001234567 001'],
    touchedObjects: [
      { pgmid: 'LIMU', type: 'METH', name: 'CL_DEMO_STANDARD->EXECUTE' },
    ],
    configDigest: 'a'.repeat(64),
  };

  it('accepts a valid descriptor and an optional wbtype', () => {
    expect(noteDescriptorSchema.safeParse(validDescriptor).success).toBe(true);
    expect(
      noteTouchedObjectSchema.safeParse({
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->EXECUTE',
        wbtype: 'CLAS',
      }).success,
    ).toBe(true);
  });

  it('rejects malformed note numbers, URLs, and empty transports', () => {
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        noteNumber: '1234567',
      }).success,
    ).toBe(false);
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        noteNumber: '0000000000',
      }).success,
    ).toBe(false);
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        url: 'https://me.sap.com/notes/01234567',
      }).success,
    ).toBe(false);
    expect(
      noteDescriptorSchema.safeParse({ ...validDescriptor, transports: [] })
        .success,
    ).toBe(false);
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        configDigest: 'not-a-digest',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys and empty touched-object fields', () => {
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      noteTouchedObjectSchema.safeParse({
        pgmid: 'LIMU',
        type: 'METH',
        name: '',
      }).success,
    ).toBe(false);
  });

  it('rejects a URL naming a different note (cross-field check)', () => {
    // Syntactically valid URL for a DIFFERENT note number — the
    // superRefine cross-field check must reject it.
    expect(
      noteDescriptorSchema.safeParse({
        ...validDescriptor,
        url: 'https://me.sap.com/notes/7654321',
      }).success,
    ).toBe(false);
  });
});

describe('metadata-only SAP Note descriptors', () => {
  it('writes a deterministic .adt/notes descriptor for a SNOTE transport in head checkout without touching src/', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: BARE_NOTE }),
    });
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });

    expect(result.descriptors).toContain('.adt/notes/0001234567.json');
    expect(
      result.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);

    const { descriptor, text } = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.schemaVersion).toBe(1);
    expect(descriptor.noteNumber).toBe(NOTE);
    expect(descriptor.url).toBe('https://me.sap.com/notes/1234567');
    expect(descriptor.transports).toEqual([TRANSPORT_A]);
    expect(descriptor.correctionInstructions).toEqual([
      '0001234567 001',
      '0001234567 002',
    ]);
    expect(descriptor.touchedObjects).toEqual([
      { pgmid: 'LIMU', type: 'FUNC', name: 'Z_DEMO_FUNCTION' },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->EXECUTE',
        wbtype: 'CLAS',
      },
    ] satisfies NoteTouchedObject[]);

    const transportText = await readFile(
      join(root, '.adt/tr/DEVK900001.json'),
      'utf8',
    );
    const transportDescriptor = JSON.parse(transportText) as {
      configDigest: string;
    };
    expect(descriptor.configDigest).toBe(transportDescriptor.configDigest);

    const replay = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    const { text: replayedText } = await readNoteDescriptor(root);
    expect(replayedText).toBe(text);
    expect(
      replay.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);
  });

  it('merges a second SNOTE transport into the same note descriptor and replays idempotently', async () => {
    const root = await workspace();
    const first = createAdtFlowService(
      dependencies(
        snoteManifest({ inventory: snoteInventory({ note: NOTE }) }),
      ),
    );
    await first.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    const secondManifest = snoteManifest({
      transports: [TRANSPORT_B],
      inventory: [
        inventoryRow({
          pgmid: 'R3TR',
          type: 'NOTE',
          name: BARE_NOTE,
          sourceTransport: TRANSPORT_B,
        }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'CINS',
          name: '0001234567 003',
          sourceTransport: TRANSPORT_B,
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STANDARD->VERIFY',
          wbtype: 'CLAS',
          sourceTransport: TRANSPORT_B,
        }),
      ],
    });
    const second = createAdtFlowService(dependencies(secondManifest));
    const merged = await second.checkout({
      root,
      transports: [TRANSPORT_B],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    const { descriptor } = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.transports).toEqual([TRANSPORT_A, TRANSPORT_B]);
    expect(descriptor.correctionInstructions).toEqual([
      '0001234567 001',
      '0001234567 002',
      '0001234567 003',
    ]);
    expect(descriptor.touchedObjects).toEqual([
      { pgmid: 'LIMU', type: 'FUNC', name: 'Z_DEMO_FUNCTION' },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->EXECUTE',
        wbtype: 'CLAS',
      },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->VERIFY',
        wbtype: 'CLAS',
      },
    ] satisfies NoteTouchedObject[]);
    expect(
      merged.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);

    const { text: beforeReplay } = await readNoteDescriptor(root);
    const replay = await second.checkout({
      root,
      transports: [TRANSPORT_B],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    const { text: afterReplay } = await readNoteDescriptor(root);
    expect(afterReplay).toBe(beforeReplay);
    expect(
      replay.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);

    const replayFirst = await first.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    const { text: afterFirstReplay } = await readNoteDescriptor(root);
    expect(afterFirstReplay).toBe(beforeReplay);
    expect(
      replayFirst.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);
  });

  it('does not write note descriptors in base mode for checkout or index', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: NOTE }),
    });
    const service = createAdtFlowService(dependencies(manifest));

    const base = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'base',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(base.descriptors).not.toContain('.adt/notes/0001234567.json');
    await expect(
      readFile(join(root, noteDescriptorPath(NOTE)), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    const baseIndex = await service.index({
      root,
      transports: [TRANSPORT_A],
      mode: 'base',
      config,
    });
    expect(baseIndex.descriptors).not.toContain('.adt/notes/0001234567.json');
    await expect(
      readFile(join(root, noteDescriptorPath(NOTE)), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes note descriptors from head-mode index without loading objects', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: NOTE }),
    });
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    const result = await service.index({
      root,
      transports: [TRANSPORT_A],
      config,
    });

    expect(result.indexedOnly).toBe(true);
    expect(result.descriptors).toContain('.adt/notes/0001234567.json');
    expect(ports.loadObject).not.toHaveBeenCalled();
    expect(ports.readSource).not.toHaveBeenCalled();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const { descriptor } = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.transports).toEqual([TRANSPORT_A]);
  });

  it('skips note descriptors entirely when no R3TR/NOTE row exists', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STANDARD->EXECUTE',
          wbtype: 'CLAS',
        }),
      ],
    });
    const service = createAdtFlowService(dependencies(manifest));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.descriptors).not.toContain('.adt/notes/0001234567.json');
    await expect(readdir(join(root, '.adt/notes'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('fails closed when a persisted note descriptor is corrupted', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: NOTE }),
    });
    const service = createAdtFlowService(dependencies(manifest));

    await mkdir(join(root, '.adt/notes'), { recursive: true });
    await writeFile(
      join(root, noteDescriptorPath(NOTE)),
      '{not json at all',
      'utf8',
    );
    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('fails closed when a persisted note descriptor uses an unsupported schema', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: NOTE }),
    });
    const service = createAdtFlowService(dependencies(manifest));

    await mkdir(join(root, '.adt/notes'), { recursive: true });
    await writeFile(
      join(root, noteDescriptorPath(NOTE)),
      JSON.stringify({ schemaVersion: 2, noteNumber: NOTE }),
      'utf8',
    );
    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('collapses duplicate touched objects by pgmid/type/name and preserves a defined wbtype across merges', async () => {
    const root = await workspace();
    const first = createAdtFlowService(
      dependencies(
        snoteManifest({
          inventory: [
            inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: NOTE }),
            // Same object twice in one manifest: with and without a subtype.
            inventoryRow({
              pgmid: 'LIMU',
              type: 'METH',
              name: 'CL_DEMO_STANDARD->EXECUTE',
              wbtype: 'CLAS',
            }),
            inventoryRow({
              pgmid: 'LIMU',
              type: 'METH',
              name: 'CL_DEMO_STANDARD->EXECUTE',
            }),
            inventoryRow({
              pgmid: 'LIMU',
              type: 'FUNC',
              name: 'Z_DEMO_FUNCTION',
            }),
            // Blank-subtype identity that the next transport fills in.
            inventoryRow({
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'CL_DEMO_STANDARD',
            }),
          ],
        }),
      ),
    );
    await first.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    const { descriptor: afterFirst } = await readNoteDescriptor(root);
    expect(afterFirst.touchedObjects).toEqual([
      { pgmid: 'LIMU', type: 'FUNC', name: 'Z_DEMO_FUNCTION' },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->EXECUTE',
        wbtype: 'CLAS',
      },
      // Blank-subtype identity that the next transport fills in.
      { pgmid: 'R3TR', type: 'CLAS', name: 'CL_DEMO_STANDARD' },
    ] satisfies NoteTouchedObject[]);

    const second = createAdtFlowService(
      dependencies(
        snoteManifest({
          transports: [TRANSPORT_B],
          inventory: [
            inventoryRow({
              pgmid: 'R3TR',
              type: 'NOTE',
              name: NOTE,
              sourceTransport: TRANSPORT_B,
            }),
            // Multi-transport collision without a subtype: the defined
            // subtype already persisted wins.
            inventoryRow({
              pgmid: 'LIMU',
              type: 'METH',
              name: 'CL_DEMO_STANDARD->EXECUTE',
              sourceTransport: TRANSPORT_B,
            }),
            // Multi-transport gap: incoming subtype fills the blank for
            // the SAME (pgmid, type, name) persisted without a subtype.
            inventoryRow({
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'CL_DEMO_STANDARD',
              wbtype: 'CLAS',
              sourceTransport: TRANSPORT_B,
            }),
          ],
        }),
      ),
    );
    const merged = await second.checkout({
      root,
      transports: [TRANSPORT_B],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(
      merged.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);

    const { descriptor } = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.transports).toEqual([TRANSPORT_A, TRANSPORT_B]);
    expect(descriptor.touchedObjects).toEqual([
      { pgmid: 'LIMU', type: 'FUNC', name: 'Z_DEMO_FUNCTION' },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STANDARD->EXECUTE',
        wbtype: 'CLAS',
      },
      {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'CL_DEMO_STANDARD',
        wbtype: 'CLAS',
      },
    ] satisfies NoteTouchedObject[]);
  });

  it('fails closed when a persisted descriptor identifies a different SAP Note', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: snoteInventory({ note: NOTE }),
    });
    const service = createAdtFlowService(dependencies(manifest));
    await mkdir(join(root, '.adt/notes'), { recursive: true });

    await writeFile(
      join(root, noteDescriptorPath(NOTE)),
      JSON.stringify({
        schemaVersion: 1,
        noteNumber: '0009999999',
        url: 'https://me.sap.com/notes/9999999',
        transports: [TRANSPORT_A],
        correctionInstructions: [],
        touchedObjects: [],
        configDigest: 'a'.repeat(64),
      }),
      'utf8',
    );
    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await writeFile(
      join(root, noteDescriptorPath(NOTE)),
      JSON.stringify({
        schemaVersion: 1,
        noteNumber: NOTE,
        url: 'https://me.sap.com/notes/9999999',
        transports: [TRANSPORT_A],
        correctionInstructions: [],
        touchedObjects: [],
        configDigest: 'a'.repeat(64),
      }),
      'utf8',
    );
    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('normalizes source transports and skips blank metadata rows deterministically', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({
          pgmid: ' r3tr ',
          type: ' note ',
          name: ` ${NOTE} `,
          sourceTransport: ` ${TRANSPORT_A.toLowerCase()} `,
        }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'CINS',
          name: '   ',
          sourceTransport: TRANSPORT_A,
        }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'CINS',
          name: '0001234567 001',
          sourceTransport: TRANSPORT_A,
        }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'NOTE',
          name: NOTE,
          sourceTransport: '   ',
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: '   ',
          sourceTransport: TRANSPORT_A,
        }),
        inventoryRow({
          pgmid: '  ',
          type: 'METH',
          name: 'CL_DEMO_STANDARD->EXECUTE',
          sourceTransport: TRANSPORT_A,
        }),
      ],
    });
    const service = createAdtFlowService(dependencies(manifest));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    expect(result.descriptors).toContain('.adt/notes/0001234567.json');
    const { descriptor } = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.transports).toEqual([TRANSPORT_A]);
    expect(descriptor.correctionInstructions).toEqual(['0001234567 001']);
    expect(descriptor.touchedObjects).toEqual([]);
  });

  it('skips malformed R3TR/NOTE rows instead of aborting the checkout', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        // Empty, zero, and over-long note numbers must not crash the run.
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: '' }),
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: '0' }),
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: '12345678901' }),
        ...snoteInventory({ note: NOTE }),
      ],
    });
    const service = createAdtFlowService(dependencies(manifest));

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });

    // The valid note still produces its descriptor; malformed rows are gone.
    expect(result.descriptors).toContain(noteDescriptorPath(NOTE));
    const { descriptor } = await readNoteDescriptor(root);
    expect(descriptor.transports).toEqual([TRANSPORT_A]);
  });

  it('resolves conflicting defined subtypes deterministically regardless of import order', async () => {
    const mergedWbtype = async (
      first: string,
      second: string,
    ): Promise<string | undefined> => {
      const root = await workspace();
      const firstService = createAdtFlowService(
        dependencies(
          snoteManifest({
            inventory: [
              inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: NOTE }),
              inventoryRow({
                pgmid: 'LIMU',
                type: 'METH',
                name: 'CL_DEMO_ORDER->RUN',
                wbtype: first,
              }),
            ],
          }),
        ),
      );
      await firstService.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      });

      const secondService = createAdtFlowService(
        dependencies(
          snoteManifest({
            transports: [TRANSPORT_B],
            inventory: [
              inventoryRow({
                pgmid: 'R3TR',
                type: 'NOTE',
                name: NOTE,
                sourceTransport: TRANSPORT_B,
              }),
              inventoryRow({
                pgmid: 'LIMU',
                type: 'METH',
                name: 'CL_DEMO_ORDER->RUN',
                wbtype: second,
                sourceTransport: TRANSPORT_B,
              }),
            ],
          }),
        ),
      );
      await secondService.checkout({
        root,
        transports: [TRANSPORT_B],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        config,
      });

      const { descriptor } = await readNoteDescriptor(root);
      return descriptor.touchedObjects.find(
        (object) => object.name === 'CL_DEMO_ORDER->RUN',
      )?.wbtype;
    };

    // The lexicographically smallest subtype wins whichever order the
    // imports arrive in.
    expect(await mergedWbtype('FUGR/I', 'FUGR')).toBe('FUGR');
    expect(await mergedWbtype('FUGR', 'FUGR/I')).toBe('FUGR');
  });

  it('rebuilds a deleted note descriptor on a cached exact-head checkout', async () => {
    const root = await workspace();
    const service = createAdtFlowService(
      dependencies(
        snoteManifest({ inventory: snoteInventory({ note: NOTE }) }),
      ),
    );

    const first = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      config,
    });
    expect(first.descriptors).toContain(noteDescriptorPath(NOTE));

    // Simulate external deletion of the persisted note descriptor.
    await rm(join(root, noteDescriptorPath(NOTE)));

    // The exact-head fast path must NOT hide the missing descriptor: the
    // note-carrying transport descriptor forces the full path, which
    // rebuilds and returns the note descriptor again.
    const second = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      config,
    });
    expect(second.descriptors).toContain(noteDescriptorPath(NOTE));
    const rebuilt = await readFile(
      join(root, noteDescriptorPath(NOTE)),
      'utf8',
    );
    expect(JSON.parse(rebuilt)).toMatchObject({ noteNumber: NOTE });
  });

  it('rebuilds note descriptors when a scoped task transport carries the note', async () => {
    const root = await workspace();
    // The requested parent transport owns no NOTE row; the scoped task
    // transport carries it.
    const service = createAdtFlowService(
      dependencies(
        snoteManifest({
          scopeTransports: [TRANSPORT_A, TRANSPORT_B],
          inventory: snoteInventory({
            note: NOTE,
            noteTransport: TRANSPORT_B,
          }),
        }),
      ),
    );

    const first = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      config,
    });
    expect(first.descriptors).toContain(noteDescriptorPath(NOTE));

    await rm(join(root, noteDescriptorPath(NOTE)));

    // Exact-head reuse must not hide behind the parent descriptor: the
    // note row lives in the scoped task descriptor, so the full path must
    // rebuild the deleted note descriptor.
    const second = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      config,
    });
    expect(second.descriptors).toContain(noteDescriptorPath(NOTE));
    const rebuilt = await readFile(
      join(root, noteDescriptorPath(NOTE)),
      'utf8',
    );
    expect(JSON.parse(rebuilt)).toMatchObject({ noteNumber: NOTE });
  });
});
