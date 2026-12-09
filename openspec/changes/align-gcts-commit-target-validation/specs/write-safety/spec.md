# write-safety Specification Delta

## ADDED Requirements

### Requirement: gCTS Commit Surface Validation Does Not Replace Write-Safety

gCTS commit target-input validation SHALL remain independent of write-safety policy evaluation. Surface validation SHALL NOT weaken, bypass, reorder, or replace write-safety enforcement, inventory binding, audit recording, destination admission, scope classification, or scoped execution. Write-safety MAY deny a commit before surface validation according to the existing outer registration order.

#### Scenario: Policy denial remains an outer boundary

- **WHEN** write-safety policy denies a gCTS commit mutation
- **THEN** the denial occurs through the existing write-safety boundary
- **AND** target-input validation is not used as a substitute for policy evaluation

#### Scenario: Surface validation does not alter evidence semantics

- **WHEN** write-safety inventory, invocation projection, or audit evidence for gCTS commit is evaluated
- **THEN** transport/package evidence projection and metadata redaction retain their existing semantics
- **AND** conflicting-input validation does not change those evidence rules

### Requirement: gCTS Commit Defense-in-Depth Evaluation Coverage Is Preserved

Write-safety unit coverage MAY intentionally evaluate conflicting `corrnr` and `devc` input below the surface-validation layer to prove policy-evidence behavior. Such coverage SHALL NOT be removed merely because MCP or CLI surface validation now rejects that input earlier, and SHALL NOT be represented as proof that conflicting input is valid surface input.

#### Scenario: Conflicting-input policy tests remain defense-in-depth

- **WHEN** write-safety evaluation tests supply both `corrnr` and `devc`
- **THEN** those tests are understood as isolated policy/evidence evaluation below surface validation
- **AND** they do not weaken the surface-level invalid-conflicting-input contract
