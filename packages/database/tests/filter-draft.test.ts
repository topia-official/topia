import { describe, expect, it } from 'vitest'
import type { FilterCondition, FilterGroup } from '@topia/core/shared'
import { editRuleAtPath, ruleAtPath, findPropertyRule, groupDraft, newRule, projectFilter } from '../src/components/filter-draft.js'

const condition = (property: string, value: unknown): FilterCondition => ({ property, operator: 'is', value })
const complete = (rule: FilterCondition) => rule.operator === 'is' && rule.value !== '' && rule.value !== undefined
const name = condition('title', '苹果')
const score = condition('score', 0)
const legacy = { property: 'removed', operator: 'future_operator', value: { tag: '甲' }, extra: 'opaque' }
const nested = { operator: 'or' as const, filters: [legacy, score], extra: 'group metadata' }
const original: FilterGroup = { operator: 'and', filters: [name, nested] }

describe('view filter drafts', () => {
  it('edits a repeated property by exact path and prunes only groups emptied by removal', () => {
    const saved: FilterGroup = { operator: 'or', filters: [
      name, { operator: 'and', filters: [{ operator: 'or', filters: [name] }] }, nested
    ] }
    const a = groupDraft(saved)
    const edited = editRuleAtPath(a, [1, 0, 0], condition('title', '橙子'))
    expect(ruleAtPath(a, [1, 0, 0])?.condition).toBe(name)
    expect(ruleAtPath(edited, [0])?.condition).toBe(name)
    expect(ruleAtPath(edited, [1, 0, 0])?.condition.value).toBe('橙子')
    expect(editRuleAtPath(a, [0, 1], null)).toBe(a)
    const removed = editRuleAtPath(edited, [1, 0, 0], null)
    expect(projectFilter(removed, complete).filter).toEqual({ operator: 'or', filters: [name, nested] })
  })

  it('round-trips nested order, unknown conditions, group metadata and falsey operands', () => {
    const draft = groupDraft(original)
    expect(projectFilter(draft, complete)).toEqual({ filter: original, complete: true })
    expect(findPropertyRule(draft, 'removed')?.saved).toBe(legacy)
    expect(findPropertyRule(draft, 'absent')).toBeUndefined()
  })

  it('changes junctions and individual leaves without touching siblings or saved state', () => {
    const draft = groupDraft(original)
    const child = draft.children[1]
    if (child?.kind !== 'group') throw Error('expected group')
    child.operator = 'and'
    child.children.splice(1, 1, newRule(condition('check', false)))
    expect(projectFilter(draft, complete).filter).toEqual({ operator: 'and', filters: [
      name, { ...nested, operator: 'and', filters: [legacy, condition('check', false)] }
    ] })
    expect(nested.filters).toEqual([legacy, score])
    expect(nested.operator).toBe('or')
  })

  it('omits new incomplete groups from an OR preview and blocks saving them', () => {
    const draft = groupDraft({ operator: 'or', filters: [name] })
    const group = groupDraft()
    draft.children.unshift(group)
    for (const children of [[], [newRule(condition('score', ''))]]) {
      group.children = children
      expect(projectFilter(draft, complete)).toEqual({ filter: { operator: 'or', filters: [name] }, complete: false })
    }
    group.children = [newRule(score)]
    expect(projectFilter(draft, complete)).toEqual({
      filter: { operator: 'or', filters: [{ operator: 'and', filters: [score] }, name] }, complete: true
    })
  })

  it('retains an edited rule’s saved contribution until a replacement operand is valid', () => {
    const draft = groupDraft(original)
    const rule = findPropertyRule(draft, 'score')!
    rule.condition = condition('score', '')
    expect(projectFilter(draft, complete)).toEqual({ filter: original, complete: false })
  })

  it('distinguishes intentional clear from an unfinished first operand', () => {
    const draft = groupDraft()
    draft.children.push(newRule(condition('title', '')))
    expect(projectFilter(draft, complete)).toEqual({ filter: null, complete: false })
    draft.children.pop()
    expect(projectFilter(draft, complete)).toEqual({ filter: null, complete: true })
  })

  it('retains explicitly saved empty branches when a sibling is removed', () => {
    const empty: FilterGroup = { operator: 'or', filters: [] }
    const draft = groupDraft({ operator: 'and', filters: [empty, name] })
    draft.children.pop()
    expect(projectFilter(draft, complete)).toEqual({ filter: { operator: 'and', filters: [empty] }, complete: true })
  })
})
