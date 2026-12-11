# Tasks

## 1. Shared bounded listing contract

- [x] 1.1 Move the bounded package-object listing implementation into ADK without changing the `adt-services` public re-export surface.
- [x] 1.2 Add the explicit `missingPackageName: 'include' | 'exclude'` contract with lenient `include` as the service-layer default.
- [x] 1.3 Keep positive safe-integer limit validation before SAP I/O and preserve the bounded one-extra-row probe.

## 2. ADK package API

- [x] 2.1 Add metadata-preserving `AdkPackage.listObjects()` for direct objects using strict missing-packageName exclusion.
- [x] 2.2 Add metadata-preserving `AdkPackage.listSubpackages()` for direct subpackages with hierarchical candidate evidence.
- [x] 2.3 Add metadata-preserving `AdkPackage.listAllSubpackages()` and `AdkPackage.listAllObjects()` with conservative recursive aggregate evidence.
- [x] 2.4 Preserve `getObjects()`, `getSubpackages()`, and `getAllObjects()` as bare-array compatibility wrappers sharing default-limit cache behavior.

## 3. CLI output contract

- [x] 3.1 Update `adt package list` to use metadata-preserving APIs, label human counts as returned rows, and add structured JSON listing metadata.
- [x] 3.2 Update `adt get package --objects` to use metadata-preserving APIs, label human counts as returned rows, and add structured JSON listing metadata.
- [x] 3.3 Handle recursive CLI output through per-package/aggregate truth evidence without inventing exact totals.

## 4. Tests and documentation

- [x] 4.1 Add ADK tests for direct object metadata, strict filtering, subpackage evidence, recursive subpackage/object aggregation, limit validation, and legacy bare-array compatibility.
- [x] 4.2 Add service tests proving the lenient default and explicit strict missing-packageName policy.
- [x] 4.3 Add focused CLI tests for returned-row/evidence rendering and JSON metadata shape.
- [x] 4.4 Update user-facing package listing documentation only for the changed output contract.
- [x] 4.5 Run practical formatting, typecheck, unit test, build, and strict OpenSpec validation locally.
