# Design: LIMU/DOCU transport boundary

## Decision: typed unsupported, not non-source

`LIMU/DOCU` is a documentation subobject key, not an independent repository
object. The documentation payload is still source-relevant content owned by
another repository object, so the row must not receive the non-source
exclusion used for table contents or object-directory bookkeeping. It remains
an unresolved/source-relevant omission with an explicit diagnostic.

## Decision: no owner inference

The transport object name is composite evidence (`documentation id` +
`owned object key` in SAP-generated code), but the repository does not have
official evidence for a general inverse mapping from that key to every owner
type, nor a general ADT owner-independent DOCU resource. Therefore the
implementation never parses the composite name and never uses the first two
characters to select an owner endpoint.

Owner-specific evidence exists in places — for example SAP's message-class UI
uses a message atom link with relation
`http://www.sap.com/adt/relations/messageclasses/messages/longtext` and falls
back to `/sap/bc/adt/longtextdoc/messageclass/{class}/messages/{number}/markdownsource`.
That evidence does not prove a generic DOCU contract, a CTS owner mapping, or
an abapGit-compatible serialization payload. It is therefore out of scope.

## Decision: resolution-time fail closed

`repositoryObjectReference` returns a resolution diagnostic for `LIMU/DOCU`.
The existing mechanism then:

1. marks inventory resolution `outcome='unresolved'` with
   `DOCU_SUBOBJECT_UNSUPPORTED`;
2. emits one manifest entry with `changeKind='unsupported'`, `exact=false`,
   component `object`, and the same diagnostic when no manifest selector
   excludes the row;
3. avoids ADK factory metadata loads and source-history retrieval.

`R3TR/DOCU` is deliberately unchanged. The validated evidence concerns LIMU
subobject rows only; a direct R3TR row remains generic unsupported rather
than acquiring invented semantics.

## Validation Plan

Focused synthetic CTS tests prove:

- `LIMU/DOCU` gets the dedicated unsupported diagnostic in entries and
  inventory resolutions;
- no metadata load or source-history retrieval is attempted;
- composite names are not parsed into an owner;
- `R3TR/DOCU` remains on the ordinary unsupported path.

No schema/contract/client tests are applicable because this slice adds no
endpoint.
