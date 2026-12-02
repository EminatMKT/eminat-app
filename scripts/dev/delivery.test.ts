import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('preserves delivery source, privacy, target and approval boundaries', () => {
  const result = spawnSync('python3', [
    '-m', 'unittest', 'discover', '-s', 'scripts/dev', '-p', 'test_delivery.py',
  ], { cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8', timeout: 30_000 })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
})
