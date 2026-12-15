/**
 * FUGR/I - ABAP Function-Group Include
 *
 * Public interface for embedded function-group include objects.
 * Based on ADT fincludes:abapFunctionGroupInclude XML structure.
 */

import type { AbapObject } from '../../../../base/types';

/**
 * ABAP Function-Group Include interface
 *
 * Plugins work with this interface - implementation is internal.
 * Mirrors ADT fincludes:abapFunctionGroupInclude structure.
 */
export interface AbapFunctionInclude extends AbapObject {
  readonly kind: 'FunctionInclude';

  /** Parent function group name */
  readonly groupName: string;

  // Core attributes (from adtcore:*)
  readonly version: string;
  readonly language: string;
  readonly createdAt: Date;
  readonly createdBy: string;
  readonly changedAt: Date;
  readonly changedBy: string;

  // Source attributes (from abapsource:*)
  readonly sourceUri: string;

  /**
   * Get function-group include source code
   */
  getSource(): Promise<string>;
}
