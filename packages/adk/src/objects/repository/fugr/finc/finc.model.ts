/**
 * FUGR/I - ABAP Function-Group Include
 *
 * ADK object for embedded function-group includes (FUGR/I).
 * Includes are child objects of function groups - they are accessed via
 * the parent group's URL path and require the group name for all
 * operations, mirroring function modules (FUGR/FF).
 */

import { AdkObject } from '../../../../base/model';
import { FunctionInclude as FunctionIncludeKind } from '../../../../base/kinds';
import { getGlobalContext } from '../../../../base/global-context';
import type { AdkContext } from '../../../../base/context';

// Import response type from ADT integration layer
import type { FunctionIncludeResponse } from '../../../../base/adt';

/**
 * Function-group include data type - unwrap from root element
 *
 * The schema wraps everything in an 'abapFunctionGroupInclude' element, so
 * we unwrap it here to provide a flat structure for ADK consumers.
 */
export type FunctionIncludeXml =
  FunctionIncludeResponse['abapFunctionGroupInclude'];

/**
 * ADK Function-Group Include object
 *
 * Function-group includes are child objects of function groups. Unlike
 * main objects (classes, interfaces, etc.), they don't have their own
 * package reference. All API operations require the parent group name in
 * the URL path.
 *
 * Key differences from AdkMainObject:
 * - Requires `groupName` for URI construction and all CRUD operations
 * - Overrides load/save to pass groupName to contract calls
 * - No packageRef (lives within parent function group's package)
 */
export class AdkFunctionInclude extends AdkObject<
  typeof FunctionIncludeKind,
  FunctionIncludeXml
> {
  static readonly kind = FunctionIncludeKind;
  readonly kind = AdkFunctionInclude.kind;

  /** Parent function group name */
  groupName: string;

  /**
   * Constructor supports two calling patterns:
   *
   * 1. Direct (3-arg): `new AdkFunctionInclude(ctx, groupName, nameOrData)`
   *    Used by static factory method and when group name is known upfront.
   *
   * 2. Factory (2-arg): `new AdkFunctionInclude(ctx, data)`
   *    Used by ADK factory's `getWithData()`. The groupName is extracted
   *    from `data._groupName` or `data.containerRef.name`.
   */
  constructor(
    ctx: AdkContext,
    groupNameOrData: string | FunctionIncludeXml,
    dataOrName?: FunctionIncludeXml | string,
  ) {
    if (dataOrName !== undefined) {
      // 3-arg form: (ctx, groupName, dataOrName)
      super(ctx, dataOrName);
      this.groupName = groupNameOrData as string;
    } else if (typeof groupNameOrData === 'string') {
      // 2-arg form with string: (ctx, name) — groupName must be set later
      super(ctx, groupNameOrData);
      this.groupName = '';
    } else {
      // 2-arg form with data object: (ctx, data) — extract groupName from data
      const data = groupNameOrData as Record<string, unknown>;
      super(ctx, groupNameOrData);
      this.groupName =
        (data._groupName as string) ??
        ((data.containerRef as Record<string, unknown> | undefined)
          ?.name as string) ??
        '';
    }
  }

  // ADT object URI (computed - includes parent group)
  get objectUri(): string {
    return `/sap/bc/adt/functions/groups/${encodeURIComponent(this.groupName.toLowerCase())}/includes/${encodeURIComponent(this.name.toLowerCase())}`;
  }

  override get collectionUri(): string {
    return `/sap/bc/adt/functions/groups/${encodeURIComponent(this.groupName.toLowerCase())}/includes`;
  }

  // ============================================
  // CRUD contract config
  // ============================================

  protected override get wrapperKey() {
    return 'abapFunctionGroupInclude';
  }

  // Note: `any` return type is intentional — the base class defines
  // crudContract as `any` to support different contract structures per
  // object type.
  protected override get crudContract(): any {
    return this.ctx.client.adt.functions.groups.fincludes;
  }

  // ============================================
  // Override base methods to pass groupName
  // ============================================

  /**
   * Load function-group include data from SAP
   *
   * Overrides base to pass groupName as first arg to contract.get()
   */
  override async load(): Promise<this> {
    const contract = this.crudContract;
    const wrapperKey = this.wrapperKey;

    if (!contract || !wrapperKey) {
      throw new Error(
        `Load not implemented for ${this.kind}. Override load() or provide crudContract/wrapperKey.`,
      );
    }

    const response = await contract.get(this.groupName, this.name);

    if (!response || !(wrapperKey in response)) {
      throw new Error(
        `${this.kind} '${this.name}' in group '${this.groupName}' not found or returned empty response`,
      );
    }

    this.setData(
      (response as Record<string, unknown>)[wrapperKey] as FunctionIncludeXml,
    );
    return this;
  }

  /**
   * Get skeleton data for include creation (POST).
   *
   * Includes only need name, type, and description. No packageRef — they
   * inherit the package from their parent FUGR.
   */
  protected override async getSkeletonData(): Promise<Record<string, unknown>> {
    const rawData = await this.data();
    const d = rawData as Record<string, unknown>;
    return {
      name: d.name,
      type: d.type,
      description: d.description ?? '',
    };
  }

  /**
   * Execute the typed contract call for save
   *
   * Overrides base to pass groupName to contract.put()/post()
   */
  protected override async saveViaContract(
    mode: 'create' | 'update',
    options: { transport?: string; lockHandle?: string },
  ): Promise<void> {
    const wrapperKey = this.wrapperKey;
    const contract = this.crudContract;

    if (!wrapperKey || !contract) {
      throw new Error(`Save not supported for ${this.kind}.`);
    }

    if (mode === 'create') {
      // POST skeleton — minimal fields only
      const skeleton = await this.getSkeletonData();
      const data = { [wrapperKey]: skeleton };
      await contract.post(this.groupName, { corrNr: options.transport }, data);
    } else {
      const rawData = await this.data();

      // Strip abapLanguageVersion from the payload (same as base class)
      const { abapLanguageVersion: _, ...rest } = rawData as Record<
        string,
        unknown
      >;
      const saveData = rest;
      const data = { [wrapperKey]: saveData };

      await contract.put(
        this.groupName,
        this.name,
        {
          corrNr: options.transport,
          lockHandle: options.lockHandle,
        },
        data,
      );
    }
  }

  /**
   * Check if the function-group include exists on the SAP system.
   *
   * Overrides base to pass groupName to contract.get()
   */
  protected override async checkObjectExists(): Promise<boolean> {
    const contract = this.crudContract;
    if (!contract?.get) return true;
    try {
      await contract.get(this.groupName, this.name);
      return true;
    } catch (e) {
      if (this.shouldFallbackToCreate(e)) return false;
      throw e;
    }
  }

  /**
   * Refresh cached ETags after acquiring a lock.
   *
   * The contract uses groupName + name, so ETags must be refreshed via the
   * contract to match the same cache key as the metadata/source PUTs.
   */
  protected override async refreshETagsAfterLock(): Promise<void> {
    // Refresh metadata ETag (needed by saveViaContract in savePendingSources)
    try {
      await this.crudContract.get(this.groupName, this.name);
    } catch {
      // Object may be newly created — clear stale ETags to avoid 412
      this.ctx.client.clearETag();
    }
    // Refresh source ETag (needed by source PUT in savePendingSources)
    try {
      await this.crudContract.source.main.get(this.groupName, this.name);
    } catch {
      // Source may not exist yet — clear stale ETag to avoid 412
      this.ctx.client.clearETag(`${this.objectUri}/source/main`);
    }
  }

  // ============================================
  // Source code handling
  // ============================================

  /**
   * Save pending source for the function-group include via the typed
   * contract source endpoint (groupName-scoped).
   */
  protected override async savePendingSources(options?: {
    lockHandle?: string;
    transport?: string;
  }): Promise<void> {
    const self = this as unknown as { _pendingSource?: string };
    if (!self._pendingSource) return;

    await this.crudContract.source.main.put(
      this.groupName,
      this.name,
      {
        ...(options?.lockHandle ? { lockHandle: options.lockHandle } : {}),
        ...(options?.transport ? { corrNr: options.transport } : {}),
      },
      self._pendingSource,
    );

    delete self._pendingSource;
  }

  /**
   * Pre-lock comparison for include source: fetch the current source via
   * the typed contract and compare normalized content.
   */
  protected override async checkPendingSourcesUnchanged(): Promise<void> {
    const self = this as unknown as { _pendingSource?: string };
    if (!self._pendingSource) return;

    try {
      const currentSource = await this.crudContract.source.main.get(
        this.groupName,
        this.name,
      );
      if (
        this.normalizeSource(currentSource) ===
        this.normalizeSource(self._pendingSource)
      ) {
        this._unchanged = true;
        delete self._pendingSource;
      }
    } catch {
      // Source doesn't exist on SAP (404) — needs saving
    }
  }

  // ============================================
  // Lazy segments - source code
  // ============================================

  async getSource(): Promise<string> {
    return this.lazy('source', () => {
      return this.ctx.client.adt.functions.groups.fincludes.source.main.get(
        this.groupName,
        this.name,
      );
    });
  }

  // ============================================
  // Static Factory Method
  // ============================================

  /**
   * Get a function-group include by name
   *
   * @param groupName - Parent function group name
   * @param name - Function-group include name
   * @param ctx - Optional ADK context (uses global if not provided)
   */
  static async get(
    groupName: string,
    name: string,
    ctx?: AdkContext,
  ): Promise<AdkFunctionInclude> {
    const context = ctx ?? getGlobalContext();
    return new AdkFunctionInclude(context, groupName, name).load();
  }

  /**
   * Check if a function-group include exists on SAP
   */
  static async exists(
    groupName: string,
    name: string,
    ctx?: AdkContext,
  ): Promise<boolean> {
    try {
      await AdkFunctionInclude.get(groupName, name, ctx);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a new embedded function-group include on SAP
   */
  static async create(
    groupName: string,
    name: string,
    description: string,
    options?: { transport?: string },
    ctx?: AdkContext,
  ): Promise<AdkFunctionInclude> {
    const context = ctx ?? getGlobalContext();
    const include = new AdkFunctionInclude(
      context,
      groupName.toUpperCase(),
      name.toUpperCase(),
    );
    include.setData({
      name: name.toUpperCase(),
      type: 'FUGR/I',
      description,
    } as unknown as FunctionIncludeXml);
    await include.save({ transport: options?.transport, mode: 'create' });
    return include;
  }

  /**
   * Delete a function-group include from SAP
   */
  static async delete(
    groupName: string,
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    const include = new AdkFunctionInclude(
      context,
      groupName.toUpperCase(),
      name.toUpperCase(),
    );
    const contract = include.crudContract;
    await contract.delete(groupName.toUpperCase(), name.toUpperCase(), {
      corrNr: options?.transport,
      lockHandle: options?.lockHandle,
    });
  }
}

// Self-register with ADK registry
// Note: Uses 'FUGR/I' (the SAP subtype) because in SAP, embedded
// function-group includes have ADT type FUGR/I.
import { registerObjectType } from '../../../../base/registry';
registerObjectType('FUGR/I', FunctionIncludeKind, AdkFunctionInclude as any, {
  endpoint: 'functions/groups',
});
