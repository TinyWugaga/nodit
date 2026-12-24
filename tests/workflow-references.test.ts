import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SKILL_KINDS, skillPath } from '../core/templates'
import { listWorkflowFiles } from '../core/workflow'

const SKILLS = '.claude/skills'
const files = listWorkflowFiles()
const installed = new Set([...files.map((f) => f.path), ...SKILL_KINDS.map(skillPath)])
const skillNames = new Set([...installed].map((p) => p.split('/')[2]))
const flowFile = (rel: string) => files.find((f) => f.path === `${SKILLS}/nodit-flow/${rel}`)!.text

describe('workflow skill references, resolved in the installed layout', () => {
  it('links only to files that init installs, relative to the skill folder', () => {
    const links = files.flatMap((f) => {
      const skillDir = f.path.split('/').slice(0, 3).join('/')
      return [...f.text.matchAll(/`((?:\.\.\/nodit-|references\/|playbooks\/)[\w./-]+\.md)`/g)].map((m) => ({
        from: f.path,
        to: path.posix.join(skillDir, m[1]),
      }))
    })
    expect(links.length).toBeGreaterThan(5)
    expect(links.filter((l) => !installed.has(l.to))).toEqual([])
  })

  it('names only skills that init installs', () => {
    const names = files.flatMap((f) => [...f.text.matchAll(/`\/?(nodit-[a-z-]+)`/g)].map((m) => ({ from: f.path, name: m[1] })))
    expect(names.length).toBeGreaterThan(5)
    expect(names.filter((n) => !skillNames.has(n.name))).toEqual([])
  })

  it.each(['nodit-decide', 'nodit-plan', 'nodit-tdd'])('%s reads project conventions from the one shared file', (name) => {
    const text = files.find((f) => f.path === `${SKILLS}/${name}/SKILL.md`)!.text
    expect(text).toContain('`../nodit-flow/references/project-conventions.md`')
  })

  it('reads project conventions before /nodit-flow picks a playbook', () => {
    const text = flowFile('SKILL.md')
    expect(text.indexOf('references/project-conventions.md')).toBeGreaterThan(-1)
    expect(text.indexOf('references/project-conventions.md')).toBeLessThan(text.indexOf('## 選 playbook'))
  })
})
