/**
 * ADK Object Set - Bulk Operations Service
 *
 * Provides a semantic layer for working with collections of ADK objects.
 * Supports bulk save, activate, and other batch operations.
 *
 * @example
 * ```typescript
 * const set = new AdkObjectSet(ctx);
 *
 * // Add objects from various sources
 * set.add(classObj);
 * set.addAll(interfaceObjects);
 *
 * // Bulk operations
 * await set.saveAll({ transport: 'DEVK900001', inactive: true });
 * await set.activateAll();
 * ```
 */

import type { AdkContext } from './context';
import type { SaveOptions, ActivationResult, LockHandle } from './model';
import { AdkObject } from './model';
import { AdkReadOnlyDiscoveryObject } from './read-only-discovery-object';
import { resolveLockCorrelation } from '@abapify/adt-locks';

/**
 * Result of bulk save operation
 */
export interface BulkSaveResult {
  /** Number of successfully saved objects */
  success: number;
  /** Number of objects that failed to save */
  failed: number;
  /** Number of unchanged objects (skipped) */
  unchanged: number;
  /** Details per object */
  results: Array<{
    object: AdkObject;
    success: boolean;
    /** True if object was skipped because source is identical to SAP */
    unchanged?: boolean;
    error?: string;
  }>;
}

/**
 * Options for bulk save operation
 */
export interface BulkSaveOptions extends SaveOptions {
  /** Continue saving remaining objects if one fails (default: true) */
  continueOnError?: boolean;
  /** Callback for progress reporting */
  onProgress?: (processed: number, total: number, current: AdkObject) => void;
}

/**
 * Options for bulk activation
 */
export interface BulkActivateOptions {
  /** Callback for progress reporting */
  onProgress?: (message: string) => void;
}

/**
 * ADK Object Set - Collection of objects with bulk operations
 *
 * A semantic layer for managing collections of ADK objects and
 * performing bulk operations like save and activate.
 */
export class AdkObjectSet {
  private readonly ctx: AdkContext;
  private readonly objects: AdkObject[] = [];

  constructor(ctx: AdkContext) {
    this.ctx = ctx;
  }

  // ============================================
  // Collection Management
  // ============================================

  /**
   * Add a single object to the set
   *
   * Propagates the set's context (lockService, lockStore) to the object
   * so that objects created by plugins with a bare { client } context
   * inherit the services configured on the set.
   */
  add(object: AdkObject): this {
    if (!this.objects.includes(object)) {
      object.adoptContext(this.ctx);
      this.objects.push(object);
    }
    return this;
  }

  /**
   * Add multiple objects to the set
   */
  addAll(objects: AdkObject[]): this {
    for (const obj of objects) {
      this.add(obj);
    }
    return this;
  }

  /**
   * Remove an object from the set
   */
  remove(object: AdkObject): this {
    const index = this.objects.indexOf(object);
    if (index !== -1) {
      this.objects.splice(index, 1);
    }
    return this;
  }

  /**
   * Clear all objects from the set
   */
  clear(): this {
    this.objects.length = 0;
    return this;
  }

  /**
   * Get all objects in the set
   */
  getAll(): AdkObject[] {
    return [...this.objects];
  }

  /**
   * Get number of objects in the set
   */
  get size(): number {
    return this.objects.length;
  }

  /**
   * Check if set is empty
   */
  get isEmpty(): boolean {
    return this.objects.length === 0;
  }

  /**
   * Filter objects by type
   */
  filterByType(type: string): AdkObject[] {
    return this.objects.filter((obj) => obj.type === type);
  }

  /**
   * Filter objects by kind
   */
  filterByKind(kind: string): AdkObject[] {
    return this.objects.filter((obj) => obj.kind === kind);
  }

  /**
   * Iterate over objects
   */
  [Symbol.iterator](): Iterator<AdkObject> {
    return this.objects[Symbol.iterator]();
  }

  // ============================================
  // Bulk Operations
  // ============================================

  /**
   * Save all objects in the set
   *
   * Saves each object individually, handling lock/unlock per object.
   * By default continues on error to save as many objects as possible.
   *
   * @param options - Save options (transport, inactive, continueOnError)
   * @returns Result with success/failure counts and details
   */
  async saveAll(options: BulkSaveOptions = {}): Promise<BulkSaveResult> {
    const { continueOnError = true, onProgress, ...saveOptions } = options;

    const result: BulkSaveResult = {
      success: 0,
      failed: 0,
      unchanged: 0,
      results: [],
    };

    const total = this.objects.length;
    let _saved = 0;
    let processed = 0;

    for (const obj of this.objects) {
      try {
        await obj.save(saveOptions);

        // Check if save() detected the object is unchanged
        if (obj._unchanged) {
          result.unchanged++;
          result.results.push({ object: obj, success: true, unchanged: true });
        } else {
          _saved++;
          result.success++;
          result.results.push({ object: obj, success: true });
        }
      } catch (error) {
        result.failed++;
        result.results.push({
          object: obj,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });

        if (!continueOnError) {
          processed++;
          onProgress?.(processed, total, obj);
          break;
        }
      }
      processed++;
      onProgress?.(processed, total, obj);
    }

    return result;
  }

  /**
   * Activate all objects in the set (bulk activation)
   *
   * Uses SAP's bulk activation endpoint for efficiency.
   * All objects are activated in a single request.
   *
   * @param options - Activation options
   * @returns Activation result with success/failure counts
   */
  async activateAll(
    options: BulkActivateOptions = {},
  ): Promise<ActivationResult> {
    const { onProgress } = options;

    if (this.objects.length === 0) {
      return { success: 0, failed: 0, messages: [] };
    }

    onProgress?.(`Activating ${this.objects.length} objects...`);

    const readOnlyObjects = this.objects.filter(
      (obj) => obj instanceof AdkReadOnlyDiscoveryObject,
    );
    if (readOnlyObjects.length > 0) {
      const names = readOnlyObjects.map((obj) => obj.name).join(', ');
      return {
        success: 0,
        failed: this.objects.length,
        messages: [`Read-only discovery objects cannot be activated: ${names}`],
      };
    }

    // Build activation request XML
    const objectRefs = this.objects
      .map(
        (obj) =>
          `<adtcore:objectReference adtcore:uri="${obj.objectUri}" adtcore:type="${obj.type}" adtcore:name="${obj.name}"/>`,
      )
      .join('\n  ');

    const activationXml = `<?xml version="1.0" encoding="UTF-8"?>
<adtcore:objectReferences xmlns:adtcore="http://www.sap.com/adt/core">
  ${objectRefs}
</adtcore:objectReferences>`;

    try {
      const response = await this.ctx.client.fetch(
        '/sap/bc/adt/activation?method=activate&preauditRequested=true',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/xml',
            Accept: 'application/xml',
          },
          body: activationXml,
        },
      );

      // NOTE: Could parse actual response XML for detailed messages
      return {
        success: this.objects.length,
        failed: 0,
        messages: [],
        response: String(response),
      };
    } catch (error) {
      return {
        success: 0,
        failed: this.objects.length,
        messages: [error instanceof Error ? error.message : String(error)],
      };
    }
  }

  /**
   * Step 2b: Retry deferred sources after activation.
   *
   * Some includes (e.g., testclasses) may not exist until activation creates
   * them. Failures are folded back into `saveResult` counts.
   */
  private async retryDeferredSources(
    r: BulkSaveResult['results'][number],
    saveResult: BulkSaveResult,
    transport: string | undefined,
  ): Promise<void> {
    const obj = r.object as any;
    const deferred = obj._deferredSources as [string, string][] | undefined;
    if (deferred && deferred.length > 0) {
      try {
        // Re-lock for deferred source saves
        const lock = await r.object.lock(transport);
        const effectiveTransport = resolveLockCorrelation(lock, transport);
        for (const [key, source] of deferred) {
          await obj.saveIncludeSource(key, source, {
            lockHandle: lock.handle,
            transport: effectiveTransport,
          });
        }
        // Re-activate after saving deferred sources
        const deferredSet = new AdkObjectSet(this.ctx);
        deferredSet.add(r.object);
        const deferredActivation = await deferredSet.activateAll();
        if (deferredActivation.failed > 0) {
          throw new Error(
            `Deferred activation failed: ${
              deferredActivation.messages.join('; ') || 'unknown error'
            }`,
          );
        }
        delete obj._deferredSources;
      } catch (error) {
        r.success = false;
        r.error = `Deferred source deployment failed: ${
          error instanceof Error ? error.message : String(error)
        }`;
        saveResult.success--;
        saveResult.failed++;
      } finally {
        try {
          await r.object.unlock();
        } catch {
          // Ignore unlock failures
        }
      }
    }
  }

  /**
   * Save all objects as inactive, then bulk activate, then unlock
   *
   * This is the recommended pattern for deploying multiple objects:
   * 1. Save all objects as inactive (handles dependencies)
   * 2. Bulk activate all saved objects
   * 3. Unlock all objects
   *
   * @param options - Save options (transport required)
   * @returns Combined result of save and activation
   */
  async deploy(options: BulkSaveOptions & { activate?: boolean }): Promise<{
    save: BulkSaveResult;
    activation?: ActivationResult;
  }> {
    const { activate = true, ...saveOptions } = options;

    try {
      // Step 1: Save all as inactive
      const saveResult = await this.saveAll({
        ...saveOptions,
        inactive: true,
      });

      // Step 2: Bulk activate (only successfully saved objects)
      let activationResult: ActivationResult | undefined;

      if (activate && saveResult.success > 0) {
        // Create a temporary set with only saved objects for activation
        const savedSet = new AdkObjectSet(this.ctx);
        for (const r of saveResult.results) {
          if (r.success) {
            savedSet.add(r.object);
          }
        }

        activationResult = await savedSet.activateAll();

        for (const r of saveResult.results) {
          if (!r.success) continue;
          await this.retryDeferredSources(r, saveResult, saveOptions.transport);
        }
      }

      return {
        save: saveResult,
        activation: activationResult,
      };
    } finally {
      // Step 3: Always unlock all objects
      await this.unlockAll();
    }
  }

  /**
   * Lock all objects in the set
   *
   * @returns Array of lock handles
   */
  async lockAll(): Promise<LockHandle[]> {
    const handles: LockHandle[] = [];

    for (const obj of this.objects) {
      const handle = await obj.lock();
      handles.push(handle);
    }

    return handles;
  }

  /**
   * Unlock all objects in the set
   */
  async unlockAll(): Promise<void> {
    for (const obj of this.objects) {
      try {
        await obj.unlock();
      } catch {
        // Ignore unlock failures - object may not have been locked
      }
    }
  }

  /**
   * Load all objects (fetch data from SAP)
   *
   * @param options - Load options
   * @returns This set (for chaining)
   */
  async loadAll(options: { parallel?: boolean } = {}): Promise<this> {
    const { parallel = false } = options;

    if (parallel) {
      await Promise.all(this.objects.map((obj) => obj.load()));
    } else {
      for (const obj of this.objects) {
        await obj.load();
      }
    }

    return this;
  }

  // ============================================
  // Static Factory Methods
  // ============================================

  /**
   * Create an object set from an array of objects
   */
  static from(objects: AdkObject[], ctx: AdkContext): AdkObjectSet {
    const set = new AdkObjectSet(ctx);
    set.addAll(objects);
    return set;
  }

  /**
   * Create an object set by collecting from an async generator
   *
   * Collects all objects yielded by the generator into the set.
   * Useful for collecting objects from format plugin export generators.
   *
   * @param generator - Async generator yielding AdkObject instances
   * @param ctx - ADK context for the set
   * @param options - Collection options
   * @returns Promise resolving to populated AdkObjectSet
   */
  static async fromGenerator(
    generator: AsyncGenerator<AdkObject>,
    ctx: AdkContext,
    options: {
      /** Filter function to include/exclude objects */
      filter?: (obj: AdkObject) => boolean;
      /** Callback for each object collected */
      onObject?: (obj: AdkObject) => void;
    } = {},
  ): Promise<AdkObjectSet> {
    const { filter, onObject } = options;
    const set = new AdkObjectSet(ctx);

    for await (const obj of generator) {
      // Apply filter if provided
      if (filter && !filter(obj)) {
        continue;
      }

      set.add(obj);
      onObject?.(obj);
    }

    return set;
  }
}
