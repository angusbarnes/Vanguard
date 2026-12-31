import { useState } from 'react';
import { useCommand } from '../state/useCommand';

/** Gives something a name. Key it by the current name, so that it shows changes made elsewhere. */
export function NameForm({
  current,
  maxLength,
  placeholder,
  onSave,
}: {
  current: string;
  maxLength: number;
  /** What an empty name means. */
  placeholder: string;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(current);
  const { busy, error, run } = useCommand();
  return (
    <form
      className="name-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => onSave(name));
      }}
    >
      <label>
        Name
        <span className="name-row">
          <input
            value={name}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="small" disabled={busy || name.trim() === current}>
            Save
          </button>
        </span>
      </label>
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
