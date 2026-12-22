// Runs the tests the spec document (section 14) names, plus the happy-path and real-failure ones added with the
// morning report, and saves the output as proof: docs/evidence/spec-tests.log. Run: npm run spec-tests
// Nothing here calls Anthropic: the model is a stand-in in every one of these tests.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const FILES = [
  'src/lib/planner.test.ts', // rows 1, 2: availability and double booking
  'src/lib/certExpiry.test.ts', // row 3: expired certification
  'src/lib/freeCommands.test.ts', // row 4: "רונן חולה היום", ask who, never guess
  'src/lib/assistant.test.ts', // row 5: a proposal with a bad date / kind / id is refused; a good one passes
  'api/_lib/assistantDeadline.test.ts', // real failure: the model is too slow (timeout)
  'api/_lib/assistantFailures.test.ts', // normal turn, and real failures: model down, no credit, key refused, refusal
  'api/_lib/morningReport.test.ts', // the automatic trigger: happy path and failures
  'src/lib/morningReportParity.test.ts', // the trigger's copies of the app rules do not drift
]
const git = (a) => spawnSync('git', a, { encoding: 'utf8' }).stdout.trim()
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...FILES, '--reporter=verbose'], { encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } })
const out = `${run.stdout}${run.stderr}`.replace(/\u001b\[[0-9;]*m/g, '')
const header = [
  'SmartShift spec tests',
  `run at: ${new Date().toISOString()}`,
  `commit: ${git(['rev-parse', '--short', 'HEAD'])}${git(['status', '--porcelain', '--', ...FILES]) ? ' (+ uncommitted changes in these files)' : ''}`,
  `node: ${process.version}`,
  `exit code: ${run.status}`,
  '-'.repeat(60),
  '',
].join('\n')
mkdirSync('docs/evidence', { recursive: true })
writeFileSync('docs/evidence/spec-tests.log', header + out)
process.stdout.write(out)
process.exit(run.status ?? 1)
