import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/** Small pieces that every panel is made of. */

/** An explanation that stays out of the way until it is asked for. */
export function Hint({ children, label = 'Explain' }: { children: ReactNode; label?: string }) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const place = () => {
    const at = button.current?.getBoundingClientRect();
    const box = popover.current;
    if (!at || !box) return;
    const margin = 8;
    const left = Math.min(at.left, window.innerWidth - box.offsetWidth - margin);
    const below = at.bottom + 6;
    const fits = below + box.offsetHeight + margin <= window.innerHeight;
    box.style.left = `${Math.max(margin, left)}px`;
    box.style.top = `${fits ? below : Math.max(margin, at.top - box.offsetHeight - 6)}px`;
  };
  return (
    <span className="hint">
      <button ref={button} type="button" className="hint-btn" aria-label={label} popoverTarget={id}>
        <Icon name="info" size={16} />
      </button>
      <div
        ref={popover}
        id={id}
        popover="auto"
        className="hint-text"
        onToggle={(e) => e.newState === 'open' && place()}
      >
        {children}
      </div>
    </span>
  );
}

/** A part of a panel, with an optional explanation. */
export function Group({
  title,
  hint,
  aside,
  children,
}: {
  title: string;
  hint?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="group">
      <header className="group-header">
        <h3>{title}</h3>
        {hint && <Hint label={`About: ${title}`}>{hint}</Hint>}
        {aside && <span className="group-aside">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** One of a few, always all visible. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; title?: string }[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          disabled={disabled}
          title={o.title}
          onClick={() => o.id !== value && onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Something that is on or off, and takes effect at once. */
export function Switch({
  label,
  detail,
  checked,
  disabled = false,
  onChange,
}: {
  label: ReactNode;
  detail?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="switch">
      <span className="switch-text">
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/** How full or how far something is, from 0 to 1. */
export function Meter({
  value,
  tone = 'normal',
  label,
}: {
  value: number;
  tone?: 'normal' | 'good' | 'warn' | 'danger' | 'info';
  label: string;
}) {
  const percent = Math.min(100, Math.max(0, value * 100));
  return (
    <span
      className={`meter ${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}

/** A button in the row of orders of whatever is selected. */
export function Action({
  icon,
  label,
  tone = 'normal',
  pressed,
  disabled = false,
  title,
  onClick,
}: {
  icon: IconName;
  label: string;
  tone?: 'normal' | 'primary' | 'danger';
  pressed?: boolean;
  disabled?: boolean;
  /** Mostly why it is not possible. */
  title?: string | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`action ${tone}`}
      aria-pressed={pressed}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );
}

/** A list that can be narrowed down. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className="chip"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
        >
          {o.label}
          {o.count !== undefined && <span className="chip-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Nothing to show, and what would change that. */
export const Empty = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <div className="empty-state">
    <Icon name={icon} size={28} />
    <p>{children}</p>
  </div>
);

export const Failure = ({ message }: { message: string | null }) =>
  message && (
    <p className="failure" role="alert">
      {message}
    </p>
  );

/** A name that turns into a field when the pencil is pressed. */
export function EditableName({
  name,
  value,
  maxLength,
  placeholder,
  onSave,
}: {
  /** What is shown. */
  name: string;
  /** What is edited: empty for something without a name of its own. */
  value: string;
  maxLength: number;
  /** What an empty name means. */
  placeholder: string;
  onSave: (name: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = draft !== null;
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  if (draft === null) {
    return (
      <span className="editable-name">
        <h2>{name}</h2>
        <button
          type="button"
          className="icon-btn small"
          aria-label={`Rename ${name}`}
          onClick={() => setDraft(value)}
        >
          <Icon name="edit" size={16} />
        </button>
      </span>
    );
  }
  return (
    <form
      className="editable-name"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(draft.trim());
        setDraft(null);
      }}
    >
      <input
        ref={input}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label="Name"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          setDraft(null);
        }}
      />
      <button type="submit" className="icon-btn small" aria-label="Save the name">
        <Icon name="check" size={16} />
      </button>
    </form>
  );
}
