import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SKILL_KINDS } from '../core/templates'
import { listWorkflowFiles } from '../core/workflow'

const root = path.resolve(import.meta.dirname, '..')
const readme = readFileSync(path.join(root, 'README.md'), 'utf8')
const mentions = (pattern: RegExp) => [...new Set([...readme.matchAll(pattern)].map((m) => m[1]))]

describe('README skill references', () => {
  it('mentions only skills that nodit init installs', () => {
    const installed = new Set([
      ...SKILL_KINDS.map((kind) => `nodit-${kind}`),
      ...listWorkflowFiles().map((f) => f.path.split('/')[2]),
    ])
    const skills = mentions(/(?<![\w./-])\/(nodit-[a-z-]+)/g)
    expect(skills).toContain('nodit-flow')
    expect(skills.filter((name) => !installed.has(name))).toEqual([])
  })

  it('mentions only playbooks that exist', () => {
    const playbooks = mentions(/`([a-z-]+)` playbook/g)
    expect(playbooks).toContain('feature')
    expect(playbooks.filter((name) => !existsSync(path.join(root, `skills/nodit-flow/playbooks/${name}.md`)))).toEqual([])
  })
})
