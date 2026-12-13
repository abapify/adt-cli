# Proposal — Align Transaction AFF Validation With Upstream Constraints

## Why

The transaction AFF v1 read validator currently checks only broad object/string/enum shape. The upstream SAP `abap-file-formats` TRAN schema imposes additional stable constraints for fields already accepted by the validator, including string lengths, the ABAP language-version enum, numeric dynpro numbers, and fields required inside family-specific objects when those objects are present. Without those checks, malformed AFF evidence can be published as typed transaction data and rendered as if it were valid current evidence.

## What changes

- Extend `validateTransactionAffV1` with declarative structural validation for upstream AFF v1 scalar constraints: string lengths, enums, booleans, arrays, required fields within present objects, and numeric dynpro patterns.
- Cover the upstream TRAN example as AFF shape evidence, while keeping the unsupported parameter-transaction family generically falling back in the TUI.
- Add regression tests for malformed lengths, enums, numeric dynpro values, and conditionally required family fields.
- Preserve forward-compatible reads by continuing to accept properties the validator does not know, rather than applying upstream authoring-only `additionalProperties: false` boundaries.

## Scope boundaries

Read-only validation only. No generated schema files, writes, live SAP validation claims, or support expansion for OO/parameter/variant transaction pages. Upstream examples are AFF shape evidence, not live SAP captures.
