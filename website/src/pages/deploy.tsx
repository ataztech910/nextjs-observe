import Layout from '@theme/Layout'
import { DeployGroups } from '../components/DeployGroups'
import styles from './deploy.module.css'

// The design's Deploy page (the Lovable /deploy).
export default function Deploy() {
  return (
    <Layout title="Deploy" description="Deploy the observer on Vercel or in Docker, and point your app at it.">
      <main className={styles.page}>
        <div className={styles.breadcrumbs}>Production<span>/</span>Deploy</div>
        <h1>Deploy</h1>
        <p className={styles.lead}>The observer runs on Vercel with PostgreSQL, or as a long-running server with a database on disk.</p>
        <DeployGroups />
        <h2 id="after-deploying" className={styles.anchor}>After deploying<a href="#after-deploying" aria-label="Link to after-deploying">#</a></h2>
        <ol className={styles.steps}>
          {/* One element per step text, so a long step wraps beside its number. */}
          <li><span>1</span><div style={{ flex: 1, minWidth: 0 }}>Open the observer's address and create the owner: on Vercel at <code>/setup</code>, in Docker with <code>OBSERVE_OWNER_PASSWORD</code> or the setup link the observer prints.</div></li>
          <li><span>2</span><div style={{ flex: 1, minWidth: 0 }}>Take the ingest key: the <code>OBSERVE_API_KEY</code> value you set for the observer. If you have none yet, make a long random one (<code>openssl rand -base64 32</code>) and set it on the observer first.</div></li>
          <li><span>3</span><div style={{ flex: 1, minWidth: 0 }}>In your app set <code>OBSERVE_ENDPOINT</code> and <code>OBSERVE_API_KEY</code> as in the table above, then redeploy the app.</div></li>
        </ol>
      </main>
    </Layout>
  )
}
