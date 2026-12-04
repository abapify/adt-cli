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

function isPresent(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function authFieldNames(object: AuthorizationObjectWire): string[] | undefined {
  const authField = object.content.authFields.authField;
  const fields = Array.isArray(authField)
    ? authField
    : authField
      ? [authField]
      : [];
  const names = fields.map((field) => field.name);
  if (names.some((name) => !isPresent(name))) return undefined;
  return names;
}

function hasValidAuthorizationObjectMetadata(
  object: AuthorizationObjectWire,
  expectedName: string,
  fields: readonly string[] | undefined,
): boolean {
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
  object: AuthorizationObjectWire,
  expectedName: string,
): AuthorizationObjectData {
  const fields = authFieldNames(object);
  if (!hasValidAuthorizationObjectMetadata(object, expectedName, fields)) {
    throw new Error(
      'ADT authorization object returned incomplete or mismatched metadata',
    );
  }

  return {
    name: object.name,
    type: object.type,
    ...(object.description !== undefined
      ? { description: object.description }
      : {}),
    language: object.language ?? '',
    masterLanguage: object.masterLanguage ?? '',
    ...(object.responsible !== undefined
      ? { responsible: object.responsible }
      : {}),
    ...(object.masterSystem !== undefined
      ? { masterSystem: object.masterSystem }
      : {}),
    ...(object.abapLanguageVersion !== undefined
      ? { abapLanguageVersion: object.abapLanguageVersion }
      : {}),
    packageRef: { name: object.packageRef?.name ?? '' },
    authClass: object.content.objectClassName,
    ...(fields && fields.length > 0 ? { fields: [...fields] } : {}),
    ...(object.link ? { links: object.link } : {}),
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
    const data = toAuthorizationObjectData(result.response.suso, this.name);
    this.setData(data);
    this.resolvedObjectUri = result.objectUri;
    return this;
  }
}

registerObjectType('SUSO', AuthorizationObject, AdkAuthorizationObject);
