import type { DisplayTaskItem } from '../../plugins/tda-display/src/domain.ts'

type Item = Pick<DisplayTaskItem, 'id' | 'blockedBy'>
export type Neighbors = Map<string, Set<string>>

/** Traverse each task once, even when the snapshot contains circular references. */
export function reachable(id: string, links: Neighbors): Set<string> {
  const seen = new Set([id])
  for (const key of seen) {
    for (const next of links.get(key) ?? []) seen.add(next)
  }
  seen.delete(id)
  return seen
}

/** Group tasks into dependency layers. Only blockedBy denotes a waiting relationship. */
export function dependencyMap(tasks: readonly Item[]) {
  const incoming: Neighbors = new Map()
  const outgoing: Neighbors = new Map()
  const missing = new Map<string, string[]>()
  for (const { id } of tasks) {
    incoming.set(id, new Set())
    outgoing.set(id, new Set())
  }
  for (const { id, blockedBy } of tasks) {
    for (const parent of new Set(blockedBy)) {
      const children = outgoing.get(parent)
      if (!children) {
        const list = missing.get(id) ?? []
        list.push(parent)
        missing.set(id, list)
      } else {
        children.add(id)
        incoming.get(id)!.add(parent)
      }
    }
  }

  const remaining = new Map([...incoming].map(([id, parents]) => [id, parents.size]))
  const rank = new Map<string, number>()
  for (const [id, count] of remaining) if (!count) rank.set(id, 0)
  // Map iteration includes newly added entries in insertion order.
  for (const [id, depth] of rank) {
    for (const next of outgoing.get(id)!) {
      const left = remaining.get(next)! - 1
      remaining.set(next, left)
      if (left === 0) rank.set(next, depth + 1)
    }
  }
  const unresolved = new Set<string>()
  const layers: string[][] = []
  for (const { id } of tasks) {
    const depth = rank.get(id)
    if (depth === undefined) unresolved.add(id)
    else (layers[depth] ??= []).push(id)
  }
  if (unresolved.size) layers.push([...unresolved])
  return { incoming, outgoing, layers, missing, unresolved }
}
