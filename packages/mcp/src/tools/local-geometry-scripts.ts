import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { CompiledGeometryScript } from '@pascal-app/core'
import { sdfChecksOn } from '@pascal-app/core/usage-field'
import { compileBlenderBuild } from '@pascal-app/geometry-script/blender'
import { runBlenderLocally } from '@pascal-app/geometry-script/blender-local'
import { DiskArtifactStore } from '../storage/disk-artifact-store'
import type { GeometryScriptHost } from './add-object'

/** File of allowed furniture module digests; set on a network-facing MCP service. */
const SCRIPT_ALLOWLIST_ENV = 'PASCAL_MCP_SCRIPT_ALLOWLIST'
const FURNITURE_DIMENSIONS = /^(\s*)const W = (\d+(?:\.\d+)?), D = (\d+(?:\.\d+)?)$/m

/**
 * The furniture modules plan-maison-3d sends differ only by their footprint
 * sizes and finish tables. Replacing the two dimensions with placeholders lets
 * one digest cover a module template at any size; any other edit (including
 * extra code, imports or a different finish table) changes the digest.
 */
export function normalizeScriptForAllowlist(code: string): {
  code: string
  dimensions?: [number, number]
} {
  let dimensions: [number, number] | undefined
  const normalized = code.replace(
    FURNITURE_DIMENSIONS,
    (line, indent: string, width: string, depth: string) => {
      dimensions = [Number(width), Number(depth)]
      return `${indent}const W = <W>, D = <D>`
    },
  )
  return { code: normalized, dimensions }
}

export function scriptAllowlistDigest(code: string): string {
  return createHash('sha256').update(normalizeScriptForAllowlist(code).code).digest('hex')
}

/**
 * Refuse compilation unless the code matches an allowlisted three.js module.
 * No allowlist configured keeps the local stdio behaviour; a configured but
 * unreadable or invalid allowlist fails closed.
 */
export function assertScriptCompilationAllowed(input: { code: string; language: string }): void {
  const file = process.env[SCRIPT_ALLOWLIST_ENV]?.trim()
  if (!file) return
  let list: unknown
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    list =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as { sha256?: unknown }).sha256
        : parsed
  } catch (error) {
    throw new Error(
      `Script compilation allowlist is unavailable (${SCRIPT_ALLOWLIST_ENV}): ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.some((digest) => typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest))
  ) {
    throw new Error(
      `Script compilation allowlist is invalid (${SCRIPT_ALLOWLIST_ENV}): expected {"sha256":[64-hex digests]}`,
    )
  }
  if (input.language !== 'three') {
    throw new Error(
      'This server only compiles allowlisted three.js furniture modules; other script languages are disabled.',
    )
  }
  const normalized = normalizeScriptForAllowlist(input.code)
  if (
    normalized.dimensions &&
    normalized.dimensions.some((size) => !Number.isFinite(size) || size <= 0 || size > 1_000)
  ) {
    throw new Error('Furniture module dimensions are out of range (0–1000 m).')
  }
  if (!(list as string[]).includes(scriptAllowlistDigest(input.code))) {
    throw new Error(
      'This server only compiles allowlisted furniture modules from the plan-maison-3d skill; the submitted script was refused.',
    )
  }
}

/**
 * Local compile is opt-in: a separate process is not an untrusted-code sandbox.
 * three.js modules need PASCAL_SERVER_SCRIPT_COMPILE=1; bpy modules run in the
 * Blender binary PASCAL_BLENDER names.
 */
export function localGeometryScripts(projectPath: string): GeometryScriptHost {
  const artifacts = new DiskArtifactStore(projectPath)
  return {
    compile: async (input) => {
      // Runs before any branch, so an allowlisted remote service refuses every
      // other module (and bpy) before a worker process is spawned.
      assertScriptCompilationAllowed(input)
      if (input.language === 'bpy') {
        const blender = process.env.PASCAL_BLENDER
        if (!blender)
          throw new Error('bpy scripts need PASCAL_BLENDER, the path to a Blender binary')
        const run = await runBlenderLocally({ blender, code: input.code, params: input.params })
        const {
          glb,
          geometry: _geometry,
          ...compiled
        } = await compileBlenderBuild({
          ...input,
          run,
          ...(sdfChecksOn() ? { usageShape: true } : {}),
        })
        return { ...compiled, glb: new Uint8Array(glb) }
      }
      if (process.env.PASCAL_SERVER_SCRIPT_COMPILE !== '1') {
        throw new Error('Local script compilation requires PASCAL_SERVER_SCRIPT_COMPILE=1')
      }
      return new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [fileURLToPath(new URL('./geometry-script-worker.js', import.meta.url))],
          { env: {}, stdio: ['pipe', 'pipe', 'pipe'] },
        )
        const chunks: Buffer[] = []
        let stderr = ''
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          reject(new Error('Geometry script compilation timed out'))
        }, 20_000)
        child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
        child.stderr.on('data', (chunk: Buffer) => {
          stderr = (stderr + chunk.toString()).slice(-2000)
        })
        child.stdin.on('error', reject)
        child.on('error', (error) => {
          clearTimeout(timer)
          reject(error)
        })
        child.on('close', () => {
          clearTimeout(timer)
          try {
            const message = JSON.parse(Buffer.concat(chunks).toString()) as
              | { ok: true; compiled: CompiledGeometryScript; glb: string }
              | { ok: false; error: string }
            if (!message.ok) return reject(new Error(message.error))
            resolve({
              ...message.compiled,
              glb: new Uint8Array(Buffer.from(message.glb, 'base64')),
            })
          } catch {
            reject(new Error(`Geometry script compilation failed: ${stderr}`))
          }
        })
        child.stdin.end(
          JSON.stringify({ ...input, ...(sdfChecksOn() ? { usageShape: true } : {}) }),
        )
      })
    },
    storeArtifact: async ({ sha256, bytes }) => {
      await artifacts.put(sha256, bytes)
      return sha256
    },
    readArtifact: ({ sha256 }) => artifacts.read(sha256),
  }
}
