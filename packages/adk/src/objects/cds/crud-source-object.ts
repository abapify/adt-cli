import { getGlobalContext } from '../../base/global-context';
import type { AdkContext } from '../../base/context';
import { toText } from '../../base/fetch-utils';
import { asText } from '../../base/text';
import {
  loadCdsMetadataAndSource,
  type AdkCrudSourceContract,
} from './source-object';
import {
  asLoadedMetadataDocument,
  type AdkLoadedMetadataProvider,
} from '../../base/loaded-metadata';

/**
 * A plain-object metadata envelope candidate: non-null, non-array object.
 * A string `source` field on a flat projection (e.g. pending source text)
 * is not an envelope object.
 */
function isEnvelopeObject(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Shared implementation for standalone CDS/RAP source objects that support
 * full CRUD (get, source.main.get/put, post, delete) plus lock/unlock/activate.
 *
 * DDL, DCL, BDEF, and SRVD all follow the same lifecycle pattern:
 *   create skeleton → PUT source → activate
 * This base eliminates the duplicated load/saveMainSource/lock/unlock/activate
 * boilerplate across those models.
 */
export abstract class AdkCrudSourceObject<
  TMetadata = Record<string, unknown>,
> implements AdkLoadedMetadataProvider {
  abstract readonly kind: string;
  readonly name: string;
  protected readonly ctx: AdkContext;
  protected metadata?: TMetadata;

  protected abstract readonly objectType: string;
  protected abstract readonly endpoint: string;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }
    // Factory hydration (`getWithData`) passes either the ADT envelope
    // returned by load() (one of this family's accepted metadata keys) or
    // a flat metadata projection. Store flat projections under the family's
    // primary envelope key so the public metadata getters and format
    // serializers observe the same representation in both flows.
    const envelopeKey = this.matchedEnvelopeKey(nameOrData);
    const inner =
      envelopeKey === undefined
        ? undefined
        : (nameOrData[envelopeKey] as Record<string, unknown>);
    this.name = asText(nameOrData.name ?? inner?.name ?? '').toUpperCase();
    this.metadata = (
      inner !== undefined ? nameOrData : { [this.getMetadataKey()]: nameOrData }
    ) as TMetadata;
  }

  get objectUri(): string {
    return `/sap/bc/adt/${this.endpoint}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  protected abstract get contract(): AdkCrudSourceContract;

  protected abstract getMetadataKey(): keyof TMetadata & string;

  /**
   * Metadata envelope keys this family accepts, in preference order. The
   * constructor resolves hydration against these before any instance state
   * or subclass field exists, so implementations must return a static list
   * and never read `this.metadata` or other subclass instance fields.
   * Defaults to the family's single envelope key; families with several SAP
   * root spellings (e.g. DDLS `ddlSource`/`source`) list them all.
   */
  protected getAcceptedMetadataKeys(): readonly (keyof TMetadata & string)[] {
    return [this.getMetadataKey()];
  }

  /**
   * The envelope key of the currently loaded metadata document: the first
   * accepted key whose stored value is a plain object, else the family's
   * primary key. Families accepting several SAP root spellings resolve
   * whichever one the live response used.
   */
  protected resolvedMetadataKey(): keyof TMetadata & string {
    for (const key of this.getAcceptedMetadataKeys()) {
      if (isEnvelopeObject(this.metadata?.[key])) return key;
    }
    return this.getMetadataKey();
  }

  /** First accepted metadata key whose value in `candidate` is a plain object. */
  private matchedEnvelopeKey(
    candidate: Record<string, unknown>,
  ): (keyof TMetadata & string) | undefined {
    for (const key of this.getAcceptedMetadataKeys()) {
      if (isEnvelopeObject(candidate[key])) return key;
    }
    return undefined;
  }

  /** The resolved inner metadata document, or undefined before load. */
  private metadataInner(): Record<string, unknown> | undefined {
    return this.metadata?.[this.resolvedMetadataKey()] as
      Record<string, unknown> | undefined;
  }

  /**
   * Typed metadata contract shared with the schema-driven `AdkObject`
   * hierarchy: the loaded inner ADT metadata document (the object content
   * below this family's envelope key, e.g. `blueSource`/`ddlSource`), or
   * undefined before {@link load}. Same shape as `AdkObject.dataSync`, so
   * discovery consumers never need to know per-family envelope keys.
   */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return asLoadedMetadataDocument(this.metadataInner());
  }

  /**
   * Synchronous loaded metadata view aligned with the schema-driven ADK
   * object hierarchy. Format serializers use it without knowing which
   * envelope key a CDS/RAP family uses.
   */
  get dataSync(): Record<string, unknown> {
    const snapshot = this.metadataSnapshot();
    if (!snapshot) {
      throw new Error(
        `${this.objectType} '${this.name}' not loaded. Call load() or hydrate the object first.`,
      );
    }
    return snapshot;
  }

  get description(): string {
    return (
      (this.metadataInner() as { description?: string } | undefined)
        ?.description ?? this.name
    );
  }

  get originalLanguage(): string | undefined {
    return (this.metadataInner() as { masterLanguage?: string })
      ?.masterLanguage;
  }

  get abapLanguageVersion(): string | undefined {
    return (
      this.metadataInner() as { abapLanguageVersion?: string } | undefined
    )?.abapLanguageVersion;
  }

  get package(): string | undefined {
    return (
      this.metadataInner() as { packageRef?: { name?: string } } | undefined
    )?.packageRef?.name;
  }

  // ─── Source ────────────────────────────────────────────────────────────────

  async getSource(): Promise<string> {
    return toText(await this.contract.source.main.get(this.name));
  }

  async load(): Promise<this> {
    const [metadata] = await loadCdsMetadataAndSource(
      () => this.contract.get(this.name),
      () => this.getSource(),
    );
    this.metadata = metadata as TMetadata;
    return this;
  }

  /**
   * Load only the metadata document, skipping the redundant source/main
   * read. Transport source-manifest discovery uses this so a failing
   * source/main read cannot fail metadata-only discovery (and one HTTP
   * request per object is saved); full load() keeps validating both reads.
   */
  async loadMetadata(): Promise<this> {
    const metadata = await this.contract.get(this.name);
    this.metadata = metadata as TMetadata;
    return this;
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
    return lockService.lock(this.objectUri, {
      transport,
      objectName: this.name,
      objectType: this.objectType,
    });
  }

  async unlock(lockHandle: string): Promise<void> {
    const lockService = this.ctx.lockService;
    if (!lockService) {
      throw new Error(
        'Unlock not available: no lockService in context. Did you call initializeAdk()?',
      );
    }
    await lockService.unlock(this.objectUri, { lockHandle });
  }

  // ─── Activate ──────────────────────────────────────────────────────────────

  async activate(): Promise<this> {
    await this.ctx.client.adt.activation.activate.post({}, {
      objectReferences: {
        objectReference: [{ uri: this.objectUri, name: this.name }],
      },
    } as never);
    return this;
  }

  // ─── Static helpers ────────────────────────────────────────────────────────

  protected static resolveContext(ctx?: AdkContext): AdkContext {
    return ctx ?? getGlobalContext();
  }

  /**
   * Get a source object (validates it exists by fetching source).
   * Generic helper used by static `get()` on subclasses.
   */
  protected static async getSourceObject<T extends AdkCrudSourceObject<any>>(
    ctor: new (ctx: AdkContext, name: string) => T,
    name: string,
    ctx?: AdkContext,
  ): Promise<T> {
    const context = AdkCrudSourceObject.resolveContext(ctx);
    const obj = new ctor(context, name);
    await obj.getSource();
    return obj;
  }

  /**
   * Check if a source object exists.
   * Generic helper used by static `exists()` on subclasses.
   */
  protected static async sourceObjectExists<T extends AdkCrudSourceObject<any>>(
    ctor: new (ctx: AdkContext, name: string) => T,
    name: string,
    ctx?: AdkContext,
  ): Promise<boolean> {
    try {
      const context = AdkCrudSourceObject.resolveContext(ctx);
      const obj = new ctor(context, name);
      await obj.getSource();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Shared skeleton-creation helper. Subclasses pass their contract's `post`
   * function and the root element name + type that their AFF schema expects.
   */
  protected static async createSourceSkeleton<
    T extends AdkCrudSourceObject<any>,
  >(
    ctor: new (ctx: AdkContext, name: string) => T,
    params: {
      name: string;
      description: string;
      packageName: string;
      transport?: string;
      ctx?: AdkContext;
      rootKey: string;
      objectTypeCode: string;
      responsible?: string;
    },
    post: (...args: any[]) => Promise<unknown>,
  ): Promise<T> {
    const context = AdkCrudSourceObject.resolveContext(params.ctx);
    const nameU = params.name.toUpperCase();
    const pkgU = params.packageName.toUpperCase();

    await post(params.transport ? { corrNr: params.transport } : {}, {
      [params.rootKey]: {
        name: nameU,
        ...(params.objectTypeCode ? { type: params.objectTypeCode } : {}),
        description: params.description,
        language: 'EN',
        masterLanguage: 'EN',
        responsible: params.responsible ?? '$TMP',
        packageRef: {
          name: pkgU,
          type: 'DEVC/K',
          uri: `/sap/bc/adt/packages/${pkgU.toLowerCase()}`,
        },
      },
    } as never);

    return new ctor(context, nameU);
  }

  /**
   * Shared delete helper. Subclasses pass their contract's `delete` function.
   */
  protected static async deleteSource(
    name: string,
    options: { transport?: string; lockHandle?: string } | undefined,
    deleteFn: (
      name: string,
      options: Record<string, string>,
    ) => Promise<unknown>,
  ): Promise<void> {
    await deleteFn(name.toUpperCase(), {
      ...(options?.transport ? { corrNr: options.transport } : {}),
      ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
    });
  }
}
