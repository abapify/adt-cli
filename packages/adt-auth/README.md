# @abapify/adt-auth

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-auth)](https://www.npmjs.com/package/@abapify/adt-auth)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

Authentication package for SAP ADT systems - supports multiple auth methods.

## Install

```bash
npm install @abapify/adt-auth
```

## Usage

```ts
import { AuthManager } from '@abapify/adt-auth';

const auth = new AuthManager();
const session = await auth.login('DEV', {
  type: '@abapify/adt-auth/plugins/basic',
  options: {
    url: 'https://sap.example.com',
    username: 'DEVELOPER',
    password,
  },
});
```

## Features

- Plugin-based credential acquisition (`basic`, `service-key`, browser SSO)
- File-backed session storage per destination
- BTP service-key helpers (`readServiceKey`, `resolveServiceKeyFromEnv`)

### BTP service-key authentication

A BTP service key is created for an ABAP environment service instance in SAP
BTP Cockpit or with the Cloud Foundry CLI:

The safest option is to download the key JSON from BTP Cockpit. With the
Cloud Foundry CLI, strip its human-readable header, validate the JSON before
replacing an existing file, and keep the file private (`jq` is required for
validation):

```bash
cf create-service-key <service-instance> <key-name>
raw=$(mktemp ./service-key-raw.XXXXXXXX) || exit 1
tmp=$(mktemp ./service-key.XXXXXXXX) || { rm -f "$raw"; exit 1; }
if ! cf service-key <service-instance> <key-name> > "$raw"; then
  echo "cf service-key failed" >&2
  rm -f "$raw" "$tmp"
  exit 1
fi
if ! sed -n '/^{/,$p' "$raw" > "$tmp"; then
  echo "Failed to extract service-key JSON" >&2
  rm -f "$raw" "$tmp"
  exit 1
fi
rm -f "$raw"
if ! test -s "$tmp" || ! jq empty "$tmp"; then
  echo "cf service-key did not return valid JSON" >&2
  rm -f "$tmp"
  exit 1
fi
if ! mv "$tmp" service-key.json; then
  rm -f "$tmp"
  exit 1
fi
```

Keep the downloaded JSON otherwise unchanged. The required top-level fields are `uaa`,
`url`, and `systemid`; the OAuth flow uses `uaa.clientid`,
`uaa.clientsecret`, and `uaa.url`:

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

### Resolve from environment

`resolveServiceKeyFromEnv()` reads canonical `ADT_SERVICE_KEY` first and
falls back to `COPILOT_ADT_SERVICE_KEY` for Copilot-injected secrets. Blank
values are treated as unset. Either variable may contain a path to the JSON
file or the raw JSON itself:

```bash
export ADT_SERVICE_KEY="$(cat ./service-key.json)"
```

```ts
import {
  AuthManager,
  resolveServiceKeyFromEnv,
  type BTPServiceKey,
} from '@abapify/adt-auth';

const destination = resolveServiceKeyFromEnv();
if (!destination) {
  throw new Error('Set ADT_SERVICE_KEY or COPILOT_ADT_SERVICE_KEY');
}

const serviceKey = destination.options.serviceKey as BTPServiceKey | undefined;
if (!serviceKey) {
  throw new Error('Resolved destination does not contain a service key');
}

const auth = new AuthManager();
const session = await auth.login(serviceKey.systemid, destination);
```

### Read a service-key file programmatically

```ts
import { readServiceKey } from '@abapify/adt-auth';

const serviceKey = readServiceKey('./service-key.json');
const destination = {
  type: '@abapify/adt-auth/plugins/service-key',
  options: {
    url: serviceKey.url,
    serviceKey,
  },
};
```

For safety, file paths must stay inside the current working directory after
both lexical and symlink resolution. Raw JSON is accepted by
`resolveServiceKeyFromEnv()` because CI secret stores commonly inject JSON
values directly; `readServiceKey()` itself accepts only file paths.

### Troubleshooting

- **Browser does not open / headless machine**: the plugin uses OAuth PKCE
  with a local callback and currently requires an interactive browser flow.
- **Authentication timed out**: complete sign-in within the configured
  timeout (five minutes by default).
- **Token exchange failed**: verify that the key belongs to the target ABAP
  environment and that `uaa.clientid`, `uaa.clientsecret`, and `uaa.url` are
  intact.
- **Missing required fields**: use the original downloaded key rather than a
  manually trimmed copy.
- **Path traversal error**: keep the key file inside the current working
  directory and do not use a symlink whose target escapes it.
- **Session refresh**: successful login stores plugin options in the local
  auth session for refresh fallback. Treat `~/.adt` as credential material.

## Documentation

**[adt-cli.netlify.app/sdk/packages/adt-auth](https://adt-cli.netlify.app/sdk/packages/adt-auth)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
