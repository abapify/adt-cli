# Fix MCP TLS operator path handling

## Why

The standalone MCP HTTPS listener currently performs a pseudo-containment check for TLS certificate and key paths: it resolves them against the filesystem root and then checks that the result starts with that root. On POSIX every resulting absolute path starts with `/`, so the check is ineffective. It also changes ordinary CLI path semantics by resolving relative paths against `/` instead of the server process working directory. Scanner-driven suppressions currently sit on top of this logic without explaining the actual trust boundary.

TLS certificate and key locations are trusted local operator configuration. They are not requester-controlled input, and the MCP server does not provide a filesystem sandbox around them. Legitimate deployments use absolute container paths and parent-relative local-development paths.

## What Changes

- Remove the no-op root-containment/traversal-check logic from HTTPS startup.
- Resolve configured TLS certificate and key paths using ordinary local-process semantics: absolute paths remain absolute; relative paths resolve from the server process working directory; parent-relative segments remain valid operator configuration.
- State the trust boundary explicitly: these paths are trusted operator-controlled local configuration, filesystem permissions and process authority are the boundary, and no pseudo-containment is claimed.
- Keep fail-closed startup validation for missing, unreadable, or malformed certificate/key material before listener allocation.
- Keep the existing explicit inline `tlsCertContent`/`tlsKeyContent` precedence over the corresponding file path unchanged.
- Replace bare scanner suppression with a concrete trusted-operator justification at the file-read seam.

## Impact

- Affected spec: `adt-mcp`.
- Affected code: `packages/adt-mcp` HTTPS startup TLS material loading only.
- Affected tests: in-process loopback HTTPS tests using copies of existing synthetic self-signed test material.
- Affected docs: MCP HTTP deployment documentation and website security posture only where they describe TLS path handling or filesystem trust boundaries.
- Explicit non-goals: HTTP admission, authentication, TLS listener protocol behavior, session lifecycle, symlink policy, a new filesystem sandbox, live SAP validation, BTP validation, and unrelated scanner remediation.
