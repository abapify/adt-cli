/**
 * DDL - CDS Data Definition Language Source (DDLS)
 *
 * ADK object for ABAP CDS Data Definition sources.
 * These are source-based objects stored at:
 *   GET/PUT /sap/bc/adt/ddic/ddl/sources/<name>/source/main
 *
 * The metadata document is at:
 *   GET /sap/bc/adt/ddic/ddl/sources/<name>
 *
 * Lock/activate/create follow the same patterns as other source objects.
 */

import { getGlobalContext } from '../../base/global-context';
import type { AdkContext } from '../../base/context';
import { DdlSource } from '../../base/kinds';
import { registerObjectType } from '../../base/registry';
import type { AdkCrudSourceContract } from './source-object';
import { AdkCrudSourceObject } from './crud-source-object';

/**
 * Inner metadata document of a DDLS GET response. SAP releases disagree on
 * the root element of that document: some answer `<ddl:ddlSource>`, others
 * `<ddl:source>` (same `DdlSource` content type). The envelope keeps both
 * spellings so either response shape is recognized.
 */
interface DdlMetadataInner {
  description?: string;
  masterLanguage?: string;
  abapLanguageVersion?: string;
  packageRef?: { name?: string };
  source_origin?: string;
  source_type?: string;
}

interface DdlMetadata {
  ddlSource?: DdlMetadataInner;
  source?: DdlMetadataInner;
}

export class AdkDdlSource extends AdkCrudSourceObject<DdlMetadata> {
  static readonly kind = DdlSource;
  readonly kind = AdkDdlSource.kind;

  protected readonly objectType = 'DDLS';
  protected readonly endpoint = 'ddic/ddl/sources';

  protected get contract(): AdkCrudSourceContract {
    return this.ctx.client.adt.ddic.ddl.sources as AdkCrudSourceContract;
  }

  protected getMetadataKey(): 'ddlSource' {
    return 'ddlSource';
  }

  /**
   * DDLS metadata answers use either SAP root spelling: some releases wrap
   * the document in `<ddl:ddlSource>`, others in `<ddl:source>` (same
   * DdlSource content). Both envelope keys are accepted in preference
   * order; the list is static because the constructor resolves hydration
   * against it before subclass instance fields exist.
   */
  protected override getAcceptedMetadataKeys(): readonly (
    'ddlSource' | 'source'
  )[] {
    return ['ddlSource', 'source'];
  }

  protected override getAcceptedMetadataTypes(): readonly string[] {
    return ['DDLS/DF'];
  }

  get sourceOrigin(): string | undefined {
    const projection = this.metadataProjection() as
      { source_origin?: string; sourceOrigin?: string } | undefined;
    return projection?.source_origin ?? projection?.sourceOrigin;
  }
  get sourceType(): string | undefined {
    const projection = this.metadataProjection() as
      { source_type?: string; sourceType?: string } | undefined;
    return projection?.source_type ?? projection?.sourceType;
  }

  // ─── Static Factory Methods ─────────────────────────────────────────────────

  /**
   * Get a DDL source (does not fetch metadata, just returns handle)
   */
  static async get(name: string, ctx?: AdkContext): Promise<AdkDdlSource> {
    return this.getSourceObject(this, name, ctx);
  }

  static async exists(name: string, ctx?: AdkContext): Promise<boolean> {
    return this.sourceObjectExists(this, name, ctx);
  }

  /**
   * Create a new CDS DDL source on SAP
   *
   * POST /sap/bc/adt/ddic/ddl/sources?corrNr=...
   * Body matches the `ddl:source` schema (extends abapsource:AbapSourceMainObject).
   */
  static async create(
    name: string,
    description: string,
    packageName: string,
    options?: { transport?: string },
    ctx?: AdkContext,
  ): Promise<AdkDdlSource> {
    const context = ctx ?? getGlobalContext();
    return this.createSourceSkeleton(
      this,
      {
        name,
        description,
        packageName,
        transport: options?.transport,
        ctx,
        rootKey: 'source',
        objectTypeCode: '',
      },
      context.client.adt.ddic.ddl.sources.post.bind(
        context.client.adt.ddic.ddl.sources,
      ),
    );
  }

  static async delete(
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    return AdkCrudSourceObject.deleteSource(
      name,
      options,
      context.client.adt.ddic.ddl.sources.delete.bind(
        context.client.adt.ddic.ddl.sources,
      ),
    );
  }
}

registerObjectType('DDLS', DdlSource, AdkDdlSource, {
  endpoint: 'ddic/ddl/sources',
});
