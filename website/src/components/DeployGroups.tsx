// The design's deploy cards (deploy.tsx): full on /deploy, compact on the home page.
import { useRef, useState } from 'react'
import { Box, Cloud, ExternalLink, Server, X } from 'lucide-react'
import { CodeBlock } from './CodeBlock'
import styles from './DeployGroups.module.css'

// The observer's "Deploy with Vercel" button, the same link as in deploy/vercel/README.md.
const VERCEL = 'https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel&project-name=next-observer&repository-name=next-observer&env=OBSERVE_DATABASE_URL,OBSERVE_API_KEY,CRON_SECRET&envDescription=The%20PostgreSQL%20connection%20string%20%28on%20Supabase%3A%20the%20transaction%20pooler,%20with%20%3Fsslmode%3Dverify-full%26sslrootcert%3D%2Fvar%2Ftask%2Fsupabase-ca.crt%29,%20the%20ingest%20key%20your%20app%20sends,%20and%20a%20secret%20for%20Vercel%20Cron.&envLink=https%3A%2F%2Fgithub.com%2Fataztech910%2Fnextjs-observe%2Ftree%2Fmaster%2Fdeploy%2Fvercel%23deploy'
const DOCKER = 'docker run -p 4318:4318 -v observer-data:/data ghcr.io/ataztech910/next-observer'

type Platform = { name: string; label: string; description: string; badge: string; href?: string; placeholder?: string }

// Without `href` the badge opens the design's TODO dialog: that platform has no deploy target yet.
const observers: Platform[] = [
  { name: 'Vercel', label: 'Deploy with Vercel', description: 'One function, with all data in PostgreSQL (Supabase works).', badge: 'https://vercel.com/button', href: VERCEL },
  { name: 'Railway', label: 'Deploy on Railway', description: 'A persistent volume keeps traces and the owner account.', badge: 'https://railway.com/button.svg', placeholder: 'https://railway.com/new/template/<TEMPLATE_ID>' },
  { name: 'Render', label: 'Deploy to Render', description: 'A web service with a persistent disk.', badge: 'https://render.com/images/deploy-to-render-button.svg', placeholder: 'https://render.com/deploy?repo=<REPO_URL>' },
]
const examples: Platform[] = [
  { name: 'Vercel', label: 'Deploy with Vercel', description: 'A Next.js shop with next-observe already set up.', badge: 'https://vercel.com/button', placeholder: 'https://vercel.com/new/clone?repository-url=<REPO_URL>&env=OBSERVE_ENDPOINT,OBSERVE_API_KEY' },
  { name: 'Netlify', label: 'Deploy to Netlify', description: 'A Next.js shop with next-observe already set up.', badge: 'https://www.netlify.com/img/deploy/button.svg', placeholder: 'https://app.netlify.com/start/deploy?repository=<REPO_URL>' },
]

export function DeployGroups({ compact = false }: { compact?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<Platform | null>(null)
  const open = (p: Platform) => { setSelected(p); dialog.current?.showModal() }
  const card = (p: Platform) => (
    <article className={styles.card} key={p.name}>
      <div className={styles.name}><Cloud size={18} /><h3>{p.name}</h3></div>
      {!compact && <p>{p.description}</p>}
      {p.href
        ? <a className={styles.badge} href={p.href} aria-label={p.label}><img src={p.badge} alt={p.label} loading="lazy" /></a>
        : <button className={styles.badge} aria-label={p.label} onClick={() => open(p)}><img src={p.badge} alt={p.label} loading="lazy" /></button>}
    </article>
  )
  return (
    <>
      <div className={`${styles.groups} ${compact ? styles.compact : ''}`}>
        <section>
          <h3 className={styles.groupTitle}><Server size={16} />Deploy the observer</h3>
          <div className={`${styles.cards} ${styles.observerCards}`}>
            {observers.map(card)}
            <article className={styles.card}>
              <div className={styles.name}><Box size={18} /><h3>Docker</h3></div>
              {!compact && <p>Any VPS, e.g. a DigitalOcean Droplet</p>}
              {compact ? <span className={styles.dockerSmall}>Docker <ExternalLink size={13} /></span> : <div className={styles.docker}><CodeBlock code={DOCKER} /></div>}
            </article>
          </div>
        </section>
        <section>
          <h3 className={styles.groupTitle}><Box size={16} />Deploy an example app</h3>
          <div className={`${styles.cards} ${styles.exampleCards}`}>{examples.map(card)}</div>
          {!compact && (
            <table className={styles.table}>
              <thead><tr><th style={{ whiteSpace: 'nowrap' }}>Environment variable</th><th>Value</th></tr></thead>
              <tbody>
                <tr><td><code>OBSERVE_ENDPOINT</code></td><td>The observer's address. On Vercel the project's domain, <code>https://&lt;project&gt;.vercel.app</code> (Project → Settings → Domains); on your own server its public HTTPS address, the one in <code>OBSERVE_PUBLIC_URL</code>.</td></tr>
                <tr><td><code>OBSERVE_API_KEY</code></td><td>The same value you gave the observer as <code>OBSERVE_API_KEY</code> when you deployed it (on Vercel: Project → Settings → Environment Variables). The observer does not generate it.</td></tr>
              </tbody>
            </table>
          )}
        </section>
      </div>
      {/* A click on the backdrop lands on the dialog itself, not on its body: that closes it, as Esc does. */}
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="deploy-todo-title"
        onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }}>
        <div className={styles.dialogBody}>
          <h2 id="deploy-todo-title" className={styles.dialogTitle}>TODO: {selected?.name} deploy link</h2>
          <p className={styles.dialogDescription}>The maintainer needs to fill in the deployment destination.</p>
          <code className={styles.placeholder}>{selected?.placeholder}</code>
          <button className={styles.close} onClick={() => dialog.current?.close()} aria-label="Close"><X size={16} /></button>
        </div>
      </dialog>
    </>
  )
}
