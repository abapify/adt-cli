/**
 * PROG/PX - program-owned text pool.
 *
 * Read-only model for /sap/bc/adt/textelements/programs/{name}. This object is
 * deliberately distinct from PROG main source metadata.
 */

import type { ProgramTextElementsResponse } from '@abapify/adt-contracts';
import { ProgramTextPool } from '../../../base/kinds';
import { AdkMainObject, type SaveOptions } from '../../../base/model';
import { registerObjectType } from '../../../base/registry';

export type ProgramTextPoolData = ProgramTextElementsResponse['textElement'] &
  Record<string, unknown>;

const endpoint = 'textelements/programs';

export class AdkProgramTextPool extends AdkMainObject<
  typeof ProgramTextPool,
  ProgramTextPoolData
> {
  readonly kind = ProgramTextPool;

  get objectUri(): string {
    return `/sap/bc/adt/${endpoint}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  private readOnlyUnsupported(): Error {
    return new Error('PROG/PX program text pools are read-only in this slice.');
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
    const response = await this.ctx.client.adt.textelements.programs.get(
      this.name,
    );
    const textElement = response.textElement as ProgramTextPoolData;
    if (
      textElement.name?.toUpperCase() !== this.name.toUpperCase() ||
      textElement.type !== 'PROG/PX'
    ) {
      throw new Error(
        'ADT program text elements returned incomplete or mismatched metadata',
      );
    }
    this.setData(textElement);
    return this;
  }

  get textLanguage(): string | undefined {
    const data = this.dataSync;
    return data.language ?? data.masterLanguage;
  }
}

registerObjectType('PROG/PX', ProgramTextPool, AdkProgramTextPool, {
  endpoint,
});
