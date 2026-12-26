import type { AdkContext } from '../../base/context';
import { toText } from '../../base/fetch-utils';
import { DdlExtension } from '../../base/kinds';
import { registerObjectType } from '../../base/registry';
import { asText } from '../../base/text';
import {
  loadCdsMetadataAndSource,
  type AdkCdsSourceContract,
} from './source-object';
import {
  asLoadedMetadataDocument,
  type AdkLoadedMetadataProvider,
} from '../../base/loaded-metadata';
import {
  preloadedAdtMetadataEnvelope,
  preloadedObjectName,
} from '../../base/preloaded-metadata';

interface DdlxMetadata {
  ddlxSource?: {
    description?: string;
    masterLanguage?: string;
    abapLanguageVersion?: string;
    packageRef?: { name?: string };
  };
}

export class AdkDdlExtension implements AdkLoadedMetadataProvider {
  static readonly kind = DdlExtension;
  readonly kind = AdkDdlExtension.kind;
  readonly name: string;
  protected readonly ctx: AdkContext;
  private metadata?: DdlxMetadata;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }
    const preloaded = preloadedAdtMetadataEnvelope(nameOrData, ['ddlxSource'], {
      acceptedTypes: ['DDLX/EX'],
    });
    this.name = asText(
      preloadedObjectName(nameOrData, preloaded?.document),
    ).toUpperCase();
    if (preloaded) {
      this.metadata = { ddlxSource: preloaded.document };
    }
  }
  get objectUri() {
    return `/sap/bc/adt/ddic/ddlx/sources/${encodeURIComponent(this.name.toLowerCase())}`;
  }
  /**
   * Typed metadata contract: the loaded inner ADT metadata document below
   * the `ddlxSource` envelope, or undefined before {@link load}. Same shape
   * as `AdkObject.dataSync` — see {@link AdkLoadedMetadataProvider}.
   */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return asLoadedMetadataDocument(this.metadata?.ddlxSource);
  }
  get description() {
    return this.metadata?.ddlxSource?.description ?? this.name;
  }
  get originalLanguage() {
    return this.metadata?.ddlxSource?.masterLanguage;
  }
  get abapLanguageVersion() {
    return this.metadata?.ddlxSource?.abapLanguageVersion;
  }
  get package() {
    return this.metadata?.ddlxSource?.packageRef?.name;
  }
  private get contract(): AdkCdsSourceContract {
    return this.ctx.client.adt.ddic.ddlx.sources as AdkCdsSourceContract;
  }
  async getSource() {
    return toText(await this.contract.source.main.get(this.name));
  }
  async load(): Promise<this> {
    const [metadata] = await loadCdsMetadataAndSource(
      () => this.contract.get(this.name),
      () => this.getSource(),
    );
    this.metadata = metadata as DdlxMetadata;
    return this;
  }

  /**
   * Load only the metadata document, skipping the redundant source/main
   * read (see AdkCrudSourceObject.loadMetadata).
   */
  async loadMetadata(): Promise<this> {
    const metadata = await this.contract.get(this.name);
    this.metadata = metadata as DdlxMetadata;
    return this;
  }
}
registerObjectType('DDLX', DdlExtension, AdkDdlExtension, {
  endpoint: 'ddic/ddlx/sources',
});
