# Design: trusted operator TLS paths

## Boundary decision

The meaningful security boundary is the operating-system filesystem authority of the MCP server process. `tlsCert`, `tlsKey`, `MCP_TLS_CERT`, and `MCP_TLS_KEY` are startup/deployment configuration controlled by the operator who already controls the process environment and command line. They are not derived from MCP requests. Treating them as attacker-controlled path-injection input produced a meaningless containment check and would break valid operator layouts if parent-relative or absolute paths were banned.

This change deliberately does not invent a stronger sandbox. A sandbox cannot be coherent for the supported configurations without a new, backward-compatible policy because documented deployments use both absolute paths inside containers and parent-relative paths in local development. Symlink policy, secret-file permission enforcement, and container mount policy remain operator/platform responsibilities outside this slice.

## Resolution seam

Use one clearly named seam for trusted operator path resolution. It applies ordinary local CLI semantics:

- absolute paths remain absolute;
- relative paths resolve against the server process current working directory;
- `..` segments are normalized as ordinary path syntax, not rejected as traversal;
- no containment result is implied by resolution.

The file-read seam is the place for the scanner justification. A type or helper cannot prove trust to a static scanner, so the current `codeql[js/path-injection]` suppression is localized only there and must state the concrete reason: the path is trusted operator-controlled local TLS configuration, not requester-controlled input, and process filesystem permissions are the boundary.

## Startup validation ordering and precedence

The existing startup order stays intact: resolve/read material, require both certificate and key, validate the expected PEM markers, and only then construct/allocate the listener. Missing and unreadable files surface their filesystem errors before listener allocation; malformed PEM marker validation also throws before listener allocation.

Inline content precedence remains unchanged and independent per value: `tlsCertContent` wins over `tlsCert`/`MCP_TLS_CERT` for certificate bytes, and `tlsKeyContent` wins over `tlsKey`/`MCP_TLS_KEY` for private-key bytes. A path may still supply the counterpart when only one inline value is configured.

## Evidence and limits

Regression evidence is local, synthetic, and in-process only. Tests copy the existing generated self-signed test certificate/key into temporary files and start loopback HTTPS listeners on ephemeral ports. No real secret is added, no live SAP system is needed, and no SAP/BTP validation is claimed.
