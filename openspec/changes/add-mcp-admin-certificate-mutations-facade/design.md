# Design

## Compatibility-preserving extraction

`upload_cert` and `delete_cert` currently embed their operation behavior in the
tool registration files. This change moves that exact behavior into
`certificate-operations.ts` beside the existing read helpers:

- upload first performs the exact PEM substring pre-check and returns the exact
  `upload_cert failed: pem argument is not a PEM-encoded certificate` text;
- upload then resolves the client and calls
  `client.adt.system.security.pses.uploadCertificate(context, applic, pem)`;
- delete resolves the client and calls
  `client.adt.system.security.pses.deleteCertificate(context, applic, certId)`;
- success/error serialization and exact error prefixes remain byte-compatible.

The fine-grained tools become registration adapters. The facade calls the same
helpers after action-specific validation. No behavior is duplicated in the
facade.

## Explicit typed actions, not dynamic dispatch

The public dispatch remains a `switch` over literal action names. Action names
are never used as endpoint keys or dynamic function names. This slice
deliberately implements typed `certificates_upload` and `certificates_delete`
rather than coarse `certificates`, `gcts`, `rfc`, or generic
`operation`/`parameters` dispatch.

## Facade-only validation hardening

The top-level facade input schema cannot conditionally require mutation fields
per action. Action-specific validation therefore runs before client resolution
or SAP I/O. It requires non-empty `context`, `applic`, and `pem` for upload and
non-empty `context`, `applic`, and `certId` for delete, and rejects unrelated,
cross-action, unknown, mutation-leakage, and raw URI fields. This is stricter
than the legacy fine-grained schemas, which only require string values. For
inputs valid under the documented facade contract, execution remains an exact
fine-grained alias.

## Safety and evidence

Facade actions bind to the existing certificate mutation identities rather than
creating parallel identities:

- `certificates_upload` → `sap.strust.certificate.write` (`write`/`upsert`)
- `certificates_delete` → `sap.strust.certificate.delete`
  (`destructive_delete`/`delete`)

PEM is security-sensitive payload evidence. Write-safety input projection is
restricted to `context`/`applic` for upload and `context`/`applic`/`certId` for
delete. PEM never enters write-safety input evidence, audit evidence, logs,
test snapshots, or documentation examples beyond the existing small mock PEM
already used by tests.

Default read-only posture denies both mutations before handler validation,
client resolution, or SAP I/O. General write enablement admits upload subject
to policy; delete additionally requires destructive-delete enablement. Unknown
or unimplemented admin actions remain fail-closed unknown/write. The
connect/disconnect local-state inventory and transport-control carveout remain
unchanged.

## Evidence boundary

No live SAP/BTP system is available. Evidence is unit, fixture,
static-registration, CLI parity, and in-process mock HTTP evidence only. The
STRUST fixtures are explicitly TODO-synthetic because sapcli uses RFC rather
than ADT, so this evidence is weaker than ordinary sanitized fixtures. CLI
confirmation semantics (`-y`) remain CLI-only; the MCP facade performs no
confirmation, activation, rollback, or extra orchestration.
