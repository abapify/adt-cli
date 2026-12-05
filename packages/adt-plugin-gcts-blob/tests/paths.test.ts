import { describe, expect, it } from 'vitest';
import { parseGctsBlobPath, parseGctsNametabPath } from '../src/lib/paths';

describe('parseGctsBlobPath', () => {
  it('parses the evidenced root PROG object blob path', () => {
    expect(
      parseGctsBlobPath('objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json'),
    ).toEqual({
      objectType: 'PROG',
      objectName: 'ZPROGRAM',
      artifactType: 'PROG',
      artifactName: 'ZPROGRAM',
      artifactKind: 'object',
    });
  });

  it('parses the evidenced DYNP sub-object blob path', () => {
    expect(
      parseGctsBlobPath('objects/PROG/ZPROGRAM/DYNP 1000.asx.json'),
    ).toEqual({
      objectType: 'PROG',
      objectName: 'ZPROGRAM',
      artifactType: 'DYNP',
      artifactName: '1000',
      artifactKind: 'subobject',
    });
  });

  it('parses the evidenced simple src repository-root prefix', () => {
    expect(
      parseGctsBlobPath(
        'src/objects/CLAS/ZCL_IM_GCTS_BADI/CLAS ZCL_IM_GCTS_BADI.asx.json',
      ),
    ).toEqual({
      objectType: 'CLAS',
      objectName: 'ZCL_IM_GCTS_BADI',
      artifactType: 'CLAS',
      artifactName: 'ZCL_IM_GCTS_BADI',
      artifactKind: 'object',
      repositoryRoot: 'src',
    });
  });

  it.each([
    'PROG ZPROGRAM.asx.json',
    'objects/PROG/ZPROGRAM/PROG ZPROGRAM.json',
    'objects/PROG/ZPROGRAM/REPS ZPROGRAM.abap',
    'objects/PROG/ZPROGRAM/DYNP.asx.json',
    'objects/PROG/ZPROGRAM/PROG OTHER.asx.json',
    'objects//ZPROGRAM/PROG ZPROGRAM.asx.json',
    'objects/PROG/ZPROGRAM/extra/PROG ZPROGRAM.asx.json',
    'objects/PROG/ZPROGRAM/DYNP nested/1000.asx.json',
    'nested/root/objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
    '/objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
    '../objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
    'objects/PROG/%2FNS%2FPROG/PROG %2FNS%2FPROG.asx.json',
  ])('returns undefined instead of guessing unsupported path %s', (path) => {
    expect(parseGctsBlobPath(path)).toBeUndefined();
  });
});

describe('parseGctsNametabPath', () => {
  it('parses a root nametab metadata path', () => {
    expect(
      parseGctsNametabPath('.gctsmetadata/nametabs/TADIR.asx.json'),
    ).toEqual({ table: 'TADIR' });
  });

  it('parses a src-prefixed nametab metadata path', () => {
    expect(
      parseGctsNametabPath('src/.gctsmetadata/nametabs/SEOCLASS.asx.json'),
    ).toEqual({ table: 'SEOCLASS', repositoryRoot: 'src' });
  });

  it.each([
    '.gctsmetadata/nametabs/TADIR.json',
    '.gctsmetadata/other/TADIR.asx.json',
    'objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
    'complex-root/.gctsmetadata/nametabs/TADIR.asx.json/extra',
    'nested/root/.gctsmetadata/nametabs/TADIR.asx.json',
  ])('returns undefined for unsupported nametab path %s', (path) => {
    expect(parseGctsNametabPath(path)).toBeUndefined();
  });
});
