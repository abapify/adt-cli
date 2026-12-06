import type { Config } from '@docusaurus/types';
import type {
  Options as PresetOptions,
  ThemeConfig,
} from '@docusaurus/preset-classic';

const config: Config = {
  title: 'abapify',
  tagline: 'The open, typed ADT platform for ABAP teams',
  favicon: 'img/favicon.svg',

  url: process.env.SITE_URL || 'https://adt-cli.netlify.app',
  baseUrl: process.env.BASE_URL || '/',
  trailingSlash: false,

  onBrokenLinks: 'throw',
  onBrokenMarkdownLinks: 'throw',

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          path: 'docs',
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/abapify/adt-cli/tree/main/website/',
          exclude: ['README.md', 'tmp/**'],
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies PresetOptions,
    ],
  ],

  themeConfig: {
    navbar: {
      title: 'abapify',
      logo: {
        alt: 'abapify logo',
        src: 'img/logo.svg',
      },
      items: [
        { to: '/introduction', label: 'Docs', position: 'left' },
        {
          to: '/getting-started/installation',
          label: 'Getting Started',
          position: 'left',
        },
        { to: '/guides/overview', label: 'Guides', position: 'left' },
        { to: '/cli/overview', label: 'CLI', position: 'left' },
        { to: '/mcp/overview', label: 'MCP', position: 'left' },
        { to: '/sdk/packages/overview', label: 'SDK', position: 'left' },
        { to: '/plugins/overview', label: 'Plugins', position: 'left' },
        {
          href: 'https://github.com/abapify/adt-cli',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            {
              label: 'Getting Started',
              to: '/getting-started/installation',
            },
            { label: 'CLI', to: '/cli/overview' },
            { label: 'MCP', to: '/mcp/overview' },
          ],
        },
        {
          title: 'Reference',
          items: [
            { label: 'SDK Packages', to: '/sdk/packages/overview' },
            { label: 'Contracts', to: '/sdk/contracts/overview' },
            { label: 'Plugins', to: '/plugins/overview' },
          ],
        },
        {
          title: 'More',
          items: [
            { label: 'Compare with ARC-1', to: '/comparison' },
            {
              label: 'About the project',
              href: 'https://github.com/abapify/adt-cli#readme',
            },
            {
              label: 'Contributing',
              href: 'https://github.com/abapify/adt-cli/blob/main/CONTRIBUTING.md',
            },
            {
              label: 'GitHub',
              href: 'https://github.com/abapify/adt-cli',
            },
          ],
        },
      ],
      copyright: `Copyright ${new Date().getFullYear()} abapify. Built with Docusaurus.`,
    },
    colorMode: {
      respectPrefersColorScheme: true,
    },
    prism: {
      additionalLanguages: ['bash', 'typescript', 'json', 'xml-doc'],
    },
  } satisfies ThemeConfig,

  themes: [
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        indexDocs: true,
        indexBlog: false,
        docsDir: 'docs',
        docsRouteBasePath: '/',
        language: ['en'],
      },
    ],
  ],
};

export default config;
