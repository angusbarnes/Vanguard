import { useState, type CSSProperties } from 'react';
import { Icon } from './Icon';

const clampTo = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Chooses a whole number: with a slider, step by step, by typing, or a share of what there is. */
export function Quantity({
  value,
  max,
  min = 0,
  label,
  shares = true,
  slider = true,
  onChange,
}: {
  value: number;
  max: number;
  min?: number;
  label: string;
  /** Buttons for a quarter, half and all of it. */
  shares?: boolean;
  slider?: boolean;
  onChange: (value: number) => void;
}) {
  // While it is typed in, the field may be empty.
  const [typed, setTyped] = useState<string | null>(null);
  const set = (n: number) => {
    setTyped(null);
    onChange(clampTo(Math.round(n), min, Math.max(min, max)));
  };
  return (
    <div className="quantity">
      {slider && (
        <input
          type="range"
          min={min}
          max={Math.max(min, max)}
          value={value}
          disabled={max <= min}
          aria-label={label}
          style={
            {
              '--filled': `${((value - min) / Math.max(1, max - min)) * 100}%`,
            } as CSSProperties
          }
          onChange={(e) => set(Number(e.target.value))}
        />
      )}
      <div className="quantity-row">
        <span className="stepper">
          <button
            type="button"
            aria-label={`Less: ${label}`}
            disabled={value <= min}
            onClick={() => set(value - 1)}
          >
            <Icon name="minus" size={16} />
          </button>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={typed ?? String(value)}
            aria-label={`Number: ${label}`}
            onFocus={(e) => e.target.select()}
            onBlur={() => setTyped(null)}
            onChange={(e) => {
              const text = e.target.value.replace(/\D/g, '');
              setTyped(text);
              onChange(clampTo(Number(text), min, Math.max(min, max)));
            }}
          />
          <button
            type="button"
            aria-label={`More: ${label}`}
            disabled={value >= max}
            onClick={() => set(value + 1)}
          >
            <Icon name="plus" size={16} />
          </button>
        </span>
        {shares && (
          <span className="shares">
            {(
              [
                ['¼', 0.25],
                ['½', 0.5],
                ['All', 1],
              ] as const
            ).map(([text, share]) => (
              <button
                key={text}
                type="button"
                className="btn small"
                disabled={max <= min}
                onClick={() => set(Math.max(1, Math.floor(max * share)))}
              >
                {text}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
