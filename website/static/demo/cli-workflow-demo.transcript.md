# Scripted CLI workflow demo transcript — fixture/mock evidence

> **Evidence boundary:** every command below is real CLI execution against the
> repository's fixture-backed mock ADT server. This is **not** live SAP or BTP
> evidence. `MOCK`, `TESTUSER`, `MOCK_PASSWORD`, and `ZTEST_PROGRAM` are
> fixture identities only. The mock session endpoint accepts the fixture login
> without password verification, so the auth step covers CLI session/config flow
> rather than credential validation semantics.
>
> Dynamic local values are normalized as `<EPHEMERAL_PORT>`,
> `<DEMO_WORKSPACE>`, `<DEMO_HOME>`, and `<REPO_ROOT>` when this transcript
> is checked in.
> Regenerate it with `scripts/demo-cli-workflow.sh --update` or verify it
> with `scripts/demo-cli-workflow.sh --check`.

## 1. Authenticate to the mock system

**Command:** `adt auth login --sid MOCK --config adt.config.js`  
**Exit code:** 0

**stdout**

```text
🔐 ADT Login

📋 Authenticating to MOCK...

⚠️  Destination uses plain HTTP — credentials are sent unencrypted.
🔑 Verifying credentials against the SAP system...
✅ Credentials accepted

✅ Successfully logged in!
   System: MOCK
   Host: http://127.0.0.1:<EPHEMERAL_PORT>
   Method: basic
   💡 MOCK set as default system
```

**stderr**

```text
Warning: Warning: A Custom Token Pattern should specify the <line_breaks> option.
	The problem is in the <NamespacedIdentifier> Token Type
	For details See: https://chevrotain.io/docs/guide/resolving_lexer_errors.html#CUSTOM_LINE_BREAK
```

## 2. Search for the fixture program

**Command:** `adt search ZTEST_PROGRAM --config adt.config.js`  
**Exit code:** 0

**stdout**

```text
🔍 Searching for: "ZTEST_PROGRAM" (max: 50 results)...

Found 1 object(s):

1. ZTEST_PROGRAM (PROG/P)
   Test Program
   Package: $TMP
   URI: /sap/bc/adt/programs/programs/ztest_program

✅ Search complete!
```

**stderr**

```text
Warning: Warning: A Custom Token Pattern should specify the <line_breaks> option.
	The problem is in the <NamespacedIdentifier> Token Type
	For details See: https://chevrotain.io/docs/guide/resolving_lexer_errors.html#CUSTOM_LINE_BREAK
```

## 3. Read the fixture program source

**Command:** `adt source get ZTEST_PROGRAM --type PROG --config adt.config.js`  
**Exit code:** 0

**stdout**

```text
"* Synthetic fixture source for the scripted CLI workflow demo.
"* Matches the sanitized ZTEST_PROGRAM metadata fixture; not a live SAP capture.
REPORT ztest_program.

WRITE: 'MOCK FIXTURE'.
```

**stderr**

```text
Warning: Warning: A Custom Token Pattern should specify the <line_breaks> option.
	The problem is in the <NamespacedIdentifier> Token Type
	For details See: https://chevrotain.io/docs/guide/resolving_lexer_errors.html#CUSTOM_LINE_BREAK
```

## 4. Check out the fixture program

**Command:** `adt checkout program ZTEST_PROGRAM out --config adt.config.js`  
**Exit code:** 0

**stdout**

```text
🔍 Downloading PROG ZTEST_PROGRAM...

📄 PROG ZTEST_PROGRAM: downloaded
✨ Files written to: out
```

**stderr**

```text
Warning: Warning: A Custom Token Pattern should specify the <line_breaks> option.
	The problem is in the <NamespacedIdentifier> Token Type
	For details See: https://chevrotain.io/docs/guide/resolving_lexer_errors.html#CUSTOM_LINE_BREAK
```

## 5. Diff the checked-out program against the fixture server

**Command:** `adt diff out/src/ztest_program.prog.xml --no-color --config adt.config.js`  
**Exit code:** 0

**stdout**

```text

Diff: ZTEST_PROGRAM (PROG) — 2 file(s)
Fetching ZTEST_PROGRAM (PROG/P) from SAP...

No differences found. (2 file(s) identical)
```

**stderr**

```text
Warning: Warning: A Custom Token Pattern should specify the <line_breaks> option.
	The problem is in the <NamespacedIdentifier> Token Type
	For details See: https://chevrotain.io/docs/guide/resolving_lexer_errors.html#CUSTOM_LINE_BREAK
```

## Fixture HTTP request trace

These server-side request paths corroborate that the CLI commands reached the
mock ADT routes. They contain no credentials and no live SAP hostnames.

1. `GET /sap/bc/adt/core/http/sessions`
2. `GET /sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=ZTEST_PROGRAM&maxResults=50`
3. `GET /sap/bc/adt/programs/programs/ztest_program/source/main?version=active`
4. `GET /sap/bc/adt/repository/informationsystem/search?operation=quickSearch&query=ZTEST_PROGRAM&maxResults=10`
5. `GET /sap/bc/adt/programs/programs/ztest_program`
6. `GET /sap/bc/adt/packages/%24TMP`
7. `GET /sap/bc/adt/programs/programs/ztest_program/source/main`
8. `GET /sap/bc/adt/programs/programs/ztest_program`
9. `GET /sap/bc/adt/programs/programs/ztest_program/source/main`
