# Design centralized tamper-evident audit pipeline

## Why

The implemented write-safety audit surface is deliberately narrow: an optional, disabled-by-default, local synchronous JSONL sink. It provides security-relevant decision evidence at the mutation admission boundary, but it is not centralized, tamper-evident, retention-managed, SIEM-exported, compliance-grade, or validated against SAP BTP audit services. Security-page gap 4 therefore remains an implementation and operating gap even though the local sink exists.

Operators need a truthful target architecture before more implementation is added. The design must correlate evidence across CLI, MCP, explicit SDK enforcement, future REST writes, distributed processes, retries, and audit failure paths without inventing trusted principal propagation, SAP BTP API details, hosted controls, or compliance outcomes.

## What Changes

- Define a versioned target audit pipeline from producer decision events through local capture, batching/export, central collection, integrity sealing, retention, query/review, and SIEM/compliance consumption.
- Define exact correlation, ordering, clock-trust, retry, duplication, principal-provenance, activation-context, and audit-failure semantics while preserving the implemented runtime activation snapshot and activation-context-scoped effective-event de-duplication.
- Define tamper-evidence layers and their limits: canonical serialization, producer sequencing and hash chaining, signed batches, immutable/WORM/object-lock storage, external anchoring, and future external audit-service adapters.
- Define retention, archive, rotation, privacy/redaction, pseudonymization, deletion/legal-hold, and operator-ownership boundaries.
- Choose a deliberately exportable architecture: canonical JSONL object/batch storage as the durable interchange substrate, with downstream OTLP/syslog/SIEM/object-storage adapters outside the mutation admission path unless an explicitly documented strict central-admission mode is later implemented.
- Map SAP BTP Audit Log Service only as an unvalidated future adapter boundary. This change does not invent endpoint, schema, authentication, retention, or compliance details.
- Provide buyer-useful compliance-control mapping without claiming SOC 2, ISO, GDPR, SAP, or legal compliance.
- Define implementation phases, acceptance gates, validation evidence, non-goals, and the work that remains for the hosted control-plane slice `adt-wzqd.12`.
- Update user-facing security documentation so readers can distinguish the implemented local sink from this future design and do not mistake the design for a deployed service.

## Explicit non-goals

This is a design and documentation slice. It does not implement a central collector, remote exporter, SIEM adapter, SAP BTP Audit Log Service adapter, key-management system, WORM backend, compliance automation, hosted control plane, or live production deployment. It does not claim live SAP/BTP validation, principal-propagation proof, cryptographic proof of event truth, legal compliance, certification, or that the future pipeline already exists.

## Impact

- Affected documentation: OpenSpec change artifacts and website security/audit documentation.
- No runtime production API is added in this slice.
- Existing `write-safety-audit/v1` local sink behavior, event selection, fail-closed mutation semantics, activation snapshots, and activation-scoped effective de-duplication are constraints to preserve, not behavior this design may weaken.
- Future implementation phases will affect `adt-services`, CLI/MCP/server adapters, deployment configuration, and possibly a new audit-pipeline package only after separate implementation changes are proposed and validated.
