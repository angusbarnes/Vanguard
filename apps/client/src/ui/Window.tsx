import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { Hint } from './controls';
import { Icon, type IconName } from './Icon';

export interface WindowTab {
  id: string;
  label: string;
  /** Things that wait for the player. */
  count?: number;
}

/** A section of the game: beside the map on a large screen, over all of it on a small one. */
export function Window({
  title,
  icon,
  wide = false,
  tabs = [],
  tab,
  onTab,
  onClose,
  aside,
  children,
}: {
  title: string;
  icon: IconName;
  wide?: boolean;
  tabs?: readonly WindowTab[];
  tab?: string;
  onTab?: (id: string) => void;
  onClose: () => void;
  /** At the right of the title. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={wide ? 'window wide' : 'window'} aria-label={title} data-edge="left">
      <header className="window-header">
        <Icon name={icon} size={22} />
        <h2>{title}</h2>
        <span className="window-aside">{aside}</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={`Close ${title}`}>
          <Icon name="close" />
        </button>
      </header>
      {tabs.length > 1 && <Tabs label={title} tabs={tabs} active={tab ?? ''} onSelect={onTab} />}
      <div className="window-body" key={tab}>
        {children}
      </div>
    </section>
  );
}

export function Tabs({
  label,
  tabs,
  active,
  onSelect,
}: {
  label: string;
  tabs: readonly WindowTab[];
  active: string;
  onSelect: ((id: string) => void) | undefined;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === active}
          className="tab"
          onClick={() => onSelect?.(t.id)}
        >
          {t.label}
          {!!t.count && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A decision to finish or leave before going on. The browser keeps the focus inside. */
export function Dialog({
  title,
  hint,
  wide = false,
  onClose,
  footer,
  children,
}: {
  title: string;
  hint?: ReactNode;
  /** For tables. */
  wide?: boolean;
  onClose: () => void;
  /** The button that finishes it stays in sight. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    dialog?.addEventListener('cancel', onCancel);
    return () => {
      dialog?.removeEventListener('cancel', onCancel);
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'dialog wide' : 'dialog'}
      aria-label={title}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-frame">
        <header className="window-header">
          <h2>{title}</h2>
          {hint && <Hint>{hint}</Hint>}
          <span className="window-aside" />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-footer">{footer}</footer>}
      </div>
    </dialog>
  );
}
