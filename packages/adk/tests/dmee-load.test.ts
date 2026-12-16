import { runWithAdtAbortSignal } from '@abapify/adt-client';
import { describe, expect, it, vi } from 'vitest';
import type { AdkContext } from '../src/base/context';
import { getKindForType, resolveType } from '../src/base/registry';
import {
  AdkDmeeTree,
  parseDmeeObjectName,
} from '../src/objects/repository/dmee';

const SINGLE_LINE_XML =
  '<?xml version="1.0"?><DMEEX><Environment><TreeID>Z_DEMO_XML_CT</TreeID>' +
  '<TreeType>PAYM</TreeType><version>000</version></Environment>' +
  '<Tree version="000"><Item><NODE_ID>N_1</NODE_ID></Item></Tree></DMEEX>';

interface DmeeMockOptions {
  getXmlTreeContent?: (treeType: string, treeId: string) => Promise<unknown>;
  quickSearch?: (options: unknown) => Promise<unknown>;
}

function usingService(options: DmeeMockOptions = {}) {
  const getXmlTreeContent = vi.fn(
    options.getXmlTreeContent ??
      (async () => ({
        d: {
          HierarchyTree: 'Z_DEMO_XML_CT',
          HierarchyTreeType: 'PAYM',
          XMLContent: SINGLE_LINE_XML,
          MessageType: 'S',
          Message: '',
        },
      })),
  );
  const quickSearch = vi.fn(
    options.quickSearch ??
      (async () => ({
        objectReferences: {
          objectReference: [
            {
              name: 'PAYMZ_DEMO_XML_CT',
              type: 'DMEE',
              packageName: 'ZTEST_PACKAGE',
              uri: '/sap/bc/adt/discovered/dmee/paymz_demo_xml_ct',
            },
          ],
        },
      })),
  );
  const ctx = {
    client: {
      adt: {
        dmee: { getXmlTreeContent },
        repository: { informationsystem: { search: { quickSearch } } },
      },
    },
  } as unknown as AdkContext;
  return { ctx, getXmlTreeContent, quickSearch };
}

function httpError(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

describe('parseDmeeObjectName', () => {
  it('splits tree type and tree id', () => {
    expect(parseDmeeObjectName('PAYMZ_DEMO_XML_CT')).toEqual({
      treeType: 'PAYM',
      treeId: 'Z_DEMO_XML_CT',
    });
  });

  it('trims and uppercases the name', () => {
    expect(parseDmeeObjectName('  paymz_demo  ')).toEqual({
      treeType: 'PAYM',
      treeId: 'Z_DEMO',
    });
  });

  it('keeps namespaced tree ids intact', () => {
    expect(parseDmeeObjectName('PAYM/NS/Z_DEMO')).toEqual({
      treeType: 'PAYM',
      treeId: '/NS/Z_DEMO',
    });
  });

  it.each([
    { title: 'empty', name: '' },
    { title: 'shorter than five characters', name: 'PAYM' },
    { title: 'tree type with a space', name: 'P YMZ_DEMO' },
    { title: 'tree type with a dash', name: 'PA-MZ_DEMO' },
    { title: 'overlong tree id', name: `PAYM${'Z'.repeat(31)}` },
  ])('returns undefined for $title', ({ name }) => {
    expect(parseDmeeObjectName(name)).toBeUndefined();
  });

  it('accepts a 30-character tree id', () => {
    expect(parseDmeeObjectName(`PAYM${'Z'.repeat(30)}`)).toEqual({
      treeType: 'PAYM',
      treeId: 'Z'.repeat(30),
    });
  });
});

describe('DMEE registration', () => {
  it('registers DMEE without inventing a static ADT endpoint', () => {
    expect(getKindForType('DMEE')).toBe('DmeeTree');
    expect(resolveType('DMEE')?.constructor).toBe(AdkDmeeTree);
    expect(resolveType('DMEE')?.endpoint).toBeUndefined();
  });
});

describe('DMEE tree load', () => {
  it('downloads the active XML and stores the raw document', async () => {
    const { ctx, getXmlTreeContent } = usingService();
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');

    expect(() => object.objectUri).toThrow('discovery-dependent');
    const result = await object.load();

    expect(getXmlTreeContent).toHaveBeenCalledWith('PAYM', 'Z_DEMO_XML_CT');
    expect(result.dataSync).toMatchObject({
      name: 'PAYMZ_DEMO_XML_CT',
      type: 'DMEE',
      treeType: 'PAYM',
      treeId: 'Z_DEMO_XML_CT',
      xmlContent: SINGLE_LINE_XML,
      packageRef: { name: 'ZTEST_PACKAGE' },
    });
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/dmee/paymz_demo_xml_ct',
    );
    expect(result.metadataSnapshot()).toMatchObject({
      xmlContent: SINGLE_LINE_XML,
    });
  });

  it('falls back to the OData resource URI without search evidence', async () => {
    const { ctx } = usingService({
      quickSearch: async () => ({ objectReferences: {} }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await object.load();
    expect(object.objectUri).toBe(
      "/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent?HierarchyTree='Z_DEMO_XML_CT'&HierarchyTreeType='PAYM'&$format=json",
    );
    expect(object.dataSync.packageRef).toBeUndefined();
  });

  it('treats a quick-search failure as absence of package evidence', async () => {
    const { ctx } = usingService({
      quickSearch: async () => {
        throw httpError(500);
      },
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await object.load();
    expect(object.dataSync.xmlContent).toBe(SINGLE_LINE_XML);
  });

  it('propagates an AbortError from quick search instead of fulfilling', async () => {
    const abortError = Object.assign(new Error('The operation was aborted'), {
      name: 'AbortError',
    });
    const { ctx } = usingService({
      quickSearch: async () => {
        throw abortError;
      },
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(object.load()).rejects.toBe(abortError);
  });

  it('propagates cancellation when the active abort signal fires during search', async () => {
    const controller = new AbortController();
    const failure = new Error('socket closed while aborting');
    const { ctx } = usingService({
      quickSearch: async () => {
        controller.abort();
        throw failure;
      },
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(
      runWithAdtAbortSignal(controller.signal, () => object.load()),
    ).rejects.toBe(failure);
  });

  it('throws a typed not-found error on MessageType E', async () => {
    const { ctx } = usingService({
      getXmlTreeContent: async () => ({
        d: { MessageType: 'E', Message: 'Tree does not exist' },
      }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(object.load()).rejects.toMatchObject({
      code: 'DMEE_TREE_NOT_FOUND',
    });
    await expect(object.load()).rejects.toThrow(/Tree does not exist/);
  });

  it('throws a typed not-found error on blank XML content', async () => {
    const { ctx } = usingService({
      getXmlTreeContent: async () => ({ d: { XMLContent: '  ' } }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(object.load()).rejects.toMatchObject({
      code: 'DMEE_TREE_NOT_FOUND',
    });
  });

  it('rejects a malformed object name before any HTTP call', async () => {
    const { ctx, getXmlTreeContent } = usingService();
    const object = new AdkDmeeTree(ctx, 'PAYM');
    await expect(object.load()).rejects.toMatchObject({
      code: 'DMEE_OBJECT_NAME_INVALID',
    });
    expect(getXmlTreeContent).not.toHaveBeenCalled();
  });

  it.each([403, 404, 405, 501])(
    'propagates HTTP %s so callers can classify service availability',
    async (status) => {
      const { ctx } = usingService({
        getXmlTreeContent: async () => {
          throw httpError(status);
        },
      });
      const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
      await expect(object.load()).rejects.toMatchObject({ status });
    },
  );

  it('rejects a response describing a different tree', async () => {
    const { ctx } = usingService({
      getXmlTreeContent: async () => ({
        d: {
          HierarchyTree: 'Z_OTHER_TREE',
          HierarchyTreeType: 'PAYM',
          XMLContent: SINGLE_LINE_XML,
          MessageType: 'S',
        },
      }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(object.load()).rejects.toMatchObject({
      code: 'DMEE_TREE_INVALID',
    });
  });

  it('ignores quick-search hits of a different object type', async () => {
    const { ctx } = usingService({
      quickSearch: async () => ({
        objectReferences: {
          objectReference: [
            {
              name: 'PAYMZ_DEMO_XML_CT',
              type: 'PROG',
              packageName: 'ZFOREIGN_PACKAGE',
              uri: '/sap/bc/adt/programs/programs/paymz_demo_xml_ct',
            },
          ],
        },
      }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await object.load();
    expect(object.dataSync.xmlContent).toBe(SINGLE_LINE_XML);
    expect(object.dataSync.packageRef).toBeUndefined();
    expect(object.objectUri).toBe(
      "/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent?HierarchyTree='Z_DEMO_XML_CT'&HierarchyTreeType='PAYM'&$format=json",
    );
  });

  it('accepts quick-search hits without type evidence', async () => {
    const { ctx } = usingService({
      quickSearch: async () => ({
        objectReferences: {
          objectReference: [
            {
              name: 'PAYMZ_DEMO_XML_CT',
              packageName: 'ZPLAIN_PACKAGE',
            },
          ],
        },
      }),
    });
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await object.load();
    expect(object.dataSync.packageRef).toEqual({ name: 'ZPLAIN_PACKAGE' });
  });

  it('is read-only', async () => {
    const { ctx } = usingService();
    const object = new AdkDmeeTree(ctx, 'PAYMZ_DEMO_XML_CT');
    await expect(object.save()).rejects.toThrow(/read-only/);
    await expect(object.lock()).rejects.toThrow(/read-only/);
  });
});
