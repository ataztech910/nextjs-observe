import { useState, type ReactNode } from 'react'
import Layout from '@theme/Layout'
import Link from '@docusaurus/Link'
import useDocusaurusContext from '@docusaurus/useDocusaurusContext'
import { ArrowRight, Box, Check, Copy, Server, Terminal, Workflow } from 'lucide-react'
import styles from './index.module.css'

const GITHUB = 'https://github.com/ataztech910/nextjs-observe'
const README = `${GITHUB}/tree/master/packages`

// Until their doc pages exist, the cards link to the README sections (as Getting started does).
const features = [
  { title: 'One command to start', text: '`npx next-observer init` wires next-observe into your Next.js app and adds an `observe` script. `npm run observe` starts your app with the observer next to it.', link: 'Getting started', to: '/docs/getting-started' },
  { title: 'Your code, by name', text: "Mark a file or a function with `'use observe'` and it gets its own span, with the file path. Route handlers are named after their route.", link: "'use observe'", to: `${README}/next-observe#instrument-your-own-code` },
  { title: 'Errors and traces that point at the cause', text: 'One entry per failing operation and message, on the server and in the browser. A waterfall with the critical path down to the file.', link: 'The UI', to: `${README}/next-observer#what-you-get` },
  { title: 'Goals and funnels', text: 'Record what visitors saw and did, and count conversions. See where a funnel loses people and the failed requests behind those visits.', link: 'Goals and funnels', to: `${README}/next-observer#what-you-get` },
  { title: 'AI agents that investigate', text: 'When errors or latency jump, the AI agents look into it on their own, or answer when asked. Facts come only from your telemetry; the evidence is built by code.', link: 'AI agents', to: `${README}/next-observer#models-for-the-ai-agents` },
  { title: 'Runs where you want', text: 'On your laptop next to `next dev`, or on your own server with its own database. Your telemetry stays with you.', link: 'On a server', to: `${README}/next-observer#on-a-server` },
]

const managers: Record<string, string> = {
  npm: 'npx next-observer init\nnpm run observe',
  pnpm: 'pnpm dlx next-observer init\npnpm run observe',
  yarn: 'yarn dlx next-observer init\nyarn observe',
  bun: 'bunx next-observer init\nbun run observe',
}

// The GitHub mark (Simple Icons, CC0): lucide-react 1.x no longer ships brand icons.
function GitHubMark() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed') // e.g. no clipboard access: the command can still be selected by hand
    }
  }
  return (
    <button className={styles.copy} onClick={copy} aria-label={state === 'copied' ? 'Copied' : 'Copy command'}>
      {state === 'copied' ? <Check size={16} /> : <Copy size={16} />}
      {state !== 'idle' && <span className={styles.copyLabel}>{state === 'copied' ? 'Copied' : 'Copy manually'}</span>}
    </button>
  )
}

function Inline({ text }: { text: string }) {
  return <>{text.split(/(`[^`]+`)/g).map((part, i) => (part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part))}</>
}

function QuickStart() {
  const [manager, setManager] = useState('npm')
  const code = managers[manager]
  return (
    <div className={styles.code}>
      <div className={styles.codeHeader}>
        <div className={styles.tabs} role="tablist" aria-label="Package manager">
          {Object.keys(managers).map((m) => (
            <button key={m} role="tab" aria-selected={m === manager} onClick={() => setManager(m)}>{m}</button>
          ))}
        </div>
        <CopyButton text={code} />
      </div>
      <pre>
        {code.split('\n').map((line, i) => (
          <span className={styles.line} key={i}><span className={styles.lineNumber}>{i + 1}</span>{line}</span>
        ))}
      </pre>
    </div>
  )
}

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={className}><h2 className={styles.sectionTitle}>{title}</h2>{children}</section>
}

export default function Home() {
  const { siteConfig } = useDocusaurusContext()
  const version = String(siteConfig.customFields?.observerVersion ?? '')
  return (
    <Layout title="OpenTelemetry for Next.js" description={siteConfig.tagline}>
      <main>
        <section className={styles.hero}>
          <div className={styles.traces} aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
          <Link className={styles.pill} href="https://www.npmjs.com/package/next-observer">
            <span className={styles.dot} />NEXT-OBSERVER {version} <span className={styles.dash}>—</span> NOW AVAILABLE<ArrowRight size={12} />
          </Link>
          <h1 className={styles.title}>next-observe<span>.</span></h1>
          <p className={styles.tagline}>OpenTelemetry for Next.js,<br />with AI agents that investigate on their own.</p>
          <div className={styles.install}>
            <Terminal size={16} />
            <code><span className={styles.prompt}>$</span> npx next-observer init</code>
            <CopyButton text="npx next-observer init" />
          </div>
          <div className={styles.actions}>
            <Link className={`${styles.button} ${styles.primary}`} to="/docs/getting-started">Get started <ArrowRight size={16} /></Link>
            <Link className={styles.button} href={GITHUB}><GitHubMark />GitHub</Link>
          </div>
        </section>

        <div className={styles.content}>
          <Section title="Two packages, one letter apart" className={styles.packages}>
            <div className={styles.packageGrid}>
              <article className={styles.card}>
                <div className={styles.packageTop}><span className={styles.icon}><Box size={21} /></span><span className={styles.label}>IN YOUR APP</span></div>
                <h3 className={styles.packageName}>next-observe<span>the APM agent</span></h3>
                <p>A library inside your Next.js app that collects OpenTelemetry traces from the server, the browser and your own code.</p>
                <div className={styles.packageBottom}><span>Contains no AI.</span><code>next-observe</code></div>
              </article>
              <article className={styles.card}>
                <div className={styles.packageTop}><span className={styles.icon}><Server size={21} /></span><span className={styles.label}>NEXT TO YOUR APP</span></div>
                <h3 className={styles.packageName}>next-observer<span>the observer</span></h3>
                <p>A server next to your app that receives the traces, shows them in a web UI, and has AI agents investigate them.</p>
                <div className={styles.packageBottom}><span>Never an app dependency.</span><code>npx next-observer</code></div>
              </article>
            </div>
            <div className={styles.flow}>
              <div><Workflow size={16} /><span>Next.js app <small>+ next-observe</small></span></div>
              <span className={styles.arrow}><small>OTLP traces</small><ArrowRight size={32} strokeWidth={1} /></span>
              <div><Server size={16} /><span>next-observer</span></div>
              <ArrowRight size={22} className={styles.arrow} />
              <div className={styles.output}><span>web UI · anomaly detector</span><small>→ AI agents</small></div>
            </div>
          </Section>

          <Section title="What the observer shows" className={styles.features}>
            <div className={styles.featureGrid}>
              {features.map((f, i) => (
                <article className={styles.feature} key={f.title}>
                  <span className={styles.number}>{String(i + 1).padStart(2, '0')}</span>
                  <h3>{f.title}</h3>
                  <p><Inline text={f.text} /></p>
                  <Link to={f.to}>{f.link}<ArrowRight size={15} /></Link>
                </article>
              ))}
            </div>
          </Section>

          <section className={styles.quickStart}>
            <div>
              <h2 className={styles.sectionTitle}>Quick start</h2>
              <p>The observer opens at <code>http://127.0.0.1:4318</code>.</p>
              <p className={styles.small}>Requires Node.js 22.18+ and Next.js 16 (App Router).</p>
              <Link className={styles.textLink} to="/docs/getting-started">Getting started <ArrowRight size={15} /></Link>
            </div>
            <QuickStart />
          </section>
        </div>
      </main>
    </Layout>
  )
}
