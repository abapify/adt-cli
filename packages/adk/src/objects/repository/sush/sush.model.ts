import type { AuthorizationDefaultPayload } from '../../../base/adt';
import { AuthorizationDefault } from '../../../base/kinds';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

/**
 * One USOBX-style check-indicator row for an authorization default.
 *
 * `name`/`type` carry the SU22 service identity evidenced once per SUSH
 * document (`content.name`/`content.type`); `object` is the authorization
 * object and `okFlag` its evidenced check flag.
 */
export interface AuthorizationDefaultCheckFlagRow {
  name?: string;
  type?: string;
  object?: string;
  okFlag?: string;
}

/** One USOBT-style default-value row for an authorization default. */
export interface AuthorizationDefaultValueRow {
  name?: string;
  type?: string;
  object?: string;
  field?: string;
  low?: string;
  high?: string;
}

/**
 * Stable repository metadata for an authorization default (SUSH).
 *
 * Only metadata evidenced by the ADT response is represented. The wire
 * schema's editing payload (proposal status, maintenance status, field value
 * strings) and the abapGit hash-key reconstruction (USOBHASH) are not part of
 * this repository model.
 */
export interface AuthorizationDefaultData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  displayName?: string;
  service?: string;
  serviceType?: string;
  usobx?: AuthorizationDefaultCheckFlagRow[];
  usobt?: AuthorizationDefaultValueRow[];
  links?: unknown[];
}

type AuthorizationDefaultWire = AuthorizationDefaultPayload;
type SushContentWire = AuthorizationDefaultWire['content'];
type SushAuthObjectWire = NonNullable<
  SushContentWire['authObjects']['authObject']
>[number];
type SushAuthFieldWire = NonNullable<
  SushAuthObjectWire['authFields']['authField']
>[number];
type SushDefaultValueWire = NonNullable<
  SushAuthFieldWire['authDefaultValues']['authDefaultValue']
>[number];

/** Service identity evidence shared by every USOBX/USOBT row. */
interface ServiceIdentityFields {
  name?: string;
  type?: string;
}

function compactDefined<T extends object>(values: T): Partial<T> {
  const entries = Object.entries(values).filter(
    ([, value]) => value !== undefined,
  );
  return Object.fromEntries(entries) as Partial<T>;
}

function isPresent(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** SUSH hash keys are 30 hex characters plus the HT/HS hash type suffix. */
function isHashKeyName(name: string): boolean {
  return /^[0-9A-F]{30}(HT|HS)$/.test(name.toUpperCase());
}

/** Reconstruct the classic 30+2 CTS key from the content service identity. */
function reconstructedKeyName(
  contentName: string,
  contentType: string,
): string {
  return `${contentName.padEnd(30, ' ')}${contentType}`.toUpperCase();
}

/**
 * Prove the response describes the requested SUSH key.
 *
 * SAP may return `adtcore:name` as the full 32-character key (padded classic
 * or hash) or unpadded while `<sush:content>` carries the 30+2 parts. Either
 * the exact response name or a content-part reconstruction proves identity;
 * content parts must never contradict a non-hash key.
 */
/**
 * The exact-response-name path: a hash key proves itself by its shape; a
 * classic padded key must not carry a content part contradicting the key's
 * 30+2 halves — a part naming a different service would otherwise slip
 * through while the USOBX/USOBT rows carry its foreign identity.
 */
function exactNameIdentityProven(
  expected: string,
  contentName: string | undefined,
  contentType: string | undefined,
): boolean {
  if (isHashKeyName(expected)) return true;
  if (
    isPresent(contentType) &&
    contentType.toUpperCase() !== expected.slice(30)
  ) {
    return false;
  }
  return (
    !isPresent(contentName) ||
    contentName.trim().toUpperCase() ===
      expected.slice(0, 30).trimEnd().toUpperCase()
  );
}

function hasProvenSushIdentity(
  object: AuthorizationDefaultWire,
  expectedName: string,
): boolean {
  const expected = expectedName.toUpperCase();
  const responseName = (object.name ?? '').toUpperCase();
  const contentName = object.content.name;
  const contentType = object.content.type;
  if (responseName !== expected) {
    // The unpadded form needs both content parts to reconstruct the key.
    if (!isPresent(contentName) || !isPresent(contentType)) return false;
    return (
      responseName === contentName.toUpperCase() &&
      reconstructedKeyName(contentName, contentType) === expected
    );
  }
  return exactNameIdentityProven(expected, contentName, contentType);
}

function hasValidAuthorizationDefaultMetadata(
  object: AuthorizationDefaultWire,
  expectedName: string,
): boolean {
  return [
    () => hasProvenSushIdentity(object, expectedName),
    () => object.type?.split('/')[0] === 'SUSH',
    () => isPresent(object.language),
    () => isPresent(object.masterLanguage),
    () => isPresent(object.packageRef?.name),
    () =>
      (object.content.authObjects.authObject ?? []).every((authObject) =>
        isPresent(authObject.objectName),
      ),
  ].every((isValid) => isValid());
}

function serviceIdentityRowFields(
  object: AuthorizationDefaultWire,
): ServiceIdentityFields {
  return {
    ...(isPresent(object.content.name) ? { name: object.content.name } : {}),
    ...(isPresent(object.content.type) ? { type: object.content.type } : {}),
  };
}

function toCheckFlagRow(
  identity: ServiceIdentityFields,
  authObject: SushAuthObjectWire,
): AuthorizationDefaultCheckFlagRow {
  return {
    ...identity,
    ...(isPresent(authObject.objectName)
      ? { object: authObject.objectName }
      : {}),
    ...(isPresent(authObject.checkFlag)
      ? { okFlag: authObject.checkFlag }
      : {}),
  };
}

function toDefaultValueRow(
  identity: ServiceIdentityFields,
  authObject: SushAuthObjectWire,
  authField: SushAuthFieldWire,
  value: SushDefaultValueWire,
): AuthorizationDefaultValueRow {
  // Each default-value row is named by its own sush:fieldName evidence; the
  // enclosing authField fieldName is only the fallback when a value carries
  // none (blank or absent), never an override.
  const field = isPresent(value.fieldName)
    ? value.fieldName
    : authField.fieldName;
  return {
    ...identity,
    ...(isPresent(authObject.objectName)
      ? { object: authObject.objectName }
      : {}),
    ...(isPresent(field) ? { field } : {}),
    ...(isPresent(value.low) ? { low: value.low } : {}),
    ...(isPresent(value.high) ? { high: value.high } : {}),
  };
}

function checkFlagRows(
  object: AuthorizationDefaultWire,
): AuthorizationDefaultCheckFlagRow[] | undefined {
  const objects = object.content.authObjects.authObject ?? [];
  if (objects.length === 0) return undefined;
  const identity = serviceIdentityRowFields(object);
  return objects.map((authObject) => toCheckFlagRow(identity, authObject));
}

function defaultValueRows(
  object: AuthorizationDefaultWire,
): AuthorizationDefaultValueRow[] | undefined {
  const objects = object.content.authObjects.authObject ?? [];
  const identity = serviceIdentityRowFields(object);
  const rows = objects.flatMap((authObject) =>
    (authObject.authFields.authField ?? []).flatMap((authField) =>
      (authField.authDefaultValues.authDefaultValue ?? []).map((value) =>
        toDefaultValueRow(identity, authObject, authField, value),
      ),
    ),
  );
  return rows.length > 0 ? rows : undefined;
}

function optionalAuthorizationDefaultMetadata(
  object: AuthorizationDefaultWire,
): Partial<AuthorizationDefaultData> {
  const abapLanguageVersion = isPresent(object.content.abapLanguageVersion)
    ? object.content.abapLanguageVersion
    : object.abapLanguageVersion;
  return compactDefined({
    description: object.description,
    responsible: object.responsible,
    masterSystem: object.masterSystem,
    abapLanguageVersion: isPresent(abapLanguageVersion)
      ? abapLanguageVersion
      : undefined,
    displayName: isPresent(object.content.displayName)
      ? object.content.displayName
      : undefined,
    service: isPresent(object.content.service)
      ? object.content.service
      : undefined,
    serviceType: isPresent(object.content.serviceType)
      ? object.content.serviceType
      : undefined,
    usobx: checkFlagRows(object),
    usobt: defaultValueRows(object),
    links: object.link,
  });
}

function toAuthorizationDefaultData(
  object: AuthorizationDefaultWire,
  expectedName: string,
): AuthorizationDefaultData {
  if (!hasValidAuthorizationDefaultMetadata(object, expectedName)) {
    throw new Error(
      'ADT authorization default returned incomplete or mismatched metadata',
    );
  }

  return {
    name: expectedName.toUpperCase(),
    type: object.type,
    language: object.language ?? '',
    masterLanguage: object.masterLanguage ?? '',
    packageRef: { name: object.packageRef?.name ?? '' },
    ...optionalAuthorizationDefaultMetadata(object),
  };
}

/** Read-only ADK model for authorization defaults (SUSH). */
export class AdkAuthorizationDefault extends AdkReadOnlyDiscoveryObject<
  typeof AuthorizationDefault,
  AuthorizationDefaultData
> {
  static readonly kind = AuthorizationDefault;
  readonly kind = AdkAuthorizationDefault.kind;

  protected readonly objectTypeLabel = 'Authorization default';

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.authorizationDefaults.get(
      this.name,
    );
    if (!('sush' in result.response)) {
      throw new Error('ADT authorization default response has no sush root');
    }
    const data = toAuthorizationDefaultData(result.response.sush, this.name);
    this.setData(data);
    this.markObjectUriResolved(result.objectUri);
    return this;
  }
}

registerObjectType('SUSH', AuthorizationDefault, AdkAuthorizationDefault);
