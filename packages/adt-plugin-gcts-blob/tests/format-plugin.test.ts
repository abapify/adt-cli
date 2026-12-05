import { describe, expect, it } from 'vitest';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import {
  GCTS_BLOB_FORMAT_ID,
  gctsBlobFormatPlugin,
} from '../src/lib/format-plugin';

describe('gctsBlobFormatPlugin', () => {
  it('uses the explicit gcts-blob identity', () => {
    expect(gctsBlobFormatPlugin.id).toBe(GCTS_BLOB_FORMAT_ID);
    expect(gctsBlobFormatPlugin.id).toBe('gcts-blob');
    expect(gctsBlobFormatPlugin.description).toContain(
      'no serialization support yet',
    );
  });

  it('is fail-closed with zero supported object types and no handlers', () => {
    expect(gctsBlobFormatPlugin.supportedTypes).toEqual([]);
    expect(gctsBlobFormatPlugin.getHandler('PROG')).toBeUndefined();
    expect(gctsBlobFormatPlugin.getHandler('CLAS')).toBeUndefined();
  });

  it('does not implement the basename-only generic filename contract', () => {
    expect(gctsBlobFormatPlugin.parseFilename).toBeUndefined();
  });

  it('materialization rejects explicitly as unsupported', async () => {
    expect(gctsBlobFormatPlugin.materialize).toBeDefined();

    await expect(
      gctsBlobFormatPlugin.materialize?.({
        object: { name: 'ZPROGRAM' },
        objectType: 'PROG',
        packagePath: [],
      }),
    ).rejects.toMatchObject({
      name: 'FormatMaterializationError',
      code: 'FORMAT_MATERIALIZATION_UNSUPPORTED',
    });

    await expect(
      gctsBlobFormatPlugin.materialize?.({
        object: { name: 'ZPROGRAM' },
        objectType: 'PROG',
        packagePath: [],
      }),
    ).rejects.toBeInstanceOf(FormatMaterializationError);
  });
});
