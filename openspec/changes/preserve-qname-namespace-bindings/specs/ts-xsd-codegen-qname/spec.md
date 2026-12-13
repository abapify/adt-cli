## ADDED Requirements

### Requirement: QName type references resolve by namespace identity

TypeScript interface generation SHALL resolve QName-bearing type references by
namespace name plus local name. A prefixed reference SHALL use the root-level
`$xmlns` binding of its lexical schema document. Unbound prefixes SHALL fail.
Namespace aliases SHALL identify the same declaration. Foreign references SHALL
NOT fall back to same-named declarations in other namespaces. Nested element-
level namespace redeclarations are outside this slice because `parseXsd` does
not capture them.

#### Scenario: Colliding imported simple types retain their explicit namespace

- **GIVEN** imported schemas A and B both declare a simple type named `Value`
- **AND** the root schema binds prefix `a` to schema A's namespace and prefix `b` to schema B's namespace
- **WHEN** a type reference explicitly uses `a:Value`
- **THEN** generation imports and uses the declaration from schema A
- **THEN** generation does not bind the reference to schema B's same-named declaration

#### Scenario: Shared type-reference positions use the same namespace-aware behavior

- **GIVEN** imported schemas contain colliding type declarations in distinct namespaces
- **WHEN** a qualified type reference appears as a named simpleType restriction base, an inline simpleType restriction base, an element or attribute type, a simpleContent base, or a complexContent base
- **THEN** that reference resolves through the same namespace-aware lookup as every other type reference

#### Scenario: Namespace aliases converge

- **GIVEN** two prefixes in one schema document are bound to the same namespace URI
- **WHEN** type references use either prefix for the same local type name
- **THEN** both references resolve to the same imported declaration and generated import binding

#### Scenario: Pre-resolved complexContent expansion keeps the explicit base namespace

- **GIVEN** imported schemas A and B both declare a complex type named `Base` with different content
- **AND** the root schema binds prefix `a` to schema A's namespace and prefix `b` to schema B's namespace
- **WHEN** a root complex type extends `a:Base` and the schema is pre-resolved
- **THEN** inherited content comes from schema A regardless of import order

### Requirement: Included declarations retain lexical namespace provenance

When xs:include content is merged into an effective schema view, generation
SHALL preserve enough declaration provenance to interpret QName references
inside each copied declaration with the namespace bindings of the schema
document that originally contained that declaration. A prefix binding in the
including schema SHALL NOT silently reinterpret the same prefix inside included
content.

#### Scenario: Conflicting prefix bindings remain declaration-scoped

- **GIVEN** an included schema binds prefix `imp` to namespace A
- **AND** the including schema binds prefix `imp` to namespace B
- **AND** a declaration copied from the included schema contains the type reference `imp:Value`
- **WHEN** TypeScript interfaces are generated for the including schema
- **THEN** `imp:Value` resolves in namespace A for that included declaration

#### Scenario: Included provenance survives resolveSchema pre-merging

- **GIVEN** an included schema binds prefix `imp` to namespace A
- **AND** the including schema binds prefix `imp` to namespace B
- **AND** the schema is pre-resolved with `keepImportsRef`
- **WHEN** TypeScript interfaces are generated
- **THEN** a copied included declaration using `imp:Value` still resolves in namespace A

#### Scenario: Included element references use originating bindings and merged lookup scope

- **GIVEN** an included schema binds a prefix to the namespace of one imported schema
- **AND** the including schema binds the same prefix to another namespace
- **AND** an included declaration contains an element reference using that prefix
- **WHEN** TypeScript interfaces are generated
- **THEN** the element reference is interpreted with the included schema binding
- **THEN** the referenced element may be found in the effective include-merged schema view

### Requirement: Pre-resolved imported declarations retain lexical provenance

When `resolveSchema` copies or clones imported declarations into a composite
schema while retaining `$imports`, generation SHALL preserve the original
imported schema's lexical namespace bindings for QName references inside those
declarations. If provenance cannot be established, generation SHALL fail closed
rather than interpret the reference with an incompatible root binding.

#### Scenario: Conflicting prefix survives resolveSchema pre-merging

- **GIVEN** a foreign schema binds prefix `x` to the XML Schema namespace
- **AND** a root schema binds prefix `x` to a different namespace and imports that foreign schema
- **WHEN** the root is pre-resolved with `keepImportsRef` and interfaces are generated
- **THEN** a foreign attribute type `x:string` remains an XML Schema string

#### Scenario: Substitution-expanded clones retain foreign bindings

- **GIVEN** a foreign substitution-group member uses a type QName bound by the foreign schema
- **AND** the root schema binds the same prefix differently
- **WHEN** inheritance or substitution expansion creates a composite declaration object
- **THEN** generation uses the originating foreign binding for the expanded member type

#### Scenario: Copied foreign declarations do not join the root namespace

- **GIVEN** `resolveSchema` copies a foreign `Value` declaration into the composite root declaration arrays
- **AND** no `Value` declaration exists in the root target namespace
- **WHEN** a type reference explicitly names the root-namespace `Value`
- **THEN** generation fails rather than treating the copied foreign declaration as a root-namespace component

#### Scenario: Foreign prefix bindings do not leak into root lexical scope

- **GIVEN** a foreign schema binds prefix `x` to the XML Schema namespace
- **AND** the root schema imports that foreign schema but does not bind `x`
- **WHEN** the root is pre-resolved with `keepImportsRef` and a root declaration uses `x:string`
- **THEN** generation fails as an unbound root prefix rather than using the foreign binding

### Requirement: Chameleon include QName references use the including namespace

When a no-namespace schema is included by a target-namespaced schema,
generation SHALL apply XSD chameleon semantics: included declarations belong
to the including namespace, and otherwise namespace-less unprefixed QName
references inside them resolve in that namespace. Once the including namespace
is assigned, a missing component SHALL fail closed and SHALL NOT fall back to
a foreign same-named declaration.

#### Scenario: SAP authorization-style chameleon include

- **GIVEN** `authorizationDetail.xsd` has no target namespace and declares `AuthDetail` and `Fields`
- **AND** `AuthDetail` contains an unprefixed type reference to `Fields` and an unprefixed element reference to `flag`
- **AND** `authorization.xsd` includes `authorizationDetail.xsd` and declares target namespace `urn:authorization`
- **WHEN** TypeScript interfaces are generated
- **THEN** the unprefixed `Fields` and `flag` references resolve as components in `urn:authorization`

### Requirement: Default namespaces control unprefixed QName identity

Unprefixed QName type references SHALL use the in-scope default namespace when
one is bound. A reference in a non-XSD namespace SHALL NOT resolve to an XML
Schema built-in merely because its local name matches one. Built-in shorthand
MAY remain only for the XSD namespace or incomplete inputs. When no default
namespace is bound, chameleon adjustment takes precedence; other legacy
non-built-in fallback MAY remain for incomplete inputs.

#### Scenario: Non-XSD default namespace declaration wins over built-in shorthand

- **GIVEN** a schema binds the default namespace to `urn:custom`
- **AND** that namespace declares a simple type whose local name is `string`
- **WHEN** an unprefixed type reference uses `string`
- **THEN** generation resolves the `urn:custom` declaration rather than XSD `string`

#### Scenario: Missing non-XSD default namespace declaration fails

- **GIVEN** a schema binds the default namespace to `urn:custom`
- **AND** no visible `string` type declaration exists in `urn:custom`
- **WHEN** an unprefixed type reference uses `string`
- **THEN** generation fails rather than resolving XSD `string`

### Requirement: Present namespace binding metadata is fail-closed

When a schema document has a present `$xmlns` binding map, generation SHALL
fail for a QName prefix not bound in that map, including `xs` and `xsd`
prefixes used for XML Schema built-in types. Compatibility for completely
absent `$xmlns` metadata in manually constructed schema objects MAY remain
because such fixtures predate namespace-binding capture.

#### Scenario: Unbound built-in prefix fails when binding metadata is present

- **GIVEN** a schema has a root `$xmlns` map that does not bind `xs`
- **WHEN** a type reference uses `xs:string`
- **THEN** generation fails with an explicit unbound-prefix error

#### Scenario: Resolver expansion does not bypass unbound built-in prefixes

- **GIVEN** a schema has a root `$xmlns` map that does not bind `xs`
- **AND** a complexContent base uses `xs:anyType`
- **WHEN** the schema is pre-resolved and TypeScript interfaces are generated
- **THEN** generation still fails with an explicit unbound-prefix error

#### Scenario: Bound foreign namespace does not use a foreign same-named fallback

- **GIVEN** a schema binds prefix `foreign` to a foreign namespace
- **AND** no declaration for the referenced local name exists in that foreign namespace
- **WHEN** a type reference uses that foreign QName
- **THEN** generation fails rather than binding a same-named declaration from another namespace

#### Scenario: Foreign QName does not bind a distinct root-local declaration

- **GIVEN** a root schema declares local type `Value` in its own target namespace
- **AND** prefix `a` is bound to a different namespace with no visible `Value` declaration
- **WHEN** a type reference uses `a:Value`
- **THEN** generation fails rather than binding the root-local `Value`

### Requirement: Generated imports remain deterministic and collision-free

Generated TypeScript imports SHALL be stable for a stable schema object graph.
Imported type aliases SHALL avoid collisions with local generated type names
and with other imported bindings. Namespace-aware resolution SHALL NOT weaken
existing failure behavior for unbound element-reference prefixes or for
foreign-namespace element references that cannot be resolved.

#### Scenario: Existing strict element reference behavior is preserved

- **GIVEN** existing schemas whose element references use unbound prefixes or cannot resolve in their explicitly referenced namespace
- **WHEN** TypeScript interfaces are generated
- **THEN** generation continues to fail closed with an explicit resolution error
