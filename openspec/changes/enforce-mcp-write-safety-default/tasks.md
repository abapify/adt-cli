## Implementation

- [x] Add MCP write-safety environment parsing and server options.
- [x] Add exact MCP invocation adapter, registration-time enforcement wrapper, and structured denial result.
- [x] Wire enforcement for stdio and HTTP without bypassing destination/scoped execution machinery.
- [x] Add focused tests for default denial before client/SAP invocation, reads, explicit opt-in, high-risk gates, input-dependent checkin behavior, unknown/dynamic behavior, denial secrecy, and invalid config.
- [x] Document operator configuration and update legacy write tests to opt in explicitly.
- [x] Run strict OpenSpec validation plus package test/typecheck/lint/build, formatting, diff, and static-analysis checks.
