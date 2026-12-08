import { encryptData } from "./crypto.js";

// Column updates for the three sensitive numbers. They are always stored encrypted, with only the last 4 characters readable.
export function sensitiveColumns(field: string, value: string): Record<string, string> {
  switch (field) {
    case "pan": return { pan_enc: encryptData(value), pan_last4: value.slice(-4) };
    case "aadhaar": return { aadhaar_enc: encryptData(value), aadhaar_last4: value.slice(-4) };
    case "account_number": return { account_enc: encryptData(value), account_last4: value.slice(-4) };
    default: throw new Error(`not a sensitive field: ${field}`);
  }
}

// What may be written to the change log and audit trail instead of the real number.
export const maskedForLog = (value: string) => `ending ${value.slice(-4)}`;
