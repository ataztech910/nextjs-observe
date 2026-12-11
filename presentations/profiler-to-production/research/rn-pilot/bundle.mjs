import { createRequire } from 'node:module'
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(new URL('../../../../../performance-observability/package.json', import.meta.url))
const rnRequire = createRequire(require.resolve('@react-native/community-cli-plugin/package.json'))
const Metro = rnRequire('metro')
const config = await Metro.loadConfig({ config: join(here, 'metro.config.js'), cwd: here })
const bundle = await Metro.runBuild(config, { entry: join(here, 'index.js'), platform: 'ios', dev: false, minify: true, sourceMap: true })
const output = join(here, '../artifacts/rn-pilot')
await mkdir(output, { recursive: true })
await writeFile(join(output, 'main.jsbundle'), bundle.code)
await writeFile(join(output, 'main.jsbundle.map'), bundle.map)
console.log(JSON.stringify({ output, bytes: Buffer.byteLength(bundle.code), sha256: createHash('sha256').update(bundle.code).digest('hex'), scope: 'Metro bundle only; not Simulator execution' }))
