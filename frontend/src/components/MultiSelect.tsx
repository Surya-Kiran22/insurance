import { useEffect, useRef, useState } from "react";

// A dropdown that lets you tick several options. Chosen items show as removable tags under the box.
export default function MultiSelect({ id, label, options, value, onChange, optionLabel = (v) => v, emptyText = "Nothing to choose yet" }: {
  id: string; label: string; options: string[]; value: string[]; onChange: (next: string[]) => void;
  optionLabel?: (v: string) => string; emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return (
    <div className="msel" ref={box}>
      <button type="button" id={id} className="msel-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {value.length ? `${value.length} selected` : `Select ${label.toLowerCase()}`} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="msel-panel" role="listbox" aria-multiselectable="true" aria-label={label}>
          {options.length === 0 && <p className="hint" style={{ margin: 6 }}>{emptyText}</p>}
          {options.map((o) => (
            <label key={o} role="option" aria-selected={value.includes(o)}>
              <input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} /> {optionLabel(o)}</label>))}
        </div>
      )}
      {value.length > 0 && (
        <div className="tags">{value.map((v) => (
          <span className="tag" key={v}>{optionLabel(v)} <button type="button" aria-label={`Remove ${optionLabel(v)}`} onClick={() => toggle(v)}>×</button></span>))}</div>
      )}
    </div>
  );
}
