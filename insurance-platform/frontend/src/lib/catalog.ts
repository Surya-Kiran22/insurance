import { useEffect, useState } from "react";
import { cachedGet } from "./api";

export type Catalog = {
  titles: string[]; associations: string[]; companies: Record<string, string[]>; achievements: string[];
  qualifications: string[]; bankProofTypes: string[]; workModes: string[]; callPreferences: string[];
};

let cached: Catalog | null = null;

export function useCatalog() {
  const [c, setC] = useState<Catalog | null>(cached ?? cachedGet<Catalog>("/api/public/catalog", 3_600_000) ?? null);
  useEffect(() => {
    const d = cachedGet<Catalog>("/api/public/catalog", 3_600_000, (fresh) => { cached = fresh; setC(fresh); });
    if (d) { cached = d; setC(d); }
  }, []);
  return c;
}

export const ASSOC_LABEL: Record<string, string> = { LI: "Life Insurance (LI)", GI: "General Insurance (GI)", Health: "Health", POSP: "POSP", PLI: "Postal Life Insurance (PLI)", MutualFund: "Mutual Fund agent" };
export const BANK_PROOF_LABEL: Record<string, string> = { cancelled_cheque: "Cancelled cheque", passbook: "Passbook (first page)", bank_statement: "Bank statement" };

// Common banks, offered as suggestions in the bank-name box.
export const BANKS = [
  "State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Punjab National Bank", "Bank of Baroda", "Canara Bank",
  "Union Bank of India", "Bank of India", "Indian Bank", "IndusInd Bank", "IDBI Bank", "Yes Bank", "Federal Bank", "Indian Overseas Bank",
  "Central Bank of India", "UCO Bank", "Andhra Pradesh Grameena Vikas Bank", "Andhra Pragathi Grameena Bank",
];

export const CALL_OPTIONS: Array<[string, string]> = [["day_time", "Only day time"], ["holidays", "Only holidays"], ["online", "Only online mode"], ["mobile_whatsapp", "Only through mobile or WhatsApp"]];
export const WORK_OPTIONS: Array<[string, string]> = [["full_time", "Full time"], ["part_time", "Part time"], ["holidays", "Only holidays"], ["online", "Only online mode"], ["call_whatsapp", "Only via mobile call or WhatsApp"]];
