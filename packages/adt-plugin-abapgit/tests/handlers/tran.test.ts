import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transactionHandler } from '../../src/lib/handlers/objects/tran.ts';

/**
 * R3TR TRAN serialization tests: dialog/report transactions through TSTC
 * and parameter transactions through the TSTCP table.
 */
describe('TRAN handler', () => {
  it('serializes parameter transactions into TSTC + TSTCP without inventing program evidence', async () => {
    const handler = transactionHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      description: 'Parameter transaction snapshot',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'Z_DEMO_PARENT',
        skipInitialScreen: true,
        parameterValues: [
          { name: 'P_SOURCE', value: 'X' },
          { name: 'P_DYNNR' },
        ],
      },
    });

    assert.deepEqual(
      files.map((file) => file.path),
      ['z_demo_param_tran.tran.xml'],
    );
    const content = files[0]!.content;
    assert.match(content, /<TSTC>\s*<TCODE>Z_DEMO_PARAM_TRAN<\/TCODE>/s);
    // abapGit selects the parameter-transaction path from the TSTC-CINFO
    // `02` bitmask, so the discriminator must be present.
    assert.match(content, /<CINFO>02<\/CINFO>/);
    assert.doesNotMatch(content, /<PGMNA>/);
    assert.doesNotMatch(content, /<DYPNO>/);
    assert.match(
      content,
      /<TSTCP>\s*<TCODE>Z_DEMO_PARAM_TRAN<\/TCODE>\s*<PARAM>\/\*Z_DEMO_PARENT P_SOURCE=X;P_DYNNR=;<\/PARAM>/s,
    );
  });

  it('serializes show-mode parameter transactions without assignment pairs', async () => {
    const handler = transactionHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'Z_DEMO_PARENT',
        skipInitialScreen: false,
      },
    });

    assert.match(files[0]!.content, /<PARAM>\/NZ_DEMO_PARENT<\/PARAM>/);
  });

  it('keeps dialog transactions on the TSTC program/dynpro evidence', async () => {
    const handler = transactionHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_DIALOG',
      transactionType: 'D',
      transactionFamily: 'dialogTransaction',
      programName: 'Z_DEMO_PROGRAM',
      dynproNumber: '0100',
    });

    const content = files[0]!.content;
    assert.match(content, /<PGMNA>Z_DEMO_PROGRAM<\/PGMNA>/);
    assert.match(content, /<DYPNO>0100<\/DYPNO>/);
    assert.doesNotMatch(content, /<TSTCP>/);
  });

  it('parses TSTCP back into parameter-transaction evidence', () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const data = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: {
        TCODE: 'Z_DEMO_PARAM_TRAN',
        PARAM: '/*Z_DEMO_PARENT P_SOURCE=X;P_DYNNR;',
      },
    });

    assert.equal(data.name, 'Z_DEMO_PARAM_TRAN');
    assert.equal(data.transactionType, 'P');
    assert.equal(data.transactionFamily, 'parameterTransaction');
    assert.deepEqual(data.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: true,
      parameterValues: [{ name: 'P_SOURCE', value: 'X' }, { name: 'P_DYNNR' }],
    });
    assert.equal(data.programName, undefined);
    assert.equal(data.dynproNumber, undefined);
  });

  it('parses show-mode /N-prefixed parameter transactions without assignment pairs', () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const data = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '/NZ_DEMO_PARENT' },
    });

    assert.deepEqual(data.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: false,
    });
    assert.equal(data.transactionFamily, 'parameterTransaction');

    // The lowercase /n spelling parses identically.
    const lowercase = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '/nZ_DEMO_PARENT' },
    });
    assert.deepEqual(lowercase.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: false,
    });
  });

  it('rejects variant and OO PARAM spellings as non-parameter evidence', () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    // `@` prefixes wire variant transactions; they must not be classified
    // as parameter-transaction parents.
    const variant = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '@@FB50 FB50_L' },
    });
    assert.equal(variant.parameterTransaction, undefined);
    assert.notEqual(variant.transactionFamily, 'parameterTransaction');

    // Backslash prefixes wire OO transactions.
    const oo = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '\\CLASS=ZCL_DEMO' },
    });
    assert.equal(oo.parameterTransaction, undefined);
    assert.notEqual(oo.transactionFamily, 'parameterTransaction');

    // Unrecognized single-slash spellings fail closed too.
    const plainSlash = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '/Z_DEMO_PARENT' },
    });
    assert.equal(plainSlash.parameterTransaction, undefined);
  });

  it('maps TSTC type evidence to transaction families without TSTCP', () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const dialog = handler.fromAbapGit({
      TSTC: {
        TCODE: 'Z_DEMO_DIALOG',
        PGMNA: 'Z_DEMO_PROGRAM',
        DYPNO: '0100',
        TYPE: 'D',
      },
    });
    assert.equal(dialog.transactionType, 'D');
    assert.equal(dialog.transactionFamily, 'dialogTransaction');
    assert.equal(dialog.parameterTransaction, undefined);

    const report = handler.fromAbapGit({
      TSTC: {
        TCODE: 'Z_DEMO_REPORT',
        PGMNA: 'Z_DEMO_PROGRAM',
        DYPNO: '1000',
        TYPE: 'R',
      },
    });
    assert.equal(report.transactionType, 'R');
    assert.equal(report.transactionFamily, 'reportTransaction');
  });

  it('round-trips parameter transactions through the abapGit XML document', async () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      description: 'Parameter transaction snapshot',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'Z_DEMO_PARENT',
        skipInitialScreen: true,
        parameterValues: [{ name: 'P_SOURCE', value: 'X' }],
      },
    });
    const parsed = handler.schema.parse(files[0]!.content);
    assert.ok(parsed && typeof parsed === 'object');
    const abapGit = (parsed as { abapGit?: unknown }).abapGit;
    assert.ok(abapGit && typeof abapGit === 'object');
    const abap = (abapGit as { abap?: unknown }).abap;
    assert.ok(abap && typeof abap === 'object');
    const values = (abap as { values?: unknown }).values;
    assert.ok(values && typeof values === 'object');

    const data = handler.fromAbapGit(
      values as Parameters<NonNullable<typeof handler.fromAbapGit>>[0],
    );
    assert.equal(data.name, 'Z_DEMO_PARAM_TRAN');
    assert.equal(data.transactionType, 'P');
    assert.equal(data.transactionFamily, 'parameterTransaction');
    assert.deepEqual(data.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: true,
      parameterValues: [{ name: 'P_SOURCE', value: 'X' }],
    });
  });

  it('round-trips valueless parameters through the NAME=; wire spelling', async () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'Z_DEMO_PARENT',
        skipInitialScreen: true,
        parameterValues: [{ name: 'P_DYNNR' }],
      },
    });
    assert.match(
      files[0]!.content,
      /<PARAM>\/\*Z_DEMO_PARENT P_DYNNR=;<\/PARAM>/,
    );

    const parsed = handler.schema.parse(files[0]!.content);
    const values = xmlValues(parsed);
    const data = handler.fromAbapGit(
      values as Parameters<NonNullable<typeof handler.fromAbapGit>>[0],
    );
    assert.deepEqual(data.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: true,
      parameterValues: [{ name: 'P_DYNNR' }],
    });
  });

  it('round-trips parameter values containing = and spaces', async () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'Z_DEMO_PARENT',
        skipInitialScreen: false,
        parameterValues: [{ name: 'P_FILTER', value: 'A=B C' }],
      },
    });
    assert.match(
      files[0]!.content,
      /<PARAM>\/NZ_DEMO_PARENT P_FILTER=A=B C;<\/PARAM>/,
    );

    const parsed = handler.schema.parse(files[0]!.content);
    const values = xmlValues(parsed);
    const data = handler.fromAbapGit(
      values as Parameters<NonNullable<typeof handler.fromAbapGit>>[0],
    );
    assert.deepEqual(data.parameterTransaction, {
      parentTransactionCode: 'Z_DEMO_PARENT',
      skipInitialScreen: false,
      parameterValues: [{ name: 'P_FILTER', value: 'A=B C' }],
    });
  });

  it('fails closed on blank or missing parent transaction code evidence', async () => {
    const handler = transactionHandler;

    await assert.rejects(
      handler.serialize({
        name: 'Z_DEMO_PARAM_TRAN',
        transactionType: 'P',
        transactionFamily: 'parameterTransaction',
        parameterTransaction: {
          parentTransactionCode: '   ',
          skipInitialScreen: false,
        },
      }),
      /non-blank parent transaction code/,
    );

    await assert.rejects(
      handler.serialize({
        name: 'Z_DEMO_PARAM_TRAN',
        transactionType: 'P',
        transactionFamily: 'parameterTransaction',
        parameterTransaction: {
          parentTransactionCode: '',
          skipInitialScreen: true,
          parameterValues: [{ name: 'P_SOURCE', value: 'X' }],
        },
      }),
      /non-blank parent transaction code/,
    );
  });

  it('trims parent transaction codes and skips blank parameter names', async () => {
    const handler = transactionHandler;

    const files = await handler.serialize({
      name: 'Z_DEMO_PARAM_TRAN',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: '  z_demo_parent  ',
        skipInitialScreen: false,
        parameterValues: [
          { name: '  P_SOURCE  ', value: 'X' },
          { name: '   ' },
        ],
      },
    });

    assert.match(
      files[0]!.content,
      /<PARAM>\/NZ_DEMO_PARENT P_SOURCE=X;<\/PARAM>/,
    );
  });

  it('parses blank-parent PARAM evidence as absent parameter transaction', () => {
    const handler = transactionHandler;
    assert.ok(handler.fromAbapGit);

    const blank = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '/   ' },
    });
    assert.equal(blank.parameterTransaction, undefined);
    assert.equal(blank.transactionType, undefined);

    const bareSkipMarker = handler.fromAbapGit({
      TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
      TSTCP: { TCODE: 'Z_DEMO_PARAM_TRAN', PARAM: '/*' },
    });
    assert.equal(bareSkipMarker.parameterTransaction, undefined);
  });
  it('fails closed on mismatched TSTCP.TCODE vs TSTC.TCODE evidence', () => {
    const handler = transactionHandler;
    const fromAbapGit = handler.fromAbapGit;
    assert.ok(fromAbapGit);

    assert.throws(
      () =>
        fromAbapGit({
          TSTC: { TCODE: 'Z_DEMO_PARAM_TRAN' },
          TSTCP: {
            TCODE: 'Z_DEMO_OTHER_TRAN',
            PARAM: '/Z_DEMO_PARENT P_SOURCE=X;',
          },
        }),
      (error: unknown) => {
        assert.match(
          (error as Error).message,
          /TSTCP\.TCODE "Z_DEMO_OTHER_TRAN" does not match TSTC\.TCODE "Z_DEMO_PARAM_TRAN"/,
        );
        return true;
      },
    );
  });

  it('fails closed when a parameter value contains the ; separator', async () => {
    const handler = transactionHandler;

    await assert.rejects(
      handler.serialize({
        name: 'Z_DEMO_PARAM_TRAN',
        transactionType: 'P',
        transactionFamily: 'parameterTransaction',
        parameterTransaction: {
          parentTransactionCode: 'Z_DEMO_PARENT',
          skipInitialScreen: false,
          parameterValues: [{ name: 'P_SOURCE', value: 'A;B' }],
        },
      }),
      (error: unknown) => {
        assert.equal(
          (error as { code?: string }).code,
          'FORMAT_MATERIALIZATION_UNSUPPORTED',
        );
        assert.match((error as Error).message, /contains ';'/);
        return true;
      },
    );
  });

  it('fails closed when a parameter name contains = or ; or whitespace', async () => {
    const handler = transactionHandler;

    for (const name of ['P=X', 'P;X', 'P X']) {
      await assert.rejects(
        handler.serialize({
          name: 'Z_DEMO_PARAM_TRAN',
          transactionType: 'P',
          transactionFamily: 'parameterTransaction',
          parameterTransaction: {
            parentTransactionCode: 'Z_DEMO_PARENT',
            skipInitialScreen: false,
            parameterValues: [{ name, value: 'X' }],
          },
        }),
        (error: unknown) => {
          assert.equal(
            (error as { code?: string }).code,
            'FORMAT_MATERIALIZATION_UNSUPPORTED',
          );
          assert.match((error as Error).message, /parameter name/);
          return true;
        },
        `parameter name ${JSON.stringify(name)} must fail closed`,
      );
    }
  });
});

/** Extract the abapGit values object from a parsed schema document. */
function xmlValues(parsed: unknown): unknown {
  assert.ok(parsed && typeof parsed === 'object');
  const abapGit = (parsed as { abapGit?: unknown }).abapGit;
  assert.ok(abapGit && typeof abapGit === 'object');
  const abap = (abapGit as { abap?: unknown }).abap;
  assert.ok(abap && typeof abap === 'object');
  const values = (abap as { values?: unknown }).values;
  assert.ok(values && typeof values === 'object');
  return values;
}
