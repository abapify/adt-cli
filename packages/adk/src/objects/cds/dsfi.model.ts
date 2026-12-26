import type { AdkContext } from '../../base/context';
import { ScalarFunctionImplementation } from '../../base/kinds';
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

export class AdkScalarFunctionImplementation implements AdkLoadedMetadataProvider {
  static readonly kind = ScalarFunctionImplementation;
  readonly kind = AdkScalarFunctionImplementation.kind;
  readonly name: string;
  protected readonly ctx: AdkContext;
  private metadata?: { blueSource?: unknown };
  private definition?: unknown;

  constructor(ctx: AdkContext, nameOrData: string | Record<string, unknown>) {
    this.ctx = ctx;
    if (typeof nameOrData === 'string') {
      this.name = nameOrData.toUpperCase();
      return;
    }
    const preloaded = preloadedAdtMetadataEnvelope(nameOrData, ['blueSource'], {
      acceptedTypes: ['DSFI/DF'],
    });
    this.name = asText(
      preloadedObjectName(nameOrData, preloaded?.document),
    ).toUpperCase();
    if (preloaded) {
      this.metadata = { blueSource: preloaded.document };
    }
  }

  get objectUri(): string {
    return `/sap/bc/adt/ddic/dsfi/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  private get contract(): AdkCdsSourceContract {
    return this.ctx.client.adt.ddic.dsfi as unknown as AdkCdsSourceContract;
  }

  /**
   * Typed metadata contract: the loaded inner ADT metadata document below
   * the `blueSource` envelope, or undefined before {@link load}. DSFI's
   * source/main payload is the scalar-function JSON definition, while the
   * object metadata endpoint carries the source component identity.
   */
  metadataSnapshot(): Record<string, unknown> | undefined {
    return asLoadedMetadataDocument(this.metadata?.blueSource);
  }

  getSource(): Promise<unknown> {
    return Promise.resolve(
      this.definition ?? this.contract.source.main.get(this.name),
    );
  }

  async load(): Promise<this> {
    const [metadata, definition] = await loadCdsMetadataAndSource(
      () => this.contract.get(this.name),
      () => this.contract.source.main.get(this.name),
    );
    this.metadata = metadata as { blueSource?: unknown };
    this.definition = definition;
    return this;
  }

  /**
   * Load only the metadata document, skipping the redundant source/main
   * read (see AdkCrudSourceObject.loadMetadata).
   */
  async loadMetadata(): Promise<this> {
    const metadata = await this.contract.get(this.name);
    this.metadata = metadata as { blueSource?: unknown };
    return this;
  }
}

registerObjectType(
  'DSFI',
  ScalarFunctionImplementation,
  AdkScalarFunctionImplementation,
  {
    endpoint: 'ddic/dsfi',
  },
);
