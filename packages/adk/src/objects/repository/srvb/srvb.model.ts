/**
 * SRVB - Service Binding (RAP)
 *
 * ADK object for ABAP RAP Service Bindings (SRVB). Unlike BDEF/SRVD,
 * SRVB is **metadata-only** — there is no source text. The binding
 * XML carries the service + protocol references.
 *
 *   GET    /sap/bc/adt/businessservices/bindings/<name>
 *   POST   /sap/bc/adt/businessservices/bindings
 *   PUT    /sap/bc/adt/businessservices/bindings/<name>
 *   DELETE /sap/bc/adt/businessservices/bindings/<name>
 *   POST   /sap/bc/adt/businessservices/bindings/<name>/publishedstates  (publish)
 *   DELETE /sap/bc/adt/businessservices/bindings/<name>/publishedstates  (unpublish)
 *
 * Lifecycle follows lock/activate patterns from sibling RAP objects.
 */

import { getGlobalContext } from '../../../base/global-context';
import type { AdkContext } from '../../../base/context';
import { ServiceBinding } from '../../../base/kinds';
import { registerObjectType } from '../../../base/registry';
import { asText } from '../../../base/text';
import {
  asLoadedMetadataDocument,
  type AdkLoadedMetadataProvider,
} from '../../../base/loaded-metadata';
import {
  preloadedAdtMetadataEnvelope,
  preloadedObjectName,
} from '../../../base/preloaded-metadata';

/** Empty ADT string evidence is absence: optional getters return undefined. */
function optionalText(value: string): string | undefined {
  return value === '' ? undefined : value;
}

export class AdkServiceBinding implements AdkLoadedMetadataProvider {
  /** Static ADK kind marker — used by abapGit handler registry if needed. */
  static readonly kind = ServiceBinding;
  readonly kind = AdkServiceBinding.kind;

  readonly name: string;
  protected readonly ctx: AdkContext;
  private metadata?: Record<string, unknown>;
  /** Flat deserialization input, deliberately outside the loaded-metadata contract. */
  private deserializationProjection?: Record<string, unknown>;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }
    const preloaded = preloadedAdtMetadataEnvelope(
      nameOrData,
      ['serviceBinding'],
      { acceptedTypes: ['SRVB/SVB'] },
    );
    this.name = asText(
      preloadedObjectName(nameOrData, preloaded?.document),
    ).toUpperCase();
    if (preloaded) {
      this.metadata = { serviceBinding: preloaded.document };
    } else {
      this.deserializationProjection = nameOrData;
    }
  }

  private get metadataInner(): Record<string, unknown> | undefined {
    return this.metadata?.['serviceBinding'] as
      Record<string, unknown> | undefined;
  }

  /** Loaded metadata first; otherwise the non-loaded flat deserialization projection. */
  private get metadataProjection(): Record<string, unknown> | undefined {
    return this.metadataInner ?? this.deserializationProjection;
  }

  get objectUri(): string {
    return `/sap/bc/adt/businessservices/bindings/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  /** Description from hydrated/loaded metadata, falling back to the object name. */
  get description(): string {
    return asText(this.metadataProjection?.description ?? '') || this.name;
  }

  get originalLanguage(): string | undefined {
    return optionalText(
      asText(
        this.metadataProjection?.masterLanguage ??
          this.metadataProjection?.originalLanguage ??
          this.metadataProjection?.language ??
          '',
      ),
    );
  }

  get abapLanguageVersion(): string | undefined {
    return optionalText(
      asText(this.metadataProjection?.abapLanguageVersion ?? ''),
    );
  }

  private get binding(): Record<string, unknown> | undefined {
    const binding = this.metadataProjection?.binding;
    return binding && typeof binding === 'object'
      ? (binding as Record<string, unknown>)
      : undefined;
  }

  get bindingType(): string | undefined {
    return optionalText(
      asText(this.metadataProjection?.bindingType ?? this.binding?.type ?? ''),
    );
  }

  get bindingTypeCategory(): string | undefined {
    return optionalText(
      asText(
        this.metadataProjection?.bindingTypeCategory ??
          this.binding?.category ??
          '',
      ),
    );
  }

  get services(): unknown[] | undefined {
    return Array.isArray(this.metadataProjection?.services)
      ? (this.metadataProjection.services as unknown[])
      : undefined;
  }

  /**
   * Package assignment resolved from the loaded package reference so
   * adt-flow can scope the object directory from `model.package` as well as
   * the manifest's `identity.packageName`.
   */
  get package(): string | undefined {
    const packageRef = this.metadataProjection?.packageRef as
      Record<string, unknown> | undefined;
    const name = asText(
      packageRef?.name ?? this.metadataProjection?.packageName ?? '',
    ).trim();
    return name === '' ? undefined : name;
  }

  /** Synchronous loaded metadata view aligned with schema-driven ADK objects. */
  get dataSync(): Record<string, unknown> {
    const snapshot = this.metadataSnapshot();
    if (!snapshot) {
      throw new Error(
        `SRVB '${this.name}' not loaded. Call load() or hydrate the object first.`,
      );
    }
    return snapshot;
  }

  private get contract(): any {
    return this.ctx.client.adt.businessservices.bindings;
  }

  // ─── Metadata (no source) ──────────────────────────────────────────────────

  /**
   * Fetch the binding metadata document. SRVB has no source text;
   * `getSource()` returns an empty string for uniform CLI parity.
   */
  getMetadata(): Promise<unknown> {
    return this.contract.get(this.name);
  }

  getSource(): Promise<string> {
    // Metadata-only object — no source code.
    return Promise.resolve('');
  }

  async load(): Promise<this> {
    const metadata: unknown = await this.getMetadata();
    this.metadata =
      metadata !== null && typeof metadata === 'object'
        ? (metadata as Record<string, unknown>)
        : undefined;
    return this;
  }

  /**
   * Typed metadata contract: the loaded inner ADT metadata document below
   * the `serviceBinding` envelope, or undefined before {@link load}.
   *
   * SRVB is metadata-only by design — the binding document carries service
   * and protocol references but no source component, so source discovery
   * legitimately reports a no-source diagnostic for it.
   */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return asLoadedMetadataDocument(this.metadata?.['serviceBinding']);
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
      objectType: 'SRVB',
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
    } as any);
    return this;
  }

  // ─── Publish / Unpublish ───────────────────────────────────────────────────

  /**
   * Publish (activate) the binding in the SAP Gateway.
   * POST {basePath}/{name}/publishedstates
   */
  async publish(): Promise<void> {
    await this.contract.publish(this.name);
  }

  /**
   * Unpublish (deactivate) the binding.
   * DELETE {basePath}/{name}/publishedstates
   */
  async unpublish(): Promise<void> {
    await this.contract.unpublish(this.name);
  }

  // ─── Static Factory Methods ─────────────────────────────────────────────────

  /**
   * Get a SRVB (validates it exists by fetching metadata).
   */
  static async get(name: string, ctx?: AdkContext): Promise<AdkServiceBinding> {
    const context = ctx ?? getGlobalContext();
    const obj = new AdkServiceBinding(context, name);
    await obj.load();
    return obj;
  }

  static async exists(name: string, ctx?: AdkContext): Promise<boolean> {
    try {
      await AdkServiceBinding.get(name, ctx);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a new SRVB on SAP.
   *
   * POST /sap/bc/adt/businessservices/bindings?corrNr=...
   * Body matches the `srvb:serviceBinding` envelope.
   */
  static async create(
    name: string,
    description: string,
    packageName: string,
    options?: { transport?: string },
    ctx?: AdkContext,
  ): Promise<AdkServiceBinding> {
    const context = ctx ?? getGlobalContext();
    const nameU = name.toUpperCase();
    const pkgU = packageName.toUpperCase();

    await context.client.adt.businessservices.bindings.post(
      options?.transport ? { corrNr: options.transport } : {},
      {
        serviceBinding: {
          name: nameU,
          type: 'SRVB/SVB',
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
      } as any,
    );

    return new AdkServiceBinding(context, nameU);
  }

  static async delete(
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    await context.client.adt.businessservices.bindings.delete(
      name.toUpperCase(),
      {
        ...(options?.transport ? { corrNr: options.transport } : {}),
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
      },
    );
  }

  static async publish(name: string, ctx?: AdkContext): Promise<void> {
    const context = ctx ?? getGlobalContext();
    const obj = new AdkServiceBinding(context, name);
    await obj.publish();
  }

  static async unpublish(name: string, ctx?: AdkContext): Promise<void> {
    const context = ctx ?? getGlobalContext();
    const obj = new AdkServiceBinding(context, name);
    await obj.unpublish();
  }
}

registerObjectType('SRVB', ServiceBinding, AdkServiceBinding, {
  endpoint: 'businessservices/bindings',
});
