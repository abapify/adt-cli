# Spec — ADT TUI Classic Source Boolean Validation

## ADDED Requirements

### Requirement: malformed classic source boolean fallback

The TUI SHALL decline typed rendering of classic source-object metadata when an xs:boolean root attribute uses a lexical form outside `true`, `false`, `1`, or `0`.

#### Scenario: invalid classic source boolean lexical form

- **WHEN** CLAS, INTF, PROG, PROG/I, or FUGR metadata uses a value outside `true`, `false`, `1`, or `0` for a root-level xs:boolean attribute such as `fixPointArithmetic`, `activeUnicodeCheck`, `startUsingVariant`, `lockedByEditor`, `modeled`, `final`, or `abstract`
- **THEN** the typed page returns no result instead of displaying the coerced boolean as metadata truth
- **AND** centralized page selection uses the existing generic object fallback

#### Scenario: valid classic source boolean lexical forms

- **WHEN** classic source metadata uses `true`, `false`, `1`, or `0` for root-level xs:boolean attributes
- **THEN** the typed page renders the metadata as before
