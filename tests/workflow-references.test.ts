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

  it.each(['nodit-decide', 'nodit-plan', 'nodit-tdd', 'nodit-code-review'])('%s reads project conventions from the one shared file', (name) => {
    const text = files.find((f) => f.path === `${SKILLS}/${name}/SKILL.md`)!.text
    expect(text).toContain('`../nodit-flow/references/project-conventions.md`')
  })

  it('specifies the UI before the Spec is approved when the change has one', () => {
    const step = flowFile('playbooks/feature.md').split('\n').find((l) => l.startsWith('3. '))!
    expect(step).toContain('`references/ui-spec.md`')
    const ui = flowFile('references/ui-spec.md')
    for (const item of ['元件拆解', '狀態放在哪一層', 'loading', 'empty', 'error', '各尺寸的版面', '鍵盤與無障礙', '同步成驗收條件']) expect(ui).toContain(item)
  })

  it('keeps a Spec approved while manual checks are unconfirmed', () => {
    const verify = files.find((f) => f.path === `${SKILLS}/nodit-verify/SKILL.md`)!.text
    expect(verify).toContain('有 👤 還沒確認時，Spec 維持 `approved`')
    expect(verify).toContain('## Manual Checks')
    expect(flowFile('playbooks/feature.md')).toContain('還有「👤 需人工」或「無法驗證」的條件時，維持 `approved`')
  })

  it('reviews the code after verifying and before reporting', () => {
    const playbook = flowFile('playbooks/feature.md')
    const order = ['`nodit-verify` skill，逐條', '`nodit-code-review` skill', '**收尾與回報**'].map((s) => playbook.indexOf(s))
    expect(order.every((i) => i > -1)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('reads project conventions before /nodit-flow picks a playbook', () => {
    const text = flowFile('SKILL.md')
    expect(text.indexOf('references/project-conventions.md')).toBeGreaterThan(-1)
    expect(text.indexOf('references/project-conventions.md')).toBeLessThan(text.indexOf('## 選 playbook'))
  })
})
