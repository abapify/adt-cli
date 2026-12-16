/**
 * PROG/PX - program-owned text pool, and CLAS/PX - class-owned text pool.
 *
 * Read-only models for /sap/bc/adt/textelements/programs/{name} and
 * /sap/bc/adt/textelements/classes/{name}. These objects are deliberately
 * distinct from PROG and CLAS main source metadata.
 */

import type {
  ClassTextElementsResponse,
  ProgramTextElementsResponse,
} from '@abapify/adt-contracts';
import {
  ClassTextPool,
  ProgramTextPool,
  type AdkKind,
} from '../../../base/kinds';
import type { AdkLoadedMetadataProvider } from '../../../base/loaded-metadata';
import { AdkMainObject, type SaveOptions } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

export type ProgramTextPoolData = ProgramTextElementsResponse['textElement'] &
  Record<string, unknown>;

export type ClassTextPoolData = ClassTextElementsResponse['textElement'] &
  Record<string, unknown>;

/**
 * Shared read-only text-pool behavior: the textelements endpoint URI, the
 * fail-closed write guards, the metadata-validating `load()`, and the
 * `textLanguage` projection. Subclasses supply only their endpoint segment,
 * expected owner type, diagnostic label, and endpoint call.
 */
abstract class AdkTextPoolBase<
  K extends AdkKind,
  D extends Record<string, unknown>,
>
  extends AdkMainObject<K, D>
  implements AdkLoadedMetadataProvider
{
  /** Textelements endpoint segment below `/sap/bc/adt/` (e.g. `textelements/programs`). */
  protected abstract readonly endpointSegment: string;
  /** Owner type the endpoint response must carry (`PROG/PX` or `CLAS/PX`). */
  protected abstract readonly expectedType: string;
  /** Owner noun used in diagnostics (`program` or `class`). */
  protected abstract readonly ownerLabel: string;

  /** Fetch the endpoint's text-element document for this pool's owner. */
  protected abstract loadTextElements(): Promise<
    D & { name?: string; type?: string }
  >;

  get objectUri(): string {
    return `/sap/bc/adt/${this.endpointSegment}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  protected readOnlyUnsupported(): Error {
    return new Error(
      `${this.expectedType} ${this.ownerLabel} text pools are read-only in this slice.`,
    );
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
    const textElement = await this.loadTextElements();
    if (
      textElement.name?.toUpperCase() !== this.name.toUpperCase() ||
      textElement.type !== this.expectedType
    ) {
      throw new Error(
        `ADT ${this.ownerLabel} text elements returned incomplete or mismatched metadata`,
      );
    }
    this.setData(textElement);
    return this;
  }

  get textLanguage(): string | undefined {
    const data = this.dataSync;
    const language = data.language ?? data.masterLanguage;
    return typeof language === 'string' ? language : undefined;
  }
}

const endpoint = 'textelements/programs';

export class AdkProgramTextPool extends AdkTextPoolBase<
  typeof ProgramTextPool,
  ProgramTextPoolData
> {
  readonly kind = ProgramTextPool;

  protected override readonly endpointSegment = endpoint;
  protected override readonly expectedType = 'PROG/PX';
  protected override readonly ownerLabel = 'program';

  protected override async loadTextElements(): Promise<ProgramTextPoolData> {
    const response = await this.ctx.client.adt.textelements.programs.get(
      this.name,
    );
    return response.textElement as ProgramTextPoolData;
  }
}

registerObjectType('PROG/PX', ProgramTextPool, AdkProgramTextPool, {
  endpoint,
});

const classEndpoint = 'textelements/classes';

export class AdkClassTextPool extends AdkTextPoolBase<
  typeof ClassTextPool,
  ClassTextPoolData
> {
  readonly kind = ClassTextPool;

  protected override readonly endpointSegment = classEndpoint;
  protected override readonly expectedType = 'CLAS/PX';
  protected override readonly ownerLabel = 'class';

  protected override async loadTextElements(): Promise<ClassTextPoolData> {
    const response = await this.ctx.client.adt.textelements.classes.get(
      this.name,
    );
    return response.textElement as ClassTextPoolData;
  }
}

registerObjectType('CLAS/PX', ClassTextPool, AdkClassTextPool, {
  endpoint: classEndpoint,
});
