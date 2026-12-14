/**
 * Fixture registry - lives with the fixtures
 *
 * Add new fixtures here as simple path strings.
 * The proxy in src/fixtures.ts will auto-generate loaders.
 */

export const registry = {
  transport: {
    single: 'transport/single.xml',
    singleTask: 'transport/single-task.xml',
    create: 'transport/create.xml',
    createResponse: 'transport/create-response.xml',
    find: 'transport/find.xml',
    searchconfigMetadata: 'transport/searchconfiguration-metadata.xml',
    useractionRelease: 'transport/useraction-release.xml',
    useractionChangeowner: 'transport/useraction-changeowner.xml',
    useractionNewrequest: 'transport/useraction-newrequest.xml',
    taskCreateResponse: 'transport/task-create-response.xml',
  },
  atc: {
    customizing: 'atc/customizing.xml',
    worklist: 'atc/worklist.xml',
    runsResponse: 'atc/runs-response.xml',
    // Check variant form template (the ATC check catalog): categories,
    // checks, implementing classes (class names; not worklist checkIds, which
    // are GUIDs) and check parameters. Sanitized from a live S/4 system capture
    // (see file header).
    formtemplate: 'atc/formtemplate.xml',
  },
  aunit: {
    runRequest: 'aunit/run-request.xml',
    runResult: 'aunit/run-result.xml',
    runResultCoverageLink: 'aunit/run-result-coverage-link.xml',
    runResultCoverageExternal: 'aunit/run-result-coverage-external.xml',
    // Sourced from jfilak/sapcli test fixtures (fixtures_adt_acoverage /
    // fixtures_adt_coverage). Real sanitized SAP responses for the
    // /runtime/traces/coverage endpoints.
    coverageMeasurements: 'aunit/coverage-measurements.xml',
    coverageStatements: 'aunit/coverage-statements.xml',
    coverageResults: 'aunit/coverage-results.xml',
  },
  packages: {
    tmp: 'packages/tmp.xml',
  },
  textelements: {
    program: 'textelements/program.xml',
  },
  messageclass: {
    // Shape evidence: public abap-adt-py MSAG response fixture; sanitized.
    single: 'messageclass/single.xml',
  },
  xslt: {
    // Synthetic/schema-shaped sanitized mock, not a live SAP capture.
    single: 'xslt/single.xml',
  },
  transactions: {
    // Exact upstream SAP/abap-file-formats TRAN example, not a live SAP capture.
    officialAffExample: 'transactions/z_aff_example_tran.tran.json',
  },
  oo: {
    class: 'oo/class.xml',
    interface: 'oo/interface.xml',
    classrunResponse: 'oo/classrun-response.json',
  },
  programs: {
    program: 'programs/program.xml',
    include: 'programs/include.xml',
  },
  functions: {
    functionGroup: 'functions/functionGroup.xml',
    functionModule: 'functions/functionModule.xml',
  },
  core: {
    http: {
      session: 'core/http/session.xml',
      systeminformation: 'core/http/systeminformation.json',
    },
  },
  repository: {
    search: {
      quickSearch: 'repository/search/quickSearch.xml',
    },
    sourceversions: {
      // Sanitized metadata-only TRL response. It intentionally contains no
      // ABAP source body; immutable source is represented by atom:content/@src.
      program: 'repository/sourceversions/program.xml',
    },
  },
  system: {
    users: {
      single: 'system/users/single.xml',
      search: 'system/users/search.xml',
    },
    security: {
      pseList: 'system/security/pse-list.xml',
      certList: 'system/security/cert-list.xml',
      cert: 'system/security/cert.pem',
    },
  },
  bo: {
    bdef: {
      single: 'bo/bdef/single.xml',
      source: 'bo/bdef/source.abdl',
    },
  },
  enhancements: {
    enhoxhh: {
      single: 'enhancements/enhoxhh/single.xml',
      source: 'enhancements/enhoxhh/source.abap',
    },
    enhoxhb: {
      single: 'enhancements/enhoxhb/single.xml',
    },
  },
  badi: {
    // Schema-shaped sanitized mock quickSearch response, not a live SAP capture.
    implementationsSearch: 'badi/implementations-search.xml',
  },
  vit: {
    wb: {
      sxsdxdSingle: 'vit/wb/sxsdxd-single.xml',
      sxcixiSingle: 'vit/wb/sxcixi-single.xml',
      sxcixiSingleB: 'vit/wb/sxcixi-single-b.xml',
    },
  },
  businessservices: {
    bindings: {
      single: 'businessservices/binding.xml',
    },
  },
  ddic: {
    tabl: {
      // Schema-shaped sanitized ADT blueSource mock, not a live SAP capture.
      adtSingle: 'ddic/tabl/adt-single.xml',
      structure: 'ddic/tabl/structure.tabl.xml',
      structure1: 'ddic/tabl/structure1.tabl.xml',
      transparent: 'ddic/tabl/transparent.tabl.xml',
      valueTable: 'ddic/tabl/value-table.tabl.xml',
    },
    ddl: {
      source: 'ddic/ddl/source.xml',
    },
    dcl: {
      source: 'ddic/dcl/source.xml',
    },
    ddlx: {
      single: 'ddic/ddlx/single.xml',
    },
    dsfd: {
      single: 'ddic/dsfd/single.xml',
    },
    dsfi: {
      // Sanitized ADT GET /sap/bc/adt/ddic/dsfi/{name}/source/main response.
      source: 'ddic/dsfi/source.json',
    },
    dteb: {
      single: 'ddic/dteb/single.xml',
    },
    srvd: {
      single: 'ddic/srvd/single.xml',
      singleSanitized: 'ddic/srvd/single-sanitized.xml',
      source: 'ddic/srvd/source.asrvd',
    },
    domains: {
      single: 'ddic/domains/single.xml',
    },
    dataelements: {
      single: 'ddic/dataelements/single.xml',
    },
    structures: {
      single: 'ddic/structures/single.xml',
    },
    tabletypes: {
      // Synthetic/schema-shaped sanitized mock, not a live SAP capture.
      single: 'ddic/tabletypes/single.xml',
    },
  },
  datapreview: {
    freestyle: 'datapreview/freestyle.json',
  },
  /**
   * gCTS (git-enabled CTS) fixtures — `/sap/bc/cts_abapvcs/` surface.
   *
   * Shapes derived from sapcli (jfilak/sapcli) test fixtures and live gCTS
   * responses. All IDs are mocked (MOCK900001, TESTUSER, etc.) per
   * packages/adt-fixtures/AGENTS.md fixture-sanitization rules.
   */
  gcts: {
    repositories: 'gcts/repositories.json',
    repository: 'gcts/repository.json',
    createResponse: 'gcts/create-response.json',
    branches: 'gcts/branches.json',
    createBranch: 'gcts/create-branch.json',
    log: 'gcts/log.json',
    pull: 'gcts/pull.json',
    objects: 'gcts/objects.json',
    config: 'gcts/config.json',
    commitResponse: 'gcts/commit-response.json',
  },
  /**
   * FLP (Fiori Launchpad) fixtures — `/sap/opu/odata/UI2/PAGE_BUILDER_PERS/`
   * (the same OData service sapcli's `sap/flp` talks to). Sanitised from
   * real BTP Trial responses: all IDs mocked (SAP_MOCK_DEV_CAT etc.) and
   * hostnames replaced with `mock-system.example.com`.
   */
  flp: {
    catalogList: 'flp/catalog-list.json',
    catalogSingle: 'flp/catalog-single.json',
    groupList: 'flp/group-list.json',
    tileList: 'flp/tile-list.json',
    tileSingle: 'flp/tile-single.json',
  },
  /**
   * MCP mock-server fixtures.
   *
   * Synthetic: most entries below are *fabricated* minimal shapes used to
   * exercise MCP tool parsing paths. Replacing them with real sanitized SAP
   * responses captured from `adt fetch` (per packages/adt-fixtures/AGENTS.md
   * fixture requirements) is still pending.
   */
  mcp: {
    discovery: 'mcp/discovery/service.xml',
    session: 'mcp/session/session.json',
    systeminfo: 'mcp/systeminfo/systeminfo.json',
    search: 'mcp/search/results.xml',
    searchProgram: 'mcp/search/program-results.xml',
    grep: 'mcp/grep/results.json',
    transport: {
      list: 'mcp/transport/list.xml',
      single: 'mcp/transport/single.json',
      create: 'mcp/transport/create.json',
      release: 'mcp/transport/release.xml',
    },
    atc: {
      run: 'mcp/atc/run.json',
      worklist: 'mcp/atc/worklist.json',
      // Synthetic minimal catalog + documentation page for the mock worklist
      // fixture (see file headers for the real sources).
      formtemplate: 'mcp/atc/formtemplate.xml',
      documentation: 'mcp/atc/documentation-amdp-hdb-migration.html',
    },
    source: {
      class: 'mcp/source/class.abap',
      program: 'mcp/source/program.abap',
      testClasses: 'mcp/source/testclasses.abap',
    },
    lockResponse: 'mcp/lock/response.xml',
    activationResult: 'mcp/activation/result.xml',
    checkRuns: 'mcp/checkruns/result.xml',
    aunit: 'mcp/aunit/result.json',
    navigationTarget: 'mcp/navigation/target.json',
    usages: 'mcp/usages/result.json',
    usageReferences: {
      scope: 'mcp/usageReferences/scope.xml',
      result: 'mcp/usageReferences/result.xml',
    },
    callers: 'mcp/callers/result.json',
    callees: 'mcp/callees/result.json',
    tableDefinition: 'mcp/tables/definition.json',
    tableContents: 'mcp/datapreview/contents.json',
    inactiveObjects: 'mcp/inactive/objects.json',
    fugr: {
      group: 'mcp/fugr/group.json',
      module: 'mcp/fugr/module.json',
    },
    objectStructure: 'mcp/objectstructure/class.json',
    typeHierarchy: 'mcp/typehierarchy/result.json',
    prettySource: 'mcp/prettyprinter/pretty.abap',
    softwareComponents: 'mcp/softwarecomponents/list.json',
    abapgit: {
      objects: 'mcp/abapgit/objects.json',
      export: 'mcp/abapgit/export.json',
    },
  },
} as const;
