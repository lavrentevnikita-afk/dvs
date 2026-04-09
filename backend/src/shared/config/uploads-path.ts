import { join, sep } from 'path'
import * as fs from 'fs'

export function resolveUploadsRootDir(): string {
  const cwd = process.cwd()
  const envPath = String(process.env.UPLOADS_DIR || '').trim()
  if (envPath) return envPath

  const direct = join(cwd, 'uploads')
  const sibling = join(cwd, '..', 'uploads')
  const nested = join(cwd, 'backend', 'uploads')

  if (fs.existsSync(direct)) return direct
  if (fs.existsSync(sibling)) return sibling
  if (fs.existsSync(nested)) return nested

  // Keep one stable default for local dev from /backend cwd.
  if (cwd.toLowerCase().endsWith(`${sep}backend`)) return sibling
  return direct
}
