import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  UsageReferencesService,
  createUsageReferencesService,
  filterReferencesByPackagePrefixes,
  parseUsageReferencesResult,
} from '../src/services/usage-references';
import {
  createUsageReferencesService as publicCreateUsageReferencesService,
  filterReferencesByPackagePrefixes as publicFilterReferencesByPackagePrefixes,
  parseUsageReferencesResult as publicParseUsageReferencesResult,
} from '../src';

/**
 * Realistic `usageReferenceResult` XML modeled on the captured real-SAP
 * fixture (sanitized object names): root attributes carry the result count
 * and description, each `referencedObject` carries uri/parentUri/isResult/
 * usageInformation attributes plus an `adtObject` (name/type/responsible)
 * and an optional `packageRef` (packageName).
 */
const RESULT_XML = `<?xml version="1.0" encoding="utf-8" ?>
<usagereferences:usageReferenceResult
  xmlns:usagereferences="http://www.sap.com/adt/ris/usageReferences"
  xmlns:adtcore="http://www.sap.com/adt/core"
  numberOfResults="3"
  resultDescription="Where-Used List: ZCL_EXAMPLE (Class)"
  referencedObjectIdentifier=""
>
  <usagereferences:referencedObjects>
    <usagereferences:referencedObject
      uri="/sap/bc/adt/programs/programs/zprog_example"
      parentUri="/sap/bc/adt/packages/ztest_pkg"
      isResult="true"
      usageInformation="line 42"
    >
      <usagereferences:adtObject
        adtcore:responsible="DEVELOPER"
        adtcore:name="ZPROG_EXAMPLE"
        adtcore:type="PROG/P"
      >
        <adtcore:packageRef
          adtcore:uri="/sap/bc/adt/packages/ztest_pkg"
          adtcore:type="DEVC/K"
          adtcore:name="ZTEST_PKG"
        />
      </usagereferences:adtObject>
    </usagereferences:referencedObject>
    <usagereferences:referencedObject
      uri="/sap/bc/adt/functions/groups/sza0"
      parentUri="/sap/bc/adt/packages/szad"
      isResult="false"
    >
      <usagereferences:adtObject
        adtcore:responsible="SAP"
        adtcore:name="SZA0"
        adtcore:type="FUGR/F"
      >
        <adtcore:packageRef
          adtcore:uri="/sap/bc/adt/packages/szad"
          adtcore:type="DEVC/K"
          adtcore:name="SZAD"
        />
      </usagereferences:adtObject>
    </usagereferences:referencedObject>
    <usagereferences:referencedObject
      uri="/sap/bc/adt/oo/classes/zcl_consumer"
    >
      <usagereferences:adtObject
        adtcore:name="ZCL_CONSUMER"
        adtcore:type="CLAS/OC"
      />
    </usagereferences:referencedObject>
  </usagereferences:referencedObjects>
</usagereferences:usageReferenceResult>`;

const SCOPE_XML = `<?xml version="1.0" encoding="utf-8" ?>
<usagereferences:usageScopeResult
  xmlns:usagereferences="http://www.sap.com/adt/ris/usageReferences"
  localUsage="false"
>
  <usagereferences:objectIdentifier
    displayName="ZCL_EXAMPLE (Class)"
    globalType="CLAS/OC"
  />
  <usagereferences:payload>MOCK_SCOPE_PAYLOAD_BLOB</usagereferences:payload>
</usagereferences:usageScopeResult>`;

function clientDouble(searchXml: string) {
  const scopePost = vi.fn().mockResolvedValue(SCOPE_XML);
  const searchPost = vi.fn().mockResolvedValue(searchXml);
  const adt = {
    repository: {
      informationsystem: {
        usageReferences: {
          scope: { post: scopePost },
          search: { post: searchPost },
        },
      },
    },
  } as unknown as AdtClientType;
  return { adt, scopePost, searchPost };
}

describe('parseUsageReferencesResult', () => {
  it('extracts numberOfResults, description, and all reference fields', () => {
    const result = parseUsageReferencesResult(RESULT_XML);

    expect(result.numberOfResults).toBe('3');
    expect(result.description).toBe('Where-Used List: ZCL_EXAMPLE (Class)');
    expect(result.references).toHaveLength(3);

    const [program, group, consumer] = result.references;
    expect(program).toEqual({
      uri: '/sap/bc/adt/programs/programs/zprog_example',
      parentUri: '/sap/bc/adt/packages/ztest_pkg',
      name: 'ZPROG_EXAMPLE',
      type: 'PROG/P',
      packageName: 'ZTEST_PKG',
      responsible: 'DEVELOPER',
      isResult: 'true',
      usageInformation: 'line 42',
    });
    expect(group.packageName).toBe('SZAD');
    // A referencedObject without packageRef yields an undefined packageName.
    expect(consumer.packageName).toBeUndefined();
    expect(consumer.name).toBe('ZCL_CONSUMER');
  });

  it('caps references at maxResults and returns none for 0', () => {
    expect(parseUsageReferencesResult(RESULT_XML, 2).references).toHaveLength(
      2,
    );
    expect(parseUsageReferencesResult(RESULT_XML, 0).references).toEqual([]);
    // Still reports the server-side totals alongside the capped list.
    const capped = parseUsageReferencesResult(RESULT_XML, 1);
    expect(capped.numberOfResults).toBe('3');
    expect(capped.references).toHaveLength(1);
  });

  it('throws a RangeError on invalid maxResults', () => {
    expect(() => parseUsageReferencesResult(RESULT_XML, -1)).toThrow(
      RangeError,
    );
    expect(() => parseUsageReferencesResult(RESULT_XML, 1.5)).toThrow(
      RangeError,
    );
    expect(() => parseUsageReferencesResult(RESULT_XML, Number.NaN)).toThrow(
      RangeError,
    );
  });

  it('throws on malformed XML instead of reporting zero references', () => {
    expect(() =>
      parseUsageReferencesResult(
        '<usagereferences:usageReferenceResult xmlns:usagereferences="http://www.sap.com/adt/ris/usageReferences"><usagereferences:referencedObjects>',
      ),
    ).toThrow(/XML parse error/);
  });

  it('throws on empty XML input', () => {
    expect(() => parseUsageReferencesResult('')).toThrow(/XML parse error/);
  });

  it('throws on a well-formed document with an unexpected root element', () => {
    expect(() =>
      parseUsageReferencesResult(
        '<html><body>Service Unavailable</body></html>',
      ),
    ).toThrow(/usageReferenceResult/);
  });
});

describe('UsageReferencesService.findReferences', () => {
  it('runs the 2-step POST sequence and echoes the scope payload', async () => {
    const { adt, scopePost, searchPost } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    const result = await service.findReferences({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
    });

    expect(scopePost).toHaveBeenCalledOnce();
    expect(scopePost).toHaveBeenCalledWith(
      { uri: '/sap/bc/adt/oo/classes/zcl_example', version: 'active' },
      expect.stringContaining('usageScopeRequest'),
    );

    expect(searchPost).toHaveBeenCalledOnce();
    const [params, body] = searchPost.mock.calls[0] as [
      { uri: string; version?: string },
      string,
    ];
    expect(params).toEqual({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      version: 'active',
    });
    // The step-2 body wraps the step-1 scope result (re-tagged as <scope>)
    // without perturbing the opaque payload blob.
    expect(body).toContain('usageReferenceRequest');
    expect(body).toContain('usagereferences:affectedObjects');
    expect(body).toContain('usagereferences:scope');
    expect(body).not.toContain('usageScopeResult');
    expect(body).toContain('MOCK_SCOPE_PAYLOAD_BLOB');

    expect(result.numberOfResults).toBe('3');
    expect(result.references).toHaveLength(3);
  });

  it('respects an explicit version on both POSTs', async () => {
    const { adt, scopePost, searchPost } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    await service.findReferences({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      version: 'inactive',
    });

    expect(scopePost.mock.calls[0]?.[0]).toEqual({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      version: 'inactive',
    });
    expect(searchPost.mock.calls[0]?.[0]).toEqual({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      version: 'inactive',
    });
  });

  it('caps the parsed result at maxResults', async () => {
    const { adt, searchPost } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    const result = await service.findReferences({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      maxResults: 1,
    });

    expect(searchPost).toHaveBeenCalledOnce();
    expect(result.references).toHaveLength(1);
  });

  it('rejects unsafe URIs before any network call', async () => {
    const { adt, scopePost, searchPost } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    // The failure must be the usage-references-specific RangeError, not a
    // leaked SourceHistoryProtocolError from the reused source-history guard.
    await expect(
      service.findReferences({ uri: 'https://evil.example/sap/bc/adt/x' }),
    ).rejects.toThrow(RangeError);
    await expect(
      service.findReferences({ uri: '/sap/bc/adt/../etc/passwd' }),
    ).rejects.toThrow(
      'Usage-references URI must be a safe server-relative /sap/bc/adt/ path.',
    );
    expect(scopePost).not.toHaveBeenCalled();
    expect(searchPost).not.toHaveBeenCalled();
  });

  it('rejects malformed search responses instead of returning empty results', async () => {
    const { adt } = clientDouble('<usagereferences:usageReferenceResult');
    const service = createUsageReferencesService(adt);

    await expect(
      service.findReferences({ uri: '/sap/bc/adt/oo/classes/zcl_example' }),
    ).rejects.toThrow(/XML parse error/);
  });

  it('applies packagePrefixes before the maxResults cap', async () => {
    const { adt } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    // The first raw hit (ZTEST_PKG) is filtered out before the cap, so the
    // single capped slot goes to the first in-prefix reference. Capping
    // before filtering would instead have returned zero references.
    const result = await service.findReferences({
      uri: '/sap/bc/adt/oo/classes/zcl_example',
      packagePrefixes: ['SZAD'],
      maxResults: 1,
    });

    expect(result.references).toHaveLength(1);
    expect(result.references[0]?.packageName).toBe('SZAD');
  });

  it('rejects invalid maxResults before any network call', async () => {
    const { adt, scopePost, searchPost } = clientDouble(RESULT_XML);
    const service = createUsageReferencesService(adt);

    await expect(
      service.findReferences({
        uri: '/sap/bc/adt/oo/classes/zcl_example',
        maxResults: -5,
      }),
    ).rejects.toThrow(RangeError);
    await expect(
      service.findReferences({
        uri: '/sap/bc/adt/oo/classes/zcl_example',
        maxResults: Number.NaN,
      }),
    ).rejects.toThrow(RangeError);
    expect(scopePost).not.toHaveBeenCalled();
    expect(searchPost).not.toHaveBeenCalled();
  });
});

describe('filterReferencesByPackagePrefixes', () => {
  const references = parseUsageReferencesResult(RESULT_XML).references;
  const extra = {
    uri: '/sap/bc/adt/oo/classes/ycl_other',
    packageName: 'ycl_data',
  };

  it('filters custom Z*/Y* packages case-insensitively and preserves order', () => {
    const filtered = filterReferencesByPackagePrefixes(
      [...references, extra],
      ['z', 'Y'],
    );
    expect(filtered.map((ref) => ref.packageName)).toEqual([
      'ZTEST_PKG',
      'ycl_data',
    ]);
  });

  it('supports namespace prefixes and skips references without a package', () => {
    const namespaced = [
      { uri: '/x', packageName: ' /demo/obj ' },
      { uri: '/y', packageName: 'OTHER' },
      { uri: '/z' },
    ];
    const filtered = filterReferencesByPackagePrefixes(namespaced, ['/DEMO/']);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.packageName).toBe(' /demo/obj ');
  });

  it('ignores blank prefixes and returns everything unchanged for no filters', () => {
    expect(filterReferencesByPackagePrefixes(references, [])).toEqual(
      references,
    );
    expect(filterReferencesByPackagePrefixes(references, ['', '   '])).toEqual(
      references,
    );
  });
});

describe('public wiring', () => {
  it('exposes usageReferences on client.services', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });
    expect(client.services.usageReferences).toBeInstanceOf(
      UsageReferencesService,
    );
  });

  it('exports the service and helpers from the package root', async () => {
    const publicApi = await import('../src');
    expect('UsageReferencesService' in publicApi).toBe(true);
    expect('createUsageReferencesService' in publicApi).toBe(true);
    expect('parseUsageReferencesResult' in publicApi).toBe(true);
    expect('filterReferencesByPackagePrefixes' in publicApi).toBe(true);
    expect(publicCreateUsageReferencesService).toBeDefined();
    expect(publicParseUsageReferencesResult).toBeDefined();
    expect(publicFilterReferencesByPackagePrefixes).toBeDefined();
  });
});
