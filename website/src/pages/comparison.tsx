import React from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import styles from './comparison.module.css';

function Evidence({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const external = href.startsWith('https://');
  return (
    <Link
      to={href}
      className={styles.evidenceLink}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children} →
    </Link>
  );
}

function EvidenceLine({ children }: { children: React.ReactNode }) {
  return <div className={styles.evidenceLine}>Evidence: {children}</div>;
}

type ScorecardRowData = {
  area: string;
  status: 'Closed' | 'Partial' | 'Open';
  position: React.ReactNode;
  boundary: React.ReactNode;
  links: React.ReactNode;
};

const scorecardRows: ScorecardRowData[] = [
  {
    area: 'Write safety',
    status: 'Partial',
    position: (
      <>
        A shared <code>write-safety-policy/v1</code> evaluator exists. MCP
        registration is read-only-safe by default with separate write,
        activation, transport-mutation, destructive-delete, and
        external-side-effect gates. Exact operation/action deny rules are
        enforced before allows and are also projected into static startup MCP
        tools/list discovery by omitting denied operations or enum actions. The
        CLI evaluates the same policy in one central pre-action boundary when
        explicitly configured. Trusted programmatic callers can explicitly opt
        into the shared SDK/service enforcement helper, and optional local JSONL
        audit events are available.
      </>
    ),
    boundary: (
      <>
        CLI enforcement is opt-in, plugin sandboxing is incomplete, direct
        SDK/service calls are outside enforcement unless callers explicitly use
        the SDK/service helper, arbitrary plugin internals are not contained,
        future REST writes are unimplemented, and local audit is not a
        centralized audit pipeline. Destination-aware scoped invocation already
        provides narrower operation/tool filtering; abapify still lacks
        ARC-1-style hosted multi-user governance, centrally governed per-user
        quota policy, dynamic per-request identity- and feature-driven schema
        pruning across the general MCP surface, and validated BTP operation
        evidence. The explicit hyperfocused MCP surface exists, but it does not
        support destination/scoped execution in this slice. Its optional local
        HTTP per-principal tool-call quota is disabled by default and scoped in
        memory to each HTTP handler, not hosted governance.
      </>
    ),
    links: (
      <>
        <Evidence href="/security#shared-write-safety-policy-enforcement">
          write-safety posture
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/policy.ts">
          shared evaluator
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/src/lib/write-safety.ts">
          CLI boundary
        </Evidence>
      </>
    ),
  },
  {
    area: 'MCP ergonomics',
    status: 'Partial',
    position: (
      <>
        The production default is the canonical eight-tool facade. The
        fine-grained catalog remains available through explicit{' '}
        <code>full</code>/<code>both</code> surfaces with no capability removal.
        The current offline benchmark records 120 → 8 advertised tools, 115,637
        → 35,920 serialized <code>tools/list</code> bytes, 93,369 → 30,956
        input-schema bytes, approximately 28,904 → 8,979 heuristic tokens, and
        25 → 20 minimum scripted round trips across the benchmark's fourteen
        canonical tasks. The explicit hyperfocused opt-in surface measures 1
        advertised tool, 3,132 serialized <code>tools/list</code> bytes, 2,588
        input-schema bytes, and approximately 783 serialized{' '}
        <code>tools/list</code> heuristic tokens; round trips are unchanged
        relative to the facade because dispatch reuses the facade
        implementations.
      </>
    ),
    boundary: (
      <>
        These are deterministic schema and scripted-round-trip measurements, not
        live SAP validation or real-LLM tool-selection success/error rates.
        Hyperfocused mode is explicit opt-in, optimizes discovery cost rather
        than schema guidance, and does not support destination/scoped execution
        in this slice. ARC-1 additionally documents dynamic schema pruning;
        abapify does not claim that here.
      </>
    ),
    links: (
      <>
        <Evidence href="/mcp/ergonomics-benchmark">
          benchmark method and boundaries
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.json">
          machine-readable artifact
        </Evidence>
        <Evidence href="/mcp/overview">MCP surface selection</Evidence>
      </>
    ),
  },
  {
    area: 'Deployment, BTP, and principal propagation',
    status: 'Open',
    position: (
      <>
        abapify documents local CLI use, stdio and Streamable HTTP MCP, and a
        broker/destination-aware REST sidecar. A bounded multi-image container
        publishing lane defines CLI, MCP HTTP, and server image artifacts with
        per-image exact-digest scanning lanes. Its security posture explicitly
        does not claim validated BTP Destination Service, Cloud Connector,
        XSUAA, or principal-propagation deployment evidence.
      </>
    ),
    boundary: (
      <>
        Treat BTP hosted operation and end-user principal propagation as
        unproven for abapify until landscape-specific evidence exists. The
        multi-image lane is deployment-artifact workflow evidence only:
        first-publish execution and anonymous-pull availability for the new GHCR
        packages are not yet established. ARC-1 publishes detailed deployment
        and acceptance runbooks in this area.
      </>
    ),
    links: (
      <>
        <Evidence href="/security#current-gaps-and-roadmap-boundaries">
          stated gaps
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md">
          MCP HTTP deployment
        </Evidence>
        <Evidence href="/rest-api">REST surface</Evidence>
        <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/principal-propagation-setup.md">
          ARC-1 principal propagation
        </Evidence>
      </>
    ),
  },
  {
    area: 'Proof and compatibility',
    status: 'Partial',
    position: (
      <>
        The generated compatibility matrix snapshot reports 100 object rows, 37
        ADK registrations, 85 rows with passing AFF fixture examples, and 219
        native operation/surface cells. CLI↔MCP parity tests and the offline MCP
        benchmark add repository-level evidence.
      </>
    ),
    boundary: (
      <>
        The matrix explicitly reports live SAP evidence as absent. Source,
        fixture, mock, and offline registration evidence do not prove behavior
        against a particular SAP release, support package, or configuration.
      </>
    ),
    links: (
      <>
        <Evidence href="/compatibility">
          generated compatibility matrix
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/website/static/compatibility-matrix.json">
          machine-readable matrix
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/tree/main/packages/adt-cli/tests/e2e">
          parity tests
        </Evidence>
      </>
    ),
  },
  {
    area: 'Release maturity',
    status: 'Open',
    position: (
      <>
        abapify remains on a pre-1.0 <code>0.4.x</code> fixed release line,
        while ARC-1 is on a 1.x release line. abapify now documents its
        stability and upgrade boundaries and adds dependency-review workflow
        coverage plus Docker attestation configuration, but its npm publish
        pipeline is currently failing and npm package versions lag repository
        release tags. A bounded multi-image post-push Trivy scan lane in the
        Docker workflow scans each exact pushed image digest for HIGH/CRITICAL
        fixed vulnerabilities and uploads SARIF evidence to per-image code
        scanning categories — it is post-publish detection, not prevention, and
        does not remove an already-pushed image.
      </>
    ),
    boundary: (
      <>
        abapify still makes no 1.0, semver-stable API, LTS/backport, enterprise
        upgrade validation, independent audit/SLSA, or live SAP/BTP claim. It
        also does not claim that npm publishing is currently green, that
        dependency review covers the full Bun lockfile, or that any published
        GHCR image is vulnerability-free; workflow definition alone is not scan
        execution evidence for a particular image. Pin exact versions and
        validate the behavior you depend on.
      </>
    ),
    links: (
      <>
        <Evidence href="/release-maturity">release maturity evidence</Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/package.json">
          abapify package manifest
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/.github/workflows/release.yml">
          release workflow
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/.github/workflows/publish.yml">
          publish workflow
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/actions/runs/48409869968">
          audited publish failure
        </Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/.github/workflows/dependency-review.yml">
          dependency review workflow
        </Evidence>
        <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/package.json">
          ARC-1 package version
        </Evidence>
      </>
    ),
  },
  {
    area: 'Differentiation',
    status: 'Closed',
    position: (
      <>
        abapify's evidence-backed differentiation is CLI-first breadth,
        composable typed TypeScript packages, an OpenAPI REST integration
        surface for reads and operational jobs, and an emerging read-only TUI.
      </>
    ),
    boundary: (
      <>
        Differentiation does not close the governance, BTP, or release maturity
        gaps above. REST has no ABAP object write surface today, and the TUI is
        not a full workbench.
      </>
    ),
    links: (
      <>
        <Evidence href="/cli/overview">CLI overview</Evidence>
        <Evidence href="/sdk/packages/overview">SDK packages</Evidence>
        <Evidence href="/rest-api">REST surface</Evidence>
        <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-tui/src/pages/_routes.ts">
          TUI routes
        </Evidence>
      </>
    ),
  },
];

function ParityScorecard(): React.JSX.Element {
  return (
    <>
      <h2 className={styles.sectionTitle}>Evidence-linked parity scorecard</h2>
      <p className={styles.sectionLead}>
        Status meanings: <strong>Closed</strong> means the linked evidence
        supports the narrow claim in that row; <strong>Partial</strong> means
        implementation evidence exists but a material boundary remains;{' '}
        <strong>Open</strong> means this checkout has no evidence for the parity
        claim. This is repository evidence, not live SAP validation or a
        certification.
      </p>
      <div
        className={styles.tableWrap}
        tabIndex={0}
        role="region"
        aria-label="Evidence-linked parity scorecard table"
      >
        <table className={`${styles.comparisonTable} ${styles.scorecardTable}`}>
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">Status</th>
              <th scope="col">Evidence-backed current position</th>
              <th scope="col">Remaining boundary</th>
            </tr>
          </thead>
          <tbody>
            {scorecardRows.map((row) => (
              <tr key={row.area}>
                <th scope="row">{row.area}</th>
                <td>
                  <strong>{row.status}</strong>
                </td>
                <td>
                  {row.position}
                  <EvidenceLine>{row.links}</EvidenceLine>
                </td>
                <td>{row.boundary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ArchitectureRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">Architecture</th>
      <td>
        Modular TypeScript platform: XSD-generated schemas feed typed contracts
        and a typed client, then power separate CLI, SDK, REST, MCP, and TUI
        surfaces.
        <EvidenceLine>
          <Evidence href="/sdk/contracts/overview">contracts pipeline</Evidence>
          <Evidence href="/sdk/packages/overview">package layers</Evidence>
        </EvidenceLine>
      </td>
      <td>
        TypeScript MCP server on Node.js, distributed as npm and Docker
        artifacts. The documented core uses existing SAP APIs plus TypeScript
        and exposes intent-based MCP tools.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/architecture.md">
            architecture
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function CliRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">CLI</th>
      <td>
        Primary product surface. Broad command coverage for object CRUD, source,
        locking, transports, gCTS, ATC, AUnit, workbench navigation, FLP, RFC,
        and raw ADT requests.
        <EvidenceLine>
          <Evidence href="/cli/overview">CLI overview</Evidence>
          <Evidence href="/cli/reference">generated reference</Evidence>
        </EvidenceLine>
      </td>
      <td>
        <code>arc1</code> launches the MCP server and is also a direct SAP
        command-line client using the same dispatcher and safety path. Direct
        mode currently excludes BTP service-key/Destination auth, principal
        propagation, and multi-target routing.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/cli-guide.md">
            CLI guide
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function TypeScriptSdkRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">TypeScript SDK</th>
      <td>
        Public composable <code>@abapify/*</code> packages cover schemas,
        contracts, client, auth, object model, locks, plugins, file formats, CLI
        services, and applications.
        <EvidenceLine>
          <Evidence href="/sdk/packages/overview">SDK package index</Evidence>
        </EvidenceLine>
      </td>
      <td>
        <code>arc-1/public</code> is an explicitly experimental extension API
        whose own source warns that it may break in any release. ARC-1 is
        primarily documented as an MCP server and CLI, not as a general
        standalone ADT SDK.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/src/public/index.ts">
            public API source
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function OpenApiRestRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">OpenAPI REST</th>
      <td>
        Destination-aware sidecar with a validated OpenAPI 3.1 document. It
        exposes reads and operational POSTs, including ATC runs and ATC finding
        documentation. There is no ABAP object write surface today.
        <EvidenceLine>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/openapi.ts">
            OpenAPI source
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts">
            validation tests
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        No documented standalone OpenAPI REST facade. HTTP deployment centers on
        the Streamable MCP endpoint with health and authentication routes.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/architecture.md">
            HTTP architecture
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function McpRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">MCP</th>
      <td>
        Thin MCP adapter over shared typed contracts and service code, with
        stdio and session-aware Streamable HTTP transports. The production
        default is the canonical eight-tool intent facade (
        <code>sap_admin</code>, <code>sap_read</code>, <code>sap_search</code>,{' '}
        <code>sap_navigate</code>, <code>sap_quality</code>,{' '}
        <code>sap_activate</code>, <code>sap_write</code>, and{' '}
        <code>sap_transport</code>). Fine-grained tools remain available only
        through the explicit advanced <code>full</code>/<code>both</code> escape
        hatches; no capability is removed. The offline benchmark compares the
        120-tool explicit full surface with the eight-tool facade, including
        serialized schema size, approximate token cost, and minimum scripted
        round trips — not real LLM tool-selection success rates. Streamable HTTP
        admission is bounded to a configurable uncompressed JSON body cap (100
        KiB default, 16 MiB ceiling), rejects non-identity request encodings,
        emits baseline browser/security headers, and applies a configurable
        per-client-IP fixed-window edge rate limit (600 requests per minute by
        default) before authentication. HTTP also has an optional,
        default-disabled, in-memory per-HTTP-handler per-authenticated-principal
        tool-call quota for Layer-2 fairness. Supported stdio/embedded and HTTP
        MCP composition additionally uses a default-on Layer-3 SAP-bound FIFO
        semaphore (10 concurrent logical SAP operations per MCP server or HTTP
        handler), where excess work queues rather than fails. SAP Retry-After
        handling is narrow and evidence-backed: at most one bounded retry for
        eligible typed/idempotent GET/HEAD reads after 429/503, plus the
        explicit opt-in bounded-read path. That evidence is deterministic
        local/mock/loopback coverage only: not hosted governance, multi-instance
        fairness, distributed concurrency control, write replay, circuit-breaker
        behavior, or live SAP proof.
        <EvidenceLine>
          <Evidence href="/mcp/overview">MCP overview</Evidence>
          <Evidence href="/mcp/ergonomics-benchmark">
            ergonomics benchmark
          </Evidence>
          <Evidence href="/security#http-admission-and-response-header-baseline">
            HTTP admission hardening
          </Evidence>
          <Evidence href="/security#http-edge-rate-limiting">
            edge rate limiting
          </Evidence>
          <Evidence href="/security#per-user-mcp-tool-call-quota">
            per-user tool-call quota
          </Evidence>
          <Evidence href="/security#sap-bound-concurrency-control">
            SAP-bound concurrency control
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/tree/main/packages/adt-cli/tests/e2e">
            CLI↔MCP parity tests
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        Core product surface. Standard mode exposes 12 intent-based tools;
        hyperfocused mode exposes one compact tool. Tool listing is dynamically
        pruned by feature evidence, scopes, and deny policy.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/architecture.md">
            tool architecture
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/tools.md">
            tools reference
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function TuiRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">TUI</th>
      <td>
        Emerging, read-only Ink/React UI. Dedicated typed pages exist for CLAS,
        INTF, PROG, PROG/I, FUGR, MSAG, DDLS, DCLS, SRVD, and BDEF, with generic
        fallback and hypermedia/object-structure navigation where metadata
        advertises it.
        <EvidenceLine>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-tui/src/pages/_routes.ts">
            typed routes
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/tree/main/packages/adt-tui/tests">
            TUI tests
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        No TUI surface is documented; the documented interaction surfaces are
        MCP and the <code>arc1</code> CLI.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/architecture.md">
            architecture
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/cli-guide.md">
            CLI guide
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function WriteSafetyRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">Operator and write-safety controls</th>
      <td>
        CLI/SDK/MCP object-source write workflows use SAP lock and ETag handling
        where applicable, while the REST server has no object writes. A shared{' '}
        <code>write-safety-policy/v1</code> evaluator now exists: MCP
        registration is read-only-safe by default with separate risk gates and
        exact operation/action deny enforcement. CLI pre-action enforcement uses
        the same evaluator when explicitly configured, and optional local JSONL
        audit events can be enabled. Static startup deny-driven MCP discovery
        projection exists, but dynamic schema pruning and destination/scoped
        hyperfocused execution are still absent. The remaining boundary is
        material: CLI enforcement is opt-in, plugin sandboxing is incomplete,
        direct SDK/service calls are outside enforcement unless callers
        explicitly use the SDK/service helper, future REST writes are
        unimplemented, and local audit is not a centralized audit pipeline.
        <EvidenceLine>
          <Evidence href="/security#shared-write-safety-policy-enforcement">
            write-safety posture
          </Evidence>
          <Evidence href="/guides/object-lifecycle">write lifecycle</Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/openapi.ts">
            REST surface
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        Read-only by default, with a server-wide safety ceiling: allow flags,
        package and transport allowlists, deny actions, role scopes, audit
        events, rate/concurrency controls, dynamic tool pruning, and SAP
        authorization as the final gate. Scopes restrict but never expand the
        server ceiling.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/architecture.md">
            permission model
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/authorization.md">
            authorization guide
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/rate-limiting.md">
            rate limiting
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function DeploymentRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">Deployment, BTP, and principal propagation</th>
      <td>
        Documented local CLI, stdio and Streamable HTTP MCP, and a
        destination-aware REST sidecar. A bounded multi-image publishing lane
        defines CLI, MCP HTTP, and server GHCR artifacts with per-image
        exact-digest scanning lanes. This comparison makes no validated BTP
        Destination Service, Cloud Connector, XSUAA, or principal-propagation
        claim for abapify; first-publish execution and anonymous-pull evidence
        for the new GHCR packages are absent, so treat those scenarios as
        requiring your own proof.
        <EvidenceLine>
          <Evidence href="/mcp/overview">MCP deployment</Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-server/README.md">
            sidecar README
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        Documented BTP Cloud Foundry deployment using Destination Service, Cloud
        Connector, XSUAA OAuth, and audit logging. Principal propagation maps
        MCP users to SAP users and has explicit setup and acceptance guidance.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/btp-overview.md">
            BTP overview
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/principal-propagation-setup.md">
            principal propagation
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function CompatibilityProofRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">Compatibility proof</th>
      <td>
        Repository evidence includes XSD-generated contracts, CLI↔MCP parity
        tests, the offline MCP benchmark, AFF round-trip tests, and a generated
        object compatibility matrix. The matrix distinguishes native,
        generic-fallback, source-backed, unsupported, and unknown evidence; live
        SAP evidence is explicitly absent, and no broad SAP-release runtime
        compatibility claim is made.
        <EvidenceLine>
          <Evidence href="/compatibility">
            generated compatibility matrix
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/tree/main/packages/adt-cli/tests/e2e">
            parity tests
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-plugin-gcts/tests/aff/generic-roundtrip.test.ts">
            AFF round-trip test
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        Uses startup feature probing and discovery-gated tool schemas.
        Integration and end-to-end suites require real SAP credentials; BTP
        smoke tests cover connectivity, released-object reads, search, and
        BTP-specific behavior.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/tests/integration/btp-abap.smoke.integration.test.ts">
            BTP smoke tests
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/AGENTS.md">
            test policy
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function ReleaseMaturityRow(): React.JSX.Element {
  return (
    <tr>
      <th scope="row">Release maturity</th>
      <td>
        Pre-1.0 and fast-moving on a <code>0.4.x</code> fixed release line. The
        release maturity page documents exact-version pinning and the absence of
        a stable public API/CLI compatibility guarantee. Workflow evidence
        covers conventional-commit-driven Nx releases, tags and GitHub releases,
        npm trusted-publishing/provenance configuration, pull-request dependency
        review, Docker SBOM/provenance attestation configuration, and a bounded
        multi-image post-push Trivy scan lane that scans each exact pushed image
        digest for HIGH/CRITICAL fixed vulnerabilities and uploads SARIF
        evidence to per-image GitHub code scanning categories. The scan is
        post-publish detection — it does not prevent publishing or remove an
        already-pushed image, and workflow definition alone is not scan
        execution or anonymous-pull evidence for a particular image. Current
        operational evidence is still negative: <code>publish.yml</code> is
        repeatedly failing before publication because a new package has not been
        bootstrapped for OIDC trusted publishing, so npm package versions lag
        repository release tags. No LTS/backport line, enterprise upgrade
        validation, independent audit/SLSA claim, evidence that npm publishing
        is currently green, or evidence that any published image is
        vulnerability-free is claimed; Bun lockfile dependency-review coverage
        is explicitly incomplete.
        <EvidenceLine>
          <Evidence href="/release-maturity">
            release maturity evidence
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/actions/runs/48409869968">
            audited publish failure
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/package.json">
            package manifest
          </Evidence>
          <Evidence href="https://github.com/abapify/adt-cli/blob/main/.github/workflows/docker.yml">
            Docker workflow
          </Evidence>
        </EvidenceLine>
      </td>
      <td>
        1.x release line with release-please automation, documented release
        notes, npm publication, and Docker distribution.
        <EvidenceLine>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/package.json">
            package version
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/.github/workflows/release.yml">
            release workflow
          </Evidence>
          <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/release-notes.md">
            release notes
          </Evidence>
        </EvidenceLine>
      </td>
    </tr>
  );
}

function ComparisonMatrix(): React.JSX.Element {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.comparisonTable}>
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col">abapify / adt-cli</th>
            <th scope="col">ARC-1</th>
          </tr>
        </thead>
        <tbody>
          <ArchitectureRow />
          <CliRow />
          <TypeScriptSdkRow />
          <OpenApiRestRow />
          <McpRow />
          <TuiRow />
          <WriteSafetyRow />
          <DeploymentRow />
          <CompatibilityProofRow />
          <ReleaseMaturityRow />
        </tbody>
      </table>
    </div>
  );
}

function ArcStrengths(): React.JSX.Element {
  return (
    <section className={styles.sectionAlt}>
      <div className="container">
        <h2 className={styles.sectionTitle}>Where ARC-1 is stronger today</h2>
        <div className={styles.pointGrid}>
          <div className={styles.pointCard}>
            <h3>Hosted governance model</h3>
            <p>
              ARC-1 has a documented hosted control plane: server ceilings,
              identity-aware scopes, deny rules, audit events, rate limits, and
              dynamic tool pruning. abapify now has a shared write-policy
              evaluator, MCP read-only-safe defaults, exact operation/action
              deny enforcement, opt-in CLI enforcement, optional local audit
              events, static deny-driven MCP discovery projection, per-client-IP
              HTTP-edge rate limiting, an optional default-disabled
              per-principal MCP tool-call quota, and SAP-bound FIFO concurrency
              control scoped to each MCP server or HTTP handler, but not
              centrally governed multi-instance user quotas, distributed/global
              SAP concurrency control, circuit-breaker behavior, write replay,
              dynamic schema pruning, or an equivalent hosted multi-user
              governance and audit control plane. SAP Retry-After support is
              present only as the narrow bounded idempotent-read behavior
              described above.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>BTP and principal propagation</h3>
            <p>
              ARC-1 ships detailed BTP Cloud Foundry, Destination Service, Cloud
              Connector, XSUAA, and principal-propagation runbooks, plus
              acceptance checks and credential-gated integration suites. abapify
              makes no validated claim in this area today.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>Compact agent surface</h3>
            <p>
              Twelve intent-based tools — or one hyperfocused tool — plus
              dynamic schema pruning are a deliberate token-efficiency design.
              abapify now defaults to an eight-tool canonical facade, preserves
              fine-grained tools as an explicit advanced escape hatch, and has
              an explicit one-tool hyperfocused opt-in surface. Its offline
              benchmark measures schema size, heuristic token cost, and scripted
              round trips; it does not measure real LLM tool-selection success
              or error rates, and dynamic per-request schema pruning plus
              destination/scoped hyperfocused execution remain absent.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>Operational maturity</h3>
            <p>
              ARC-1 is on a 1.x release line and documents deployment, upgrade,
              authorization, audit, and live-test discipline in more operational
              detail. abapify is explicitly pre-1.0.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function AbapifyDifferentiation(): React.JSX.Element {
  return (
    <section className={styles.section}>
      <div className="container">
        <h2 className={styles.sectionTitle}>Where abapify is differentiated</h2>
        <div className={styles.pointGrid}>
          <div className={styles.pointCard}>
            <h3>CLI-first breadth</h3>
            <p>
              The <code>adt</code> CLI is the primary surface and covers
              day-to-day development, quality, transport, navigation, and
              import/export workflows directly, without requiring an MCP client.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>Composable TypeScript platform</h3>
            <p>
              XSD-generated schemas, declarative contracts, a typed client,
              object model, lock services, plugins, and application surfaces are
              separately inspectable and reusable as packages.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>OpenAPI integration surface</h3>
            <p>
              The destination-aware sidecar exposes an OpenAPI 3.1 REST document
              for non-MCP automation. Its present scope is reads and operational
              jobs such as ATC, not object writes.
            </p>
          </div>
          <div className={styles.pointCard}>
            <h3>Terminal exploration</h3>
            <p>
              The emerging TUI provides typed, read-only navigation for selected
              object families plus generic hypermedia fallback — useful for
              exploration, but not yet a full workbench.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function HowToEvaluate(): React.JSX.Element {
  return (
    <section className={styles.sectionAlt}>
      <div className="container">
        <h2 className={styles.sectionTitle}>How to evaluate</h2>
        <p className={styles.sectionLead}>
          Evaluate both against the same disposable SAP system and the same
          identity model. Do not treat documentation, mocks, or skipped
          integration tests as proof of compatibility in your landscape.
        </p>
        <ol className={styles.evaluateList}>
          <li>
            <strong>Start with the operating model.</strong> If you need a
            governed multi-user MCP service, test ARC-1's{' '}
            <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/btp-cloud-foundry-deployment.md">
              BTP deployment runbook
            </Evidence>{' '}
            and{' '}
            <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/authorization.md">
              authorization model
            </Evidence>
            . If you need developer/CI automation first, install the{' '}
            <Evidence href="/getting-started/installation">
              abapify CLI
            </Evidence>{' '}
            and run the{' '}
            <Evidence href="/getting-started/first-commands">
              first-command flow
            </Evidence>
            .
          </li>
          <li>
            <strong>Test writes in a disposable system.</strong> Exercise
            create, lock, write, activate, transport, and rollback paths. For
            abapify, follow the{' '}
            <Evidence href="/guides/object-lifecycle">
              object lifecycle guide
            </Evidence>{' '}
            and decide whether the opt-in CLI policy or default MCP posture in
            the{' '}
            <Evidence href="/security#shared-write-safety-policy-enforcement">
              write-safety posture
            </Evidence>{' '}
            is sufficient for the surface under test. For ARC-1, verify the
            exact write gates and scopes in the{' '}
            <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/authorization.md">
              authorization guide
            </Evidence>{' '}
            before enabling mutations.
          </li>
          <li>
            <strong>Inspect machine integration surfaces.</strong> Compare
            abapify's{' '}
            <Evidence href="https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts">
              OpenAPI validation tests
            </Evidence>{' '}
            and{' '}
            <Evidence href="/mcp/ergonomics-benchmark">
              deterministic MCP surface benchmark
            </Evidence>{' '}
            with ARC-1's{' '}
            <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/docs_page/tools.md">
              MCP tool contracts
            </Evidence>
            . Choose based on whether your caller is a REST client, an MCP
            agent, a shell pipeline, or TypeScript code.
          </li>
          <li>
            <strong>Demand landscape evidence.</strong> Record SAP_BASIS
            release, support package, deployment route, authentication mode,
            object types tested, write scope, and failures. Re-run ARC-1's
            credential-gated{' '}
            <Evidence href="https://github.com/arc-mcp/arc-1/blob/main/tests/integration/btp-abap.smoke.integration.test.ts">
              BTP smoke tests
            </Evidence>{' '}
            where applicable, and inspect or run abapify's{' '}
            <Evidence href="https://github.com/abapify/adt-cli/tree/main/packages/adt-cli/tests/e2e">
              parity and end-to-end tests
            </Evidence>{' '}
            plus its{' '}
            <Evidence href="/guides/mock-server">mock-server guide</Evidence>{' '}
            and{' '}
            <Evidence href="/compatibility">
              generated compatibility evidence matrix
            </Evidence>
            .
          </li>
        </ol>
      </div>
    </section>
  );
}

export default function Comparison(): React.JSX.Element {
  return (
    <Layout
      title="abapify vs ARC-1"
      description="A factual comparison of abapify/adt-cli and ARC-1 for teams evaluating SAP ADT automation, MCP integration, deployment, and governance."
    >
      <header className={styles.hero}>
        <div className="container">
          <h1 className={styles.heroTitle}>abapify vs ARC-1</h1>
          <p className={styles.heroSubtitle}>
            A factual comparison for teams evaluating SAP ADT automation. Both
            projects are open TypeScript implementations; they optimize for
            different operating models.
          </p>
        </div>
      </header>

      <main>
        <section className={styles.section}>
          <div className="container">
            <div className={styles.scopeNote}>
              <strong>Scope.</strong> This page compares the public repositories
              linked below at the time of writing. It does not claim validated
              BTP or principal-propagation support for abapify, a full REST
              write gateway, or a fully-featured TUI. Verify the linked proof in
              your own landscape before buying in.
            </div>
            <ParityScorecard />
            <h2 className={styles.sectionTitle}>Detailed surface comparison</h2>
            <ComparisonMatrix />
          </div>
        </section>

        <ArcStrengths />

        <AbapifyDifferentiation />

        <HowToEvaluate />
      </main>
    </Layout>
  );
}
