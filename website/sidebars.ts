import type { SidebarsConfig } from '@docusaurus/plugin-content-docs'

const sidebars: SidebarsConfig = {
  // The design's groups; a group appears once it has a page.
  docs: [
    { type: 'category', label: 'Introduction', collapsible: false, items: ['intro', 'getting-started'] },
    { type: 'category', label: 'APM agent (next-observe)', collapsible: false, items: ['install-and-configure', 'use-observe', 'semantic-sessions', 'visitors', 'proxy-and-other-backends', 'performance-work'] },
    { type: 'category', label: 'Observer (next-observer)', collapsible: false, items: ['the-ui', 'goals-and-funnels', 'ai-agents', 'models', 'your-own-specialists', 'scheduled-checks', 'playwright-tests', 'alerts', 'boards'] },
    { type: 'category', label: 'Integrations', collapsible: false, items: ['n8n', 'mqtt', 'mcp', 'assistant-skills'] },
    { type: 'category', label: 'Production', collapsible: false, items: ['on-a-server', 'owner-and-sign-in', 'databases', 'runs'] },
    { type: 'category', label: 'Deploy', collapsible: false, items: ['deploy-overview', 'observer-on-vercel', 'observer-with-docker', 'app-on-vercel'] },
    { type: 'category', label: 'Reference', collapsible: false, items: ['cli-commands', 'environment-variables'] },
  ],
}

export default sidebars
