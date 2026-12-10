## ADDED Requirements

### Requirement: Shared destination-side SAP semaphore

The supported signed ADT Server MCP runtime SHALL resolve one SAP request
semaphore once, use it for broker-created destination-context `AdtClient`
instances, expose it on `AdtServerMcpOptions`, and pass that same instance into
the embedded HTTP MCP handler. Environment validation SHALL use the same strict
`MCP_SAP_MAX_CONCURRENT_REQUESTS` semantics as other supported MCP composition.

#### Scenario: Destination clients and handler share one instance

- **GIVEN** signed ADT Server MCP configuration with limit 1
- **WHEN** broker-created destination clients and default handler clients
  perform SAP-bound work in the same process
- **THEN** they queue through the same FIFO semaphore instance

#### Scenario: Invalid signed-runtime configuration fails startup

- **GIVEN** signed ADT Server MCP invocation configuration is present
- **WHEN** `MCP_SAP_MAX_CONCURRENT_REQUESTS` is empty, malformed, zero,
  negative, fractional, signed, exponent-form, unsafe, or over-ceiling
- **THEN** `createAdtServerMcpOptions` rejects before serving MCP traffic

### Requirement: Destination-side UAA allowlist preservation

The supported broker destination-context factory SHALL preserve the configured
UAA host allowlist when constructing BTP service-key clients. A service key
whose `uaa.url` host is not allow-listed SHALL fail before OAuth token network
work begins.

#### Scenario: Disallowed UAA host is rejected before token acquisition

- **GIVEN** broker destination contexts are configured with a UAA host
  allowlist
- **WHEN** leased BTP service-key material contains a `uaa.url` outside that
  allowlist
- **THEN** destination client construction rejects before sending the service
  key credentials to that host

### Requirement: Custom destination registries remain explicit ownership

Manually constructed destination registries, destination context factories, or
client factories SHALL NOT silently acquire semaphore semantics. Embedders
replacing supported construction SHALL own preservation or injection of the
shared semaphore themselves.

#### Scenario: Manual registry is not silently upgraded

- **GIVEN** an embedder manually constructs a destination registry whose
  context factory creates clients without `sapRequestSemaphore`
- **WHEN** scoped destination work executes
- **THEN** no semaphore behavior is invented for those custom clients; the
  embedder owns any concurrency injection
