## ADDED Requirements

### Requirement: XSD input parsing is fail-closed

The XSD parser used by schema code generation SHALL reject XML input that is
not well-formed. It SHALL NOT continue generation from a partial document after
an XML syntax error. This requirement applies equally to target schemas and
schemas discovered through includes, imports, or redefines.

#### Scenario: Malformed custom XSD fails generation

- **WHEN** a target or dependency XSD contains malformed XML such as an
  unterminated, doubled-quote, or unquoted attribute value
- **THEN** parsing reports an error and schema code generation does not emit
  successful output derived from the partial document

#### Scenario: Warning-level malformed XML fails generation

- **WHEN** the XML parser can repair malformed input while reporting only a
  warning, such as an unquoted attribute value
- **THEN** XSD and runtime XML parsing still reject the input rather than
  treating the repaired document as valid

#### Scenario: Dependency parse errors are not swallowed

- **WHEN** dependency discovery attempts to parse a referenced schema and XML
  parsing fails
- **THEN** the failure is recorded as a codegen error and the command fails
  rather than silently omitting the dependency

#### Scenario: Input errors prevent partial generation

- **WHEN** any target or dependency schema fails parsing or linking before the
  transform phase
- **THEN** schema generators are not invoked for the remaining input and the
  command fails instead of emitting partial successful output

### Requirement: Generated schema output is deterministic under unchanged inputs

Schema code generation SHALL produce byte-identical output when run repeatedly
with unchanged schema inputs, generator code, configuration, and formatting
configuration. Generated output SHALL NOT depend on filesystem enumeration
order, process ordering, absolute paths, timestamps, or mutable cache state
within the declared deterministic input boundary.

#### Scenario: Repeated canonical generation is byte-identical

- **GIVEN** the schema input tree and generator configuration are unchanged
- **WHEN** the canonical schema generation pipeline is run twice through the
  same command
- **THEN** every generated file present after the first run is byte-identical
  after the second run and no generated file appears or disappears

#### Scenario: Filesystem ordering does not select collisions nondeterministically

- **WHEN** extraction or flattening encounters entries with the same output
  basename
- **THEN** selection follows an explicit deterministic order or the collision
  is reported rather than depending on raw filesystem enumeration order

### Requirement: Generated references are preserved or fail loudly

Transitive imported element and type references needed by the target schema
closure SHALL be represented in generated output. Invalid or unresolved
references SHALL NOT silently disappear when they are required to generate the
requested target closure.

#### Scenario: Transitive imported references remain available

- **WHEN** a target schema depends on an element or type through an imported or
  included schema chain
- **THEN** generated schema and type output preserves the reference or the
  generator reports an actionable error

#### Scenario: Invalid required references fail generation

- **WHEN** a target schema contains a reference required for output generation
  that cannot be resolved
- **THEN** the generator reports the unresolved reference and fails instead of
  silently dropping the element or type

#### Scenario: Chameleon includes use the including namespace

- **WHEN** an included schema has no target namespace and is included by a
  schema with a target namespace
- **THEN** element lookup treats the included declarations as belonging to the
  including schema's namespace without applying that inheritance to imports

#### Scenario: Included type declarations are generated in the including schema

- **WHEN** a schema directly uses the public interface-generation API with
  linked `xs:include` content and an included element references a type declared
  by that included schema
- **THEN** the included type declaration is generated in the including
  schema's type output and element references resolve to it rather than
  failing as missing or degrading to `unknown`

#### Scenario: Collision-renamed imported types use declaring export names

- **WHEN** an imported schema renames a type to avoid a TypeScript name
  collision
- **THEN** consuming generated files reference the export name produced by the
  declaring schema and alias the import when it conflicts with a local
  generated name

#### Scenario: Simple-content complex bases resolve to scalar content

- **WHEN** a complex type with simple content extends another complex type
  whose simple content ultimately restricts a scalar XSD type
- **THEN** generated TypeScript uses the scalar content type for `$value` and
  inherited simple-content attributes remain represented rather than treating
  the containing complex interface as the scalar value

#### Scenario: Restriction-derived simple content remains valid

- **WHEN** a complex simple-content type derives by restriction from another
  simple-content type and a derived type extends it
- **THEN** runtime parsing and generated TypeScript follow the restriction
  chain to the scalar content type and represent the effective inherited
  attributes rather than rejecting the base as missing simple content

#### Scenario: Simple-content lookup survives cyclic schema imports

- **WHEN** schema imports form a cycle and a simple-content base is a built-in
  scalar type or cannot resolve to a complex type
- **THEN** runtime parsing does not recurse indefinitely while looking for
  inherited attributes and either continues with no inherited complex-type
  attributes or reports the unresolved type

#### Scenario: Scalar resolution keeps the declaring schema context

- **WHEN** a simple-content inheritance chain crosses imported schemas and
  the same local type name exists in more than one schema
- **THEN** scalar type resolution continues in the schema that declared each
  base type rather than restarting lookup from the document root

#### Scenario: XML illegal characters fail parsing

- **WHEN** XSD or runtime XML input contains characters outside the legal XML
  character range, such as U+0001
- **THEN** parsing rejects the input even if the DOM implementation silently
  tolerates those characters

#### Scenario: Included declaration dependencies remain available

- **WHEN** an included schema uses namespace prefix bindings or imports needed
  by its declarations
- **THEN** direct interface generation preserves enough namespace and import
  context for those declarations to resolve rather than dropping the include's
  dependency closure

#### Scenario: Inline root type names do not collide with declared types

- **WHEN** a root element with an inline complex type has a generated name
  that would collide with a named simple or complex type
- **THEN** the type-name registry allocates deterministic distinct names and
  root references use the inline type's allocated name

### Requirement: Generated TypeScript literals are syntactically valid

Generated TypeScript string literals SHALL escape enumeration values and other
XSD string content so quotes, backslashes, and control characters cannot break
the generated compilation unit.

#### Scenario: Enumeration values with quotes remain valid TypeScript

- **WHEN** an XSD enumeration value contains a quote, apostrophe, backslash, or
  control character
- **THEN** generated TypeScript escapes the literal and remains syntactically
  valid

### Requirement: Dry-run generation does not mutate output files

Schema code generation dry-run mode SHALL NOT write or delete generated output
files. Generation hooks SHALL receive enough context to honor the same dry-run
boundary.

#### Scenario: Cleaning is skipped during dry run

- **WHEN** schema code generation runs with dry-run mode enabled
- **THEN** existing output files are not deleted and hook cleanup logic can
  detect that mutation is disabled

### Requirement: Formatter ownership is explicit and truthful

The canonical schema generation command SHALL either actually format generated
output or deliberately not invoke formatting. It SHALL NOT invoke a formatter
whose ignore configuration makes the invocation a no-op while implying that
formatting occurred. Formatter ownership SHALL be narrow enough to avoid
unrelated generated-tree churn.

#### Scenario: Canonical formatting is effective

- **WHEN** the canonical schema generation command includes a formatting step
- **THEN** the formatter configuration permits that step to process the
  generated files it names, or the command explicitly overrides the ignore rule

#### Scenario: Unrelated generated trees are not swept in

- **WHEN** repository formatting configuration is changed for schema output
- **THEN** unrelated generated plugin trees are not reformatted merely because
  they share a generic `schemas/generated` path shape

### Requirement: Freshness verification compares canonical output

The repository SHALL provide a machine-checkable freshness or idempotency gate
for generated schema output that compares exact canonical generator output or
byte hashes rather than relying on fragile text searches. The gate SHALL state
its input boundary, including any dependence on externally downloaded SAP XSD
input.

#### Scenario: Drift is detected

- **GIVEN** committed generated output differs from canonical output for the
  same declared input state
- **WHEN** the freshness or idempotency gate runs
- **THEN** the gate fails and identifies generated output drift

#### Scenario: External input boundary is explicit

- **WHEN** the freshness gate depends on non-committed externally downloaded
  SAP XSD files
- **THEN** the check documentation names that dependency and does not claim
  end-to-end reproducibility beyond the pinned or committed input boundary
