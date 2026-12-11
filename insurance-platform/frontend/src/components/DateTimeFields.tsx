import { useEffect, useRef, useState } from "react";
import { MONTHS, from12h, isoToDisplay, parseDate, parseTime, timeToDisplay, to12h } from "../lib/dates";

// Date: type DD-MMM-YYYY (or 15/01/2027) or press the calendar button. Value is ISO yyyy-mm-dd, "" when empty or invalid.
export function DateField({ id, value, onChange, min, max, required }: {
  id: string; value: string; onChange: (iso: string) => void; min?: string; max?: string; required?: boolean;
}) {
  const [text, setText] = useState(isoToDisplay(value));
  const native = useRef<HTMLInputElement>(null);
  useEffect(() => { if (parseDate(text) !== value) setText(isoToDisplay(value)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value]);

  const iso = parseDate(text);
  const range = iso && ((min && iso < min) || (max && iso > max))
    ? `Choose a date ${min && iso < min ? `on or after ${isoToDisplay(min)}` : `on or before ${isoToDisplay(max!)}`}` : "";
  const bad = text.trim() !== "" && !iso ? "Type the date like 15-Jan-2027" : range;

  return (
    <>
      <div className="dt-row">
        <input id={id} value={text} placeholder="DD-MMM-YYYY" inputMode="text" autoComplete="off" required={required} aria-invalid={!!bad}
          onChange={(e) => { setText(e.target.value); onChange(parseDate(e.target.value)); }}
          onBlur={() => { if (iso) setText(isoToDisplay(iso)); }} />
        <button type="button" className="dt-btn" aria-label="Open calendar" onClick={() => { const n = native.current; if (!n) return; try { n.showPicker(); } catch { n.focus(); n.click(); } }}>📅</button>
        <input ref={native} type="date" className="dt-native" tabIndex={-1} aria-hidden="true" min={min} max={max} value={iso}
          onChange={(e) => { setText(isoToDisplay(e.target.value)); onChange(e.target.value); }} />
      </div>
      {bad && <span className="err">{bad}</span>}
      {!bad && <span className="hint">Example: 15-{MONTHS[0]}-2027. Type it or use the calendar.</span>}
    </>
  );
}

// Time: type hh:mm AM/PM (or 24-hour) or press the clock button to pick hour, minute and AM/PM. Value is 24-hour HH:MM.
export function TimeField({ id, value, onChange, required }: { id: string; value: string; onChange: (hhmm: string) => void; required?: boolean }) {
  const [text, setText] = useState(timeToDisplay(value));
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (parseTime(text) !== value) setText(timeToDisplay(value)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const parsed = parseTime(text);
  const bad = text.trim() !== "" && !parsed ? "Type the time like 09:30 PM" : "";
  const t = to12h(value || parsed);
  const set = (h: number, m: number, ap: "AM" | "PM") => { const v = from12h(h, m, ap); setText(timeToDisplay(v)); onChange(v); };

  return (
    <>
      <div className="dt-row" ref={box}>
        <input id={id} value={text} placeholder="hh:mm AM/PM" autoComplete="off" required={required} aria-invalid={!!bad}
          onChange={(e) => { setText(e.target.value); onChange(parseTime(e.target.value)); }}
          onBlur={() => { if (parsed) setText(timeToDisplay(parsed)); }} />
        <button type="button" className="dt-btn" aria-label="Open clock" aria-expanded={open} onClick={() => setOpen((o) => !o)}>🕒</button>
        {open && (
          <div className="dt-pop" role="dialog" aria-label="Choose time">
            <select aria-label="Hour" value={t.h} onChange={(e) => set(Number(e.target.value), t.m, t.ap)}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}</option>)}</select>
            <span>:</span>
            <select aria-label="Minute" value={t.m} onChange={(e) => set(t.h, Number(e.target.value), t.ap)}>
              {Array.from({ length: 60 }, (_, i) => i).map((m) => <option key={m} value={m}>{String(m).padStart(2, "0")}</option>)}</select>
            <select aria-label="AM or PM" value={t.ap} onChange={(e) => set(t.h, t.m, e.target.value as "AM" | "PM")}>
              <option>AM</option><option>PM</option></select>
            <button type="button" className="btn" onClick={() => { set(t.h, t.m, t.ap); setOpen(false); }}>OK</button>
          </div>
        )}
      </div>
      {bad ? <span className="err">{bad}</span> : <span className="hint">Example: 09:30 PM. Type it or use the clock.</span>}
    </>
  );
}
