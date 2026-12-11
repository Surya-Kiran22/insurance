import { useEffect, useRef, useState } from "react";
import { apiUpload, errText } from "../lib/api";
import { BLUR_MIN, MAX_BYTES, PDF_OK, hasFace, prepareImage } from "../lib/image";
import SelfieCapture from "./SelfieCapture";

export type Uploaded = { id: string; mime: string };
type Props = {
  label: string;
  docType: string;
  hint?: string;
  done?: boolean;                 // already uploaded (restored draft / existing document)
  selfie?: boolean;               // offer a live camera option
  draftId?: string;               // registration drafts upload to /api/uploads/draft
  upload?: (blob: Blob, docType: string) => Promise<Uploaded>; // or supply your own (portal re-upload)
  onDone: (u: Uploaded) => void;
};

type State = "idle" | "checking" | "uploading" | "done" | "error";

// One upload box: pick/take a photo -> sharpness check in the browser -> upload -> server re-checks.
export default function FileField({ label, docType, hint, done, selfie, draftId, upload, onDone }: Props) {
  const [state, setState] = useState<State>(done ? "done" : "idle");
  const [msg, setMsg] = useState("");
  const [preview, setPreview] = useState("");
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pdfOk = PDF_OK.has(docType);

  useEffect(() => { if (done && state === "idle") setState("done"); }, [done, state]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function send(blob: Blob) {
    setState("uploading");
    const r = upload
      ? await upload(blob, docType)
      : await apiUpload<Uploaded>("/api/uploads/draft", blob, { "x-draft-id": draftId ?? "", "x-doc-type": docType });
    setState("done"); setMsg(""); onDone(r);
  }

  async function handle(file: Blob, fromCamera = false) {
    setMsg("");
    try {
      if (file.size > MAX_BYTES * 2) throw new Error("That file is too large. Use a photo under 5 MB.");
      if (file.type === "application/pdf") {
        if (!pdfOk) throw new Error("Please upload a photo (JPG or PNG) of this document, not a PDF.");
        if (file.size > MAX_BYTES) throw new Error("PDF is too large (maximum 5 MB).");
        await send(file);
        return;
      }
      if (!file.type.startsWith("image/")) throw new Error("Upload a JPG or PNG image.");
      setState("checking");
      const p = await prepareImage(file);
      setPreview(p.url);
      if (p.blur < BLUR_MIN[docType]) {
        setState("error");
        setMsg("This photo looks blurry. Retake it in good light, hold the camera steady and fill the frame.");
        return;
      }
      if (fromCamera && !(await hasFace(p.blob))) {
        setState("error"); setMsg("We could not see a face in the photo. Face the camera and try again.");
        return;
      }
      if (p.blob.size > MAX_BYTES) throw new Error("The photo is still too large after compression. Try a smaller one.");
      await send(p.blob);
    } catch (e) {
      setState("error");
      setMsg(e instanceof Error && !("code" in e) ? e.message : errText(e));
    }
  }

  const busy = state === "checking" || state === "uploading";
  return (
    <div className="field full upload">
      <label>{label}</label>
      <div className="upload-row">
        {preview && <img src={preview} alt={`Preview of ${label}`} className="upload-thumb" />}
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => input.current?.click()}>
              {state === "done" ? "Replace" : "Choose file"}
            </button>
            {selfie && <button type="button" className="btn secondary" disabled={busy} onClick={() => setCamera(true)}>Take selfie</button>}
          </div>
          <input ref={input} type="file" hidden accept={pdfOk ? "image/jpeg,image/png,application/pdf" : "image/jpeg,image/png"}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handle(f); }} />
          <div role="status" aria-live="polite" style={{ marginTop: 6 }}>
            {state === "checking" && <span className="hint">Checking the photo...</span>}
            {state === "uploading" && <span className="hint">Uploading...</span>}
            {state === "done" && <span className="ok-text">Uploaded</span>}
            {state === "error" && <span className="err">{msg}</span>}
          </div>
          {hint && state !== "error" && <span className="hint">{hint}</span>}
        </div>
      </div>
      {camera && <SelfieCapture onClose={() => setCamera(false)} onCapture={(b) => { setCamera(false); void handle(b, true); }} />}
    </div>
  );
}
