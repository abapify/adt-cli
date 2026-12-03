import { describe, expect, it, vi } from 'vitest';
import { textelements as textelementsSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { AdkProgramTextPool } from '../src/objects/repository/rept/rept.model';

function response(name: string) {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rept:textElement xmlns:rept="http://www.sap.com/adt/textelements"
  xmlns:adtcore="http://www.sap.com/adt/core"
  xmlns:atom="http://www.w3.org/2005/Atom"
  adtcore:name="${name}" adtcore:type="PROG/PX" adtcore:masterLanguage="EN">
  <adtcore:packageRef adtcore:name="ZTEXTPOOL_PACKAGE"/>
  <rept:subobject adtcore:name="symbols" adtcore:type="REPT">
    <atom:link href="source/symbols" rel="http://www.sap.com/adt/relations/source" type="application/vnd.sap.adt.textelements.symbols.v1"/>
    <atom:link href="source/symbols/versions" rel="http://www.sap.com/adt/relations/versions"/>
  </rept:subobject>
</rept:textElement>`;
  return textelementsSchema.parse(xml);
}

function usingContract(
  get: (name: string) => Promise<ReturnType<typeof response>>,
) {
  return {
    client: { adt: { textelements: { programs: { get } } } },
  } as unknown as AdkContext;
}

describe('program text-pool model', () => {
  it('loads exact same-name PROG/PX metadata and exposes the loaded metadata contract', async () => {
    const name = '/FIX/ZTEXTPOOL_MODEL';
    const get = vi.fn(async () => response(name));
    const object = new AdkProgramTextPool(usingContract(get), name);

    const result = await object.load();

    expect(get).toHaveBeenCalledWith(name);
    expect(object.objectUri).toBe(
      '/sap/bc/adt/textelements/programs/%2Ffix%2Fztextpool_model',
    );
    expect(result.textLanguage).toBe('EN');
    expect(result.metadataSnapshot()).toMatchObject({
      name,
      type: 'PROG/PX',
      masterLanguage: 'EN',
      subobject: [expect.objectContaining({ name: 'symbols' })],
    });
  });

  it('fails closed on mismatched or non-PROG/PX metadata', async () => {
    const get = vi.fn(async () => response('ZOTHER_TEXTPOOL'));
    const object = new AdkProgramTextPool(
      usingContract(get),
      'ZTEXTPOOL_MODEL',
    );

    await expect(object.load()).rejects.toThrow(
      'incomplete or mismatched metadata',
    );
    expect(object.isLoaded).toBe(false);
  });
});
