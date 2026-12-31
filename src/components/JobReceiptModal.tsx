import { QRCodeSVG } from 'qrcode.react';
import { Check, CheckCircle2, Copy, ExternalLink, X } from 'lucide-react';
import { useState } from 'react';
import {
  DEFAULT_UPI_ID,
  FINISHING_LABEL,
  STATIC_UPI_QR_IMAGE,
  STATUS_LABEL,
  type PrintJob,
  type ShopConfig,
} from '../types';
import { buildUpiUri, formatMoney, sanitizeExternalUrl } from '../lib/pricing';
import { extractDriveFileId } from '../lib/googleDrive';

interface JobReceiptModalProps {
  job: PrintJob;
  shop: ShopConfig;
  onClose: () => void;
  onTrackJobs?: () => void;
}

export function JobReceiptModal({ job, shop, onClose, onTrackJobs }: JobReceiptModalProps) {
  const [copied, setCopied] = useState(false);

  const verificationPayload = JSON.stringify({
    token: job.tokenNumber,
    otp: job.pickupOtp,
    jobId: job.jobId,
  });

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(`${job.tokenNumber} · OTP ${job.pickupOtp}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const showUpiQr =
    job.paymentMethod === 'upi' &&
    job.paymentStatus === 'unpaid' &&
    Boolean(shop.upiId.trim());

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Pickup Token · {STATUS_LABEL[job.status]}</p>
            <h2 id="receipt-modal-title" className="text-2xl font-semibold text-slate-900 tracking-tight font-mono tabular-nums">
              {job.tokenNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 py-4 border-y border-slate-200 items-center">
          <div className="space-y-3">
            <div>
              <p className="text-xs text-slate-500">Pickup OTP</p>
              <p className="text-2xl font-semibold tracking-[0.2em] text-[#111111] bg-[#facc15] inline-block px-2.5 py-0.5 rounded font-mono tabular-nums">
                {job.pickupOtp}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Amount Payable</p>
              <p className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                {formatMoney(job.totalPrice, shop.currency)}
              </p>
              <p className="text-xs text-slate-500">
                {job.paymentStatus === 'paid' ? 'Paid' : `Unpaid · ${job.paymentMethod === 'upi' ? 'UPI' : 'Cash at counter'}`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111111] hover:underline decoration-[#facc15] decoration-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Token & OTP'}
            </button>
          </div>

          <div className="flex flex-col items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <QRCodeSVG value={verificationPayload} size={116} level="M" includeMargin={false} />
            <span className="text-[11px] text-slate-500">Show at counter</span>
          </div>
        </div>

        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Document</dt>
            <dd className="text-slate-900 font-medium text-right truncate max-w-[230px]">{job.fileName}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Specifications</dt>
            <dd className="text-slate-900 text-right">
              {job.colorMode === 'color' ? 'Color' : 'B&W'} · {job.sides === 'duplex' ? 'Double-sided' : 'Single-sided'} · {job.paperSize}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Pages &amp; Copies</dt>
            <dd className="text-slate-900 tabular-nums text-right">
              {job.effectivePages} pg ({job.pageRange}) × {job.copies} {job.copies === 1 ? 'copy' : 'copies'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Finishing</dt>
            <dd className="text-slate-900 text-right">{FINISHING_LABEL[job.finishing]}</dd>
          </div>
        </dl>

        {showUpiQr && (
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">Pay via UPI</p>
              <p className="text-xs text-slate-500 break-all">{shop.upiId}</p>
              <p className="text-xs text-slate-500">Staff confirms payment before release.</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-1.5 shrink-0">
              {shop.upiId.trim() === DEFAULT_UPI_ID ? (
                <img
                  src={STATIC_UPI_QR_IMAGE}
                  alt="Huda Medicals UPI QR code"
                  className="w-[88px] h-[88px] object-contain"
                />
              ) : (
                <QRCodeSVG
                  value={buildUpiUri(shop.upiId, shop.name, job.totalPrice, `Print ${job.tokenNumber}`)}
                  size={76}
                  level="M"
                />
              )}
            </div>
          </div>
        )}

        {(shop.phone || shop.website) && (
          <div className="text-center text-xs text-slate-500 pt-1">
            {shop.phone && (
              <a
                href={`tel:${shop.phone.replace(/[^0-9+]/g, '')}`}
                className="hover:text-[#111111] hover:underline tabular-nums"
              >
                Help: {shop.phone}
              </a>
            )}
            {shop.phone && shop.website && <span aria-hidden="true"> · </span>}
            {shop.website && (
              <a
                href={shop.website.startsWith('http') ? shop.website : `https://${shop.website}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#111111] font-medium underline decoration-[#facc15] decoration-2"
              >
                Website
              </a>
            )}
          </div>
        )}

        {(job.driveLink || job.fileId) && job.status !== 'completed' && job.status !== 'cancelled' && (() => {
          const safeDrive = sanitizeExternalUrl(job.driveLink);
          const isGoogleDrive = Boolean(extractDriveFileId(safeDrive));
          return (
            <div className="w-full flex items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">
              <span className="inline-flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                <span className="truncate">
                  {isGoogleDrive
                    ? 'Saved permanently in Google Drive'
                    : safeDrive
                      ? 'Document link attached to order'
                      : 'Document uploaded to the shop queue'}
                </span>
              </span>
              {safeDrive && (
                <a
                  href={safeDrive}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-900 underline whitespace-nowrap shrink-0"
                >
                  Open
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          );
        })()}

        <div className="flex items-center gap-3 pt-1">
          {onTrackJobs && (
            <button
              type="button"
              onClick={onTrackJobs}
              className="flex-1 px-4 py-2.5 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors cursor-pointer whitespace-nowrap"
            >
              Track Live Status
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${onTrackJobs ? 'px-4' : 'flex-1 px-4'} py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
