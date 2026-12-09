"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { Camera, X } from "lucide-react";

// Camera barcode scanning for phones and tablets. The camera is the scanner there, so the button only
// appears on touch screens. Chrome and Edge use the browser's own detector; other browsers (Safari, Firefox)
// use ZXing, which is loaded only when this scanner opens. A scanned code goes to the same lookup as a typed one.

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];
const REPEAT_WINDOW_MS = 1500;

type NativeDetector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type NativeDetectorCtor = new (options: { formats: string[] }) => NativeDetector;

function nativeDetector(): NativeDetector | null {
  const Ctor = (window as unknown as { BarcodeDetector?: NativeDetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: FORMATS });
  } catch {
    return null;
  }
}

// True when this device can open a camera from a secure page (https or localhost).
export function cameraAvailable(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

// True on touch devices with a camera. Phones and tablets get the camera button; desktops type or use a scanner.
export function useCameraButton(): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(cameraAvailable() && window.matchMedia("(pointer: coarse)").matches);
  }, []);
  return show;
}

export function CameraScanButton({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Scan a barcode with the camera"
      title="Scan with camera"
      className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control border border-line-strong bg-card text-ink hover:bg-card-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${className}`}
    >
      <Camera aria-hidden size={20} />
    </button>
  );
}

function cameraErrorText(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera access is blocked. Allow the camera for this site in the browser settings, or type the barcode instead.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this device. Type the barcode instead.";
  }
  if (name === "NotReadableError") {
    return "Another app is using the camera. Close it and try again.";
  }
  return "The camera could not start. Type the barcode instead.";
}

// Sets an input's value as if it had been typed, so React state (controlled inputs) and plain forms
// (uncontrolled inputs) both see the scanned code.
function typeIntoInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// A text field with a camera button on touch devices. Use it wherever a barcode is typed.
export function ScanInput({
  wrapClassName = "",
  className = "",
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { wrapClassName?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const cameraButton = useCameraButton();
  const [open, setOpen] = useState(false);
  return (
    <div className={`flex items-stretch gap-2 ${wrapClassName}`}>
      <input ref={ref} {...input} className={`min-w-0 flex-1 ${className}`} />
      {cameraButton && <CameraScanButton onClick={() => setOpen(true)} />}
      <BarcodeScanner
        open={open}
        onClose={() => setOpen(false)}
        onDetected={(code) => {
          setOpen(false);
          if (ref.current) typeIntoInput(ref.current, code);
        }}
      />
    </div>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
};

export function BarcodeScanner({ open, onClose, onDetected, title = "Scan a barcode" }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const detectedRef = useRef(onDetected);
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [message, setMessage] = useState("Starting the camera…");
  const [lastCode, setLastCode] = useState("");

  useEffect(() => {
    detectedRef.current = onDetected;
  });

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let stopDecoding: (() => void) | null = null;
    let lastValue = "";
    let lastAt = 0;

    const emit = (code: string) => {
      const now = Date.now();
      if (code === lastValue && now - lastAt < REPEAT_WINDOW_MS) return;
      lastValue = code;
      lastAt = now;
      setLastCode(code);
      detectedRef.current(code);
    };

    async function start() {
      if (!cameraAvailable()) {
        setStatus("error");
        setMessage("The camera needs a secure connection (https). Type the barcode instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (err) {
        setStatus("error");
        setMessage(cameraErrorText(err));
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      setStatus("scanning");
      setMessage("Hold the barcode inside the frame. It reads automatically.");

      const detector = nativeDetector();
      if (detector) {
        let timer = 0;
        const tick = async () => {
          if (stopped) return;
          try {
            if (video.readyState >= 2) {
              const found = await detector.detect(video);
              if (found.length > 0) emit(found[0].rawValue);
            }
          } catch {
            // A frame that fails to decode is skipped; the next frame is tried.
          }
          if (!stopped) timer = window.setTimeout(tick, 150);
        };
        tick();
        stopDecoding = () => window.clearTimeout(timer);
      } else {
        try {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader();
          const controls = await reader.decodeFromVideoElement(video, (result) => {
            if (result) emit(result.getText());
          });
          // The scanner may have closed while the decoder was loading; stop it straight away in that case.
          if (stopped) controls.stop();
          else stopDecoding = () => controls.stop();
        } catch {
          setStatus("error");
          setMessage("Scanning is not available on this browser. Type the barcode instead.");
        }
      }
    }

    start();
    return () => {
      stopped = true;
      stopDecoding?.();
      stream?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open) setLastCode("");
  }, [open]);

  if (!open) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="barcode-scanner-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-6">
      <div className="w-full max-w-lg rounded-t-panel bg-card p-4 shadow-pop sm:rounded-panel sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="barcode-scanner-title" className="font-display text-xl text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control border border-line-strong text-ink hover:bg-card-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <X aria-hidden size={18} />
          </button>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-control bg-black">
          <video ref={videoRef} playsInline muted autoPlay aria-label="Camera preview" className="h-full w-full object-cover" />
          <div aria-hidden className="pointer-events-none absolute inset-x-[12%] top-1/2 h-[36%] -translate-y-1/2 rounded-control border-2 border-white/80" />
        </div>
        <p role="status" className={`mt-3 text-sm ${status === "error" ? "text-danger" : "text-muted"}`}>{message}</p>
        {lastCode && (
          <p className="mt-1 text-sm text-ink">
            Last code read: <span className="font-semibold tabular-nums">{lastCode}</span>
          </p>
        )}
      </div>
    </div>
  );
}
