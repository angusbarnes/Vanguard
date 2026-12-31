import type { ResearchDefinition } from '@vanguard/shared';

export interface TechNode {
  definition: ResearchDefinition;
  column: number;
  row: number;
}

export interface TechTree {
  nodes: readonly TechNode[];
  /** From a prerequisite to what it leads to. */
  edges: readonly { from: TechNode; to: TechNode }[];
  columns: number;
  rows: number;
  /** Neither need anything nor lead anywhere. */
  single: readonly ResearchDefinition[];
}

/**
 * Lays out the research projects as a tree that grows to the right. Each one
 * hangs from its deepest prerequisite and takes as many rows as what follows
 * from it, so nothing overlaps. Other prerequisites are just lines.
 */
export function layoutTechTree(all: readonly ResearchDefinition[]): TechTree {
  const byId = new Map(all.map((d) => [d.id, d]));
  const depths = new Map<string, number>();
  const depthOf = (d: ResearchDefinition): number => {
    const known = depths.get(d.id);
    if (known !== undefined) return known;
    const before = d.prerequisites.flatMap((id) => byId.get(id) ?? []);
    const depth = before.length === 0 ? 0 : 1 + Math.max(...before.map(depthOf));
    depths.set(d.id, depth);
    return depth;
  };
  const parentOf = (d: ResearchDefinition) =>
    d.prerequisites.flatMap((id) => byId.get(id) ?? []).find((p) => depthOf(p) === depthOf(d) - 1);

  const children = new Map<string, ResearchDefinition[]>();
  for (const d of all) {
    const parent = parentOf(d);
    if (parent) children.set(parent.id, [...(children.get(parent.id) ?? []), d]);
  }
  const leadsSomewhere = new Set(all.flatMap((d) => d.prerequisites));

  const nodes = new Map<string, TechNode>();
  const place = (definition: ResearchDefinition, row: number): number => {
    nodes.set(definition.id, { definition, column: depthOf(definition), row });
    let used = 0;
    for (const child of children.get(definition.id) ?? []) used += place(child, row + used);
    return Math.max(1, used);
  };
  let rows = 0;
  for (const root of all) {
    if (depthOf(root) === 0 && leadsSomewhere.has(root.id)) rows += place(root, rows);
  }
  const placed = [...nodes.values()];
  return {
    nodes: placed,
    edges: placed.flatMap((to) =>
      to.definition.prerequisites.flatMap((id) => {
        const from = nodes.get(id);
        return from ? [{ from, to }] : [];
      }),
    ),
    columns: 1 + Math.max(0, ...placed.map((n) => n.column)),
    rows,
    single: all.filter((d) => depthOf(d) === 0 && !leadsSomewhere.has(d.id)),
  };
}
