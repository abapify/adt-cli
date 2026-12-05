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
