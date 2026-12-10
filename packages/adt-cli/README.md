# @abapify/adt-cli

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-cli)](https://www.npmjs.com/package/@abapify/adt-cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

Command-line interface for SAP ABAP Development Tools — the adt binary, plus plugin loader and top-level service layer.

## Install

```bash
npm install -g @abapify/adt-cli
```

## Usage

```bash
adt auth login                       # connect a system
adt auth login --service-key key.json # BTP service-key login
adt search "ZCL_*"                   # find objects
adt source get ZCL_MY_CLASS          # read source
adt checkout package ZMY_PKG ./src   # SAP → abapGit files
adt checkin ./src                    # files → SAP
```

## BTP service-key authentication

Create a service key for the ABAP environment service instance in SAP BTP
Cockpit, or with the Cloud Foundry CLI:

The safest option is to download the key JSON from BTP Cockpit. We intentionally
do not provide a copy-paste `cf service-key` shell recipe: the CLI output includes a
human-readable header, and automating secret material through temporary files is easy
to get wrong. If you use the Cloud Foundry CLI, copy only the JSON object into
`service-key.json` with an editor, keep the file private, and validate the required
shape before use (`jq` is required):

```bash
chmod 600 service-key.json
jq -e '
  type == "object" and
  (.uaa | type == "object") and
  (.uaa.clientid | type == "string") and
  (.uaa.clientsecret | type == "string") and
  (.uaa.url | type == "string") and
  (.url | type == "string") and
  (.systemid | type == "string")
' service-key.json > /dev/null
```

For CI, inject the JSON through the CI secret store instead of writing it through a
shell export recipe.

Keep the downloaded JSON otherwise unchanged. A real key contains additional fields;
the fields consumed by the CLI include:

```json
{
  "uaa": {
    "clientid": "sb-...",
    "clientsecret": "...",
    "url": "https://<subdomain>.authentication.<region>.hana.ondemand.com"
  },
  "url": "https://<abap-host>",
  "systemid": "DEV"
}
```

### Log in with an explicit file

```bash
adt auth login --service-key ./service-key.json
```

Use `--sid` only when you intentionally want to override the key's
`systemid`; service-key login currently requires that field in the key:

```bash
adt --sid DEV auth login --service-key ./service-key.json
```

### Log in from environment variables

`ADT_SERVICE_KEY` is the canonical variable. `COPILOT_ADT_SERVICE_KEY` is a
fallback for Copilot-injected secrets. Either variable may contain a path to
the JSON file or the raw JSON itself.

```bash
export ADT_SERVICE_KEY="$(cat ./service-key.json)"
adt auth login
```

Precedence is: explicit `--service-key`, a configured destination selected
by an explicit matching `--sid`, then `ADT_SERVICE_KEY` /
`COPILOT_ADT_SERVICE_KEY`. Blank environment values are treated as unset.
Without `--sid`, a set service-key environment variable is used before the
interactive destination picker.

### `adt.config.ts`

The configuration schema can reference the same service-key file for
config-driven client construction and validation:

```ts
const serviceKeyPath = process.env.BTP_SERVICE_KEY_PATH;
if (!serviceKeyPath) {
  throw new Error('Set BTP_SERVICE_KEY_PATH to the service-key file path');
}

const config = {
  auth: {
    type: 'btp',
    btp: {
      serviceKey: serviceKeyPath,
    },
  },
  plugins: {
    formats: [{ name: '@abapify/adt-plugin-abapgit' }],
  },
};

export default config;
```

Do not commit `service-key.json`; pass its location through an environment
variable or keep it in a local ignored path. This configuration path is for
config-driven client construction and validation, not the interactive OAuth
login flow. `adt auth login` currently uses the explicit flag, configured
destinations, and the two environment variables above; it does not select
`auth.btp.serviceKey` from `adt.config.ts` as an interactive login source.
The config-driven BTP provider is a legacy construction path; do not treat it
as a validated OAuth token-exchange mechanism until that behavior is implemented
and tested separately.

### Troubleshooting

- **Browser does not open / headless machine**: the service-key plugin uses
  OAuth PKCE with a local callback and currently requires an interactive
  browser flow. Copy the printed URL into a browser, or use `--redirect-uri`
  in forwarded environments.
- **Authentication timed out**: the default OAuth wait is five minutes;
  complete the browser sign-in before it expires.
- **Service key file not found**: use a path inside the current working
  directory; sibling-prefix paths and symlinks escaping that directory are
  rejected.
- **Missing required fields**: use the original downloaded key. Do not strip
  `uaa`, `url`, or `systemid`.
- **`Destination <SID> not found`**: either log in without an explicit SID,
  configure that destination, or provide a service key.

## CLI write safety

CLI write safety is **opt in**. With no configuration, interactive CLI behavior
is unchanged. Enforcement is activated when one of the policy variables listed
below is present or the executable CLI config contains a `writeSafety` object.
`ADT_WRITE_SAFETY_AUDIT_LOG` configures audit output only and does not activate
policy enforcement by itself. Once activated, omitted posture uses the shared safe
default: read-only, writes disabled, high-risk gates disabled, and unknown
mutation-shaped commands denied unless they are positively read-shaped.

```bash
# Strict read-only posture for this shell
export ADT_WRITE_SAFETY_READ_ONLY=1

# Permit ordinary writes only; activation, destructive delete, transport
# mutation, and external/dynamic side effects remain separately gated.
# Clear the explicit read-only variable first when switching posture in one shell.
unset ADT_WRITE_SAFETY_READ_ONLY
export ADT_WRITE_SAFETY_ALLOW_WRITES=1
```

Available variables are:

- `ADT_WRITE_SAFETY_READ_ONLY`
- `ADT_WRITE_SAFETY_ALLOW_WRITES`
- `ADT_WRITE_SAFETY_ALLOW_ACTIVATION`
- `ADT_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION`
- `ADT_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE`
- `ADT_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS`
- `ADT_WRITE_SAFETY_ALLOW_OBJECT_TYPES` / `ADT_WRITE_SAFETY_DENY_OBJECT_TYPES`
- `ADT_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS` / `ADT_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`
- `ADT_WRITE_SAFETY_ALLOW_TRANSPORTS` / `ADT_WRITE_SAFETY_DENY_TRANSPORTS`
- `ADT_WRITE_SAFETY_DENY_ACTIONS`
- `ADT_WRITE_SAFETY_UNKNOWN_OPERATIONS` (`deny-unless-read-shaped` or `deny`)

List values are comma-separated. Package patterns use the shared write-safety
pattern semantics. `ADT_WRITE_SAFETY_DENY_ACTIONS` entries are case-sensitive
exact operation rules (`source put`), exact action rules (`gcts config.set`
when a canonical dynamic action exists), or action-prefix rules
(`gcts config.un*`); CLI operation segments are command paths and may contain
internal spaces. One unescaped dot separates operation and action; a literal
dot inside either segment is written as `\.` in the shared grammar. Matching
deny rules win over reads, write enablement, risk gates, scopes, and
unknown-operation read-shaped fallback. Malformed entries fail closed instead
of being ignored. Environment values override individual file values.

`adt.config.ts` may use the same shared policy contract. File-based write
safety is bounded to the executable command-plugin config formats
(`adt.config.ts`, `adt.config.js`, `adt.config.mjs`, or an explicit `--config`
in one of those formats); the separate data-only YAML/JSON configuration
surfaces are not write-safety inputs in this implementation:

```ts
export default {
  commands: [],
  writeSafety: {
    allowWrites: true,
    allowObjectTypes: ['CLAS', 'INTF'],
    denyTransports: ['DEVK900999'],
    denyActions: ['source put'],
  },
};
```

The write-safety config path is intentionally strict: a missing explicit
`--config` file, an explicit config path containing `..` traversal segments,
or a discovered config file that cannot be imported fails the command before
dispatch instead of silently disabling enforcement. Invalid values and
contradictory explicit `readOnly=true` plus `allowWrites=true` also fail
loudly.

Enforcement happens once in the central Commander pre-action boundary before
the command handler can create a client, write local state, start a proxy or
REPL, or send a SAP mutation. Pre-dispatch denials carry stable
`WRITE_SAFETY_*` reason codes and remediation on stderr; commands invoked with
JSON output receive a JSON denial document on stderr. Effective-correlation
denials become visible only after lock discovery and therefore use the
command's runtime-error presentation rather than the pre-action JSON document;
their text is still bounded to the canonical operation, stable reason code, and
non-sensitive policy reason. Denials do not echo object names, package names,
transport numbers, source content, credentials, or positional values.

Scope context is conservative. Object/package/transport values are copied only
when they are exact parsed inputs. Loose search filters, unrecognized type
hints, SAP-derived package membership, and type metadata decoupled from an
explicit object URI are omitted, causing scoped policies to fail closed. Typed
`checkout <type>` commands pass their advertised type through as an exact
selector. Transport restrictions are hierarchy-aware rather than
selector-only: the supplied transport/task input is evaluated before dispatch,
and when SAP lock handling returns a different parent `CORRNR`, the mutation
request's effective `corrNr` is evaluated again before that mutation is sent.
When task and parent differ, both exact correlations must satisfy the
configured transport scope. Acquiring the lock can be the only way to discover
the parent correlation; that discovery is not side-effect-free, but denial
still happens before the repository mutation and existing cleanup releases the
lock. This enforcement covers mutation requests carrying `corrNr` through the
shared ADT HTTP adapter, including typed contracts, generic fetches,
changesets, and ADK-orchestrated saves. It does not cover mutations outside
that adapter or correlations transported outside `corrNr`.

### Optional local write-safety audit log

`ADT_WRITE_SAFETY_AUDIT_LOG=/absolute/path/write-safety.jsonl` enables the
local `write-safety-audit/v1` JSONL decision sink. It is disabled by default
and does not by itself activate opt-in CLI write safety. The sink records every
deny plus mutation-relevant or unknown/ambiguous allows at the initial CLI
surface and at the distinct effective-transport pre-dispatch evaluation. It
does not flood ordinary successful reads. Events use a fresh UUID per command,
include exact object/package/transport audit-subject metadata when known
(with optional string fields bounded to 256 characters and empty/overlong
values omitted), and omit CLI principal metadata because no trusted end-user identity boundary is
established in this slice. Raw input, source, credentials, tokens, headers,
URLs, and SAP response payloads are never serialized.

The path must be absolute; empty or relative values fail fast. New files are
created owner-only (`0600`) where supported, symlinked final paths are avoided
where supported, FIFOs/devices and other non-regular targets are rejected,
missing parents are not created, and rotation/retention are operator
responsibilities. An audit write failure for an allowed mutation fails
closed before mutation dispatch, a deny remains denied, and an ordinary read
that is not selected for audit remains available. This is only a local
structured audit sink — not centralized, tamper-evident, BTP/SIEM-integrated,
or compliance-grade audit.

This is a static operator posture, not SAP authorization or a plugin sandbox.
Dynamically loaded plugin code is still loaded before the
execution boundary and can have module-load side effects. Exact inventory
coverage applies only to known canonical command paths; unknown plugin commands
follow unknown-operation semantics. Generic `fetch`, `repl`, and `proxy` remain
inventoried dynamic/external-risk operations and are never downgraded by
parsing URLs, methods, or interactive input. The MCP server continues to use
its separate `MCP_WRITE_SAFETY_*` configuration.

## Features

- Repository search, source read/write, activation, and transports
- abapGit / gCTS checkout and checkin
- ATC, ABAP Unit, and coverage with CI-friendly output
- Extensible with command plugins via `adt.config.ts`

## YAML configuration

The configuration loader also supports `adt.config.yaml` and `adt.config.yml`.
YAML uses the data-only core schema: plain dates remain strings, anchors and
merge keys are supported, and duplicate keys, cyclic values, excessive alias
expansion, and tags outside that schema are rejected. Environment references
such as `${OUTPUT_PATH}` are expanded after parsing. Use `adt.config.ts` when
configuration requires executable code rather than YAML data.

## Documentation

**[adt-cli.netlify.app/cli/overview](https://adt-cli.netlify.app/cli/overview)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
