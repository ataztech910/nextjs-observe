import type { Config } from '@docusaurus/types'
import type * as Preset from '@docusaurus/preset-classic'

// Docs only: the documentation is the site's home page; no blog. The default theme stays until the design is ready.
const config: Config = {
  title: 'next-observe',
  tagline: 'OpenTelemetry for Next.js, with AI agents that investigate on their own',
  url: 'https://next-observer.vercel.app',
  baseUrl: '/',
  onBrokenLinks: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/', sidebarPath: './sidebars.ts' },
        blog: false,
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    navbar: {
      title: 'next-observe',
      items: [
        { href: 'https://www.npmjs.com/package/next-observe', label: 'npm', position: 'right' },
        { href: 'https://github.com/ataztech910/nextjs-observe', label: 'GitHub', position: 'right' },
      ],
    },
    footer: { style: 'dark', copyright: 'next-observe and next-observer, MIT licensed.' },
  } satisfies Preset.ThemeConfig,
}

export default config
