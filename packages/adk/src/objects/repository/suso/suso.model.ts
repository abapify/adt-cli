import type { AuthorizationObjectPayload } from '../../../base/adt';
import { AuthorizationObject } from '../../../base/kinds';
import { AdkMainObject, type SaveOptions } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

/**
 * Stable repository metadata for an authorization object.
 *
 * Only metadata evidenced by the ADT response is represented. In particular,
 * no function-block or conversion fields are invented for abapGit.
 */
export interface AuthorizationObjectData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  authClass: string;
  fields?: string[];
  links?: unknown[];
}

type AuthorizationObjectWire = AuthorizationObjectPayload;

interface AuthorizationObjectEvidence {
  object: AuthorizationObjectWire;
  expectedName: string;
}

interface AuthorizationObjectValidationInput extends AuthorizationObjectEvidence {
  fields: readonly string[] | undefined;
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

function authFieldNames(object: AuthorizationObjectWire): string[] | undefined {
  const fields = object.content.authFields.authField ?? [];
  const names = fields.map((field) => field.name);
  if (names.some((name) => !isPresent(name))) return undefined;
  return names;
}

function hasValidAuthorizationObjectMetadata(
  input: AuthorizationObjectValidationInput,
): boolean {
  const { object, expectedName, fields } = input;
  return [
    () => object.name?.toUpperCase() === expectedName.toUpperCase(),
    () => object.type?.split('/')[0] === 'SUSO',
    () => isPresent(object.language),
    () => isPresent(object.masterLanguage),
    () => isPresent(object.packageRef?.name),
    () => isPresent(object.content.objectClassName),
    () => fields !== undefined,
  ].every((isValid) => isValid());
}

function toAuthorizationObjectData(
  input: AuthorizationObjectEvidence,
): AuthorizationObjectData {
  const { object, expectedName } = input;
  const fields = authFieldNames(object);
  if (!hasValidAuthorizationObjectMetadata({ object, expectedName, fields })) {
    throw new Error(
      'ADT authorization object returned incomplete or mismatched metadata',
    );
  }

  const optionalMetadata = compactDefined({
    description: object.description,
    responsible: object.responsible,
    masterSystem: object.masterSystem,
    abapLanguageVersion: object.abapLanguageVersion,
    fields: fields && fields.length > 0 ? [...fields] : undefined,
    links: object.link,
  });

  return {
    name: object.name,
    type: object.type,
    language: object.language ?? '',
    masterLanguage: object.masterLanguage ?? '',
    packageRef: { name: object.packageRef?.name ?? '' },
    authClass: object.content.objectClassName,
    ...optionalMetadata,
  };
}

/** Read-only ADK model for authorization objects (SUSO). */
export class AdkAuthorizationObject extends AdkMainObject<
  typeof AuthorizationObject,
  AuthorizationObjectData
> {
  static readonly kind = AuthorizationObject;
  readonly kind = AdkAuthorizationObject.kind;

  private resolvedObjectUri?: string;

  /**
   * SUSO's public object URI is owned by server discovery. It is exposed only
   * after a successful load proves and uses the resolved URI; before that,
   * returning a static path would invent an unsupported route.
   */
  get objectUri(): string {
    if (!this.resolvedObjectUri) {
      throw new Error(
        'Authorization object URI is discovery-dependent and is available only after load().',
      );
    }
    return this.resolvedObjectUri;
  }

  private readOnlyUnsupported(): Error {
    return new Error('Authorization objects are read-only in this slice.');
  }

  override async lock(): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async unlock(): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async save(): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async saveMainSource(
    _source: string,
    _options?: { lockHandle?: string; transport?: string },
  ): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async setSource(
    _sourcePath: string,
    _content: string,
    _options?: SaveOptions,
  ): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async activate(): Promise<never> {
    throw this.readOnlyUnsupported();
  }

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.authorizationObjects.get(
      this.name,
    );
    if (!('suso' in result.response)) {
      throw new Error('ADT authorization object response has no suso root');
    }
    const data = toAuthorizationObjectData({
      object: result.response.suso,
      expectedName: this.name,
    });
    this.setData(data);
    this.resolvedObjectUri = result.objectUri;
    return this;
  }
}

registerObjectType('SUSO', AuthorizationObject, AdkAuthorizationObject);
