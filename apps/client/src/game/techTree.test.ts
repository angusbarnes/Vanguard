import { describe, expect, it } from 'vitest';
import type { ResearchDefinition } from '@vanguard/shared';
import { definitions } from './definitions';
import { layoutTechTree } from './techTree';

const project = (id: string, ...prerequisites: string[]) =>
  ({ id, name: id, prerequisites }) as unknown as ResearchDefinition;

describe('layoutTechTree', () => {
  it('puts a project to the right of everything that it needs', () => {
    const tree = layoutTechTree([
      project('a'),
      project('b', 'a'),
      project('c', 'a', 'b'),
      project('d', 'a'),
      project('alone'),
    ]);
    const column = Object.fromEntries(tree.nodes.map((n) => [n.definition.id, n.column]));
    expect(column).toEqual({ a: 0, b: 1, c: 2, d: 1 });
    expect(tree.single.map((d) => d.id)).toEqual(['alone']);
    expect(tree.edges).toHaveLength(4);
  });

  it('shows every project of the game once, each in a place of its own', () => {
    const all = [...definitions.research.values()];
    const tree = layoutTechTree(all);
    expect(tree.nodes.length + tree.single.length).toBe(all.length);
    expect(new Set(tree.nodes.map((n) => `${n.column},${n.row}`)).size).toBe(tree.nodes.length);
    for (const { from, to } of tree.edges) expect(from.column).toBeLessThan(to.column);
  });
});
