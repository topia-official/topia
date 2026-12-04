import type { FilterCondition, FilterGroup } from '@topia/core/shared'

export interface RuleDraft {
  id: string
  kind: 'rule'
  condition: FilterCondition
  saved?: FilterCondition
}

export interface GroupDraft {
  id: string
  kind: 'group'
  operator: FilterGroup['operator']
  children: (RuleDraft | GroupDraft)[]
  saved?: FilterGroup
}

export function newRule(condition: FilterCondition): RuleDraft {
  return { id: crypto.randomUUID(), kind: 'rule', condition }
}

export function groupDraft(saved?: FilterGroup | null): GroupDraft {
  return {
    id: crypto.randomUUID(), kind: 'group', operator: saved?.operator ?? 'and', saved: saved ?? undefined,
    children: (saved?.filters ?? []).map(item => 'filters' in item
      ? groupDraft(item)
      : { ...newRule(item), saved: item })
  }
}

export function ruleAtPath(group: GroupDraft, path: number[]): RuleDraft | undefined {
  let node: GroupDraft | RuleDraft = group
  for (const index of path) {
    if (node.kind !== 'group') return
    const child: GroupDraft | RuleDraft | undefined = node.children[index]
    if (!child) return
    node = child
  }
  return node.kind === 'rule' ? node : undefined
}

// A chip identifies its occurrence, since the same property may appear in several branches.
export function editRuleAtPath(group: GroupDraft, path: number[], condition: FilterCondition | null): GroupDraft {
  const [index, ...rest] = path
  if (index === undefined) return group
  const child = group.children[index]
  if (!child) return group
  let replacement: RuleDraft | GroupDraft | null
  if (child.kind === 'group' && rest.length) {
    const nested = editRuleAtPath(child, rest, condition)
    if (nested === child) return group
    replacement = nested.children.length ? nested : null
  } else if (child.kind === 'rule' && !rest.length) {
    replacement = condition ? { ...child, condition } : null
  } else {
    return group
  }
  const children = group.children.slice()
  if (replacement) children[index] = replacement
  else children.splice(index, 1)
  return { ...group, children }
}

export function findPropertyRule(group: GroupDraft, property: string): RuleDraft | undefined {
  for (const child of group.children) {
    if (child.kind === 'rule') {
      if (child.condition.property === property) return child
    } else {
      const match = findPropertyRule(child, property)
      if (match) return match
    }
  }
}

// An unfinished edit keeps its last saved predicate in the preview. New unfinished
// predicates contribute nothing, including when nested inside an OR expression.
export function projectFilter(group: GroupDraft, isComplete: (rule: FilterCondition) => boolean, root = true):
  { filter: FilterGroup | null; complete: boolean } {
  const filters: FilterGroup['filters'] = []
  let complete = true
  for (const child of group.children) {
    if (child.kind === 'group') {
      const projected = projectFilter(child, isComplete, false)
      if (projected.filter) filters.push(projected.filter)
      if (!projected.complete) complete = false
    } else if (child.condition === child.saved || isComplete(child.condition)) {
      filters.push(child.condition)
    } else {
      complete = false
      if (child.saved) filters.push(child.saved)
    }
  }
  const wasEmpty = group.saved?.filters.length === 0
  if (filters.length === 0 && !wasEmpty) return { filter: null, complete: complete && root }
  return { filter: { ...group.saved, operator: group.operator, filters }, complete }
}
