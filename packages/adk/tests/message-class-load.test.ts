import { describe, expect, it, vi } from 'vitest';
import { messageClass as messageClassSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { AdkMessageClass } from '../src/objects/repository/msag/msag.model';

interface MessageRow {
  msgno: string;
  msgtext?: string;
  selfexplainatory?: boolean;
  documented?: boolean;
}

/**
 * Parsed representation of SAP's namespace-qualified response:
 *
 * <mc:messageClass xmlns:mc="http://www.sap.com/adt/MessageClass"
 *   xmlns:adtcore="http://www.sap.com/adt/core"
 *   adtcore:name="..." adtcore:type="MSAG/N" adtcore:language="DE"
 *   adtcore:masterLanguage="EN">
 *   <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
 *   <mc:messages mc:msgno="010" mc:msgtext=""/>
 * </mc:messageClass>
 */
function messageRowXml({ msgno, msgtext }: MessageRow): string {
  const textAttribute = msgtext === undefined ? '' : ` mc:msgtext="${msgtext}"`;
  return `<mc:messages mc:msgno="${msgno}"${textAttribute}/>`;
}

function classResponse(name: string, messages: MessageRow[]) {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<mc:messageClass xmlns:mc="http://www.sap.com/adt/MessageClass"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="${name}"
  adtcore:type="MSAG/N"
  adtcore:description="Test messages"
  adtcore:language="DE"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTER"
  adtcore:masterSystem="TST"
  adtcore:abapLanguageVersion="5">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
  ${messages.map(messageRowXml).join('\n  ')}
</mc:messageClass>`;
  return messageClassSchema.parse(xml);
}

function usingContract(
  get: (name: string) => Promise<ReturnType<typeof classResponse>>,
) {
  return {
    client: { adt: { messageclass: { get } } },
  } as unknown as AdkContext;
}

describe('message-class source acquisition', () => {
  it('uses the contract object name and preserves explicitly empty text in the source language', async () => {
    const name = '/FIX/TEST_MESSAGES';
    const get = vi.fn(async (_name: string) =>
      classResponse(name, [{ msgno: '010', msgtext: '' }]),
    );
    const object = new AdkMessageClass(usingContract(get), name);

    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(name);
    expect(object.objectUri).toBe(
      '/sap/bc/adt/messageclass/%2Ffix%2Ftest_messages',
    );
    expect(result.dataSync.messages).toEqual([
      { number: '010', text: '', language: 'DE' },
    ]);
    expect(result.masterLanguage).toBe('EN');
    expect(result.responsible).toBe('TESTER');
    expect(result.masterSystem).toBe('TST');
    expect(result.abapLanguageVersion).toBe('5');
  });

  it('rejects a mismatched class before loading data', async () => {
    const get = vi.fn(async () =>
      classResponse('ZOTHER', [{ msgno: '001', msgtext: 'Other' }]),
    );
    const object = new AdkMessageClass(usingContract(get), 'ZTEST_MESSAGES');

    const failure = await object.load().then(
      () => null,
      (error: unknown) => error,
    );
    // The typed marker separates a rejected (mismatched) response from
    // HTTP and transport failures downstream: manifest owner verification
    // treats it as unverified ownership, never as an operational fault.
    expect((failure as { code?: string }).code).toBe('MSAG_METADATA_MISMATCH');
    expect(object.isLoaded).toBe(false);
  });

  it('treats absent message text as empty without a speculative detail request', async () => {
    const name = 'ZTEST_MESSAGES';
    const get = vi.fn(async () =>
      classResponse(name, [{ msgno: '001', msgtext: '' }, { msgno: '007' }]),
    );

    const result = await new AdkMessageClass(usingContract(get), name).load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(name);
    expect(result.dataSync.messages).toEqual([
      { number: '001', text: '', language: 'DE' },
      { number: '007', text: '', language: 'DE' },
    ]);
  });

  it('rejects an incomplete message row', async () => {
    const name = 'ZTEST_MESSAGES';
    const get = vi.fn(async () =>
      classResponse(name, [{ msgno: '1', msgtext: 'Wrong shape' }]),
    );
    const object = new AdkMessageClass(usingContract(get), name);

    await expect(object.load()).rejects.toThrow('incomplete message');
    expect(object.isLoaded).toBe(false);
  });

  it('propagates a class GET failure unchanged', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const get = vi.fn(async () => {
      throw missing;
    });
    const object = new AdkMessageClass(
      usingContract(get as never),
      'ZTEST_MESSAGES',
    );

    await expect(object.load()).rejects.toBe(missing);
    expect(object.isLoaded).toBe(false);
  });
});
