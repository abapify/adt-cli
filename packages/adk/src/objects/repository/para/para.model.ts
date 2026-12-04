import type { SetGetParameterResponse } from '../../../base/adt';
import { SetGetParameter } from '../../../base/kinds';
import { AdkMainObject, type SaveOptions } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

/**
 * Stable repository metadata for a SET/GET parameter.
 *
 * The wire schema also carries userValue/currentValue. Those are user/session
 * response state and are deliberately not part of this repository model.
 */
export interface SetGetParameterData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  links?: unknown[];
}

type SetGetParameterPayload = SetGetParameterResponse['setGetParameter'];

function isPresent(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasValidParameterMetadata(
  parameter: SetGetParameterPayload,
  expectedName: string,
): boolean {
  return [
    () => parameter.name?.toUpperCase() === expectedName.toUpperCase(),
    () => parameter.type?.split('/')[0] === 'PARA',
    () => isPresent(parameter.language),
    () => isPresent(parameter.masterLanguage),
    () => isPresent(parameter.packageRef?.name),
  ].every((isValid) => isValid());
}

function toSetGetParameterData(
  parameter: SetGetParameterPayload,
  expectedName: string,
): SetGetParameterData {
  if (!hasValidParameterMetadata(parameter, expectedName)) {
    throw new Error(
      'ADT SET/GET parameter returned incomplete or mismatched metadata',
    );
  }

  return {
    name: parameter.name,
    type: parameter.type,
    description: parameter.description,
    language: parameter.language ?? '',
    masterLanguage: parameter.masterLanguage ?? '',
    responsible: parameter.responsible,
    masterSystem: parameter.masterSystem,
    abapLanguageVersion: parameter.abapLanguageVersion,
    packageRef: { name: parameter.packageRef?.name ?? '' },
    ...(parameter.link ? { links: parameter.link } : {}),
  };
}

/** Read-only ADK model for SET/GET parameters (PARA). */
export class AdkSetGetParameter extends AdkMainObject<
  typeof SetGetParameter,
  SetGetParameterData
> {
  static readonly kind = SetGetParameter;
  readonly kind = AdkSetGetParameter.kind;

  private resolvedObjectUri?: string;

  /**
   * PARA's public object URI is owned by server discovery. It is exposed only
   * after a successful load proves and uses the resolved URI; before that,
   * returning a static path would repeat the previously guessed route.
   */
  get objectUri(): string {
    if (!this.resolvedObjectUri) {
      throw new Error(
        'SET/GET parameter object URI is discovery-dependent and is available only after load().',
      );
    }
    return this.resolvedObjectUri;
  }

  private readOnlyUnsupported(): Error {
    return new Error('SET/GET parameters are read-only in this slice.');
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
    const result = await this.ctx.client.services.setGetParameters.get(
      this.name,
    );
    const data = toSetGetParameterData(
      result.response.setGetParameter,
      this.name,
    );
    this.setData(data);
    this.resolvedObjectUri = result.objectUri;
    return this;
  }
}

registerObjectType('PARA', SetGetParameter, AdkSetGetParameter);
