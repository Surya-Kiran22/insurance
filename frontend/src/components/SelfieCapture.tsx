import { useEffect, useRef, useState } from "react";

// Live selfie: opens the front camera, lets the person take the photo, hands back a JPEG.
export default function SelfieCapture({ onCapture, onClose }: { onCapture: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let dead = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; void video.current.play(); }
      })
      .catch(() => setErr("We could not open the camera. Allow camera access in your browser, or upload a photo instead."));
    return () => { dead = true; stream.current?.getTracks().forEach((t) => t.stop()); };
  }, []);

  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) { stream.current?.getTracks().forEach((t) => t.stop()); onCapture(b); } }, "image/jpeg", 0.92);
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Take a selfie">
      <div className="modal-box">
        <h2 style={{ marginTop: 0 }}>Take a selfie</h2>
        {err ? <div className="alert error" role="alert">{err}</div> : (
          <>
            <video ref={video} playsInline muted className="selfie-video" />
            <p className="hint">Face the camera in good light. Remove sunglasses and keep your face centred.</p>
          </>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          {!err && <button type="button" className="btn" onClick={snap}>Take photo</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
