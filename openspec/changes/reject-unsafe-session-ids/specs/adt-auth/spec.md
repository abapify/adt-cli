## ADDED Requirements

### Requirement: Safe session id storage

The auth file storage SHALL reject session ids that are empty or contain path
separators NUL/control characters, or surrounding whitespace before resolving a session file path.

#### Scenario: Slash-containing service-key system id is rejected

- **GIVEN** a session id derived from a crafted service-key `systemid` contains `/`
- **WHEN** auth file storage resolves the session path
- **THEN** it throws an unsafe-session-id error instead of overwriting another session

#### Scenario: Backslash-containing session id is rejected

- **GIVEN** a session id contains `\\`
- **WHEN** auth file storage resolves the session path
- **THEN** it throws an unsafe-session-id error

#### Scenario: Control characters and surrounding whitespace are rejected

- **GIVEN** a session id contains terminal control characters or surrounding whitespace
- **WHEN** auth file storage resolves the session path
- **THEN** it throws an unsafe-session-id error instead of creating an ambiguous or terminal-unsafe session file

#### Scenario: Ordinary session ids remain valid

- **GIVEN** a non-empty session id without path separators or NUL
- **WHEN** a session is saved and loaded
- **THEN** storage behavior is unchanged
