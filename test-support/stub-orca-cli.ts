// A stub of Orca's CLI for tests: a POSIX shell script that records arguments and returns canned
// JSON responses. No test reaches the real Orca.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { orcaCliName } from '../src/orca-cli'
import { tempDir } from './tmp'

export interface OrcaCliStub {
  dir: string
  bin: string
  calls: () => string[]
}

export interface StubOptions {
  ps?: unknown
  /** The answer to `plugin open`, of the panel and of the screen. */
  open?: unknown
}

const defaultPs = { id: 'x', ok: true, result: { worktrees: [] } }
const defaultPluginOpen = { id: 'x', ok: true, result: {} }

export function stubOrcaCli(opts: StubOptions = {}): OrcaCliStub {
  const dir = tempDir('craftar-initiatives-cli-')
  const ps = opts.ps ?? defaultPs

  writeFileSync(join(dir, 'ps.json'), JSON.stringify(ps))
  writeFileSync(join(dir, 'po.json'), JSON.stringify(opts.open ?? defaultPluginOpen))

  const q = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`
  const script = [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> ${q(join(dir, 'calls.log'))}`,
    'case "$*" in',
    `  "worktree ps --limit 500 --json") /bin/cat ${q(join(dir, 'ps.json'))} ;;`,
    `  "plugin open "*" --panel initiatives --json") /bin/cat ${q(join(dir, 'po.json'))} ;;`,
    `  "plugin open "*" --editor "*" --json") /bin/cat ${q(join(dir, 'po.json'))} ;;`,
    '  *) exit 2 ;;',
    'esac',
    '',
  ].join('\n')

  const bin = join(dir, orcaCliName())
  writeFileSync(bin, script)
  chmodSync(bin, 0o755)

  const log = join(dir, 'calls.log')
  return {
    dir,
    bin,
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((l) => l !== '') : []),
  }
}
