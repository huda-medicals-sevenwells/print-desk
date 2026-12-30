import { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, FileText, Printer, X } from 'lucide-react';
import {
  FINISHING_LABEL,
  STATUS_LABEL,
  type JobStatus,
  type PrintJob,
  type ShopConfig,
} from '../types';
import { formatMoney, formatRelativeTime, sanitizeExternalUrl } from '../lib/pricing';
import { getLocalJobFileUrl } from '../lib/localFileCache';

interface PrintPreviewModalProps {
  job: PrintJob;
  shop: ShopConfig;
  isAdmin: boolean;
  onClose: () => void;
  onUpdateStatus: (job: PrintJob, nextStatus: JobStatus) => Promise<void>;
  onTogglePayment: (job: PrintJob) => Promise<void>;
}

export function PrintPreviewModal({
  job,
  shop,
  isAdmin,
  onClose,
  onUpdateStatus,
  onTogglePayment,
}: PrintPreviewModalProps) {
  const localUrl = getLocalJobFileUrl(job.jobId);
  const [fileAvailable, setFileAvailable] = useState<'checking' | 'yes' | 'no'>(
    localUrl ? 'yes' : 'no',
  );
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const fileUrl = localUrl || '';
  const safeDriveLink = sanitizeExternalUrl(job.driveLink);

  useEffect(() => {
    setFileAvailable(getLocalJobFileUrl(job.jobId) ? 'yes' : 'no');
  }, [job.jobId]);

  const handlePrintFile = () => {
    if (iframeRef.current?.contentWindow) {
      try {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
        return;
      } catch {
        // Fallback to window.print
      }
    }
    window.print();
  };

  const handleStatusChange = async (next: JobStatus) => {
    setBusy(true);
    try {
      await onUpdateStatus(job, next);
    } finally {
      setBusy(false);
    }
  };

  const handlePaymentToggle = async () => {
    setBusy(true);
    try {
      await onTogglePayment(job);
    } finally {
      setBusy(false);
    }
  };

  const otpMatches = otpInput.trim() === job.pickupOtp;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-800">{job.tokenNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{STATUS_LABEL[job.status]}</span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(job.createdAt)}</span>
            </div>
            <h2 id="preview-modal-title" className="text-lg font-semibold text-slate-900 truncate">
              {job.fileName}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {fileAvailable === 'yes' && (
              <button
                type="button"
                onClick={handlePrintFile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Document
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close job preview"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto">
          <div className="lg:col-span-7 bg-slate-100 p-4 flex items-center justify-center min-h-[300px] border-b lg:border-b-0 lg:border-r border-slate-200">
            {fileAvailable === 'checking' && (
              <p className="text-sm text-slate-500">Checking uploaded file...</p>
            )}
            {fileAvailable === 'yes' && job.fileType === 'image' && (
              <img
                src={fileUrl}
                alt={job.fileName}
                referrerPolicy="no-referrer"
                className="max-h-[60vh] w-auto object-contain rounded-lg border border-slate-200 bg-white"
              />
            )}
            {fileAvailable === 'yes' && job.fileType !== 'image' && (
              <iframe
                ref={iframeRef}
                src={fileUrl}
                title={job.fileName}
                className="w-full h-[60vh] bg-white border border-slate-200 rounded-lg"
              />
            )}
            {fileAvailable === 'no' && (
              <div className="max-w-sm text-center space-y-3 py-8">
                <div className="w-12 h-12 mx-auto rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500">
                  <FileText className="w-6 h-6" />
                </div>
                <p className="text-sm font-medium text-slate-800">
                  {job.source === 'counter' ? 'Walk-in counter document' : 'File sent via WhatsApp or Drive link'}
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {safeDriveLink
                    ? 'Customer provided a document link below.'
                    : 'Check WhatsApp (or counter USB) using the token number and OTP above to print this file.'}
                </p>
                {safeDriveLink && (
                  <a
                    href={safeDriveLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Document Link
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 p-6 space-y-5 overflow-y-auto">
            <div className="space-y-2 pb-4 border-b border-slate-200">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs text-slate-500">Customer</span>
                <span className="text-sm font-semibold text-slate-900">{job.customerName}</span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs text-slate-500">Pickup OTP</span>
                <span className="text-base font-semibold font-mono tracking-[0.18em] text-slate-900 tabular-nums">
                  {job.pickupOtp}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs text-slate-500">Total Amount</span>
                <span className="text-lg font-semibold font-mono text-slate-900 tabular-nums">
                  {formatMoney(job.totalPrice, shop.currency)}
                </span>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm pb-4 border-b border-slate-200">
              <div>
                <dt className="text-xs text-slate-500">Color</dt>
                <dd className="font-medium text-slate-900">{job.colorMode === 'color' ? 'Color' : 'Black & White'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Sides</dt>
                <dd className="font-medium text-slate-900">{job.sides === 'duplex' ? 'Double-sided' : 'Single-sided'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Paper &amp; Layout</dt>
                <dd className="font-medium text-slate-900 capitalize">{job.paperSize} · {job.orientation}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Pages / Range</dt>
                <dd className="font-medium text-slate-900 tabular-nums">{job.effectivePages} ({job.pageRange})</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Copies</dt>
                <dd className="font-medium text-slate-900 tabular-nums">{job.copies}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Finishing</dt>
                <dd className="font-medium text-slate-900">{FINISHING_LABEL[job.finishing]}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-slate-500">Payment</dt>
                <dd className="font-medium text-slate-900 flex items-center justify-between gap-2">
                  <span>
                    {job.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'} · {job.paymentMethod === 'upi' ? 'UPI' : 'Cash'}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePaymentToggle}
                      className="text-xs font-medium text-blue-700 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Mark {job.paymentStatus === 'paid' ? 'Unpaid' : 'Paid'}
                    </button>
                  )}
                </dd>
              </div>
            </dl>

            {job.notes && (
              <div className="space-y-1 pb-4 border-b border-slate-200">
                <p className="text-xs text-slate-500">Customer Note</p>
                <p className="text-sm text-slate-800 leading-relaxed">{job.notes}</p>
              </div>
            )}

            {isAdmin && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="otp-verify-input" className="block text-xs font-medium text-slate-700">
                    Verify Pickup OTP (optional check)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="otp-verify-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Enter 4-digit OTP"
                      className="flex-1 px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                    {otpInput.length > 0 && (
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          otpMatches ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {otpMatches ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Match
                          </span>
                        ) : (
                          'Mismatch'
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(['queued', 'printing', 'ready', 'completed'] as JobStatus[]).map((st) => {
                    const isCurrent = job.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={busy || isCurrent}
                        onClick={() => handleStatusChange(st)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap disabled:cursor-default ${
                          isCurrent
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:text-slate-900'
                        }`}
                      >
                        {STATUS_LABEL[st]}
                      </button>
                    );
                  })}
                </div>

                {job.status !== 'cancelled' && job.status !== 'completed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('cancelled')}
                    className="w-full px-3 py-2 text-xs font-medium text-red-700 bg-red-50 rounded-lg hover:bg-red-100 transition-colors cursor-pointer"
                  >
                    Cancel Job
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
