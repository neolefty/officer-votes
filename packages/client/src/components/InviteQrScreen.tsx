import { useEffect, useId, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { getCopyUrl, getShareUrl } from './inviteLink';

interface InviteQrScreenProps {
  electionName: string;
  code: string;
  onClose: () => void;
  /** Called once the page is gone, however it closed, to put focus somewhere sensible. */
  onClosed: () => void;
}

/** Small QR-style glyph for buttons that open the invite QR screen. */
export function QrIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <rect x="1.75" y="1.75" width="4.5" height="4.5" rx="0.5" />
      <rect x="9.75" y="1.75" width="4.5" height="4.5" rx="0.5" />
      <rect x="1.75" y="9.75" width="4.5" height="4.5" rx="0.5" />
      <g fill="currentColor" stroke="none">
        <rect x="9" y="9" width="2.25" height="2.25" />
        <rect x="12.75" y="9" width="2.25" height="2.25" />
        <rect x="10.9" y="10.9" width="2.25" height="2.25" />
        <rect x="9" y="12.75" width="2.25" height="2.25" />
        <rect x="12.75" y="12.75" width="2.25" height="2.25" />
      </g>
    </svg>
  );
}

/**
 * Full-screen invite code, sized to be scanned from a held-up phone or a
 * projector. Always black on white with a quiet margin so cameras read it
 * reliably. In production the link carries only the election code, so it is safe
 * to display.
 *
 * Render it after the rest of the page, which should be `inert` while this is up.
 */
export default function InviteQrScreen({ electionName, code, onClose, onClosed }: InviteQrScreenProps) {
  const shareUrl = getShareUrl(window.location.origin, code);
  // On a PR preview this also carries the preview key.
  const qrUrl = getCopyUrl(shareUrl, document.cookie);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    return onClosed;
  }, [onClosed]);

  // Capture phase, so Escape stops here and can't also cancel a dialog underneath.
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-white text-gray-900 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="min-h-full flex flex-col items-center justify-center gap-4 p-4 text-center">
        <div>
          <p className="text-sm font-medium uppercase tracking-wide text-gray-500 mb-1">
            Scan to join
          </p>
          <h2 id={titleId} className="text-2xl sm:text-3xl font-bold">
            {electionName}
          </h2>
        </div>

        <div style={{ width: 'min(88vw, 58vh)', height: 'min(88vw, 58vh)' }}>
          <QRCodeSVG
            value={qrUrl}
            level="M"
            marginSize={4}
            bgColor="#ffffff"
            fgColor="#000000"
            title={`QR code for ${shareUrl}`}
            className="w-full h-full"
          />
        </div>

        <div>
          <p className="text-base sm:text-xl text-gray-700 break-all">
            {shareUrl.replace(/^https?:\/\//, '')}
          </p>
          <p className="text-gray-500 mt-1">
            Code: <span className="font-mono font-semibold tracking-widest text-gray-900">{code}</span>
          </p>
        </div>

        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="py-3 px-8 bg-gray-200 text-gray-800 rounded-lg font-medium hover:bg-gray-300 transition"
        >
          Done
        </button>
      </div>
    </div>
  );
}
