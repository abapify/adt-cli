import { z } from 'zod';
import { safeRelativePath } from './repository';
import { sapNoteUrl } from './identity';

const positiveBoundedInt = z.number().int().min(1).max(32);

export const flowConfigSchema = z
  .object({
    format: z
      .object({
        id: z.string().trim().min(1),
        options: z
          .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
          .optional(),
      })
      .strict(),
    include: z
      .object({
        objectTypes: z.array(z.string().trim().min(1)).optional(),
        packages: z.array(z.string().trim().min(1)).optional(),
        applicationComponents: z.array(z.string().trim().min(1)).optional(),
      })
      .strict()
      .optional(),
    concurrency: z
      .object({
        metadata: positiveBoundedInt.optional(),
        sources: positiveBoundedInt.optional(),
      })
      .strict()
      .optional(),
    maxSourceBytes: z
      .number()
      .int()
      .min(1)
      .max(64 * 1024 * 1024)
      .optional(),
  })
  .strict();

export const ownedSourceFileSchema = z
  .object({
    path: z.string().min(1),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    role: z.literal('source'),
    sourceComponent: z.string().min(1),
  })
  .refine(
    ({ path }) => {
      try {
        safeRelativePath(path);
        return true;
      } catch {
        return false;
      }
    },
    {
      message:
        'Owned source file path must be a safe repository-relative path.',
      path: ['path'],
    },
  );

export const ownedMetadataFileSchema = z
  .object({
    path: z.string().min(1),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    role: z.literal('metadata'),
  })
  .refine(
    ({ path }) => {
      try {
        safeRelativePath(path);
        return true;
      } catch {
        return false;
      }
    },
    {
      message:
        'Owned metadata file path must be a safe repository-relative path.',
      path: ['path'],
    },
  );

export const ownedFileSchema = z.union([
  ownedSourceFileSchema,
  ownedMetadataFileSchema,
]);

export const sourceSelectionSchema = z.object({
  component: z.string().min(1),
  versionId: z.string().min(1),
  sourceUri: z.string().min(1),
});

export const objectOmissionSchema = z.object({
  component: z.string().min(1),
  diagnostic: z.string().min(1),
  sourceTransport: z.string().min(1).optional(),
});

export const transportObjectInventoryEntrySchema = z.object({
  pgmid: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
  wbtype: z.string().min(1).optional(),
  uri: z.string().startsWith('/sap/bc/adt/').optional(),
  objFunc: z.string(),
  sourceTransport: z.string().min(1),
});

/**
 * Component-granular deletion evidence normalized from the exact source
 * manifest. CTS inventory rows do not identify source components, so this
 * transport-scoped record is the precise audit shape for component deletions
 * that do not justify an object-level tombstone.
 */
export const componentDeletionSchema = z.object({
  pgmid: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
  component: z.string().min(1),
  sourceTransport: z.string().min(1),
});

export const objectDescriptorSchema = z
  .object({
    schemaVersion: z.literal(1),
    formatVersion: z.literal(1),
    identity: z.object({
      canonical: z.string().min(1),
      pgmid: z.string().min(1),
      type: z.string().min(1),
      name: z.string().min(1),
    }),
    state: z.enum(['present', 'deleted', 'omitted']),
    /** Independent deletion invalidates cached transport-to-object boundaries. */
    requiresInventoryRefresh: z.literal(true).optional(),
    packagePath: z.array(z.string()),
    selections: z.array(sourceSelectionSchema),
    ownedFiles: z.array(ownedFileSchema),
    omissions: z.array(objectOmissionSchema).optional(),
    /** Typed inexact evidence used for the present object; never a payload copy. */
    caveats: z.array(objectOmissionSchema).optional(),
    configDigest: z.string().regex(/^[a-f0-9]{64}$/),
    formatDigest: z.string().regex(/^[a-f0-9]{64}$/),
    /**
     * The checkout boundary whose materialization wrote the present
     * descriptor. Absent on descriptors written before this field existed.
     * Text-pool folding requires matching boundary provenance: the AFF
     * `.properties` family holds the boundary content its checkout
     * materialized, so folding it into a different boundary's `.prog.xml`
     * would mislabel the text pool.
     */
    checkoutMode: z.enum(['base', 'head']).optional(),
  })
  .superRefine((value, ctx) => {
    const { identity } = value;
    const expected = `${identity.pgmid}/${identity.type}/${identity.name}`;
    if (identity.canonical !== expected) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Descriptor canonical identity does not match pgmid/type/name.',
        path: ['identity', 'canonical'],
      });
    }
    if (
      (value.state === 'deleted' || value.state === 'omitted') &&
      (value.selections.length > 0 || value.ownedFiles.length > 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Deleted and omitted descriptors must have empty selections and ownedFiles.',
        path: ['state'],
      });
    }
    if (value.state !== 'present' && value.caveats !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only present descriptors may carry caveat evidence.',
        path: ['caveats'],
      });
    }
    if (value.state === 'omitted' && (value.omissions?.length ?? 0) === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Omitted descriptors must record at least one omission.',
        path: ['omissions'],
      });
    }
  });

export const transportDescriptorSchema = z.object({
  schemaVersion: z.literal(1),
  requestedTransports: z.array(z.string().min(1)),
  scopeTransports: z.array(z.string().min(1)),
  inventory: z.array(transportObjectInventoryEntrySchema).optional(),
  /**
   * Exact component deletions carried by this transport. Unlike a deleted
   * object descriptor, one row names only the deleted source component and
   * does not imply anything about the containing object's other components.
   * New descriptors always carry the array, even when empty: a missing field
   * is pre-component-audit cache and must not satisfy the exact-head fast path.
   */
  componentDeletions: z.array(componentDeletionSchema).optional(),
  /**
   * Present only after the manifest was checked for explicit subtype
   * conflicts before any exact-head reuse. New descriptors always carry it;
   * older descriptors may predate that fail-closed audit and must not satisfy
   * the exact-head fast path.
   */
  subtypeConflictAudit: z.literal(true).optional(),
  objects: z.array(z.string().min(1)),
  configDigest: z.string().regex(/^[a-f0-9]{64}$/),
  formatDigest: z.string().regex(/^[a-f0-9]{64}$/),
  /** Present only when at least one object was deliberately omitted. */
  incomplete: z.literal(true).optional(),
});

export const noteTouchedObjectSchema = z
  .object({
    pgmid: z.string().min(1),
    type: z.string().min(1),
    name: z.string().min(1),
    wbtype: z.string().min(1).optional(),
  })
  .strict();

/** One caller (usage-reference hit) whose package matched the requested prefixes. */
export const noteImpactedCallerSchema = z
  .object({
    name: z.string().min(1),
    type: z.string().min(1).optional(),
    uri: z.string().min(1).optional(),
    packageName: z.string().min(1).optional(),
    usageInformation: z.string().min(1).optional(),
  })
  .strict();

/**
 * Characters allowed in persisted impact error text (see
 * `noteImpactErrorMessage`): URLs, credentials, hostnames, and raw protocol
 * payloads all require characters outside this set.
 */
export const SAFE_IMPACT_ERROR_TEXT = /^[A-Za-z0-9 :()._,-]{1,200}$/;

/** Per-object where-used outcome; fail-open statuses keep checkout alive. */
export const noteObjectImpactSchema = z
  .object({
    pgmid: z.string().min(1),
    type: z.string().min(1),
    name: z.string().min(1),
    status: z.enum(['analyzed', 'unresolved', 'error']),
    resolvedUri: z.string().min(1).optional(),
    totalReferences: z.number().int().nonnegative().optional(),
    callers: z.array(noteImpactedCallerSchema),
    error: z.string().regex(SAFE_IMPACT_ERROR_TEXT).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    // Field contracts per status: analyzed objects carry their resolved URI,
    // errored objects carry the safe error summary, and unresolved objects
    // carry neither.
    if (data.status === 'analyzed' && data.resolvedUri === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Analyzed impact must record the resolved URI.',
        path: ['resolvedUri'],
      });
    }
    if (data.status === 'error' && data.error === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Errored impact must record the safe error summary.',
        path: ['error'],
      });
    }
    if (
      data.status === 'unresolved' &&
      (data.resolvedUri !== undefined || data.error !== undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Unresolved impact must not carry resolution or error evidence.',
        path: ['status'],
      });
    }
  });

/** Optional where-used impact enrichment computed against custom packages. */
export const noteImpactSchema = z
  .object({
    packagePrefixes: z.array(z.string().min(1)).min(1),
    objects: z.array(noteObjectImpactSchema),
  })
  .strict();

/**
 * Metadata-only SAP Note descriptor persisted at `.adt/notes/<note>.json`.
 * It records which transports carried the note, its correction instructions,
 * and the objects the note touches — never SAP source bytes. `impact` is an
 * optional enrichment: descriptors written without it stay fully valid, so
 * older workspaces keep parsing unchanged.
 *
 * SAP CTS E071 inventory links `R3TR/NOTE`, `R3TR/CINS`, and touched objects
 * only at transport scope (no per-note foreign key exists in the CTS XML),
 * so a transport carrying several notes contributes its correction
 * instructions and touched objects to each of those notes.
 */
export const noteDescriptorSchema = z
  .object({
    schemaVersion: z.literal(1),
    noteNumber: z.string().regex(/^(?!0{10}$)\d{10}$/),
    url: z.string().regex(/^https:\/\/me\.sap\.com\/notes\/[1-9]\d{0,9}$/),
    transports: z.array(z.string().min(1)).min(1),
    correctionInstructions: z.array(z.string().min(1)),
    touchedObjects: z.array(noteTouchedObjectSchema),
    impact: noteImpactSchema.optional(),
    configDigest: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
  .superRefine((data, ctx) => {
    // Cross-field check: the URL must identify the descriptor's own note
    // number, so a valid-looking URL naming a different note fails here —
    // matching the consistency check applied when persisted descriptors
    // are read back for merge. Zod v4 runs checks even when earlier field
    // issues exist, so an invalid note number must surface its own message
    // instead of throwing here.
    let expectedUrl: string;
    try {
      expectedUrl = sapNoteUrl(data.noteNumber);
    } catch {
      return;
    }
    if (data.url !== expectedUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'The URL must identify the descriptor note number.',
        path: ['url'],
      });
    }
  });

export type ObjectDescriptor = z.infer<typeof objectDescriptorSchema>;
export type ComponentDeletion = z.infer<typeof componentDeletionSchema>;
export type TransportDescriptor = z.infer<typeof transportDescriptorSchema>;
export type NoteDescriptor = z.infer<typeof noteDescriptorSchema>;
export type NoteTouchedObject = z.infer<typeof noteTouchedObjectSchema>;
export type NoteImpactedCaller = z.infer<typeof noteImpactedCallerSchema>;
export type NoteObjectImpact = z.infer<typeof noteObjectImpactSchema>;
export type NoteImpact = z.infer<typeof noteImpactSchema>;
export type OwnedFile = z.infer<typeof ownedFileSchema>;
