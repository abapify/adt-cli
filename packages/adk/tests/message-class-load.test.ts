import { describe, expect, it, vi } from 'vitest';
import type { AdkContext } from '../src/base/context';
import { AdkMessageClass } from '../src/objects/repository/msag/msag.model';

const classXml = (name: string, rows: string) => `
  <mc:messageClass xmlns:mc="http://www.sap.com/adt/mc" xmlns:adtcore="http://www.sap.com/adt/core"
    adtcore:name="${name}" adtcore:type="MSAG/N" adtcore:language="DE" adtcore:masterLanguage="EN">
    <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
    ${rows}
  </mc:messageClass>`;

function usingReader(readTextBounded: (uri: string) => Promise<string>) {
  return { client: { readTextBounded } } as unknown as AdkContext;
}

describe('message-class source acquisition', () => {
  it('encodes an exact namespace and preserves explicitly empty text in the source language', async () => {
    const name = '/FIX/TEST_MESSAGES';
    const read = vi.fn(async (_uri: string) =>
      classXml(name, '<mc:messages msgno="010" msgtext=""/>'),
    );
    const result = await new AdkMessageClass(usingReader(read), name).load();
    expect(read.mock.calls[0]?.[0]).toBe(
      '/sap/bc/adt/messageclass/%2Ffix%2Ftest_messages',
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.dataSync.messages).toEqual([
      { number: '010', text: '', language: 'DE' },
    ]);
    expect(result.masterLanguage).toBe('EN');
  });

  it('rejects a mismatched class before loading data', async () => {
    const read = vi.fn(async () =>
      classXml('ZOTHER', '<mc:messages msgno="001" msgtext="Other"/>'),
    );
    const object = new AdkMessageClass(usingReader(read), 'ZTEST_MESSAGES');
    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
  });

  it('loads the detail only for the row whose text is absent', async () => {
    const name = 'ZTEST_MESSAGES';
    const read = vi.fn(async (uri: string) => {
      if (uri.endsWith('/messages/007')) {
        return '<mc:message xmlns:mc="http://www.sap.com/adt/mc" msgno="007" msgtext="Recovered"/>';
      }
      return classXml(
        name,
        '<mc:messages msgno="001" msgtext=""/><mc:messages msgno="007"/>',
      );
    });
    const result = await new AdkMessageClass(usingReader(read), name).load();
    expect(read.mock.calls.map(([uri]) => uri)).toEqual([
      '/sap/bc/adt/messageclass/ztest_messages',
      '/sap/bc/adt/messageclass/ztest_messages/messages/007',
    ]);
    expect(result.dataSync.messages).toEqual([
      { number: '001', text: '', language: 'DE' },
      { number: '007', text: 'Recovered', language: 'DE' },
    ]);
  });

  it('rejects a message detail with the wrong number', async () => {
    const name = 'ZTEST_MESSAGES';
    const read = vi.fn(async (uri: string) => {
      if (uri.endsWith('/messages/001')) {
        return '<mc:message xmlns:mc="http://www.sap.com/adt/mc" msgno="002" msgtext="Other"/>';
      }
      return classXml(name, '<mc:messages msgno="001"/>');
    });
    const object = new AdkMessageClass(usingReader(read), name);
    await expect(object.load()).rejects.toThrow('incomplete message');
    expect(read).toHaveBeenCalledTimes(2);
    expect(object.isLoaded).toBe(false);
  });

  it('keeps a detail 404 distinct from a class 404', async () => {
    const name = 'ZTEST_MESSAGES';
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const detailRead = async (uri: string) => {
      if (uri.endsWith('/messages/001')) throw missing;
      return classXml(name, '<mc:messages msgno="001"/>');
    };
    const object = new AdkMessageClass(usingReader(detailRead), name);
    await expect(object.load()).rejects.toMatchObject({ cause: missing });
    expect(object.isLoaded).toBe(false);

    const missingClass = new AdkMessageClass(
      usingReader(async () => {
        throw missing;
      }),
      name,
    );
    await expect(missingClass.load()).rejects.toBe(missing);
  });
});
