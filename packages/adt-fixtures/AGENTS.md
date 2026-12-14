# adt-fixtures - AI Agent Guide

## Overview

Centralized SAP ADT XML fixtures for testing across the monorepo.

## Purpose

- **Single source of truth** for real SAP XML samples
- **Reusable** across schemas, contracts, e2e tests
- **Lazy loading** - nothing loads until `.load()` is called
- **Type-safe** - autocomplete for fixture paths

## Usage

```typescript
import { fixtures, load } from 'adt-fixtures';

// LAZY - nothing loads on import!
// Get handle first, then explicitly load:
const handle = fixtures.transport.single;
console.log(handle.path); // 'transport/single.xml'
const xml = await handle.load(); // NOW it loads

// Or one-liner:
const xml = await fixtures.transport.single.load();

// Or load by path directly:
const xml = await load('transport/single.xml');
```

## Adding New Fixtures

1. **Add XML file** to `fixtures/` directory:

   ```
   fixtures/
   ├── transport/
   │   └── mynew.xml    # Add here
   ```

2. **Update registry** in `src/fixtures.ts`:

   ```typescript
   const registry = {
     transport: {
       // ... existing
       mynew: 'transport/mynew.xml', // Just add path!
     },
   } as const;
   ```

3. **Build**: `npx nx build adt-fixtures`

## Fixture Requirements

- **MUST be real SAP responses** - not fabricated XML, unless an explicit exception is documented here
- **Sanitize sensitive data** - remove real transport numbers, usernames
- **Document source** - add comment with endpoint that produced it

### Documented exceptions

- `fixtures/xslt/single.xml` is a synthetic/schema-shaped sanitized mock because no real sanitized SAP capture is currently available. Its header must keep that boundary explicit, and it must be replaced when suitable capture evidence becomes available.
- `fixtures/transactions/z_aff_example_tran.tran.json` is the exact upstream SAP/abap-file-formats TRAN v1 example, not a live SAP `/source/main` capture. It is authoritative AFF shape evidence only and must not be presented as live-system proof.
- `fixtures/mcp/search/program-results.xml` and `fixtures/mcp/source/program.abap` are synthetic coherent fixtures for the scripted CLI workflow demo because no sanitized live SAP capture provides the same `ZTEST_PROGRAM` search/source pair. Their in-file headers must keep that boundary explicit, and they must not be presented as live-system proof.

## Directory Structure

```
fixtures/
├── transport/           # Transport management
│   ├── single.xml       # GET transport response
│   └── create.xml       # POST create request
├── atc/                 # ATC checks
│   ├── worklist.xml
│   └── result.xml
└── [category]/          # Add more as needed
```

## Consumers

- `adt-schemas` - Schema round-trip tests
- `adt-contracts` - Mock response fixtures
- `tests/e2e/` - Integration test baselines
