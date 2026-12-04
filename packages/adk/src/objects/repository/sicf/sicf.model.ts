import type { HttpServicePayload } from '../../../base/adt';
import { IcfService } from '../../../base/kinds';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

/**
 * Stable repository metadata for an HTTP service backing a direct SICF row.
 *
 * Only metadata evidenced by the ADT response is represented. In particular,
 * no ICF authentication, additional handlers, or OTR text/use fields are
 * invented for abapGit. `name` remains the ADT/CTS object identity while
 * `icfName` is the ICF service leaf name used inside the abapGit payload.
 */
export interface HttpServiceData {
  name: string;
  type: string;
  description: string;
  language: string;
  masterLanguage?: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  icfName: string;
  icfParentGuid?: string;
  parent: string;
  url: string;
  handlerClass: string;
  handlerOrder: string;
  handlers: Array<{ handler: string; order: string }>;
  links?: unknown[];
}

type HttpServiceWire = HttpServicePayload;

interface HttpServiceEvidence {
  object: HttpServiceWire;
  expectedName: string;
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

function firstPresent(
  ...values: readonly (string | undefined)[]
): string | undefined {
  return values.find(isPresent);
}

function hasValidHttpServiceMetadata(input: HttpServiceEvidence): boolean {
  const { object, expectedName } = input;
  return [
    () => object.name?.toUpperCase() === expectedName.toUpperCase(),
    () => object.type?.split('/')[0] === 'HTTP',
    () => isPresent(object.packageRef?.name),
    () => isPresent(object.header_icf_name),
    () => isPresent(object.header_parent),
    () => isPresent(object.header_canonicalurl),
    () => isPresent(object.handler_servicehandler),
    () => isPresent(object.handler_serviceorder),
    () =>
      firstPresent(object.text_lang, object.language) !== undefined &&
      firstPresent(object.text_shorttext, object.description) !== undefined,
  ].every((isValid) => isValid());
}

function toHttpServiceData(input: HttpServiceEvidence): HttpServiceData {
  const { object } = input;
  if (!hasValidHttpServiceMetadata(input)) {
    throw new Error(
      'ADT HTTP service returned incomplete or mismatched metadata',
    );
  }

  const handler = object.handler_servicehandler ?? '';
  const order = object.handler_serviceorder ?? '';
  const optionalMetadata = compactDefined({
    masterLanguage: object.masterLanguage,
    responsible: object.responsible,
    masterSystem: object.masterSystem,
    abapLanguageVersion: object.abapLanguageVersion,
    icfParentGuid: object.header_icfparguid,
    links: object.link,
  });

  return {
    name: object.name,
    type: object.type,
    description: firstPresent(object.text_shorttext, object.description) ?? '',
    language: firstPresent(object.text_lang, object.language) ?? '',
    packageRef: { name: object.packageRef?.name ?? '' },
    icfName: object.header_icf_name ?? '',
    parent: object.header_parent ?? '',
    url: object.header_canonicalurl ?? '',
    handlerClass: handler,
    handlerOrder: order,
    handlers: [{ handler, order }],
    ...optionalMetadata,
  };
}

/** Read-only ADK model for HTTP services backing direct SICF rows. */
export class AdkIcfService extends AdkReadOnlyDiscoveryObject<
  typeof IcfService,
  HttpServiceData
> {
  static readonly kind = IcfService;
  readonly kind = AdkIcfService.kind;

  protected readonly objectTypeLabel = 'HTTP service';

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.httpServices.get(this.name);
    if (!('abap' in result.response)) {
      throw new Error('ADT HTTP service response has no abap root');
    }
    const data = toHttpServiceData({
      object: result.response.abap,
      expectedName: this.name,
    });
    this.setData(data);
    this.markObjectUriResolved(result.objectUri);
    return this;
  }
}

// `HTTP` is the ADT workbench type in the response. `SICF` is the direct CTS
// repository row type that this read-only slice resolves through that HTTP
// resource. Neither registration declares a static public endpoint.
registerObjectType('HTTP', IcfService, AdkIcfService);
registerObjectType('SICF', IcfService, AdkIcfService);
