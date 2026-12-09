# Design

## Static typed dispatch

`sap_admin` remains an explicit typed partial facade. The `rfc` action is a
static switch branch that invokes one shared operation implementation. The
implementation does not introduce generic service `operation`/`parameters`
dispatch and never uses action names as dynamic endpoint or function keys.

## Shared exact operation

Fine-grained `call_rfc` previously embedded RFC client construction and result
mapping in its tool handler. The shared operation owns that exact behavior:

1. resolve the ADT client with `resolveClient(ctx, args, extra)`;
2. construct `createRfcClient` with `(url, opts) => adtClient.fetch(url, opts)`
   and the optional exact `client` sap-client override;
3. invoke `rfc.call(args.functionModule, args.parameters ?? {})`;
4. serialize success as pretty-printed JSON;
5. preserve structured `SOAP_FAULT` and `TRANSPORT_UNAVAILABLE` JSON results;
6. preserve the exact generic `call_rfc failed:` prefix.

Both the fine-grained compatibility tool and facade action are thin adapters.
This makes their equality evidence direct rather than duplicated.

## Facade-only validation hardening

The fine-grained compatibility schema requires `functionModule` to be a string
but historically does not reject an empty string. The facade contract is
intentionally stricter and rejects missing or empty `functionModule` before
client resolution or SAP I/O. This is the smallest compatibility-preserving
choice: every input valid under the documented facade contract follows exact
fine-grained behavior, while invalid facade-only input is rejected before side
effects.

`parameters` must be an object when present. Malformed arrays, scalars, and
null are schema-validation failures before client resolution or SAP I/O. The
facade allowlist rejects cross-action, raw URI, irrelevant, and unknown input.
It does not silently strip input.

## Evidence minimization

RFC invocation is security-sensitive because the function module and payload
can encode arbitrary system behavior. The facade action therefore has empty
write-safety input evidence. Generic control flags, even if supplied and later
rejected by facade validation, are explicitly omitted from evidence.
`functionModule` is not treated as object type or object name policy evidence,
and no RFC `parameters` values are copied to evidence, audit, logs, snapshots,
or examples beyond the established small mock `REQUTEXT=hello` parity input.

## Admission ordering

Registration-time write-safety admission remains outside the handler and runs
before facade validation or client resolution. Default read-only posture denies
the exact inventory-bound operation. General write opt-in alone remains
insufficient because the inventory risk class is `external_side_effects`; write
opt-in plus `allowExternalSideEffects` can admit subject to remaining policy.
Destination admission and scoped execution wrapping remain unchanged.

## Evidence boundary

The mock `/sap/bc/soap/rfc` route is synthetic. It returns an
STFC_CONNECTION-like echo response regardless of arbitrary request payload
shape and is sufficient only to compare exact transport usage and output
equality. It is not evidence of live SAP/BTP availability or real function
module semantics.
