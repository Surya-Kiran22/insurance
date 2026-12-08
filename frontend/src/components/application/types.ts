export type Flag = { id: number; field: string; message: string; resolved: boolean };
export type Doc = { id: string; doc_type: string; mime: string; verified: boolean };
export type Detail = {
  application_no: string; kind: "agent" | "customer"; name: string; status: string; restricted: boolean;
  history: Array<{ from_status: string | null; to_status: string; note: string | null; at: string }>;
  actions: string[]; claimedByMe: boolean; rejection_reason: string | null;
  fields?: Record<string, unknown>; flags?: Flag[]; documents?: Doc[];
  tickets?: Array<{ id: number; reason: string; status: string }>;
};
export type Asking = "" | "reject" | "ticket" | "edit" | "hold";
export type HoldTo = "KYC_PENDING" | "BLOCKED" | "RESTORE";
