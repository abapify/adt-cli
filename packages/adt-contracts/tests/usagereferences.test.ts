import { describe, expect, it } from 'vitest';
import {
  buildUsageReferenceRequestXml,
  buildUsageReferenceRequestXmlWithoutScope,
  buildUsageScopeRequestXml,
} from '../src/adt/repository/informationsystem/usagereferences';

const SCOPE_RESULT_XML = `<?xml version="1.0" encoding="utf-8" ?>
<usagereferences:usageScopeResult
  xmlns:usagereferences="http://www.sap.com/adt/ris/usageReferences"
>
  <usagereferences:payload>MOCK_SCOPE_PAYLOAD_BLOB</usagereferences:payload>
</usagereferences:usageScopeResult>`;

describe('usageReferences request builders', () => {
  it('builds the step-1 scope request', () => {
    const xml = buildUsageScopeRequestXml();
    expect(xml).toContain('usagereferences:usageScopeRequest');
    expect(xml).toContain('usagereferences:affectedObjects');
  });

  it('wraps the scope result for the step-2 search without perturbing the payload', () => {
    const xml = buildUsageReferenceRequestXml(SCOPE_RESULT_XML);
    expect(xml).toContain('usagereferences:usageReferenceRequest');
    expect(xml).toContain('usagereferences:scope');
    expect(xml).not.toContain('usageScopeResult');
    expect(xml).toContain('MOCK_SCOPE_PAYLOAD_BLOB');
  });

  it('re-tags a camelCase-prefixed scope result by local name only', () => {
    const camelCaseScopeXml = `<?xml version="1.0" encoding="utf-8" ?>
<usageReferences:usageScopeResult
  xmlns:usageReferences="http://www.sap.com/adt/ris/usageReferences"
>
  <usageReferences:payload>MOCK_SCOPE_PAYLOAD_BLOB</usageReferences:payload>
</usageReferences:usageScopeResult>`;

    const xml = buildUsageReferenceRequestXml(camelCaseScopeXml);
    // The camelCase prefix (and its xmlns declaration on the retained
    // root) is preserved; only the local name becomes `scope`.
    expect(xml).toContain('usageReferences:scope');
    expect(xml).not.toContain('usageScopeResult');
    expect(xml).toContain('MOCK_SCOPE_PAYLOAD_BLOB');
  });

  it('re-tags a prefix-less scope result under the usagereferences prefix', () => {
    const prefixlessScopeXml = `<?xml version="1.0" encoding="utf-8" ?>
<usageScopeResult>
  <payload>MOCK_SCOPE_PAYLOAD_BLOB</payload>
</usageScopeResult>`;

    const xml = buildUsageReferenceRequestXml(prefixlessScopeXml);
    expect(xml).toContain('usagereferences:scope');
    expect(xml).not.toContain('usageScopeResult');
    expect(xml).toContain('MOCK_SCOPE_PAYLOAD_BLOB');
  });

  it('builds the direct 1-step search request without a scope element', () => {
    const xml = buildUsageReferenceRequestXmlWithoutScope();
    expect(xml).toContain('usagereferences:usageReferenceRequest');
    expect(xml).toContain('usagereferences:affectedObjects');
    expect(xml).not.toContain('usagereferences:scope');
    expect(xml).not.toContain('usageScopeResult');
    expect(xml).toContain('</usagereferences:usageReferenceRequest>');
  });
});
