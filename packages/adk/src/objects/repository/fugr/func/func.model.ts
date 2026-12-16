/**
 * FUGR/FF - ABAP Function Module
 *
 * ADK object for ABAP function modules (FUGR/FF).
 * Function modules are child objects of function groups - they are accessed
 * via the parent group's URL path and require the group name for all operations.
 * The shared group-child lifecycle lives in `AdkFunctionGroupChild`.
 */

import { FunctionModule as FunctionModuleKind } from '../../../../base/kinds';
import { getGlobalContext } from '../../../../base/global-context';
import type { AdkContext } from '../../../../base/context';
import {
  AdkFunctionGroupChild,
  type FunctionGroupChildContract,
} from '../group-child.model';

// Import response type from ADT integration layer
import type { FunctionModuleResponse } from '../../../../base/adt';

/**
 * Function module data type - unwrap from root element
 *
 * The schema wraps everything in an 'abapFunctionModule' element, so we unwrap it here
 * to provide a flat structure for ADK consumers.
 */
export type FunctionModuleXml = FunctionModuleResponse['abapFunctionModule'];

/** `true` for a `*"----` comment-block delimiter line. */
function isCommentDashesLine(trimmed: string): boolean {
  return trimmed.startsWith('*"') && trimmed.includes('---');
}

/** `true` for a `*"` comment line (accepts `undefined` for end-of-source). */
function isCommentLine(line: string | undefined): boolean {
  return Boolean(line?.startsWith('*"'));
}

/**
 * ADK Function Module object
 *
 * Function modules are child objects of function groups. Unlike main objects
 * (classes, interfaces, etc.), they don't have their own package reference.
 * All API operations require the parent group name in the URL path and fail
 * closed while it is unset.
 */
export class AdkFunctionModule extends AdkFunctionGroupChild<
  typeof FunctionModuleKind,
  FunctionModuleXml
> {
  static readonly kind = FunctionModuleKind;
  readonly kind = AdkFunctionModule.kind;

  protected override get childSegment(): string {
    return 'fmodules';
  }

  protected override get wrapperKey() {
    return 'abapFunctionModule';
  }

  protected override get crudContract(): FunctionGroupChildContract {
    return this.ctx.client.adt.functions.groups.fmodules;
  }

  protected override unwrap(
    response: Record<string, unknown>,
  ): FunctionModuleXml | undefined {
    return (response as FunctionModuleResponse).abapFunctionModule;
  }

  protected override wrap(payload: Record<string, unknown>): unknown {
    return { abapFunctionModule: payload };
  }

  protected override skeletonFrom(
    data: Record<string, unknown>,
  ): Record<string, unknown> {
    // FMs only need name, type, description, and processing attributes.
    // No packageRef — FMs inherit the package from their parent FUGR.
    return {
      name: data.name,
      type: data.type,
      description: data.description ?? '',
      processingType: data.processingType,
      basXMLEnabled: data.basXMLEnabled,
    };
  }

  /**
   * FM source saves first PUT metadata (SAP ignores processingType and
   * other attributes during POST), then refresh the source ETag because
   * the metadata PUT changes the object version.
   */
  protected override async beforeSourcePut(options?: {
    lockHandle?: string;
    transport?: string;
  }): Promise<void> {
    await this.saveViaContract('update', {
      lockHandle: options?.lockHandle,
      transport: options?.transport,
    });
    await this.crudContract.source.main.get(this.requireGroupName(), this.name);
  }

  /** Strip the parameter comment block before the source PUT. */
  protected override prepareSourceForSave(source: string): string {
    return this.stripParameterCommentBlock(source);
  }

  /**
   * Compare only the function body: SAP reconstructs the FUNCTION header
   * (uppercase name + template comments) when returning source, while the
   * local copy carries the abapGit "Local Interface" comment block.
   */
  protected override pendingSourcesMatch(
    local: string,
    remote: string,
  ): boolean {
    const localBody = this.extractFunctionBody(
      this.stripParameterCommentBlock(local),
    );
    const remoteBody = this.extractFunctionBody(remote);
    return this.normalizeSource(localBody) === this.normalizeSource(remoteBody);
  }

  /**
   * Strip the parameter comment block from FM source code.
   *
   * abapGit serializes FM source with a "Local Interface" comment block
   * that describes IMPORTING/EXPORTING/CHANGING/TABLES/EXCEPTIONS.
   * SAP ADT rejects this block when saving source — it manages the
   * interface metadata separately. Strip it before sending.
   *
   * Pattern:
   * ```
   * *"----------------------------------------------------------------------
   * *"*"Local Interface:
   * *"  IMPORTING ...
   * *"----------------------------------------------------------------------
   * ```
   */
  private stripParameterCommentBlock(source: string): string {
    const lines = source.split('\n');
    const result: string[] = [];
    let inBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trimEnd();

      if (!inBlock) {
        // Start of comment block — check if next line is Local Interface
        if (
          isCommentDashesLine(trimmed) &&
          isCommentLine(lines[i + 1]?.trimEnd())
        ) {
          inBlock = true;
          continue;
        }
      } else {
        if (isCommentDashesLine(trimmed)) {
          // End of comment block
          inBlock = false;
          continue;
        }
        if (isCommentLine(trimmed)) {
          // Inside the comment block — skip
          continue;
        }
        // Not a *" line — block ended without closing dashes (shouldn't happen)
        inBlock = false;
      }

      result.push(lines[i]);
    }

    return result.join('\n');
  }

  /**
   * Extract the body of a FUNCTION...ENDFUNCTION block.
   *
   * SAP reconstructs the FUNCTION header when returning source code:
   *   Local:  `FUNCTION zage_fm.`                         (lowercase, period inline)
   *   SAP:    `FUNCTION ZAGE_FM\n " template comment"\n.` (uppercase, period on own line)
   *
   * The body between the header and ENDFUNCTION is identical, so we compare
   * only that part. The header ends at the first period that terminates the
   * FUNCTION statement (either inline `FUNCTION name.` or on a separate line `.`).
   */
  private extractFunctionBody(source: string): string {
    const lines = source.split('\n');
    let bodyStart = 0;
    let bodyEnd = lines.length;

    // Find the end of the FUNCTION header — the first line whose trimmed
    // content is just "." or that ends with "." on the FUNCTION line itself.
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trimEnd();
      if (i === 0 && /^FUNCTION\s+\S+\.\s*$/i.test(trimmed)) {
        // Period on the same line as FUNCTION
        bodyStart = i + 1;
        break;
      }
      if (i > 0 && trimmed === '.') {
        // Period on its own line (SAP style)
        bodyStart = i + 1;
        break;
      }
    }

    // Find ENDFUNCTION
    for (let i = lines.length - 1; i >= bodyStart; i--) {
      if (/^\s*ENDFUNCTION\.\s*$/i.test(lines[i].trimEnd())) {
        bodyEnd = i;
        break;
      }
    }

    return lines.slice(bodyStart, bodyEnd).join('\n');
  }

  // ============================================
  // Static Factory Method
  // ============================================

  /**
   * Get a function module by name
   *
   * @param groupName - Parent function group name
   * @param name - Function module name
   * @param ctx - Optional ADK context (uses global if not provided)
   */
  static async get(
    groupName: string,
    name: string,
    ctx?: AdkContext,
  ): Promise<AdkFunctionModule> {
    const context = ctx ?? getGlobalContext();
    return new AdkFunctionModule(context, groupName, name).load();
  }

  /**
   * Check if a function module exists on SAP
   */
  static async exists(
    groupName: string,
    name: string,
    ctx?: AdkContext,
  ): Promise<boolean> {
    try {
      await AdkFunctionModule.get(groupName, name, ctx);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a new ABAP function module on SAP
   */
  static async create(
    groupName: string,
    name: string,
    description: string,
    options?: { transport?: string; processingType?: string },
    ctx?: AdkContext,
  ): Promise<AdkFunctionModule> {
    const context = ctx ?? getGlobalContext();
    const fm = new AdkFunctionModule(
      context,
      groupName.toUpperCase(),
      name.toUpperCase(),
    );
    fm.setData({
      name: name.toUpperCase(),
      type: 'FUGR/FF',
      description,
      processingType: options?.processingType ?? 'normal',
    } as unknown as FunctionModuleXml);
    await fm.save({ transport: options?.transport, mode: 'create' });
    return fm;
  }

  /**
   * Delete a function module from SAP
   */
  static async delete(
    groupName: string,
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    const fm = new AdkFunctionModule(
      context,
      groupName.toUpperCase(),
      name.toUpperCase(),
    );
    // Fail closed on an empty group instead of dispatching a DELETE
    // against `/groups//fmodules/<name>`.
    fm.requireGroupName();
    await fm.crudContract.delete(groupName.toUpperCase(), name.toUpperCase(), {
      corrNr: options?.transport,
      lockHandle: options?.lockHandle,
    });
  }
}

// Self-register with ADK registry
// Note: Uses 'FUGR/FF' (the SAP subtype) rather than 'FUNC'
// because in SAP, function modules have ADT type FUGR/FF
import {
  registerObjectType,
  type AdkObjectConstructor,
} from '../../../../base/registry';
// The registry constructor contract is (ctx, nameOrData); group children
// additionally accept a group name, so their constructors are widened here.
registerObjectType(
  'FUGR/FF',
  FunctionModuleKind,
  AdkFunctionModule as unknown as AdkObjectConstructor<AdkFunctionModule>,
  { endpoint: 'functions/groups' },
);
