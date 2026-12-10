## ADDED Requirements

### Requirement: TLS file paths are trusted operator-controlled local configuration

The standalone Streamable HTTP server SHALL treat `tlsCert`, `tlsKey`, `MCP_TLS_CERT`, and `MCP_TLS_KEY` as trusted operator-controlled local startup configuration rather than requester-controlled input. Filesystem permissions and server process authority are the security boundary. The server SHALL NOT claim filesystem containment or sandboxing for these paths.

#### Scenario: No pseudo-containment is claimed

- **WHEN** TLS path handling is documented or reviewed
- **THEN** it is described as trusted operator-controlled local configuration bounded by filesystem permissions and process authority
- **AND** it is not described as a filesystem sandbox or containment control

### Requirement: TLS paths use ordinary operator path semantics

Absolute certificate and key paths SHALL remain valid. Relative paths SHALL resolve from the server process current working directory using ordinary host path semantics. Parent-relative `..` segments SHALL remain valid when deliberately configured by the operator.

#### Scenario: Absolute certificate and key paths

- **GIVEN** an operator configures existing certificate and private-key files through absolute paths
- **WHEN** the standalone HTTP server starts
- **THEN** it reads the configured files and starts the TLS listener successfully

#### Scenario: Parent-relative certificate and key paths

- **GIVEN** an operator deliberately configures certificate and private-key files through relative paths containing `..`
- **WHEN** the paths resolve from the server process working directory to readable files
- **THEN** the server accepts them as trusted local configuration and starts the TLS listener successfully

### Requirement: TLS material validation remains fail-closed before listener allocation

The standalone server SHALL require both certificate and private-key material before allocating its TLS listener. Missing, unreadable, or malformed configured material SHALL fail startup first. Certificate material SHALL include complete PEM certificate markers and key material SHALL include a PEM private-key marker. These checks do not make untrusted input safe or create filesystem containment.

#### Scenario: Missing or unreadable path material

- **WHEN** a configured certificate or key file is missing or cannot be read by the server process
- **THEN** startup fails before the TLS listener is allocated

#### Scenario: Malformed certificate material

- **WHEN** effective certificate material lacks a complete PEM certificate block
- **THEN** startup fails before the TLS listener is allocated with an error identifying malformed certificate material

#### Scenario: Malformed private-key material

- **WHEN** effective private-key material lacks a PEM private-key block
- **THEN** startup fails before the TLS listener is allocated with an error identifying malformed private-key material

### Requirement: Inline TLS content precedence remains unchanged

Explicit inline `tlsCertContent` SHALL take precedence over the configured certificate file path, and explicit inline `tlsKeyContent` SHALL take precedence over the configured key file path. This precedence SHALL remain independent for certificate and key material, so a configured file path may supply the counterpart when only one inline value is present.

#### Scenario: Inline content wins over file paths

- **GIVEN** valid inline certificate and private-key content
- **AND** certificate and key file paths that are absent or unusable
- **WHEN** the standalone HTTP server starts
- **THEN** it uses the inline content and starts successfully without reading those paths

#### Scenario: Inline and path material may be mixed

- **GIVEN** valid inline certificate content and a valid operator-configured key file path
- **WHEN** the standalone HTTP server starts
- **THEN** it uses the inline certificate and the key file material according to the existing independent precedence rules
