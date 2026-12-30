import { FileText, MessageCircle, QrCode, XCircle } from 'lucide-react';
import {
  FINISHING_LABEL,
  STATUS_LABEL,
  type JobStatus,
  type PrintJob,
  type ShopConfig,
} from '../types';
import { buildWhatsAppOrderLink, formatMoney, formatRelativeTime } from '../lib/pricing';

interface MyJobsViewProps {
  jobs: PrintJob[];
  shop: ShopConfig;
  loading: boolean;
  userUid: string | null;
  onRequireSignIn: () => Promise<void>;
  onStartOrder: () => void;
  onOpenReceipt: (job: PrintJob) => void;
  onCancelJob: (job: PrintJob) => Promise<void>;
}

const PROGRESS_STEPS: JobStatus[] = ['queued', 'printing', 'ready', 'completed'];

function getStatusBadgeClass(status: JobStatus): string {
  switch (status) {
    case 'ready':
      return 'text-emerald-700 font-semibold';
    case 'printing':
      return 'text-amber-700 font-semibold';
    case 'cancelled':
      return 'text-red-700 font-medium';
    case 'completed':
      return 'text-slate-600 font-medium';
    default:
      return 'text-blue-700 font-medium';
  }
}

export function MyJobsView({
  jobs,
  shop,
  loading,
  userUid,
  onRequireSignIn,
  onStartOrder,
  onOpenReceipt,
  onCancelJob,
}: MyJobsViewProps) {
  if (!userUid) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl mx-auto text-center space-y-4">
        <h1 className="text-2xl font-semibold text-slate-900">Track your print orders</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Sign in with the Google account you used when submitting your print job to view your pickup token, 4-digit OTP, and live status.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold text-slate-900 tracking-tight">My print jobs</h1>
          <p className="text-sm text-slate-500">
            Live status updates from {shop.name} · Show your pickup OTP at the counter.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartOrder}
          className="self-start sm:self-auto px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          New Print Order
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
            <FileText className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">No print jobs yet</h2>
            <p className="text-sm text-slate-500">
              Upload a document to receive your token and track progress right here.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartOrder}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
          >
            Submit First Print Job
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => {
            const currentStepIdx = PROGRESS_STEPS.indexOf(job.status);
            return (
              <article
                key={job.jobId}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{job.tokenNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span className={getStatusBadgeClass(job.status)}>{STATUS_LABEL[job.status]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(job.createdAt)}</span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 truncate">{job.fileName}</h2>
                    <p className="text-xs text-slate-500">
                      {job.colorMode === 'color' ? 'Color' : 'B&W'} ·{' '}
                      {job.sides === 'duplex' ? 'Double-sided' : 'Single-sided'} · {job.paperSize} ·{' '}
                      {job.effectivePages} pg × {job.copies} · {FINISHING_LABEL[job.finishing]}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 shrink-0">
                    <div className="text-left md:text-right">
                      <p className="text-xs text-slate-500">Pickup OTP</p>
                      <p className="text-lg font-semibold font-mono tracking-[0.16em] text-blue-700 tabular-nums">
                        {job.pickupOtp}
                      </p>
                    </div>
                    <div className="text-left md:text-right">
                      <p className="text-xs text-slate-500">
                        {job.paymentStatus === 'paid' ? 'Paid' : 'Payable'}
                      </p>
                      <p className="text-lg font-semibold font-mono text-slate-900 tabular-nums">
                        {formatMoney(job.totalPrice, shop.currency)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {job.status !== 'completed' && job.status !== 'cancelled' && shop.phone && (
                        <a
                          href={buildWhatsAppOrderLink({
                            phone: shop.phone,
                            tokenNumber: job.tokenNumber,
                            pickupOtp: job.pickupOtp,
                            fileName: job.fileName,
                            customerName: job.customerName,
                            colorMode: job.colorMode,
                            sides: job.sides,
                            effectivePages: job.effectivePages,
                            copies: job.copies,
                            finishingLabel: FINISHING_LABEL[job.finishing],
                            totalLabel: formatMoney(job.totalPrice, shop.currency),
                            driveLink: job.driveLink,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(job)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        Pickup QR
                      </button>
                      {job.status === 'queued' && (
                        <button
                          type="button"
                          onClick={() => void onCancelJob(job)}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {job.status !== 'cancelled' && (
                  <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100">
                    {PROGRESS_STEPS.map((step, idx) => {
                      const reached = currentStepIdx >= idx;
                      return (
                        <div key={step} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              reached ? 'bg-blue-700' : 'bg-slate-200'
                            }`}
                          />
                          <p
                            className={`text-[11px] truncate ${
                              reached ? 'text-slate-900 font-medium' : 'text-slate-400'
                            }`}
                          >
                            {STATUS_LABEL[step]}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
