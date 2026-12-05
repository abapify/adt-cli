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

  it('maps evidenced blob paths through the generic filename contract', () => {
    expect(
      gctsBlobFormatPlugin.parseFilename?.(
        'objects/PROG/ZPROGRAM/DYNP 1000.asx.json',
      ),
    ).toEqual({
      name: 'ZPROGRAM',
      type: 'PROG',
      suffix: 'DYNP 1000',
      extension: 'asx.json',
    });

    expect(
      gctsBlobFormatPlugin.parseFilename?.(
        'objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
      ),
    ).toEqual({
      name: 'ZPROGRAM',
      type: 'PROG',
      extension: 'asx.json',
    });
  });

  it('returns no generic filename parse result for unrecognized input', () => {
    expect(
      gctsBlobFormatPlugin.parseFilename?.('zprogram.prog.json'),
    ).toBeUndefined();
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
