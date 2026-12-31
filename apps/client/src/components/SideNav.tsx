export type NavSection =
  'map' | 'inventory' | 'research' | 'military' | 'logistics' | 'trade' | 'market';

const SECTIONS: readonly { id: NavSection; label: string }[] = [
  { id: 'map', label: 'World map' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'research', label: 'Research' },
  { id: 'military', label: 'Military' },
  { id: 'logistics', label: 'Logistics' },
  { id: 'trade', label: 'Trade' },
  { id: 'market', label: 'Market' },
];

/** Main menu (spec 17.1). */
export function SideNav({
  active,
  offers,
  onSelect,
}: {
  active: NavSection;
  /** Trade offers waiting for an answer. */
  offers: number;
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
          {s.id === 'trade' && offers > 0 && (
            <span className="nav-count" title="Offers waiting for your answer">
              {offers}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
