import { join, sep } from 'path'
import * as fs from 'fs'

export function resolveUploadsRootDir(): string {
  const cwd = process.cwd()
  const direct = join(cwd, 'uploads')
  const nested = join(cwd, 'backend', 'uploads')

  if (fs.existsSync(direct)) return direct
  if (fs.existsSync(nested)) return nested

  if (cwd.toLowerCase().endsWith(`${sep}backend`)) return direct
  return nested
}
