/**
 * Main menu (spec 17.1). Sections are placeholders until their milestones land.
 */
const SECTIONS = [
  { label: 'Buildings', milestone: 3 },
  { label: 'Economy', milestone: 3 },
  { label: 'Research', milestone: 4 },
  { label: 'Military', milestone: 5 },
  { label: 'Trading', milestone: 8 },
] as const;

export function SideNav() {
  return (
    <nav className="side-nav" aria-label="Main menu">
      <button type="button" className="nav-item active" aria-current="page">
        World map
      </button>
      {SECTIONS.map((s) => (
        <button
          key={s.label}
          type="button"
          className="nav-item"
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
