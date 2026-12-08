import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { errText } from "../lib/api";
import { DOC_LABELS } from "../lib/fields";

type Doc = { id: string; doc_type: string; mime: string };

// Clerk document viewer. Honest note: a browser cannot stop screenshots. This makes casual copying hard,
// puts the viewer's identity on every pixel, and logs every view; real protection is the access rules and the audit trail.
export default function ProtectedDoc({ appNo, doc, onClose }: { appNo: string; doc: Doc; onClose: () => void }) {
  const { me, authedBlob } = useAuth();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdfUrl, setPdfUrl] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const mark = `${me?.fullName ?? me?.email ?? ""} | ${me?.email ?? ""} | ${me?.ip ?? ""} | ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`;

  useEffect(() => {
    let url = "";
    let dead = false;
    (async () => {
      try {
        const blob = await authedBlob(`/api/apps/${appNo}/documents/${doc.id}/file`);
        if (dead) return;
        if (doc.mime === "application/pdf") {
          url = URL.createObjectURL(blob);
          setPdfUrl(url);
        } else {
          const bmp = await createImageBitmap(blob);
          const c = canvas.current;
          if (!c || dead) return;
          const scale = Math.min(1, 900 / bmp.width);
          c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
          const ctx = c.getContext("2d")!;
          ctx.drawImage(bmp, 0, 0, c.width, c.height);
          bmp.close?.();
          // The watermark is painted INTO the pixels, so a screenshot carries it too.
          ctx.save();
          ctx.globalAlpha = 0.22; ctx.fillStyle = "#b91c1c"; ctx.font = "bold 15px sans-serif";
          ctx.rotate(-Math.PI / 6);
          for (let y = -c.width; y < c.height + c.width; y += 90) for (let x = -c.width; x < c.width * 2; x += 440) ctx.fillText(mark, x, y);
          ctx.restore();
        }
        setLoading(false);
      } catch (e) { if (!dead) { setErr(errText(e)); setLoading(false); } }
    })();
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appNo, doc.id]);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={DOC_LABELS[doc.doc_type] ?? "Document"}>
      <div className="modal-box wide" onContextMenu={(e) => e.preventDefault()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h2 style={{ margin: 0 }}>{DOC_LABELS[doc.doc_type] ?? doc.doc_type}</h2>
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
        </div>
        {loading && <p role="status">Loading document...</p>}
        {err && <div className="alert error" role="alert">{err}</div>}
        <div className="doc-stage">
          {doc.mime === "application/pdf"
            ? pdfUrl && <><iframe title="PDF document" src={`${pdfUrl}#toolbar=0&navpanes=0`} className="doc-pdf" sandbox="" /><div className="doc-mark">{mark}</div></>
            : <canvas ref={canvas} className="doc-canvas" />}
        </div>
        <p className="hint">Viewing is logged with your name. Do not photograph, copy or share this document.</p>
      </div>
    </div>
  );
}
