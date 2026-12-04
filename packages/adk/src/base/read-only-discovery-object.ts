import type { AdkKind } from './kinds';
import { AdkMainObject, type SaveOptions } from './model';

/**
 * Base class for repository objects whose public object URI is owned by ADT
 * discovery and whose current implementation is read-only. The concrete model
 * proves the server-resolved URI during load before exposing it.
 */
export abstract class AdkReadOnlyDiscoveryObject<
  K extends AdkKind,
  D,
> extends AdkMainObject<K, D> {
  protected abstract readonly objectTypeLabel: string;

  private resolvedObjectUri?: string;

  override get objectUri(): string {
    if (!this.resolvedObjectUri) {
      throw new Error(
        `${this.objectTypeLabel} URI is discovery-dependent and is available only after load().`,
      );
    }
    return this.resolvedObjectUri;
  }

  protected markObjectUriResolved(uri: string): void {
    this.resolvedObjectUri = uri;
  }

  private readOnlyUnsupported(): Error {
    return new Error(`${this.objectTypeLabel}s are read-only in this slice.`);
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
}
