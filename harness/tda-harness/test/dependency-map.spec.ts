import { describe, expect, it } from 'vitest'
import { dependencyMap, reachable } from '../../../bundles/dsh-tda-harness/dependency-map.ts'
import { exampleSnapshot } from '../../../bundles/dsh-tda-harness/example.ts'

describe('desktop task map', () => {
  it('keeps isolated tasks and traces indirect effects through a join', () => {
    const data = exampleSnapshot(0).panorama
    const g = dependencyMap(data)
    expect(g.layers.flat().sort()).toEqual(data.map(t => t.id).sort())
    expect(reachable('T02', g.outgoing)).toEqual(new Set(['T04', 'T05']))
    expect(reachable('T05', g.incoming)).toEqual(new Set(['T02', 'T03', 'T04']))
    expect(reachable('T07', g.outgoing).size).toBe(0)
  })
  it('uses the longest path independent of input order and duplicate edges', () => {
    const g = dependencyMap([{ id: 'c', blockedBy: ['a', 'b', 'b'] }, { id: 'b', blockedBy: ['a'] }, { id: 'a' }])
    expect(g.layers).toEqual([['a'], ['b'], ['c']])
    expect(reachable('a', g.outgoing).size).toBe(2)
  })
  it('surfaces missing references and cycles without counting self as affected', () => {
    const g = dependencyMap([{ id: 'a', blockedBy: ['b'] }, { id: 'b', blockedBy: ['a'] }, { id: 'c', blockedBy: ['missing'] }])
    expect(g.missing.get('c')).toEqual(['missing'])
    expect(g.unresolved).toEqual(new Set(['a', 'b']))
    expect(reachable('a', g.outgoing)).toEqual(new Set(['b']))
    expect(g.layers.flat().sort()).toEqual(['a', 'b', 'c'])
  })
})
