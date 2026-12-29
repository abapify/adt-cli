/**
 * Tests for parseAbapGitFilename — dual-format extension support
 *
 * Verifies that the filename parser correctly handles:
 * - Legacy XML metadata (.xml)
 * - AFF JSON metadata (.json)
 * - ABAP source (.abap)
 * - AFF source extensions (.abdl, .acds, .asrvd)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

import {
  decodeAbapGitObjectName,
  parseAbapGitFilename,
} from '../src/lib/filename-parser.ts';

describe('parseAbapGitFilename', () => {
  describe('legacy XML metadata', () => {
    it('parses name.type.xml', () => {
      const result = parseAbapGitFilename('zcl_test.clas.xml');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZCL_TEST');
      assert.strictEqual(result.type, 'CLAS');
      assert.strictEqual(result.extension, 'xml');
      assert.strictEqual(result.suffix, undefined);
    });

    it('parses package.devc.xml', () => {
      const result = parseAbapGitFilename('package.devc.xml');
      assert.ok(result);
      assert.strictEqual(result.name, 'PACKAGE');
      assert.strictEqual(result.type, 'DEVC');
      assert.strictEqual(result.extension, 'xml');
    });
  });

  describe('AFF JSON metadata', () => {
    it('parses name.type.json', () => {
      const result = parseAbapGitFilename('zfoo.bdef.json');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZFOO');
      assert.strictEqual(result.type, 'BDEF');
      assert.strictEqual(result.extension, 'json');
      assert.strictEqual(result.suffix, undefined);
    });

    it('parses srvd.json', () => {
      const result = parseAbapGitFilename('zui_orders.srvd.json');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZUI_ORDERS');
      assert.strictEqual(result.type, 'SRVD');
      assert.strictEqual(result.extension, 'json');
    });

    it('parses ddls.json', () => {
      const result = parseAbapGitFilename('zi_orders.ddls.json');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZI_ORDERS');
      assert.strictEqual(result.type, 'DDLS');
      assert.strictEqual(result.extension, 'json');
    });

    it('parses desd.json', () => {
      const result = parseAbapGitFilename('zmy_schema.desd.json');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZMY_SCHEMA');
      assert.strictEqual(result.type, 'DESD');
      assert.strictEqual(result.extension, 'json');
    });
  });

  describe('ABAP source files', () => {
    it('parses name.type.abap', () => {
      const result = parseAbapGitFilename('zcl_test.clas.abap');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZCL_TEST');
      assert.strictEqual(result.type, 'CLAS');
      assert.strictEqual(result.extension, 'abap');
      assert.strictEqual(result.suffix, undefined);
    });

    it('parses name.type.suffix.abap', () => {
      const result = parseAbapGitFilename('zcl_test.clas.testclasses.abap');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZCL_TEST');
      assert.strictEqual(result.type, 'CLAS');
      assert.strictEqual(result.extension, 'abap');
      assert.strictEqual(result.suffix, 'testclasses');
    });
  });

  describe('AFF source files', () => {
    it('parses .abdl source (BDEF)', () => {
      const result = parseAbapGitFilename('zbp_foo.bdef.abdl');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZBP_FOO');
      assert.strictEqual(result.type, 'BDEF');
      assert.strictEqual(result.extension, 'abdl');
      assert.strictEqual(result.suffix, undefined);
    });

    it('parses .acds source (CDS types)', () => {
      const result = parseAbapGitFilename('zi_orders.ddls.acds');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZI_ORDERS');
      assert.strictEqual(result.type, 'DDLS');
      assert.strictEqual(result.extension, 'acds');
      assert.strictEqual(result.suffix, undefined);
    });

    it('parses .asrvd source (SRVD)', () => {
      const result = parseAbapGitFilename('zui_orders.srvd.asrvd');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZUI_ORDERS');
      assert.strictEqual(result.type, 'SRVD');
      assert.strictEqual(result.extension, 'asrvd');
      assert.strictEqual(result.suffix, undefined);
    });
  });

  describe('PROG text-pool properties files', () => {
    it('parses a validated text-pool AFF filename', () => {
      const result = parseAbapGitFilename('ztextpool.prog.texts.en.properties');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZTEXTPOOL');
      assert.strictEqual(result.type, 'PROG');
      assert.strictEqual(result.suffix, 'texts.en');
      assert.strictEqual(result.extension, 'properties');
    });

    it('decodes the AFF namespace filename form', () => {
      const result = parseAbapGitFilename(
        '(nmspc)ztextpool.prog.headings.en.properties',
      );
      assert.ok(result);
      assert.strictEqual(result.name, '/NMSPC/ZTEXTPOOL');
    });

    for (const filename of [
      'zmime.smim.image.properties',
      'ztextpool.prog.texts.english.properties',
      'ztextpool.prog.other.en.properties',
    ]) {
      it(`returns null for non-text-pool or invalid properties filename ${filename}`, () => {
        assert.strictEqual(parseAbapGitFilename(filename), null);
      });
    }
  });

  describe('invalid filenames', () => {
    it('returns null for .abapgit.xml', () => {
      // .abapgit.xml has 4 parts but "abapgit" is not a valid type
      // Actually this DOES parse — the deserializer filters it separately
      const result = parseAbapGitFilename('.abapgit.xml');
      // Leading dot means name is empty, which won't match the regex
      assert.strictEqual(result, null);
    });

    it('returns null for unsupported extension', () => {
      const result = parseAbapGitFilename('zfoo.bdef.txt');
      assert.strictEqual(result, null);
    });

    it('returns null for random filename', () => {
      const result = parseAbapGitFilename('README.md');
      assert.strictEqual(result, null);
    });
  });

  describe('%20-escaped classic CTS keys', () => {
    const paddedSushName = 'ZFM_DEMO_AUTH                 RF';
    const paddedSicfName = 'ZMY_ICF_SVC    005056AABBCCDDEEFF0011223';

    it('decodes %20 back to spaces for sush metadata filenames', () => {
      // The input filename is the serializer's exact output for the padded
      // classic key 'ZFM_DEMO_AUTH' + 17 padding spaces + 'RF' (30+2): see
      // handlers/sush.test.ts, which asserts the same 17-escape filename.
      const result = parseAbapGitFilename(
        'zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf.sush.xml',
      );
      assert.ok(result);
      assert.strictEqual(result.name, paddedSushName);
      assert.strictEqual(result.type, 'SUSH');
    });

    it('decodes %20 back to spaces for sicf metadata filenames', () => {
      const result = parseAbapGitFilename(
        'zmy_icf_svc%20%20%20%20005056aabbccddeeff0011223.sicf.xml',
      );
      assert.ok(result);
      assert.strictEqual(result.name, paddedSicfName);
      assert.strictEqual(result.type, 'SICF');
    });

    it('keeps %20 bytes intact for types without space-padded keys', () => {
      const result = parseAbapGitFilename('zmy%20name.clas.xml');
      assert.ok(result);
      assert.strictEqual(result.name, 'ZMY%20NAME');
      assert.strictEqual(result.type, 'CLAS');
    });

    it('decodes only for the space-escaped types through the shared helper', () => {
      assert.strictEqual(decodeAbapGitObjectName('a%20b', 'sush'), 'a b');
      assert.strictEqual(decodeAbapGitObjectName('a%20b', 'SICF'), 'a b');
      assert.strictEqual(decodeAbapGitObjectName('a%20b', 'clas'), 'a%20b');
    });
  });

  describe('#-escaped namespace names', () => {
    it('decodes the upstream abapGit # escape back to /', () => {
      assert.strictEqual(
        decodeAbapGitObjectName('#ns#cl_demo', 'clas'),
        '/ns/cl_demo',
      );
    });

    it('round-trips escaped namespace filenames through the parser', () => {
      const result = parseAbapGitFilename('#ns#cl_demo.clas.locals_imp.abap');
      assert.ok(result);
      assert.strictEqual(result.name, '/NS/CL_DEMO');
      assert.strictEqual(result.type, 'CLAS');
      assert.strictEqual(result.suffix, 'locals_imp');
    });

    it('decodes # for space-padded keys without touching their %20 bytes', () => {
      assert.strictEqual(
        decodeAbapGitObjectName('#ns#key%20pad', 'sush'),
        '/ns/key pad',
      );
    });
  });
});
