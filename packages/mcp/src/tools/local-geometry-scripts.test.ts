import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertScriptCompilationAllowed,
  normalizeScriptForAllowlist,
  scriptAllowlistDigest,
} from './local-geometry-scripts'

const original = process.env.PASCAL_MCP_SCRIPT_ALLOWLIST
const directories: string[] = []

afterEach(() => {
  if (original === undefined) delete process.env.PASCAL_MCP_SCRIPT_ALLOWLIST
  else process.env.PASCAL_MCP_SCRIPT_ALLOWLIST = original
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function allowlist(content: unknown): string {
  const directory = mkdtempSync(join(tmpdir(), 'pascal-allowlist-'))
  directories.push(directory)
  const file = join(directory, 'allowlist.json')
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
  process.env.PASCAL_MCP_SCRIPT_ALLOWLIST = file
  return file
}

const furniture = (width = '0.7', depth = '0.4') => `export const mount = 'floor'
export default function build({ THREE }) {
  const W = ${width}, D = ${depth}
  const group = new THREE.Group()
  return group
}
`

test('a digest covers one furniture template at any footprint', () => {
  const digest = scriptAllowlistDigest(furniture())
  expect(scriptAllowlistDigest(furniture('11.6', '8.6'))).toBe(digest)
  expect(scriptAllowlistDigest(`${furniture()}process.exit(1)\n`)).not.toBe(digest)
  expect(normalizeScriptForAllowlist(furniture('2.5', '1.25')).dimensions).toEqual([2.5, 1.25])
})

test('an allowlisted furniture module passes, another script is refused', () => {
  allowlist({ sha256: [scriptAllowlistDigest(furniture())] })
  expect(() =>
    assertScriptCompilationAllowed({ code: furniture('1.2', '0.6'), language: 'three' }),
  ).not.toThrow()
  expect(() =>
    assertScriptCompilationAllowed({
      code: `export default function build() { return process.exit(1) }`,
      language: 'three',
    }),
  ).toThrow(/allowlisted furniture modules/)
  expect(() => assertScriptCompilationAllowed({ code: furniture(), language: 'bpy' })).toThrow(
    /other script languages are disabled/,
  )
})

test('the allowlist fails closed when missing, empty or malformed', () => {
  expect(() => assertScriptCompilationAllowed({ code: 'x', language: 'three' })).not.toThrow()
  process.env.PASCAL_MCP_SCRIPT_ALLOWLIST = '/nonexistent/pascal-allowlist.json'
  expect(() => assertScriptCompilationAllowed({ code: furniture(), language: 'three' })).toThrow(
    /allowlist is unavailable/,
  )
  allowlist({ sha256: [] })
  expect(() => assertScriptCompilationAllowed({ code: furniture(), language: 'three' })).toThrow(
    /allowlist is invalid/,
  )
  allowlist('{not json')
  expect(() => assertScriptCompilationAllowed({ code: furniture(), language: 'three' })).toThrow(
    /allowlist is unavailable/,
  )
})
