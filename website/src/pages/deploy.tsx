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
          <li><span>1</span>Open the observer and create the owner from the one-time link.</li>
          <li><span>2</span>Copy the ingest key.</li>
          <li><span>3</span>Set <code>OBSERVE_ENDPOINT</code> and <code>OBSERVE_API_KEY</code> in your app.</li>
        </ol>
      </main>
    </Layout>
  )
}
