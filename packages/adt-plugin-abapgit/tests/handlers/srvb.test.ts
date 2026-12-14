/**
 * SRVB abapGit handler tests
 *
 * SRVB is metadata-only — unlike BDEF/SRVD there is no source text.
 * Validates that:
 *  - handler is registered for 'SRVB'
 *  - serialize produces a single `<name>.srvb.xml` file (no source)
 *  - fromAbapGit round-trips SKEY/NAME → ADK data
 *  - the XML contains SKEY + BINDING blocks
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { getHandler } from '../../src/lib/handlers/base.ts';
// Importing the object index triggers auto-registration of all handlers.
import '../../src/lib/handlers/objects/index.ts';

/** Negative AFF binding-evidence rows: srvb-v1.json required fields fail closed. */
const AFF_BINDING_FAILURES: readonly (readonly [
  string,
  Record<string, unknown>,
])[] = [
  [
    'missing binding type',
    { name: 'ZUI_DEMO_BINDING', bindingTypeCategory: 'ui' },
  ],
  [
    'blank binding type',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: '   ',
      bindingTypeCategory: 'ui',
    },
  ],
  [
    'oversized binding type',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: 'ODATA_V4_BINDING_TYPE_WAY_TOO_LONG',
      bindingTypeCategory: 'ui',
    },
  ],
  [
    'unmappable binding category',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: 'INA',
      bindingTypeCategory: 'ina',
    },
  ],
  [
    'unsupported abap language version',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: 'odataV4',
      bindingTypeCategory: 'ui',
      abapLanguageVersion: 'X',
    },
  ],
  [
    'one-character unmappable original language',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: 'odataV4',
      bindingTypeCategory: 'ui',
      masterLanguage: 'Z',
    },
  ],
  [
    'oversized description',
    {
      name: 'ZUI_DEMO_BINDING',
      bindingType: 'odataV4',
      bindingTypeCategory: 'ui',
      description: 'D'.repeat(61),
    },
  ],
];

/** Negative AFF services rows: incomplete or out-of-range evidence fails closed. */
const AFF_SERVICES_FAILURES: readonly (readonly [string, unknown])[] = [
  ['service name missing', { versions: [] }],
  [
    'service name oversized',
    {
      name: 'Z_SERVICE_NAME_THAT_IS_MUCH_TOO_LONG_FOR_AFF_SCHEMA',
      versions: [],
    },
  ],
  ['service versions missing', { name: 'ZUI_DEMO_O4' }],
  [
    'service version missing serviceDefinition',
    { name: 'ZUI_DEMO_O4', versions: [{ serviceVersion: '0001' }] },
  ],
  [
    'service version missing serviceVersion',
    { name: 'ZUI_DEMO_O4', versions: [{ serviceDefinition: 'ZUI_DEMO_SRVD' }] },
  ],
  [
    'oversized serviceVersion',
    {
      name: 'ZUI_DEMO_O4',
      versions: [
        { serviceVersion: 'X'.repeat(25), serviceDefinition: 'ZUI_DEMO_SRVD' },
      ],
    },
  ],
  [
    'oversized serviceDefinition',
    {
      name: 'ZUI_DEMO_O4',
      versions: [{ serviceVersion: '0001', serviceDefinition: 'Z'.repeat(31) }],
    },
  ],
  [
    'non-numeric serviceBuildVersion',
    {
      name: 'ZUI_DEMO_O4',
      versions: [
        {
          serviceVersion: '0001',
          serviceBuildVersion: 'abc',
          serviceDefinition: 'ZUI_DEMO_SRVD',
        },
      ],
    },
  ],
  [
    'oversized serviceBuildVersion',
    {
      name: 'ZUI_DEMO_O4',
      versions: [
        {
          serviceVersion: '0001',
          serviceBuildVersion: '12345678901',
          serviceDefinition: 'ZUI_DEMO_SRVD',
        },
      ],
    },
  ],
  [
    'incomplete wire content row',
    {
      name: 'ZUI_DEMO_O4',
      content: [{ version: '0001' }],
    },
  ],
];

describe('SRVB abapGit handler', () => {
  it('is registered for type "SRVB"', () => {
    const handler = getHandler('SRVB');
    assert.ok(handler, 'Expected SRVB handler to be registered');
    assert.strictEqual(handler!.type, 'SRVB');
    assert.strictEqual(handler!.fileExtension, 'srvb');
  });

  it('serialize produces a single .srvb.xml file (metadata-only)', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const mockSrvb = { name: 'ZUI_MOCK_SRVB' };

    const files = await handler!.serialize(mockSrvb as any);
    const paths = files.map((f) => f.path);

    assert.deepStrictEqual(paths, ['zui_mock_srvb.srvb.xml']);

    const xml = files[0]?.content;
    assert.ok(xml?.includes('<abapGit'));
    assert.ok(xml?.includes('SKEY'));
    assert.ok(xml?.includes('BINDING'));
    assert.ok(xml?.includes('ZUI_MOCK_SRVB'));
  });

  it('fromAbapGit maps SKEY.NAME to ADK data', () => {
    const handler = getHandler('SRVB');
    assert.ok(handler?.fromAbapGit, 'Expected fromAbapGit to be defined');

    const data = handler!.fromAbapGit!({
      SKEY: { TYPE: 'SRVB', NAME: 'zui_round' },
    } as any);

    assert.strictEqual(data.name, 'ZUI_ROUND');
  });

  it('serializes evidenced binding type/version/category without fabricating OData V4', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize({
      name: 'ZUI_DEMO_BINDING',
      binding: { type: 'odataV2', version: '2', category: 'web_api' },
    } as any);
    const xml = files[0]?.content;

    assert.ok(xml?.includes('<TYPE>odataV2</TYPE>'));
    assert.ok(xml?.includes('<VERSION>2</VERSION>'));
    assert.ok(xml?.includes('<CATEGORY>web_api</CATEGORY>'));
    assert.ok(!xml?.includes('odataV4'));
    assert.ok(!xml?.includes('odata_v4_ui'));
  });

  it('keeps BINDING evidence-free when the binding document carries none', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize({ name: 'ZUI_DEMO_BINDING' } as any);
    const xml = files[0]?.content;

    assert.ok(xml?.includes('BINDING'));
    assert.ok(!xml?.includes('odataV4'));
    assert.ok(!xml?.includes('odata_v4_ui'));
  });

  it('preserves binding metadata through fromAbapGit', () => {
    const handler = getHandler('SRVB');
    assert.ok(handler?.fromAbapGit);

    const data = handler!.fromAbapGit!({
      SKEY: { TYPE: 'SRVB', NAME: 'ZUI_DEMO_BINDING' },
      BINDING: { TYPE: 'odataV2', VERSION: '2', CATEGORY: 'web_api' },
    } as any);

    assert.strictEqual(data.bindingType, 'odataV2');
    assert.strictEqual((data as any).bindingVersion, '2');
    assert.strictEqual(data.bindingTypeCategory, 'web_api');
  });

  it('round-trips AFF JSON through fromAffJson from top-level srvb-v1 fields', () => {
    const handler = getHandler('SRVB');
    assert.ok(handler?.fromAffJson);

    const data = handler!.fromAffJson!({
      formatVersion: '1',
      header: {
        description: 'Demo binding',
        originalLanguage: 'en',
        abapLanguageVersion: 'standard',
      },
      bindingType: 'odataV4',
      bindingTypeCategory: 'ui',
      services: [
        {
          name: 'ZUI_DEMO_O4',
          versions: [
            { serviceVersion: '0001', serviceDefinition: 'ZUI_DEMO_SRVD' },
          ],
        },
      ],
    } as any);

    assert.strictEqual(data.description, 'Demo binding');
    assert.strictEqual(data.originalLanguage, 'en');
    assert.strictEqual(data.abapLanguageVersion, 'standard');
    assert.strictEqual(data.bindingType, 'odataV4');
    assert.strictEqual(data.bindingTypeCategory, 'ui');
    assert.deepEqual(data.services, [
      {
        name: 'ZUI_DEMO_O4',
        versions: [
          { serviceVersion: '0001', serviceDefinition: 'ZUI_DEMO_SRVD' },
        ],
      },
    ]);
  });

  it('accepts legacy nested binding JSON in fromAffJson for round-trip compatibility', () => {
    const handler = getHandler('SRVB');
    assert.ok(handler?.fromAffJson);

    const data = handler!.fromAffJson!({
      formatVersion: '1',
      header: { description: 'Legacy binding', originalLanguage: 'en' },
      binding: {
        bindingType: 'odataV2',
        bindingTypeCategory: 'webApi',
        services: [],
      },
    } as any);

    assert.strictEqual(data.bindingType, 'odataV2');
    assert.strictEqual(data.bindingTypeCategory, 'webApi');
    assert.deepEqual(data.services, []);
  });

  it('emits srvb-v1.json-conformant AFF JSON for a hydrated binding', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: 'ZUI_DEMO_BINDING',
        description: 'Demo binding',
        originalLanguage: 'en',
        abapLanguageVersion: 'standard',
        bindingType: 'odataV4',
        bindingTypeCategory: 'ui',
        services: [
          {
            name: 'ZUI_DEMO_O4',
            versions: [
              { serviceVersion: '0001', serviceDefinition: 'ZUI_DEMO_SRVD' },
            ],
          },
        ],
      } as any,
      { format: 'aff' } as any,
    );

    assert.deepEqual(
      files.map((file) => file.path),
      ['zui_demo_binding.srvb.json'],
    );
    const json = JSON.parse(files[0]!.content);
    const errors = validateAgainstSrvbV1(json);
    assert.deepEqual(errors, []);
    assert.strictEqual(json.formatVersion, '1');
    assert.strictEqual(json.bindingType, 'odataV4');
    assert.strictEqual(json.bindingTypeCategory, 'ui');
    assert.deepEqual(json.services, [
      {
        name: 'ZUI_DEMO_O4',
        versions: [
          { serviceVersion: '0001', serviceDefinition: 'ZUI_DEMO_SRVD' },
        ],
      },
    ]);
  });

  it('maps raw srvb:services wire entries into srvb-v1.json services', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: 'ZUI_DEMO_BINDING',
        description: 'Demo binding',
        originalLanguage: 'en',
        bindingType: 'odataV4',
        bindingTypeCategory: 'odata_v4_ui',
        services: [
          {
            name: 'ZUI_DEMO_O4',
            content: [
              {
                version: '0001',
                buildVersion: '7',
                releaseState: 'NOT_RELEASED',
                serviceDefinition: { name: 'ZUI_DEMO_SRVD' },
              },
            ],
          },
        ],
      } as any,
      { format: 'aff' } as any,
    );

    const json = JSON.parse(files[0]!.content);
    const errors = validateAgainstSrvbV1(json);
    assert.deepEqual(errors, []);
    assert.strictEqual(json.bindingTypeCategory, 'ui');
    assert.deepEqual(json.services, [
      {
        name: 'ZUI_DEMO_O4',
        versions: [
          {
            serviceVersion: '0001',
            serviceBuildVersion: '7',
            serviceDefinition: 'ZUI_DEMO_SRVD',
          },
        ],
      },
    ]);
  });

  it('maps the web API binding category onto the srvb-v1.json enum', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: 'ZKT_DEMO_WEBAPI',
        description: 'Web API binding',
        originalLanguage: 'en',
        bindingType: 'odataV2',
        bindingTypeCategory: 'odata_v2_web_api',
        services: [],
      } as any,
      { format: 'aff' } as any,
    );

    const json = JSON.parse(files[0]!.content);
    assert.deepEqual(validateAgainstSrvbV1(json), []);
    assert.strictEqual(json.bindingTypeCategory, 'webApi');
    assert.strictEqual(json.bindingType, 'odataV2');
  });

  it('encodes (ns)name AFF filenames for /NS/ namespaced SRVB bindings', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: '/NS/ZUI_DEMO_BINDING',
        description: 'Namespaced binding',
        originalLanguage: 'en',
        bindingType: 'odataV4',
        bindingTypeCategory: 'ui',
        services: [],
      } as any,
      { format: 'aff' } as any,
    );

    assert.deepEqual(
      files.map((file) => file.path),
      ['(ns)zui_demo_binding.srvb.json'],
    );
    const json = JSON.parse(files[0]!.content);
    assert.deepEqual(validateAgainstSrvbV1(json), []);
  });

  it('escapes #ns# legacy XML filenames for /NS/ namespaced SRVB bindings', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize({
      name: '/NS/ZUI_DEMO_BINDING',
      binding: { type: 'odataV4', version: '4', category: 'odata_v4_ui' },
    } as any);

    assert.deepEqual(
      files.map((file) => file.path),
      ['#ns#zui_demo_binding.srvb.xml'],
    );
    const xml = files[0]!.content;
    assert.ok(xml.includes('<TYPE>odataV4</TYPE>'));
  });

  it('serializes AFF from a { name, dataSync } snapshot shape', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: 'ZUI_DEMO_BINDING',
        dataSync: {
          description: 'Demo binding',
          masterLanguage: 'EN',
          binding: { type: 'odataV4', version: '4', category: 'ui' },
          services: [
            {
              name: 'ZUI_DEMO_O4',
              content: [
                {
                  version: '0001',
                  serviceDefinition: { name: 'ZUI_DEMO_SRVD' },
                },
              ],
            },
          ],
        },
      } as any,
      { format: 'aff' } as any,
    );

    assert.deepEqual(
      files.map((file) => file.path),
      ['zui_demo_binding.srvb.json'],
    );
    const json = JSON.parse(files[0]!.content);
    assert.deepEqual(validateAgainstSrvbV1(json), []);
    assert.strictEqual(json.header.description, 'Demo binding');
    assert.strictEqual(json.header.originalLanguage, 'en');
    assert.strictEqual(json.bindingType, 'odataV4');
    assert.strictEqual(json.bindingTypeCategory, 'ui');
    assert.deepEqual(json.services, [
      {
        name: 'ZUI_DEMO_O4',
        versions: [
          { serviceVersion: '0001', serviceDefinition: 'ZUI_DEMO_SRVD' },
        ],
      },
    ]);
  });

  it('trims whitespace-padded binding evidence and normalizes SAP language codes', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler);

    const files = await handler!.serialize(
      {
        name: 'ZUI_DEMO_BINDING',
        description: 'Demo binding',
        masterLanguage: 'E',
        binding: { type: ' odataV2 ', version: ' 2 ', category: ' web_api ' },
        services: [],
      } as any,
      { format: 'aff' } as any,
    );

    const json = JSON.parse(files[0]!.content);
    assert.deepEqual(validateAgainstSrvbV1(json), []);
    assert.strictEqual(json.bindingType, 'odataV2');
    assert.strictEqual(json.bindingTypeCategory, 'webApi');
    assert.strictEqual(json.header.originalLanguage, 'en');
  });

  it('round-trips bindingTypeCategory webApi from fromAffJson into AFF output', async () => {
    const handler = getHandler('SRVB');
    assert.ok(handler?.fromAffJson);

    const data = handler!.fromAffJson!({
      formatVersion: '1',
      header: { description: 'Web API binding', originalLanguage: 'en' },
      bindingType: 'odataV2',
      bindingTypeCategory: 'webApi',
      services: [],
    } as any);

    const files = await handler!.serialize(
      { ...data, name: 'ZKT_DEMO_WEBAPI' } as any,
      { format: 'aff' } as any,
    );

    const json = JSON.parse(files[0]!.content);
    assert.deepEqual(validateAgainstSrvbV1(json), []);
    assert.strictEqual(json.bindingTypeCategory, 'webApi');
    assert.strictEqual(json.bindingType, 'odataV2');
  });

  for (const [label, object] of AFF_BINDING_FAILURES) {
    it(`fails AFF closed on ${label}`, async () => {
      const handler = getHandler('SRVB');
      assert.ok(handler);

      await assert.rejects(
        handler!.serialize(object as any, { format: 'aff' } as any),
        (error: unknown) =>
          error instanceof Error &&
          'code' in error &&
          error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED',
      );
    });
  }

  for (const [label, services] of AFF_SERVICES_FAILURES) {
    it(`fails AFF closed on ${label}`, async () => {
      const handler = getHandler('SRVB');
      assert.ok(handler);

      await assert.rejects(
        handler!.serialize(
          {
            name: 'ZUI_DEMO_BINDING',
            bindingType: 'odataV4',
            bindingTypeCategory: 'ui',
            services,
          } as any,
          { format: 'aff' } as any,
        ),
        (error: unknown) =>
          error instanceof Error &&
          'code' in error &&
          error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED',
      );
    });
  }

  it('rejects non-empty explicit sources with FORMAT_SOURCE_COMPONENT_UNSUPPORTED', async () => {
    const { abapgitFormatPlugin } =
      await import('../../src/lib/format-plugin.ts');

    await assert.rejects(
      abapgitFormatPlugin.materialize!({
        object: { name: 'ZUI_DEMO_BINDING' },
        objectType: 'SRVB',
        packagePath: ['ZROOT'],
        sources: { main: 'SRVB has no source' },
      }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });
});

/**
 * Minimal structural validation of a parsed AFF document against the official
 * `srvb-v1.json` schema (required keys, additionalProperties: false, enums,
 * const, array items). Zero network — reads the abap-file-formats submodule.
 *
 * TODO(adt-ubun): the fixtures and these validator helpers use `any` because
 * the schema JSON is third-party submodule content and the AFF options are
 * structurally partial; type them with structural interfaces (coding
 * guidelines: no undocumented `any`).
 */
function validateAgainstSrvbV1(value: unknown): string[] {
  const schemaPath = fileURLToPath(
    new URL(
      '../../../../git_modules/abap-file-formats/file-formats/srvb/srvb-v1.json',
      import.meta.url,
    ),
  );
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Record<
    string,
    any
  >;
  const errors: string[] = [];
  validateNode(value, schema, '$', errors);
  return errors;
}

function validateNode(
  value: unknown,
  schema: any,
  path: string,
  errors: string[],
): void {
  if (validateConstOrEnumNode(value, schema, path, errors)) return;
  if (schema.type === 'object') {
    validateObjectNode(value, schema, path, errors);
    return;
  }
  if (schema.type === 'array') {
    validateArrayNode(value, schema, path, errors);
    return;
  }
  if (schema.type === 'string') {
    validateStringNode(value, schema, path, errors);
  }
}

/** Handle `const`/`enum` leaves; returns true when the node was handled. */
function validateConstOrEnumNode(
  value: unknown,
  schema: any,
  path: string,
  errors: string[],
): boolean {
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
    return true;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path}: ${JSON.stringify(value)} is not in the enum`);
    return true;
  }
  return false;
}

function validateObjectNode(
  value: unknown,
  schema: any,
  path: string,
  errors: string[],
): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(`${path}: expected object`);
    return;
  }
  const record = value as Record<string, unknown>;
  checkRequiredProperties(record, schema, path, errors);
  checkAdditionalProperties(record, schema, path, errors);
  const properties = schema.properties ?? {};
  for (const [key, sub] of Object.entries(properties)) {
    if (key in record) validateNode(record[key], sub, `${path}.${key}`, errors);
  }
}

function checkRequiredProperties(
  record: Record<string, unknown>,
  schema: any,
  path: string,
  errors: string[],
): void {
  for (const key of schema.required ?? []) {
    if (!(key in record)) errors.push(`${path}: missing required '${key}'`);
  }
}

function checkAdditionalProperties(
  record: Record<string, unknown>,
  schema: any,
  path: string,
  errors: string[],
): void {
  if (schema.additionalProperties !== false) return;
  const properties = schema.properties ?? {};
  for (const key of Object.keys(record)) {
    if (!(key in properties)) {
      errors.push(`${path}: additional property '${key}'`);
    }
  }
}

function validateArrayNode(
  value: unknown,
  schema: any,
  path: string,
  errors: string[],
): void {
  if (!Array.isArray(value)) {
    errors.push(`${path}: expected array`);
    return;
  }
  if (!schema.items) return;
  value.forEach((item, index) =>
    validateNode(item, schema.items, `${path}[${index}]`, errors),
  );
}

/**
 * The AFF schema files live in the third-party `abap-file-formats`
 * submodule, so their `pattern` values are never compiled into a RegExp:
 * known AFF patterns map to precompiled literals and unknown patterns are
 * reported as validation errors instead of being dynamically constructed.
 */
const KNOWN_AFF_STRING_PATTERNS: Readonly<Record<string, RegExp>> = {
  '^[0-9]+$': /^\d+$/,
};

function validateStringNode(
  value: unknown,
  schema: any,
  path: string,
  errors: string[],
): void {
  if (typeof value !== 'string') {
    errors.push(`${path}: expected string`);
    return;
  }
  if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
    errors.push(`${path}: shorter than minLength ${schema.minLength}`);
  }
  if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
    errors.push(`${path}: exceeds maxLength ${schema.maxLength}`);
  }
  if (schema.pattern !== undefined) {
    const knownPattern = KNOWN_AFF_STRING_PATTERNS[schema.pattern];
    if (knownPattern === undefined) {
      errors.push(`${path}: unrecognized schema pattern ${schema.pattern}`);
    } else if (!knownPattern.test(value)) {
      errors.push(`${path}: does not match pattern ${schema.pattern}`);
    }
  }
}
