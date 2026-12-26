/**
 * BAdI — Enhancement Implementation (ENHO/XHH) — RAP-era BAdI container.
 *
 * Write operations intentionally keep the pre-existing static enhoxhh contract
 * surface. Read-only metadata loading is discovery-mediated: the exact
 * `http://www.sap.com/wbobj/enhancements` / `enhoxhh` collection is resolved
 * first, and the loaded object URI is the discovery-resolved URI.
 */

import { getGlobalContext } from '../../../base/global-context';
import type { AdkContext } from '../../../base/context';
import type { BadiResponse } from '../../../base/adt';
import { toText } from '../../../base/fetch-utils';
import { asText } from '../../../base/text';
import { Badi } from '../../../base/kinds';
import { registerObjectType } from '../../../base/registry';
import {
  preloadedAdtMetadataEnvelope,
  preloadedObjectName,
} from '../../../base/preloaded-metadata';

/** Stable repository metadata for an ENHO/XHH BAdI implementation container. */
export interface BadiEnhancementImplementationData {
  name: string;
  type: string;
  /** Optional: ADT may return a missing or blank `adtcore:description`. */
  description?: string;
  language?: string;
  masterLanguage?: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  packageRef: { name: string };
  links?: unknown[];
}

type EnhancementImplementationPayload =
  BadiResponse['enhancementImplementation'];

function isPresent(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function compactDefined<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

function linksOf(
  payload: EnhancementImplementationPayload,
): unknown[] | undefined {
  const value = (payload as unknown as Record<string, unknown>)['link'];
  if (value === undefined || value === null) return undefined;
  return Array.isArray(value) ? [...value] : [value];
}

function invalidEnhancementImplementationMetadata(): never {
  throw new Error(
    'ADT enhancement implementation returned incomplete or mismatched ENHO/XHH metadata',
  );
}

/** A present but non-XHH subtype is a bounded classification, not an untyped
 * mismatch: the error carries `ENHO_SUBTYPE_UNSUPPORTED` so source-history
 * consumers can report it as a deterministic object-type boundary. */
function unsupportedEnhoSubtype(subtype: string): never {
  throw Object.assign(
    new Error(
      `ADT enhancement implementation returned unsupported subtype '${subtype}'; only ENHO/XHH is materialized.`,
    ),
    { code: 'ENHO_SUBTYPE_UNSUPPORTED' },
  );
}

function toEnhancementImplementationData(
  payload: EnhancementImplementationPayload,
  expectedName: string,
): BadiEnhancementImplementationData {
  if (!payload || payload.name?.toUpperCase() !== expectedName.toUpperCase()) {
    invalidEnhancementImplementationMetadata();
  }
  if (!isPresent(payload.type)) {
    invalidEnhancementImplementationMetadata();
  }
  if (payload.type !== 'ENHO/XHH') {
    unsupportedEnhoSubtype(payload.type);
  }
  if (!isPresent(payload.packageRef?.name)) {
    invalidEnhancementImplementationMetadata();
  }
  // `adtcore:description` is optional on ENHO/XHH: ADT may return a missing
  // or blank description, which serializes as an empty string instead of
  // failing the whole metadata load closed.
  const description = payload.description?.trim() ? payload.description : '';

  return {
    name: payload.name,
    type: payload.type,
    description,
    packageRef: { name: payload.packageRef.name },
    ...compactDefined({
      language: payload.language,
      masterLanguage: payload.masterLanguage,
      responsible: payload.responsible,
      masterSystem: payload.masterSystem,
      abapLanguageVersion: payload.abapLanguageVersion,
      links: linksOf(payload),
    }),
  };
}

export class AdkBadi {
  /** Static ADK kind marker. */
  static readonly kind = Badi;
  readonly kind = AdkBadi.kind;

  readonly name: string;
  protected readonly ctx: AdkContext;
  private _description?: string;
  private _package?: string;
  private _data?: BadiEnhancementImplementationData;
  private discoveredObjectUri?: string;
  private loadSequence = 0;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }

    // Only the ADT `enhancementImplementation` envelope is validated loaded
    // metadata. Flat abapGit enhancement data remains deserialization input:
    // it may establish the object identity, but it must not populate the
    // typed loaded state because its fields only partially overlap the ADT
    // metadata document.
    const preloaded = preloadedAdtMetadataEnvelope(nameOrData, [
      'enhancementImplementation',
    ]);
    this.name = asText(
      preloadedObjectName(nameOrData, preloaded?.document),
    ).toUpperCase();
    if (!preloaded) return;

    const data = toEnhancementImplementationData(
      preloaded.document as EnhancementImplementationPayload,
      this.name,
    );
    this._data = data;
    this._description = data.description;
    this._package = data.packageRef.name;
  }

  /**
   * ADT URI. Before load this is the legacy static enhoxhh URI used by the
   * existing write surface; after a successful discovery-mediated load it is
   * the server-discovery-resolved object URI.
   */
  get objectUri(): string {
    return (
      this.discoveredObjectUri ??
      `/sap/bc/adt/enhancements/enhoxhh/${encodeURIComponent(this.name.toLowerCase())}`
    );
  }

  /** Exact workbench subtype from loaded response evidence. */
  get type(): string | undefined {
    return this._data?.type;
  }

  /**
   * Description from the ENHO metadata. Once loaded, a blank
   * `adtcore:description` stays blank (`''`) instead of falling back to the
   * object name — only pre-load instances fall back to the name.
   */
  get description(): string {
    if (this._data !== undefined) return this._description ?? '';
    return this._description || this.name;
  }

  /** Package name from the ENHO metadata. */
  get package(): string {
    return this._package || '';
  }

  /** Loaded typed metadata document for manifest/flow discovery consumers. */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return this._data
      ? (this._data as unknown as Record<string, unknown>)
      : undefined;
  }

  /** Loaded typed data, mirroring the AdkObject accessor used by serializers. */
  get dataSync(): BadiEnhancementImplementationData {
    if (!this._data) {
      throw new Error(
        `${this.kind} '${this.name}' not loaded. Call load() first.`,
      );
    }
    return this._data;
  }

  private get contract(): AdkContext['client']['adt']['enhancements']['enhoxhh'] {
    return this.ctx.client.adt.enhancements.enhoxhh;
  }

  // ─── Metadata ──────────────────────────────────────────────────────────────

  /** Load metadata through the discovery-mediated read-only service. */
  async load(): Promise<this> {
    await this.loadMetadataResponse();
    return this;
  }

  private async loadMetadataResponse(): Promise<BadiResponse> {
    const sequence = ++this.loadSequence;
    const result =
      await this.ctx.client.services.enhancementImplementations.get(this.name);
    const payload = result.response.enhancementImplementation;
    const data = toEnhancementImplementationData(payload, this.name);
    if (sequence === this.loadSequence) {
      this._data = data;
      this._description = data.description;
      this._package = data.packageRef.name;
      this.discoveredObjectUri = result.objectUri;
    }
    return result.response;
  }

  /** Fetch metadata, validating same-name exact ENHO/XHH evidence. */
  async getMetadata(): Promise<BadiResponse> {
    return this.loadMetadataResponse();
  }

  // ─── Source ────────────────────────────────────────────────────────────────

  async getSource(): Promise<string> {
    const result = await this.contract.source.main.get(this.name);
    return toText(result);
  }

  async saveMainSource(
    source: string,
    options?: { lockHandle?: string; transport?: string },
  ): Promise<void> {
    await this.contract.source.main.put(
      this.name,
      {
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
        ...(options?.transport ? { corrNr: options.transport } : {}),
      },
      source,
    );
  }

  /** Static write/lock URI used by the pre-existing enhoxhh write surface. */
  private get writeObjectUri(): string {
    return `/sap/bc/adt/enhancements/enhoxhh/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  // ─── Lock / Unlock ─────────────────────────────────────────────────────────

  lock(transport?: string): Promise<{ handle: string }> {
    const lockService = this.ctx.lockService;
    if (!lockService) {
      return Promise.reject(
        new Error(
          'Lock not available: no lockService in context. Did you call initializeAdk()?',
        ),
      );
    }
    return lockService.lock(this.writeObjectUri, {
      transport,
      objectName: this.name,
      objectType: 'ENHO',
    });
  }

  async unlock(lockHandle: string): Promise<void> {
    const lockService = this.ctx.lockService;
    if (!lockService) {
      throw new Error(
        'Unlock not available: no lockService in context. Did you call initializeAdk()?',
      );
    }
    await lockService.unlock(this.writeObjectUri, { lockHandle });
  }

  // ─── Activate ──────────────────────────────────────────────────────────────

  async activate(): Promise<this> {
    await this.ctx.client.adt.activation.activate.post({}, {
      objectReferences: {
        objectReference: [{ uri: this.writeObjectUri, name: this.name }],
      },
    } as never);
    return this;
  }

  // ─── Static Factory Methods ────────────────────────────────────────────────

  /** Fetch a BAdI / ENHO, validating existence via discovery-mediated metadata GET. */
  static async get(name: string, ctx?: AdkContext): Promise<AdkBadi> {
    const context = ctx ?? getGlobalContext();
    const obj = new AdkBadi(context, name);
    await obj.getMetadata();
    return obj;
  }

  static async exists(name: string, ctx?: AdkContext): Promise<boolean> {
    try {
      await AdkBadi.get(name, ctx);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a new Enhancement Implementation (BAdI container).
   *
   * Trial systems typically reject this with HTTP 403 — this is an
   * area that requires elevated authorisation on most SAP installs.
   */
  static async create(
    name: string,
    description: string,
    packageName: string,
    options?: { transport?: string },
    ctx?: AdkContext,
  ): Promise<AdkBadi> {
    const context = ctx ?? getGlobalContext();
    const nameU = name.toUpperCase();
    const pkgU = packageName.toUpperCase();

    await context.client.adt.enhancements.enhoxhh.post(
      options?.transport ? { corrNr: options.transport } : {},
      {
        enhancementImplementation: {
          name: nameU,
          type: 'ENHO/XHH',
          description,
          language: 'EN',
          masterLanguage: 'EN',
          responsible: pkgU,
          packageRef: {
            name: pkgU,
            type: 'DEVC/K',
            uri: `/sap/bc/adt/packages/${pkgU.toLowerCase()}`,
          },
        },
      } as never,
    );

    return new AdkBadi(context, nameU);
  }

  static async delete(
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    await context.client.adt.enhancements.enhoxhh.delete(name.toUpperCase(), {
      ...(options?.transport ? { corrNr: options.transport } : {}),
      ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
    });
  }
}

// `ENHO` is the CTS repository row type. The discovery collection and response
// subtype evidence decide whether the object is an XHH BAdI implementation.
registerObjectType('ENHO', Badi, AdkBadi);
