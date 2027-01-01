import { expect, it } from 'vitest';
import { MemoryTable } from './tables';

interface Thing {
  id: string;
  owner: string | null;
  gone?: boolean;
  inside?: Record<string, number>;
}

function setUp() {
  const undos: (() => void)[] = [];
  const table = new MemoryTable<Thing, 'owner'>({
    keyOf: (r) => r.id,
    indexes: { owner: (r) => r.owner },
    keeps: (r) => !r.gone,
    onChange: (undo) => undos.push(undo),
  });
  const ids = (owner: string) => table.by('owner', owner).map((r) => r.id);
  const undoAll = () =>
    undos
      .splice(0)
      .reverse()
      .forEach((undo) => undo());
  return { table, undos, ids, undoAll };
}

it('finds rows by key and by index, also after they have changed', () => {
  const { table, ids } = setUp();
  table.put({ id: 'a', owner: 'x' });
  table.put({ id: 'b', owner: 'x' });
  table.put({ id: 'c', owner: null });
  table.put({ id: 'a', owner: 'y' });
  expect([ids('x'), ids('y'), table.size]).toEqual([['b'], ['a'], 3]);
  table.remove('b');
  expect([ids('x'), table.get('b'), table.get(null)]).toEqual([[], undefined, undefined]);
});

it('drops a row that is no longer worth keeping', () => {
  const { table, ids } = setUp();
  table.put({ id: 'a', owner: 'x' });
  table.put({ id: 'a', owner: 'x', gone: true });
  expect([ids('x'), table.size]).toEqual([[], 0]);
});

it('takes changes back in reverse order', () => {
  const { table, undos, ids, undoAll } = setUp();
  table.put({ id: 'a', owner: 'x' });
  table.put({ id: 'b', owner: 'x' });
  undos.length = 0;
  table.put({ id: 'a', owner: 'y' });
  table.put({ id: 'a', owner: 'z' });
  table.remove('b');
  table.put({ id: 'c', owner: 'z' });
  undoAll();
  expect([ids('x').sort(), ids('y'), ids('z'), table.keys().sort()]).toEqual([
    ['a', 'b'],
    [],
    [],
    ['a', 'b'],
  ]);
});

it('hands out rows that nobody can change by accident', () => {
  const { table } = setUp();
  table.put({ id: 'a', owner: 'x', inside: { iron: 1 } });
  const row = table.get('a')!;
  expect(() => (row.owner = 'y')).toThrow();
  expect(() => (row.inside!.iron = 2)).toThrow();
});
