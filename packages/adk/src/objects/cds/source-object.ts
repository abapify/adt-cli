import type { AdkContext } from '../../base/context';
import { toText } from '../../base/fetch-utils';
import { asText } from '../../base/text';
import {
  asLoadedMetadataDocument,
  type AdkLoadedMetadataProvider,
} from '../../base/loaded-metadata';
import {
  preloadedAdtMetadataEnvelope,
  preloadedObjectName,
} from '../../base/preloaded-metadata';

/**
 * Structural type for the ADT source contract used by CDS source objects.
 * Captures the `get` and `source.main.get` members used by {@link getSource}
 * and {@link load}, so incompatible contract shapes are rejected at compile
 * time instead of failing at runtime.
 */
export interface AdkCdsSourceContract {
  get(name: string): Promise<unknown>;
  source: {
    main: {
      get(name: string): Promise<unknown>;
      put(
        name: string,
        options: Record<string, unknown>,
        body: string,
      ): Promise<unknown>;
    };
  };
}

/**
 * Broader CRUD contract for standalone source objects that also support
 * create (POST) and delete. Used by DDL, DCL, BDEF, SRVD, etc.
 */
export interface AdkCrudSourceContract extends AdkCdsSourceContract {
  post(options: Record<string, unknown>, body: unknown): Promise<unknown>;
  delete(name: string, options: Record<string, unknown>): Promise<unknown>;
}

/** A failed subordinate source read, distinct from missing object metadata. */
export class AdkCdsSourceReadError extends Error {
  override readonly name = 'AdkCdsSourceReadError';
  readonly phase = 'source' as const;

  constructor(cause: unknown) {
    super(
      `CDS source/main read failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

/** Load both requests together while keeping metadata errors authoritative. */
export async function loadCdsMetadataAndSource<TMetadata, TSource>(
  loadMetadata: () => Promise<TMetadata>,
  loadSource: () => Promise<TSource>,
): Promise<[TMetadata, TSource]> {
  const metadataRequest = loadMetadata();
  const sourceResult = Promise.resolve()
    .then(() => loadSource())
    .then(
      (value) => ({ value }),
      (cause: unknown) => ({ error: new AdkCdsSourceReadError(cause) }),
    );

  const metadata = await metadataRequest;
  const source = await sourceResult;
  if ('error' in source) throw source.error;
  return [metadata, source.value];
}

interface AdkCdsSourceMetadataInner {
  description?: string;
  masterLanguage?: string;
  abapLanguageVersion?: string;
  packageRef?: { name?: string };
}

interface AdkCdsSourceMetadataEnvelope {
  blueSource?: AdkCdsSourceMetadataInner;
  dtebSource?: AdkCdsSourceMetadataInner;
}

/** Minimal shared implementation for CDS source objects used by import. */
export abstract class AdkCdsSourceObject implements AdkLoadedMetadataProvider {
  readonly name: string;
  protected readonly ctx: AdkContext;
  protected abstract readonly endpoint: string;
  private metadata?: AdkCdsSourceMetadataEnvelope;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }
    const preloaded = preloadedAdtMetadataEnvelope(
      nameOrData,
      [this.getMetadataKey()],
      { acceptedTypes: this.getAcceptedMetadataTypes() },
    );
    this.name = asText(
      preloadedObjectName(nameOrData, preloaded?.document),
    ).toUpperCase();
    if (preloaded) {
      this.metadata = {
        [preloaded.envelopeKey]: preloaded.document,
      } as AdkCdsSourceMetadataEnvelope;
    }
  }

  get objectUri(): string {
    return `/sap/bc/adt/${this.endpoint}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  protected abstract getMetadataKey(): keyof AdkCdsSourceMetadataEnvelope;

  /** Evidence-backed exact ADT types accepted as preloaded metadata. */
  protected getAcceptedMetadataTypes(): readonly string[] {
    return [];
  }

  private get metadataInner(): AdkCdsSourceMetadataInner | undefined {
    return this.metadata?.[this.getMetadataKey()];
  }

  /**
   * Typed metadata contract: the loaded inner ADT metadata document below
   * this family's metadata envelope, or undefined before {@link load}. Same
   * shape as `AdkObject.dataSync` — see {@link AdkLoadedMetadataProvider}.
   */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return asLoadedMetadataDocument(this.metadataInner);
  }

  get description(): string {
    return this.metadataInner?.description ?? this.name;
  }

  get originalLanguage(): string | undefined {
    return this.metadataInner?.masterLanguage;
  }

  get abapLanguageVersion(): string | undefined {
    return this.metadataInner?.abapLanguageVersion;
  }

  get package(): string | undefined {
    return this.metadataInner?.packageRef?.name;
  }

  protected abstract get contract(): AdkCdsSourceContract;

  async getSource(): Promise<string> {
    return toText(await this.contract.source.main.get(this.name));
  }

  async load(): Promise<this> {
    const [metadata] = await loadCdsMetadataAndSource(
      () => this.contract.get(this.name),
      () => this.getSource(),
    );
    this.metadata = metadata as AdkCdsSourceMetadataEnvelope;
    return this;
  }

  /**
   * Load only the metadata document, skipping the redundant source/main
   * read (see AdkCrudSourceObject.loadMetadata).
   */
  async loadMetadata(): Promise<this> {
    const metadata = await this.contract.get(this.name);
    this.metadata = metadata as AdkCdsSourceMetadataEnvelope;
    return this;
  }
}
