export type NavSection = 'map' | 'buildings' | 'economy';

const SECTIONS: readonly { id: NavSection; label: string }[] = [
  { id: 'map', label: 'World map' },
  { id: 'buildings', label: 'Buildings' },
  { id: 'economy', label: 'Economy' },
];

/** Placeholders until their milestones land. */
const UPCOMING = [
  { label: 'Research', milestone: 4 },
  { label: 'Military', milestone: 5 },
  { label: 'Trading', milestone: 8 },
] as const;

/** Main menu (spec 17.1). */
export function SideNav({
  active,
  onSelect,
}: {
  active: NavSection;
  onSelect: (section: NavSection) => void;
}) {
  return (
    <nav className="side-nav" aria-label="Main menu">
      {SECTIONS.map((s) => (
        <button
          key={s.id}
          type="button"
          className={s.id === active ? 'nav-item active' : 'nav-item'}
          aria-current={s.id === active ? 'page' : undefined}
          onClick={() => onSelect(s.id)}
        >
          {s.label}
        </button>
      ))}
      {UPCOMING.map((s) => (
        <button
          key={s.label}
          type="button"
          className="nav-item upcoming"
          disabled
          title={`Arrives in Milestone ${s.milestone}`}
        >
          {s.label}
          <span className="nav-soon">M{s.milestone}</span>
        </button>
      ))}
    </nav>
  );
}
