import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { blueSource } from '../src/schemas/index';
import type { BlueSourceSchema } from '../src/schemas/generated/types/custom/blueSource.types';

type BlueSourceRoot = BlueSourceSchema['blueSource'];
type GeneratedLink = NonNullable<BlueSourceRoot['link']>[number];

describe('blueSource generated link typing', () => {
  it('exposes inherited atom:link entries with optional etag in generated types', () => {
    const withoutEtag: GeneratedLink = {
      href: 'source/main',
      rel: 'http://www.sap.com/adt/relations/source',
    };
    const withEtag: GeneratedLink = {
      ...withoutEtag,
      etag: '20250101120000',
    };

    expect(withoutEtag.href).toBe('source/main');
    expect(withEtag.etag).toBe('20250101120000');
  });

  it('matches runtime parsing of the TABL blueSource fixture', async () => {
    const xml = await fixtures.ddic.tabl.adtSingle.load();
    const parsed = blueSource.parse(xml) as BlueSourceSchema;
    const links = parsed.blueSource.link;

    expect(links).toBeDefined();
    expect(links).toHaveLength(1);
    expect(links?.[0]).toMatchObject({
      href: 'source/main',
      rel: 'http://www.sap.com/adt/relations/source',
      type: 'text/plain',
    });
  });

  it('preserves link etag values emitted by runtime parsing', async () => {
    const xml = await fixtures.ddic.tabl.adtSingle.load();
    const xmlWithEtag = xml.replace(
      'type="text/plain"',
      'type="text/plain" etag="20250101120000"',
    );
    const parsed = blueSource.parse(xmlWithEtag) as BlueSourceSchema;

    expect(parsed.blueSource.link?.[0]?.etag).toBe('20250101120000');
  });
});
