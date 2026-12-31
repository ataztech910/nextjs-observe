import type { Config } from '@docusaurus/types'
import type * as Preset from '@docusaurus/preset-classic'
import type { PrismTheme } from 'prism-react-renderer'
import { readFileSync } from 'node:fs'

// The home page's version pill shows the observer's version from the repo, so it never goes stale.
const observer = JSON.parse(readFileSync(new URL('../packages/next-observer/package.json', import.meta.url), 'utf8'))

// Code blocks are dark in both colour modes, in the design's code colours.
const code: PrismTheme = {
  plain: { color: 'oklch(0.91 0.015 270)', backgroundColor: 'oklch(0.197 0.014 270)' },
  styles: [
    { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: 'oklch(0.61 0.023 270)', fontStyle: 'italic' } },
    { types: ['punctuation', 'operator'], style: { color: 'oklch(0.75 0.02 270)' } },
    { types: ['keyword', 'boolean', 'important', 'atrule'], style: { color: 'oklch(0.77 0.13 290)' } },
    { types: ['string', 'char', 'attr-value', 'inserted'], style: { color: 'oklch(0.82 0.11 155)' } },
    { types: ['function', 'class-name', 'builtin'], style: { color: 'oklch(0.8 0.1 250)' } },
    { types: ['number', 'constant', 'symbol'], style: { color: 'oklch(0.8 0.12 60)' } },
    { types: ['tag', 'property', 'attr-name', 'deleted'], style: { color: 'oklch(0.78 0.12 20)' } },
  ],
}

// A home page at / (src/pages), the docs under /docs, no blog. The look follows the Lovable design (src/css).
const config: Config = {
  customFields: { observerVersion: observer.version },
  title: 'next-observe',
  tagline: 'Know what broke before your users tell you. OpenTelemetry for Next.js in one command, with AI agents that find the cause.',
  favicon: 'img/logo.svg',
  url: 'https://next-observer.vercel.app',
  baseUrl: '/',
  stylesheets: ['https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap'],
  onBrokenLinks: 'throw',
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: 'docs', sidebarPath: './sidebars.ts' },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    prism: { theme: code, darkTheme: code },
    navbar: {
      title: 'next-observe',
      logo: { alt: 'next-observe', src: 'img/logo.svg' },
      items: [
        { type: 'doc', docId: 'getting-started', label: 'Getting started', position: 'left' },
        { to: '/deploy', label: 'Deploy', position: 'left' },
        { href: 'https://www.npmjs.com/package/next-observer', label: 'npm', position: 'right' },
        { href: 'https://github.com/ataztech910/nextjs-observe', label: 'GitHub', position: 'right' },
      ],
    },
    footer: {
      style: 'light',
      links: [
        {
          title: 'Docs',
          items: [
            { label: 'What next-observe is', to: '/docs' },
            { label: 'Getting started', to: '/docs/getting-started' },
          ],
        },
        {
          title: 'Deploy',
          items: [
            { label: 'Railway', to: '/deploy' },
            { label: 'Render', to: '/deploy' },
            { label: 'Docker', to: '/deploy' },
            { label: 'Vercel', to: '/deploy' },
          ],
        },
        {
          title: 'Community',
          items: [
            { label: 'GitHub', href: 'https://github.com/ataztech910/nextjs-observe' },
            { label: 'npm: next-observe', href: 'https://www.npmjs.com/package/next-observe' },
            { label: 'npm: next-observer', href: 'https://www.npmjs.com/package/next-observer' },
          ],
        },
      ],
      copyright: '© 2026 next-observe · MIT licence',
    },
  } satisfies Preset.ThemeConfig,
}

export default config
