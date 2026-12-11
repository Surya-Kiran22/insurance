import { FIELDS } from "../lib/fields";
import { ASSOC_LABEL, useCatalog } from "../lib/catalog";
import MultiSelect from "./MultiSelect";
import { DateField, TimeField } from "./DateTimeFields";

const parse = (v: string): string[] => { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };

// One editor for any correctable field. Lists travel as a JSON array string; yes/no as "true"/"false".
export default function FieldInput({ name, value, onChange, id }: { name: string; value: string; onChange: (v: string) => void; id?: string }) {
  const def = FIELDS[name];
  const cat = useCatalog();
  const inputId = id ?? `f-${name}`;
  if (!def) return null;

  if (def.kind === "list") {
    const options = name === "associations" ? cat?.associations ?? [] : name === "achievements" ? cat?.achievements ?? [] : [...new Set(Object.values(cat?.companies ?? {}).flat())];
    const chosen = parse(value);
    const toggle = (o: string) => onChange(JSON.stringify(chosen.includes(o) ? chosen.filter((x) => x !== o) : [...chosen, o]));
    if (name !== "associations") return <MultiSelect id={inputId} label={def.label} options={options} value={chosen} onChange={(next) => onChange(JSON.stringify(next))} />;
    return <div className="checks" role="group" aria-label={def.label}>{options.map((o) => (
      <label key={o}><input type="checkbox" checked={chosen.includes(o)} onChange={() => toggle(o)} /> {name === "associations" ? ASSOC_LABEL[o] ?? o : o}</label>))}</div>;
  }
  if (def.kind === "textarea") return <textarea id={inputId} rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
  if (def.kind === "bool") return <select id={inputId} value={value} onChange={(e) => onChange(e.target.value)}><option value="true">Yes</option><option value="false">No</option></select>;
  if (def.kind === "select") return <select id={inputId} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Select</option>{def.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  if (def.kind === "secret") {
    const digits = name !== "pan";
    return <input id={inputId} autoComplete="off" inputMode={digits ? "numeric" : "text"} maxLength={name === "pan" ? 10 : name === "aadhaar" ? 12 : 18}
      value={value} placeholder="Type the correct number" onChange={(e) => onChange(digits ? e.target.value.replace(/\D/g, "") : e.target.value.toUpperCase())} />;
  }
  if (def.kind === "date") return <DateField id={inputId} value={value} onChange={onChange} />;
  if (def.kind === "time") return <TimeField id={inputId} value={value} onChange={onChange} />;
  const t = "text";
  return <input id={inputId} type={t} value={value} onChange={(e) => onChange(name === "ifsc" ? e.target.value.toUpperCase() : e.target.value)} />;
}
