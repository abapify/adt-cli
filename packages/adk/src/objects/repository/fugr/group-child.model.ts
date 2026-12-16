/**
 * Shared base for function-group child objects (FUGR/FF function modules
 * and FUGR/I embedded includes).
 *
 * Both child kinds live under their parent function group's ADT path and
 * require the group name for every operation. This base owns the common
 * lifecycle — group-aware URIs, load/save through the group-scoped
 * contract, ETag refresh, pending-source handling, and the fail-closed
 * empty-group guard — while subclasses supply only their endpoint
 * segment, response unwrapping/wrapping, and creation skeleton fields.
 */

import { AdkObject } from '../../../base/model';
import type { AdkContext } from '../../../base/context';
import type { AdkKind } from '../../../base/kinds';

/** Structural view of a group-scoped child contract (fmodules/fincludes). */
export interface FunctionGroupChildContract {
  get(groupName: string, name: string): Promise<Record<string, unknown>>;
  post(
    groupName: string,
    options: { corrNr?: string },
    data: unknown,
  ): Promise<unknown>;
  put(
    groupName: string,
    name: string,
    options: { lockHandle?: string; corrNr?: string },
    data: unknown,
  ): Promise<unknown>;
  delete(
    groupName: string,
    name: string,
    options?: { lockHandle?: string; corrNr?: string },
  ): Promise<unknown>;
  source: {
    main: {
      get(groupName: string, name: string): Promise<string>;
      put(
        groupName: string,
        name: string,
        options: { lockHandle?: string; corrNr?: string },
        body: string,
      ): Promise<unknown>;
    };
  };
}

/** Pending-source carrier fields the base model reads from subclasses. */
interface PendingSourceCarrier {
  _pendingSource?: string;
  _pendingSources?: Record<string, string>;
}

function pendingCarrier(obj: object): PendingSourceCarrier {
  return obj as PendingSourceCarrier;
}

/** Factory-data carrier fields that may name the owning function group. */
interface GroupNameCarrier {
  _groupName?: unknown;
  containerRef?: { name?: unknown };
}

function groupNameFromData(data: unknown): string {
  const carrier = data as GroupNameCarrier;
  if (typeof carrier._groupName === 'string') return carrier._groupName;
  const containerName = carrier.containerRef?.name;
  return typeof containerName === 'string' ? containerName : '';
}

export abstract class AdkFunctionGroupChild<
  K extends AdkKind,
  D,
> extends AdkObject<K, D> {
  /** Parent function group name */
  groupName: string;

  /**
   * Bumped after every successful source write. An in-flight `getSource()`
   * read captures the generation before fetching and only caches its
   * result when the generation is unchanged, so a read that started
   * before a write cannot restore stale content over the write.
   */
  private sourceGeneration = 0;

  /**
   * Constructor supports two calling patterns:
   *
   * 1. Direct (3-arg): `new Child(ctx, groupName, dataOrName)`
   *    Used by static factory methods when the group name is known upfront.
   * 2. Factory (2-arg): `new Child(ctx, data)`
   *    Used by the ADK factory's `getWithData()`; the group name is taken
   *    from `data._groupName` or `data.containerRef.name`. A bare-name
   *    2-arg string leaves the group unset and every group-scoped
   *    operation fails closed until a group is assigned.
   */
  constructor(
    ctx: AdkContext,
    groupNameOrData: string | D,
    dataOrName?: D | string,
  ) {
    if (dataOrName !== undefined) {
      super(ctx, dataOrName);
      this.groupName = groupNameOrData as string;
    } else if (typeof groupNameOrData === 'string') {
      super(ctx, groupNameOrData);
      this.groupName = '';
    } else {
      super(ctx, groupNameOrData);
      this.groupName = groupNameFromData(groupNameOrData);
    }
  }

  /** ADT path segment below the group (`fmodules` or `includes`). */
  protected abstract get childSegment(): string;

  /** Group-scoped CRUD contract for this child kind. */
  protected abstract override get crudContract(): FunctionGroupChildContract;

  /** Extract this kind's data document from a contract GET response. */
  protected abstract unwrap(response: Record<string, unknown>): D | undefined;

  /** Wrap a data payload in this kind's root element for POST/PUT. */
  protected abstract wrap(payload: Record<string, unknown>): unknown;

  /** Minimal creation fields (POST skeleton) derived from full data. */
  protected abstract skeletonFrom(
    data: Record<string, unknown>,
  ): Record<string, unknown>;

  /** Transform pending source before it is PUT (default: identity). */
  protected prepareSourceForSave(source: string): string {
    return source;
  }

  /** Compare pending source against the current SAP source. */
  protected pendingSourcesMatch(local: string, remote: string): boolean {
    return this.normalizeSource(local) === this.normalizeSource(remote);
  }

  /** Hook run before the source PUT (default: nothing). */
  protected async beforeSourcePut(_options?: {
    lockHandle?: string;
    transport?: string;
  }): Promise<void> {
    // Default: no pre-source-PUT work.
  }

  /**
   * Fail closed when no parent group is known: building a group-scoped
   * URI with an empty group would silently target a wrong resource.
   */
  protected requireGroupName(): string {
    if (this.groupName === '') {
      throw new Error(
        `${this.kind} '${this.name}' has no parent function group name; ` +
          'set groupName (or construct with group + name) before any group-scoped operation.',
      );
    }
    return this.groupName;
  }

  // ADT object/collection URIs (computed - include the parent group)
  override get objectUri(): string {
    const group = this.requireGroupName();
    return `/sap/bc/adt/functions/groups/${encodeURIComponent(group.toLowerCase())}/${this.childSegment}/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  override get collectionUri(): string {
    const group = this.requireGroupName();
    return `/sap/bc/adt/functions/groups/${encodeURIComponent(group.toLowerCase())}/${this.childSegment}`;
  }

  /**
   * Load child data from SAP, passing the group name to the contract.
   */
  override async load(): Promise<this> {
    const groupName = this.requireGroupName();
    const response = await this.crudContract.get(groupName, this.name);
    const data = this.unwrap(response);
    if (data === undefined) {
      throw new Error(
        `${this.kind} '${this.name}' in group '${groupName}' not found or returned empty response`,
      );
    }
    this.setData(data);
    return this;
  }

  /**
   * Get skeleton data for creation (POST). No packageRef — children
   * inherit the package from their parent function group.
   */
  protected override async getSkeletonData(): Promise<Record<string, unknown>> {
    const rawData = await this.data();
    return this.skeletonFrom(rawData as Record<string, unknown>);
  }

  /**
   * Execute the typed contract call for save, passing the group name to
   * contract.post()/put().
   */
  protected override async saveViaContract(
    mode: 'create' | 'update',
    options: { transport?: string; lockHandle?: string },
  ): Promise<void> {
    const groupName = this.requireGroupName();
    if (mode === 'create') {
      const skeleton = await this.getSkeletonData();
      await this.crudContract.post(
        groupName,
        { corrNr: options.transport },
        this.wrap(skeleton),
      );
    } else {
      const rawData = await this.data();
      // Strip abapLanguageVersion from the payload (same as base class)
      const { abapLanguageVersion: _, ...rest } = rawData as Record<
        string,
        unknown
      >;
      await this.crudContract.put(
        groupName,
        this.name,
        {
          corrNr: options.transport,
          lockHandle: options.lockHandle,
        },
        this.wrap(rest),
      );
    }
  }

  /**
   * Check whether the child object exists on SAP via the group-scoped
   * contract GET.
   */
  protected override async checkObjectExists(): Promise<boolean> {
    const groupName = this.requireGroupName();
    try {
      await this.crudContract.get(groupName, this.name);
      return true;
    } catch (e) {
      if (this.shouldFallbackToCreate(e)) return false;
      throw e;
    }
  }

  /**
   * Metadata comparison for save() must use the same group-scoped GET as
   * load(): the base class's single-name GET cannot build this child's
   * URL, so matching metadata would never be recognized as unchanged.
   */
  protected override async fetchMetadataForComparison(): Promise<
    Record<string, unknown>
  > {
    return this.crudContract.get(this.requireGroupName(), this.name);
  }

  /**
   * Refresh cached ETags after acquiring a lock. The group-scoped
   * contract calls prime the same cache keys the metadata/source PUTs
   * will use.
   */
  protected override async refreshETagsAfterLock(): Promise<void> {
    const groupName = this.requireGroupName();
    // Refresh metadata ETag (needed by saveViaContract in savePendingSources)
    try {
      await this.crudContract.get(groupName, this.name);
    } catch {
      // Object may be newly created — clear only this child's stale
      // metadata ETag so other objects' cached ETags survive.
      this.ctx.client.clearETag(this.objectUri);
    }
    // Refresh source ETag (needed by source PUT in savePendingSources)
    try {
      await this.crudContract.source.main.get(groupName, this.name);
    } catch {
      // Source may not exist yet — clear stale ETag to avoid 412
      this.ctx.client.clearETag(`${this.objectUri}/source/main`);
    }
  }

  /**
   * An empty-string pending source is a real pending change (it clears
   * the source on SAP), so presence — not truthiness — decides.
   */
  protected override hasPendingSources(): boolean {
    const self = pendingCarrier(this);
    return (
      self._pendingSource !== undefined || self._pendingSources !== undefined
    );
  }

  /**
   * Save pending source via the typed group-scoped source endpoint, then
   * invalidate the cached source so later reads see the new content.
   */
  protected override async savePendingSources(options?: {
    lockHandle?: string;
    transport?: string;
  }): Promise<void> {
    const self = pendingCarrier(this);
    if (self._pendingSource === undefined) return;
    const groupName = this.requireGroupName();

    await this.beforeSourcePut(options);

    await this.crudContract.source.main.put(
      groupName,
      this.name,
      {
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
        ...(options?.transport ? { corrNr: options.transport } : {}),
      },
      this.prepareSourceForSave(self._pendingSource),
    );

    delete self._pendingSource;
    this.invalidateSourceCache();
  }

  /**
   * Pre-lock comparison for pending source: fetch the current source via
   * the typed contract and compare through the subclass hook.
   */
  protected override async checkPendingSourcesUnchanged(): Promise<void> {
    const self = pendingCarrier(this);
    if (self._pendingSource === undefined) return;
    const groupName = this.requireGroupName();

    try {
      const currentSource = await this.crudContract.source.main.get(
        groupName,
        this.name,
      );
      if (this.pendingSourcesMatch(self._pendingSource, currentSource)) {
        this._unchanged = true;
        delete self._pendingSource;
      }
    } catch {
      // Source doesn't exist on SAP (404) — needs saving
    }
  }

  /**
   * Save main source via the group-scoped source URI (the same PUT
   * `AdkMainObject.saveMainSource` performs for main objects), then drop
   * the cached source segment so later reads see the new content.
   */
  async saveMainSource(
    source: string,
    options?: { lockHandle?: string; transport?: string },
  ): Promise<void> {
    this.requireGroupName();
    const params = new URLSearchParams();
    if (options?.lockHandle) params.set('lockHandle', options.lockHandle);
    if (options?.transport) params.set('corrNr', options.transport);
    const qs = params.toString();
    await this.ctx.client.fetch(
      `${this.objectUri}/source/main${qs ? '?' + qs : ''}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain' },
        body: source,
      },
    );
    this.invalidateSourceCache();
  }

  /** Drop the cached source and advance its generation (post-write). */
  private invalidateSourceCache(): void {
    this.sourceGeneration++;
    this.invalidate('source');
  }

  /**
   * Read the child source through the group-scoped contract. The result
   * is cached only when no successful source write landed while the
   * read was in flight; a superseded read still returns its value to
   * its own caller but never repopulates the cache with stale content.
   */
  async getSource(): Promise<string> {
    const groupName = this.requireGroupName();
    if (this.cache.has('source')) {
      return this.cache.get('source') as string;
    }
    const generation = this.sourceGeneration;
    const source = await this.crudContract.source.main.get(
      groupName,
      this.name,
    );
    if (generation === this.sourceGeneration) {
      this.cache.set('source', source);
    }
    return source;
  }
}
