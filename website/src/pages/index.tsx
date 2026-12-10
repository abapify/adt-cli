import React from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import styles from './index.module.css';

type Surface = {
  name: string;
  tag: string;
  description: string;
  link: string;
  linkLabel: string;
};

const surfaces: Surface[] = [
  {
    name: 'CLI',
    tag: 'Primary surface',
    description:
      'The adt binary: 55 generated command reference pages covering auth, objects, source, transports, ATC, AUnit, gCTS, and more — built for developers and CI pipelines.',
    link: '/cli/overview',
    linkLabel: 'CLI documentation',
  },
  {
    name: 'TypeScript SDK',
    tag: 'The platform core',
    description:
      'XSD-generated typed contracts, a schema-driven ADT client, and composable packages under @abapify/* — build your own tooling on the same types the CLI uses.',
    link: '/sdk/packages/overview',
    linkLabel: 'SDK documentation',
  },
  {
    name: 'OpenAPI REST',
    tag: 'Operational integration',
    description:
      'A destination-aware sidecar exposing a valid OpenAPI 3.1 specification. No ABAP object write surface today; operational endpoints may start analysis jobs such as ATC.',
    link: '/rest-api',
    linkLabel: 'REST API and OpenAPI',
  },
  {
    name: 'MCP',
    tag: 'AI-agent surface',
    description:
      'A Model Context Protocol server using the same typed contracts for SAP-facing ADT behavior. The production default is an eight-tool canonical intent facade; fine-grained tools remain an explicit advanced escape hatch.',
    link: '/mcp/overview',
    linkLabel: 'MCP documentation',
  },
  {
    name: 'TUI',
    tag: 'Emerging surface',
    description:
      'An Ink/React terminal UI for navigating ADT interactively. Early, typed, and read-only.',
    link: '/sdk/packages/adt-tui',
    linkLabel: 'TUI documentation',
  },
];

type ProofItem = {
  claim: string;
  evidence: string;
  href: string;
  external?: boolean;
};

const proofItems: ProofItem[] = [
  {
    claim: '55 generated CLI command reference pages',
    evidence: 'CLI reference',
    href: '/cli/reference',
  },
  {
    claim: 'XSD-generated typed contracts',
    evidence: 'Contracts catalog',
    href: '/sdk/contracts/overview',
  },
  {
    claim: 'Valid OpenAPI 3.1 API with no ABAP object write surface today',
    evidence: 'OpenAPI validation tests',
    href: 'https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts',
    external: true,
  },
  {
    claim: 'CLI↔MCP parity test suite',
    evidence: 'Parity tests',
    href: 'https://github.com/abapify/adt-cli/tree/main/packages/adt-cli/tests/e2e',
    external: true,
  },
  {
    claim:
      'Canonical 8-tool MCP facade default; offline benchmark records 120→8 tools and 93,262→30,893 input-schema bytes',
    evidence: 'MCP ergonomics benchmark',
    href: '/mcp/ergonomics-benchmark',
  },
  {
    claim:
      'MCP read-only-safe write-safety default; CLI policy enforcement is explicitly opt-in',
    evidence: 'Write-safety posture',
    href: '/security#shared-write-safety-policy-enforcement',
  },
  {
    claim:
      'Generated compatibility matrix covers 100 object rows; live SAP evidence is explicitly absent',
    evidence: 'Compatibility matrix',
    href: '/compatibility',
  },
];

function Hero() {
  return (
    <header className={styles.hero}>
      <div className="container">
        <h1 className={styles.heroTitle}>
          The open, typed ADT platform for ABAP teams.
        </h1>
        <p className={styles.heroSubtitle}>
          CLI-first SAP ADT automation powered by typed contracts — available as
          CLI, TypeScript SDK, OpenAPI REST, MCP, and terminal UI.
        </p>
        <div className={styles.heroCtas}>
          <Link
            className="button button--primary button--lg"
            to="/getting-started/installation"
          >
            Install the CLI
          </Link>
          <Link
            className="button button--secondary button--lg"
            to="/sdk/packages/overview"
          >
            Explore the SDK
          </Link>
          <Link
            className="button button--secondary button--lg"
            to="/getting-started/mcp-setup"
          >
            MCP setup
          </Link>
          <Link
            className="button button--secondary button--lg"
            to="/comparison"
          >
            View comparison
          </Link>
        </div>
        <div className={styles.installStrip}>
          <code>npm i -g @abapify/adt-cli && adt auth login</code>
        </div>
      </div>
    </header>
  );
}

function StatusStrip() {
  return (
    <section className={styles.statusStrip}>
      <div className="container">
        <div className={styles.statusGrid}>
          <div className={styles.statusItem}>
            <strong>Pre-1.0, fast-moving.</strong> The CLI is the primary
            surface; releases are frequent and documented.
          </div>
          <div className={styles.statusItem}>
            <strong>REST has no ABAP object write surface today.</strong>{' '}
            Operational endpoints may start analysis jobs such as ATC; review
            the <Link to="/security">security posture</Link> for current
            controls and gaps.
          </div>
          <div className={styles.statusItem}>
            <strong>TUI is emerging.</strong> Typed, read-only exploration now —
            broader coverage as the platform matures.
          </div>
        </div>
      </div>
    </section>
  );
}

function Surfaces() {
  return (
    <section className={styles.section}>
      <div className="container">
        <h2 className={styles.sectionTitle}>One platform, five surfaces</h2>
        <p className={styles.sectionLead}>
          Shared XSD-generated typed contracts power SAP-facing ADT behavior
          across the surfaces. Shared service implementations connect the
          surfaces; the CLI remains the broadest surface, while MCP exposure
          depends on the selected tool surface.
        </p>
        <div className={styles.cardGrid}>
          {surfaces.map((surface) => (
            <Link
              key={surface.name}
              to={surface.link}
              className={styles.card}
            >
              <div className={styles.cardTag}>{surface.tag}</div>
              <h3 className={styles.cardTitle}>{surface.name}</h3>
              <p className={styles.cardDescription}>{surface.description}</p>
              <span className={styles.cardLink}>{surface.linkLabel} →</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Proof() {
  return (
    <section className={styles.sectionAlt}>
      <div className="container">
        <h2 className={styles.sectionTitle}>Proof, not claims</h2>
        <p className={styles.sectionLead}>
          Every statement below links to the code, tests, or documentation that
          back it.
        </p>
        <ul className={styles.proofList}>
          {proofItems.map((item) => (
            <li
              key={item.claim}
              className={styles.proofItem}
            >
              <span className={styles.proofClaim}>{item.claim}</span>
              <Link
                to={item.href}
                className={styles.proofLink}
                {...(item.external
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                {item.evidence} →
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Brand() {
  return (
    <section className={styles.section}>
      <div className="container">
        <h2 className={styles.sectionTitle}>What is what</h2>
        <div className={styles.brandGrid}>
          <div className={styles.brandItem}>
            <h3>abapify</h3>
            <p>
              The open-source platform and organization. Everything on this site
              — contracts, SDK, CLI, server, MCP, TUI — is built and published
              under abapify.
            </p>
          </div>
          <div className={styles.brandItem}>
            <h3>adt-cli</h3>
            <p>
              The CLI component of the platform, published as{' '}
              <code>@abapify/adt-cli</code>. It is the primary way developers
              and CI pipelines drive ADT.
            </p>
          </div>
          <div className={styles.brandItem}>
            <h3>
              <code>adt</code>
            </h3>
            <p>
              The binary you type. <code>adt auth login</code>,{' '}
              <code>adt get CL_SALV_TABLE</code>, <code>adt cts tr list</code> —
              one command away after install.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function DocsCta() {
  return (
    <section className={styles.sectionAlt}>
      <div
        className="container"
        style={{ textAlign: 'center' }}
      >
        <h2 className={styles.sectionTitle}>Ready to dive in?</h2>
        <div className={styles.heroCtas}>
          <Link
            className="button button--primary button--lg"
            to="/getting-started/installation"
          >
            Getting started
          </Link>
          <Link
            className="button button--secondary button--lg"
            to="/introduction"
          >
            Browse the docs
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Home(): React.JSX.Element {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout
      title={siteConfig.title}
      description="The open, typed ADT platform for ABAP teams — CLI-first SAP ADT automation as CLI, TypeScript SDK, OpenAPI REST, MCP, and terminal UI."
    >
      <Hero />
      <StatusStrip />
      <main>
        <Surfaces />
        <Proof />
        <Brand />
        <DocsCta />
      </main>
    </Layout>
  );
}
