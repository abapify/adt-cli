import { describe, expect, it, vi } from 'vitest';
import { ktdObject as ktdObjectSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import {
  getKindForType,
  getObjectUri,
  resolveType,
} from '../src/base/registry';
import { classifyMetadataLoadFailure } from '../src/metadata-load-failure';
import { AdkKtdDocument } from '../src/objects/repository/sktd';

/**
 * Official-schema-derived test evidence for `GET /sap/bc/adt/documentation/
 * ktd/documents/<name>` (Accept: application/vnd.sap.adt.sktdv2+xml); not a
 * live SAP capture. The `<sktd:docu>` root extends adtcore:AdtMainObject and
 * carries the reference object plus structural elements and instructions.
 */
const ktdDocumentXml = `<?xml version="1.0" encoding="UTF-8"?>
<sktd:docu xmlns:sktd="http://www.sap.com/wbobj/texts/sktd"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="ZKT_DEMO_DOC"
  adtcore:type="SKTD"
  adtcore:description="Demo knowledge transfer document"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTUSER"
  adtcore:masterSystem="MCK"
  adtcore:abapLanguageVersion="standard"
  adtcore:version="active"
  sktd:canHaveStructure="true">
  <adtcore:packageRef adtcore:uri="/sap/bc/adt/packages/zdemo_package" adtcore:type="DEVC/K" adtcore:name="ZDEMO_PACKAGE"/>
  <sktd:refObject adtcore:uri="/sap/bc/adt/oo/classes/zcl_demo_subject" adtcore:type="CLAS/OC" adtcore:name="ZCL_DEMO_SUBJECT" adtcore:description="Demo subject class"/>
  <sktd:element sktd:canHaveDocumentation="true">
    <sktd:id>ROOT</sktd:id>
    <adtcore:objectReference adtcore:uri="/sap/bc/adt/oo/classes/zcl_demo_subject" adtcore:type="CLAS/OC" adtcore:name="ZCL_DEMO_SUBJECT"/>
    <sktd:shortText sktd:text="RGVtbw==" sktd:obligation="optional"/>
  </sktd:element>
  <sktd:instruction sktd:instructionId="INTRO" sktd:instructionText="Read the class first"/>
</sktd:docu>
`;

const COLLECTION_URI = '/sap/bc/adt/documentation/ktd/documents';

function readResult(xml = ktdDocumentXml, name = 'ZKT_DEMO_DOC') {
  return {
    response: ktdObjectSchema.parse(xml),
    collectionUri: COLLECTION_URI,
    objectUri: `${COLLECTION_URI}/${encodeURIComponent(name.toLowerCase())}`,
  };
}

function usingService(
  get: (name: string) => Promise<{
    response: unknown;
    collectionUri: string;
    objectUri: string;
  }>,
) {
  return {
    client: { services: { ktdDocuments: { get } } },
  } as unknown as AdkContext;
}

describe('knowledge transfer document registration', () => {
  it('registers SKTD without inventing a static public endpoint', () => {
    expect(getKindForType('SKTD')).toBe('KtdDocument');
    expect(resolveType('SKTD')?.constructor).toBe(AdkKtdDocument);
    expect(
      getObjectUri('SKTD', '/sap/bc/adt/discovered/ktd/documents/zkt_demo'),
    ).toBeUndefined();
  });
});

describe('knowledge transfer document load', () => {
  it('parses the sktd:docu document into evidenced repository metadata', async () => {
    const get = vi.fn(async (name: string) => {
      expect(name).toBe('ZKT_DEMO_DOC');
      return readResult();
    });
    const object = new AdkKtdDocument(usingService(get), 'ZKT_DEMO_DOC');
    await object.load();

    expect(get).toHaveBeenCalledOnce();
    expect(object.objectUri).toBe(`${COLLECTION_URI}/zkt_demo_doc`);
    expect(object.metadataSnapshot()).toMatchObject({
      name: 'ZKT_DEMO_DOC',
      type: 'SKTD',
      description: 'Demo knowledge transfer document',
      language: 'EN',
      masterLanguage: 'EN',
      responsible: 'TESTUSER',
      masterSystem: 'MCK',
      abapLanguageVersion: 'standard',
      packageRef: { name: 'ZDEMO_PACKAGE' },
    });
    expect(object.package).toBe('ZDEMO_PACKAGE');
    expect(object.refObjectUri).toBe('/sap/bc/adt/oo/classes/zcl_demo_subject');
    expect(object.refObjectDescription).toBe('Demo subject class');
    expect(object.elements).toEqual([
      {
        id: 'ROOT',
        displayName: undefined,
        objectReference: {
          uri: '/sap/bc/adt/oo/classes/zcl_demo_subject',
          type: 'CLAS/OC',
          name: 'ZCL_DEMO_SUBJECT',
        },
        parent: undefined,
        shortText: 'RGVtbw==',
      },
    ]);
    expect(object.instructions).toEqual([
      { instructionId: 'INTRO', instructionText: 'Read the class first' },
    ]);
  });

  it('rejects a response whose identity does not match the requested name', async () => {
    const xml = ktdDocumentXml.replace(
      'adtcore:name="ZKT_DEMO_DOC"',
      'adtcore:name="ZKT_OTHER_DOC"',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkKtdDocument(usingService(get), 'ZKT_DEMO_DOC');
    await expect(object.load()).rejects.toThrow(
      'ADT knowledge transfer document returned incomplete or mismatched metadata',
    );
  });

  it('rejects a response whose main type is not SKTD', async () => {
    const xml = ktdDocumentXml.replace(
      'adtcore:type="SKTD"',
      'adtcore:type="SRVB/SVB"',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkKtdDocument(usingService(get), 'ZKT_DEMO_DOC');
    await expect(object.load()).rejects.toThrow(
      'ADT knowledge transfer document returned incomplete or mismatched metadata',
    );
  });

  it('keeps discovery-mediated URI availability fail-closed before load', () => {
    const object = new AdkKtdDocument(usingService(vi.fn()), 'ZKT_DEMO_DOC');
    expect(() => object.objectUri).toThrow(
      /URI is discovery-dependent and is available only after load/,
    );
  });
});

describe('knowledge transfer document failure classification', () => {
  it('maps missing discovery resolution to OBJECT_TYPE_UNSUPPORTED', () => {
    const failure = Object.assign(new Error('discovery collection missing'), {
      code: 'SKTD_DISCOVERY_COLLECTION_MISSING',
    });
    expect(classifyMetadataLoadFailure(failure)).toEqual({
      code: 'OBJECT_TYPE_UNSUPPORTED',
      detail: 'SKTD_DISCOVERY_COLLECTION_MISSING',
    });
  });

  it('maps ambiguous discovery resolution to OBJECT_TYPE_UNSUPPORTED', () => {
    const failure = Object.assign(new Error('ambiguous discovery'), {
      code: 'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(classifyMetadataLoadFailure(failure)).toEqual({
      code: 'OBJECT_TYPE_UNSUPPORTED',
      detail: 'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
  });

  it('maps unsafe discovery hrefs to OBJECT_TYPE_UNSUPPORTED', () => {
    const failure = Object.assign(new Error('unsafe href'), {
      code: 'SKTD_DISCOVERY_HREF_UNSAFE',
    });
    expect(classifyMetadataLoadFailure(failure)).toEqual({
      code: 'OBJECT_TYPE_UNSUPPORTED',
      detail: 'SKTD_DISCOVERY_HREF_UNSAFE',
    });
  });

  it('maps invalid object names to OBJECT_TYPE_UNSUPPORTED', () => {
    const failure = Object.assign(new Error('bad name'), {
      code: 'SKTD_OBJECT_NAME_INVALID',
    });
    expect(classifyMetadataLoadFailure(failure)).toEqual({
      code: 'OBJECT_TYPE_UNSUPPORTED',
      detail: 'SKTD_OBJECT_NAME_INVALID',
    });
  });

  it('walks the cause chain for HTTP 404 and 5xx statuses', () => {
    const notFound = Object.assign(new Error('not found'), { status: 404 });
    expect(classifyMetadataLoadFailure(notFound).code).toBe(
      'OBJECT_METADATA_NOT_FOUND',
    );
    const serverError = Object.assign(new Error('boom'), { status: 500 });
    expect(classifyMetadataLoadFailure(serverError)).toEqual({
      code: 'OBJECT_METADATA_HTTP_ERROR',
      detail: 'HTTP 500',
    });
  });

  it('maps transport-level aborts to OBJECT_METADATA_TRANSPORT_ERROR', () => {
    const abort = Object.assign(new Error('aborted'), {
      code: 'UND_ERR_ABORTED',
    });
    expect(classifyMetadataLoadFailure(abort)).toEqual({
      code: 'OBJECT_METADATA_TRANSPORT_ERROR',
      detail: 'UND_ERR_ABORTED',
    });
  });
});
