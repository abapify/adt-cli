# Design — Transaction AFF Read Validation Boundary

## Upstream constraint inventory

The upstream `/tmp/aff-enho/file-formats/tran/tran-v1.json` schema declares an object requiring `formatVersion`, `header`, and `generalInformation`; `formatVersion` is constant `"1"`. It also declares `additionalProperties: false` at the root and throughout known object shapes.

The header requires `description` and `originalLanguage`; description has maximum length 80, original language minimum length 2, and optional `abapLanguageVersion` is one of `standard`, `keyUser`, or `cloudDevelopment`.

General information requires `transactionType`, one of `dialogTransaction`, `ooTransaction`, `parameterTransaction`, `reportTransaction`, or `variantTransaction`; optional `lockStatus` is `locked` or `notLocked`. Family sections are independent optional objects in the schema. When present, their internal requirements are:

- dialog: optional program maximum 40, optional dynpro maximum 4 matching `^[0-9]+$`, and required maintenance mode `allowed`/`notAllowed`;
- parameter: required parent transaction maximum 20, optional initial-screen mode `skip`/`show`, and optional parameter rows whose required names are maximum 132 and whose values are maximum 50;
- report: optional report maximum 40, optional dynpro maximum 4 matching `^[0-9]+$`, and optional variant maximum 14;
- OO: required class maximum 30 and method maximum 61, optional local/model booleans, program maximum 40, and update mode `notSet`/`asynchronous`/`synchronous`/`local`;
- variant: required parent transaction maximum 20, optional cross-client boolean, and optional variant names maximum 30.

The schema also constrains optional services and relationship arrays, UI attributes (including service maximum 14 and mode enums), and authorization structures (including required authorization-default mode/default-values fields, enum values, nested object names, and field-value lengths). These sections are not currently consumed by the transaction page.

## Decision: read validation versus authoring validation

The validator SHALL enforce stable structural constraints for every upstream AFF v1 field it recognizes: primitive type, enum membership, minimum/maximum string length, numeric dynpro pattern, array item shape, boolean type, and required fields inside an object once that object is present. This is appropriate for read validation because accepting values outside those limits would publish malformed current evidence as typed truth. The validator SHALL also accept the upstream example exactly as centralized in `adt-fixtures`.

The validator SHALL NOT enforce upstream `additionalProperties: false` at the root or inside known objects. That constraint is appropriate for authoring/generation, where emitting unknown keys would produce non-compliant AFF. It is intentionally inappropriate for this forward-compatible read contract: SAP can add optional AFF v1 sections or fields, and readers should preserve unknown extensions instead of dropping an otherwise usable object. The existing root `[key: string]: unknown` contract and the established test for unknown extensions therefore remain authoritative. Unknown properties are preserved but not typed or interpreted.

The schema does not require the family object matching `transactionType` to exist, and it does not enforce cross-field consistency between `transactionType` and present family sections. The read validator therefore does not invent those live-SAP semantics. Requirements such as dialog `stvMaintenanceMode` apply only when `dialogTransaction` itself is present. Unsupported OO, parameter, and variant families remain valid AFF input but still fall back generically in the TUI because their typed rendering is outside the current narrow product slice. Upstream `required` means property presence rather than non-blank string content; independently of upstream, the pre-existing local read guard that required strings must not be blank is retained as fail-closed incomplete-evidence behavior rather than as a live-SAP claim.

## Implementation shape

The implementation keeps validation declarative by extending the existing rule-table approach with string bounds/patterns, booleans, and arrays rather than embedding ad hoc nested conditionals. A single rule walker reports stable dotted paths through `TransactionAffValidationError`. The upstream shape table is hand-maintained contract code; no generated schema output is edited.
