import type { SetGetParameterResponse } from '../../../base/adt';
import { SetGetParameter } from '../../../base/kinds';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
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
export class AdkSetGetParameter extends AdkReadOnlyDiscoveryObject<
  typeof SetGetParameter,
  SetGetParameterData
> {
  static readonly kind = SetGetParameter;
  readonly kind = AdkSetGetParameter.kind;

  protected readonly objectTypeLabel = 'SET/GET parameter';

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.setGetParameters.get(
      this.name,
    );
    const data = toSetGetParameterData(
      result.response.setGetParameter,
      this.name,
    );
    this.setData(data);
    this.markObjectUriResolved(result.objectUri);
    return this;
  }
}

registerObjectType('PARA', SetGetParameter, AdkSetGetParameter);
