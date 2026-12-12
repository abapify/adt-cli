# Design — Add ADT TUI Package Page

## Contract evidence boundary

The package contract exposes CRUD plus tree operations with generated `packagesV1`. The canonical v1 XSD declares root `package` in `http://www.sap.com/adt/packages` and also declares `packageTree` in the same schema. The adjacent SAP v2 XSD is not a version-compatible serialization of that shape: it uses namespace `http://www.sap.com/adt/pak/packages` and roots `adtPackage`/`adtPackageCommon` with a different attribute-centric model. Independent package traffic using the v2 media type still uses the canonical `pak:package`/`packagesV1` wire model, so the v2 media type is not evidence that `packagesV2.xsd` is the endpoint shape. Because that alternate model is unverified and is not generated or honestly typed by the current contract, this slice does not infer its fields from v1 names and does not generate a v2 schema.

Evidence note: independent ARC-1 live BTP research records package metadata reads using the v2 media type while modeling the payload as `pak:package` ([`2026-12-01` package responsible research](https://github.com/arc-mcp/arc-1/blob/d82a28b9273da992e464c2e004f4ce06661f0ae5/docs/research/2026-12-01-btp-package-responsible.md) and [`2026-06-27` package-create research](https://github.com/arc-mcp/arc-1/blob/d82a28b9273da992e464c2e004f4ce06661f0ae5/docs/research/2026-06-27-btp-package-create-solved.md)), and [`fr0ster/mcp-abap-adt` package traffic](https://github.com/fr0ster/mcp-abap-adt/blob/4af67a3edef09db892702a202d641dabfe24a7d0/tools/low-to-compact.json) uses the same `pak:package` wire shape with the v2 media type. These references motivate the evidence boundary; they are not live validation of this repository.

The typed loader accepts only a nonblank-named v1 `package` root. It rejects `packageTree` even though that root is inside `packagesV1`, because `/sap/bc/adt/packages/$tree` is a control endpoint and tree data is not object metadata for `/packages/{name}`.

## XML and boolean validation

The loader first requires XML well-formedness sufficient to catch repeated attributes, then verifies the namespace-preserving root local name and namespace binding. Any prefix is acceptable when bound on the root to `http://www.sap.com/adt/packages`; a default namespace bound to the same URI is also acceptable. Foreign-namespace or wrong-root documents throw before schema parsing.

Before lenient `packagesV1` coercion, schema-owned boolean attributes consumed by the page are validated at exact v1 element paths. Valid lexical forms are exactly `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing of space, tab, CR, and LF. Invalid values, exact repeated attributes, and conflicting namespace-local forms throw. Non-XML whitespace such as vertical tab or non-breaking space is not collapsed and is invalid.

## Rendering and navigation model

The page reuses the shared metadata-page factory and adaptive bounded window. Core inherited ADT metadata remains outside the detail window. Parsed v1 package semantics (package type, adding-objects state, encapsulation, record-changes, language version when non-empty, application component, software component, transport layer, superpackage, package interfaces, use accesses, and subpackages) are rendered only when parsed and non-empty. Editor visibility/editability flags are grouped under a clearly labeled control section rather than being presented as object semantics.

Subpackage rows use stable identity-derived non-index keys. References with usable URI evidence navigate to that URI; otherwise a usable subpackage name is encoded without case folding into the already-evidenced canonical `/sap/bc/adt/packages/{name}` object route. These links are added before declared hypermedia links, with the shared resolver/deduplication path preventing duplicate navigation. The page does not fabricate object listings, source links, write actions, or tree data.
