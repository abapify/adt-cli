# Tasks — Split AFF from gCTS blob layout

## 1. Evidence and boundary

- [x] Confirm real repository layout evidence: `.gctsmetadata/nametabs/*.asx.json`, `objects/<TYPE>/<NAME>/<TYPE> <NAME>.asx.json`, and sub-object `.abap` companions.
- [x] Confirm SAP evidence from `SAP/abap-file-formats#575` that gCTS DDLS is a database blob while AFF is the file-format surface.
- [x] Record the user-selected split: existing serializer is AFF-first; true database-blob gCTS becomes a separate plugin.

## 2. Non-breaking identity correction

- [x] Register `aff` as the canonical AFF format identity while preserving `gcts` as a legacy compatibility alias.
- [x] Add focused registry coverage for canonical `aff` and legacy `gcts` alias behavior.
- [x] Correct plugin documentation and agent guidance so they no longer claim that AFF layout is the observed gCTS database-blob layout.
- [x] Validate strict OpenSpec, focused tests, typecheck/build, lint, format, and CodeScene.

## 3. Future gCTS blob plugin

- [ ] Research exact `.asx.json` table envelopes and object/sub-object naming rules from real repositories and SAP evidence.
- [ ] Create schema/fixture contracts from real or faithfully sanitized gCTS repositories.
- [ ] Implement a separate gCTS blob plugin package/id with its own parser, serializer, and coverage matrix.
- [ ] Migrate consumers that truly need gCTS blob layout and only then retire or repurpose the legacy `gcts` alias.
