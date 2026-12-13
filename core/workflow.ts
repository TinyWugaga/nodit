import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** `skills/` at the package root: one level up from both `core/` (source) and `dist-server/` (bundle). Resolved lazily so browser bundles that import core never touch it. */
export const workflowDir = () => fileURLToPath(new URL('../skills/', import.meta.url))

export type WorkflowFile = { path: string; text: string }

/** Every file under each skill folder in `dir`, mapped to its install path under `.claude/skills/`. */
export function listWorkflowFiles(dir = workflowDir()): WorkflowFile[] {
  const out: WorkflowFile[] = []
  const walk = (abs: string, rel: string) => {
    for (const e of readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const childAbs = path.join(abs, e.name)
      const childRel = `${rel}/${e.name}`
      if (e.isDirectory()) walk(childAbs, childRel)
      else if (e.isFile()) out.push({ path: `.claude/skills${childRel}`, text: readFileSync(childAbs, 'utf8') })
    }
  }
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) walk(path.join(dir, e.name), `/${e.name}`)
  }
  return out
}
