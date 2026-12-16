import { describe, expect, it, vi } from 'vitest';
import { textelements as textelementsSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { isAdkLoadedMetadataProvider } from '../src/base/loaded-metadata';
import { AdkClassTextPool } from '../src/objects/repository/rept/rept.model';

function response(name: string, type = 'CLAS/PX', language?: string) {
  const languageAttribute = language ? ` adtcore:language="${language}"` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rept:textElement xmlns:rept="http://www.sap.com/adt/textelements"
  xmlns:adtcore="http://www.sap.com/adt/core"
  xmlns:atom="http://www.w3.org/2005/Atom"
  adtcore:name="${name}" adtcore:type="${type}" adtcore:masterLanguage="EN"${languageAttribute}>
  <adtcore:packageRef adtcore:name="ZDEMO_PACKAGE"/>
  <rept:subobject adtcore:name="symbols">
    <atom:link href="source/symbols" rel="http://www.sap.com/adt/relations/source" type="application/vnd.sap.adt.textelements.symbols.v1"/>
  </rept:subobject>
</rept:textElement>`;
  return textelementsSchema.parse(xml);
}

function usingContract(
  get: (name: string) => Promise<ReturnType<typeof response>>,
  fetch?: (...args: unknown[]) => unknown,
) {
  return {
    client: { fetch, adt: { textelements: { classes: { get } } } },
  } as unknown as AdkContext;
}

describe('class text-pool model', () => {
  it('loads exact same-name CLAS/PX metadata and exposes the loaded metadata contract', async () => {
    const name = 'ZCL_DEMO_TEXT';
    const get = vi.fn(async () => response(name));
    const object = new AdkClassTextPool(usingContract(get), name);

    const result = await object.load();

    expect(get).toHaveBeenCalledWith(name);
    expect(object.objectUri).toBe(
      '/sap/bc/adt/textelements/classes/zcl_demo_text',
    );
    expect(isAdkLoadedMetadataProvider(object)).toBe(true);
    expect(result.textLanguage).toBe('EN');
    expect(result.metadataSnapshot()).toMatchObject({
      name,
      type: 'CLAS/PX',
      masterLanguage: 'EN',
      subobject: [expect.objectContaining({ name: 'symbols' })],
    });
  });

  it('prefers language over masterLanguage for the text-pool language', async () => {
    const get = vi.fn(async () => response('ZCL_DEMO_TEXT', 'CLAS/PX', 'DE'));
    const object = new AdkClassTextPool(usingContract(get), 'ZCL_DEMO_TEXT');

    await object.load();

    expect(object.textLanguage).toBe('DE');
  });

  it('fails closed on mismatched-name metadata', async () => {
    const get = vi.fn(async () => response('ZCL_OTHER_TEXT'));
    const object = new AdkClassTextPool(usingContract(get), 'ZCL_DEMO_TEXT');

    await expect(object.load()).rejects.toThrow(
      'incomplete or mismatched metadata',
    );
    expect(object.isLoaded).toBe(false);
  });

  it('fails closed on same-name non-CLAS/PX metadata', async () => {
    const get = vi.fn(async () => response('ZCL_DEMO_TEXT', 'CLAS/OC'));
    const object = new AdkClassTextPool(usingContract(get), 'ZCL_DEMO_TEXT');

    await expect(object.load()).rejects.toThrow(
      'incomplete or mismatched metadata',
    );
    expect(object.isLoaded).toBe(false);
  });

  it('rejects inherited write, lock, source, and activation APIs before network access', async () => {
    const fetch = vi.fn();
    const lockService = {
      lock: vi.fn(),
      unlock: vi.fn(),
    };
    const ctx = {
      ...usingContract(vi.fn(), fetch),
      lockService,
    } as unknown as AdkContext;
    const object = new AdkClassTextPool(ctx, 'ZCL_DEMO_TEXT');

    await expect(object.lock()).rejects.toThrow('read-only');
    await expect(object.unlock()).rejects.toThrow('read-only');
    await expect(object.save()).rejects.toThrow('read-only');
    await expect(object.saveMainSource('x')).rejects.toThrow('read-only');
    await expect(object.setSource('/source/main', 'x')).rejects.toThrow(
      'read-only',
    );
    await expect(object.activate()).rejects.toThrow('read-only');
    expect(fetch).not.toHaveBeenCalled();
    expect(lockService.lock).not.toHaveBeenCalled();
    expect(lockService.unlock).not.toHaveBeenCalled();
  });
});
