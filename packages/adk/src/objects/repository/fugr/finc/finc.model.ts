/**
 * FUGR/I - ABAP Function-Group Include
 *
 * ADK object for embedded function-group includes (FUGR/I).
 * Includes are child objects of function groups - they are accessed via
 * the parent group's URL path and require the group name for all
 * operations, mirroring function modules (FUGR/FF). The shared
 * group-child lifecycle lives in `AdkFunctionGroupChild`.
 */

import { FunctionInclude as FunctionIncludeKind } from '../../../../base/kinds';
import { getGlobalContext } from '../../../../base/global-context';
import type { AdkContext } from '../../../../base/context';
import {
  AdkFunctionGroupChild,
  type FunctionGroupChildContract,
} from '../group-child.model';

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

/** Options for creating an embedded function-group include. */
export interface CreateFunctionIncludeOptions {
  groupName: string;
  name: string;
  description: string;
  transport?: string;
  ctx?: AdkContext;
}

/** Reference to an embedded function-group include within its group. */
export interface FunctionIncludeRef {
  groupName: string;
  name: string;
  ctx?: AdkContext;
}

/** Options for deleting an embedded function-group include. */
export interface DeleteFunctionIncludeOptions extends FunctionIncludeRef {
  transport?: string;
  lockHandle?: string;
}

/**
 * Parse custom-include names out of a function group's object-structure
 * document. Both attribute orders are recognized; the system TOP/SAPL
 * programs are excluded so live discovery never duplicates them.
 */
function customIncludeNamesFromObjectStructure(
  structure: unknown,
  groupName: string,
): string[] {
  const groupLower = groupName.toLowerCase();
  const systemIncludes = new Set([`l${groupLower}top`, `sapl${groupLower}`]);
  const text = String(structure);
  const names = new Set<string>();
  const patterns = [
    /type="FUGR\/I"[^>]*adtcore:name="([^"]+)"/g,
    /adtcore:name="([^"]+)"[^>]*type="FUGR\/I"/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const decoded = match[1].toLowerCase();
      if (!systemIncludes.has(decoded)) names.add(decoded);
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * ADK Function-Group Include object
 *
 * Function-group includes are child objects of function groups. Unlike
 * main objects (classes, interfaces, etc.), they don't have their own
 * package reference. All API operations require the parent group name in
 * the URL path and fail closed while it is unset.
 */
export class AdkFunctionInclude extends AdkFunctionGroupChild<
  typeof FunctionIncludeKind,
  FunctionIncludeXml
> {
  static readonly kind = FunctionIncludeKind;
  readonly kind = AdkFunctionInclude.kind;

  protected override get childSegment(): string {
    return 'includes';
  }

  protected override get wrapperKey() {
    return 'abapFunctionGroupInclude';
  }

  protected override get crudContract(): FunctionGroupChildContract {
    return this.ctx.client.adt.functions.groups.fincludes;
  }

  protected override unwrap(
    response: Record<string, unknown>,
  ): FunctionIncludeXml | undefined {
    return (response as FunctionIncludeResponse).abapFunctionGroupInclude;
  }

  protected override wrap(payload: Record<string, unknown>): unknown {
    return { abapFunctionGroupInclude: payload };
  }

  protected override skeletonFrom(
    data: Record<string, unknown>,
  ): Record<string, unknown> {
    // Includes only need name, type, and description. No packageRef —
    // they inherit the package from their parent FUGR.
    return {
      name: data.name,
      type: data.type,
      description: data.description ?? '',
    };
  }

  // ============================================
  // Static Factory Methods
  // ============================================

  /**
   * Get a function-group include by reference. The optional ctx defaults
   * to the global ADK context.
   */
  static async get(ref: FunctionIncludeRef): Promise<AdkFunctionInclude> {
    const context = ref.ctx ?? getGlobalContext();
    return new AdkFunctionInclude(context, ref.groupName, ref.name).load();
  }

  /**
   * Check if a function-group include exists on SAP. Only a confirmed
   * not-found (404) reads as `false`; authorization/transport failures
   * propagate so callers cannot mistake them for absence.
   */
  static async exists(ref: FunctionIncludeRef): Promise<boolean> {
    try {
      await AdkFunctionInclude.get(ref);
      return true;
    } catch (error) {
      const context = ref.ctx ?? getGlobalContext();
      const probe = new AdkFunctionInclude(context, ref.groupName, ref.name);
      if (probe.isNotFoundError(error)) return false;
      throw error;
    }
  }

  /**
   * Discover the custom embedded includes of a function group (lowercase
   * decoded names, system TOP/SAPL excluded) via the object-structure
   * endpoint. Failures propagate — callers must not treat a failed
   * discovery as "the group has no custom includes".
   */
  static async listInGroup(
    groupName: string,
    ctx?: AdkContext,
  ): Promise<string[]> {
    const context = ctx ?? getGlobalContext();
    const structure =
      await context.client.adt.functions.groups.objectstructure(groupName);
    return customIncludeNamesFromObjectStructure(structure, groupName);
  }

  /**
   * Create a new embedded function-group include on SAP.
   */
  static async create(
    options: CreateFunctionIncludeOptions,
  ): Promise<AdkFunctionInclude> {
    const context = options.ctx ?? getGlobalContext();
    const groupName = options.groupName.toUpperCase();
    const name = options.name.toUpperCase();
    const include = new AdkFunctionInclude(context, groupName, name);
    include.setData({
      name,
      type: 'FUGR/I',
      description: options.description,
    } as unknown as FunctionIncludeXml);
    await include.save({ transport: options.transport, mode: 'create' });
    return include;
  }

  /**
   * Delete a function-group include from SAP.
   */
  static async delete(options: DeleteFunctionIncludeOptions): Promise<void> {
    const context = options.ctx ?? getGlobalContext();
    const groupName = options.groupName.toUpperCase();
    const name = options.name.toUpperCase();
    const include = new AdkFunctionInclude(context, groupName, name);
    // Fail closed on an empty group instead of dispatching a DELETE
    // against `/groups//includes/<name>`.
    include.requireGroupName();
    await include.crudContract.delete(groupName, name, {
      corrNr: options.transport,
      lockHandle: options.lockHandle,
    });
  }
}

// Self-register with ADK registry
// Note: Uses 'FUGR/I' (the SAP subtype) because in SAP, embedded
// function-group includes have ADT type FUGR/I.
import {
  registerObjectType,
  type AdkObjectConstructor,
} from '../../../../base/registry';
// The registry constructor contract is (ctx, nameOrData); group children
// additionally accept a group name, so their constructors are widened here.
registerObjectType(
  'FUGR/I',
  FunctionIncludeKind,
  AdkFunctionInclude as unknown as AdkObjectConstructor<AdkFunctionInclude>,
  { endpoint: 'functions/groups' },
);
