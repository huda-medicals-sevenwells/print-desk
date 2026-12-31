import { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { Eye, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_SHOP_ID,
  FIELD_LIMITS,
  FINISHING_LABEL,
  OWNER_EMAIL,
  STATUS_LABEL,
  type ColorMode,
  type FinishingOption,
  type JobStatus,
  type PaperSize,
  type PaymentMethod,
  type PrintJob,
  type PrintSides,
  type ShopConfig,
} from '../types';
import {
  calculateJobPrice,
  formatMoney,
  formatRelativeTime,
  generateJobId,
  generatePickupOtp,
  generateTokenNumber,
} from '../lib/pricing';

interface ShopQueueViewProps {
  jobs: PrintJob[];
  shop: ShopConfig;
  loading: boolean;
  userUid: string | null;
  userEmail: string | null;
  isAdmin: boolean;
  onRequireSignIn: () => Promise<void>;
  onSelectJob: (job: PrintJob) => void;
  onUpdateStatus: (job: PrintJob, next: JobStatus) => Promise<void>;
  onTogglePayment: (job: PrintJob) => Promise<void>;
  onDeleteJob: (job: PrintJob) => Promise<void>;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

const FILTER_OPTIONS: { value: 'all' | JobStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'queued', label: 'Queued' },
  { value: 'printing', label: 'Printing' },
  { value: 'ready', label: 'Ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function getStatusTextClass(status: JobStatus): string {
  switch (status) {
    case 'ready':
      return 'text-emerald-700';
    case 'printing':
      return 'text-amber-700';
    case 'cancelled':
      return 'text-red-700';
    case 'completed':
      return 'text-slate-500';
    default:
      return 'text-[#111111] font-semibold';
  }
}

export function ShopQueueView({
  jobs,
  shop,
  loading,
  userUid,
  userEmail,
  isAdmin,
  onRequireSignIn,
  onSelectJob,
  onUpdateStatus,
  onTogglePayment,
  onDeleteJob,
  onOpenSettings,
  onNotify,
}: ShopQueueViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | JobStatus>('all');
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PrintJob | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Walk-in job modal state
  const [walkName, setWalkName] = useState('');
  const [walkFile, setWalkFile] = useState('');
  const [walkPages, setWalkPages] = useState(4);
  const [walkCopies, setWalkCopies] = useState(1);
  const [walkColor, setWalkColor] = useState<ColorMode>('bw');
  const [walkSides, setWalkSides] = useState<PrintSides>('single');
  const [walkPaper, setWalkPaper] = useState<PaperSize>('A4');
  const [walkFinishing, setWalkFinishing] = useState<FinishingOption>('none');
  const [walkPayMethod, setWalkPayMethod] = useState<PaymentMethod>('cash');
  const [walkPaid, setWalkPaid] = useState(false);
  const [walkNotes, setWalkNotes] = useState('');
  const [walkSaving, setWalkSaving] = useState(false);

  const metrics = useMemo(() => {
    let queued = 0;
    let printing = 0;
    let ready = 0;
    let revenue = 0;
    for (const j of jobs) {
      if (j.status === 'queued') queued += 1;
      if (j.status === 'printing') printing += 1;
      if (j.status === 'ready') ready += 1;
      if (j.paymentStatus === 'paid' && j.status !== 'cancelled') {
        revenue += j.totalPrice;
      }
    }
    return { queued, printing, ready, revenue };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((j) => {
      if (statusFilter !== 'all' && j.status !== statusFilter) return false;
      if (!q) return true;
      return (
        j.tokenNumber.toLowerCase().includes(q) ||
        j.pickupOtp.toLowerCase().includes(q) ||
        j.customerName.toLowerCase().includes(q) ||
        j.fileName.toLowerCase().includes(q)
      );
    });
  }, [jobs, searchQuery, statusFilter]);

  const walkPrice = useMemo(
    () =>
      calculateJobPrice({
        shop,
        effectivePages: walkPages,
        copies: walkCopies,
        colorMode: walkColor,
        sides: walkSides,
        paperSize: walkPaper,
        finishing: walkFinishing,
      }),
    [shop, walkPages, walkCopies, walkColor, walkSides, walkPaper, walkFinishing],
  );

  const handleCreateWalkIn = async () => {
    if (!userUid || !isAdmin) return;
    setWalkSaving(true);
    try {
      const jobId = generateJobId();
      const jobRef = doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', jobId);
      const token = generateTokenNumber();
      await setDoc(jobRef, {
        jobId,
        shopId: DEFAULT_SHOP_ID,
        tokenNumber: token,
        pickupOtp: generatePickupOtp(),
        customerId: userUid,
        customerName: (walkName.trim() || 'Walk-in Customer').slice(0, FIELD_LIMITS.customerNameMax),
        fileName: (walkFile.trim() || 'Counter USB Document').slice(0, FIELD_LIMITS.fileNameMax),
        fileType: 'walkin',
        fileId: '',
        driveLink: '',
        fileSizeKb: 0,
        pageCount: Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, walkPages)),
        pageRange: 'All',
        effectivePages: Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, walkPages)),
        copies: Math.max(1, Math.min(FIELD_LIMITS.copiesMax, walkCopies)),
        colorMode: walkColor,
        sides: walkSides,
        paperSize: walkPaper,
        orientation: 'portrait',
        finishing: walkFinishing,
        notes: walkNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        unitRate: walkPrice.unitRate,
        finishingCost: walkPrice.finishingCost,
        totalPrice: walkPrice.totalPrice,
        paymentMethod: walkPayMethod,
        paymentStatus: walkPaid ? 'paid' : 'unpaid',
        status: 'queued',
        source: 'counter',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setWalkInOpen(false);
      setWalkName('');
      setWalkFile('');
      setWalkPages(4);
      setWalkCopies(1);
      setWalkNotes('');
      setWalkPaid(false);
      onNotify(`Walk-in job ${token} added to queue.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shops/${DEFAULT_SHOP_ID}/jobs`);
    } finally {
      setWalkSaving(false);
    }
  };

  const handleLoadSamples = async () => {
    if (!userUid || !isAdmin || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      const samples = [
        {
          customerName: 'Karthik M.',
          fileName: 'Lab_Report_Final.pdf',
          pageCount: 14,
          copies: 2,
          colorMode: 'bw' as ColorMode,
          sides: 'duplex' as PrintSides,
          paperSize: 'A4' as PaperSize,
          finishing: 'staple' as FinishingOption,
          paymentMethod: 'upi' as PaymentMethod,
          paymentStatus: 'paid' as const,
          status: 'printing' as JobStatus,
          notes: 'Double-sided A4, staple top-left.',
        },
        {
          customerName: 'Divya R.',
          fileName: 'Prescription_Copy.jpg',
          pageCount: 2,
          copies: 2,
          colorMode: 'bw' as ColorMode,
          sides: 'single' as PrintSides,
          paperSize: 'A4' as PaperSize,
          finishing: 'none' as FinishingOption,
          paymentMethod: 'cash' as PaymentMethod,
          paymentStatus: 'unpaid' as const,
          status: 'queued' as JobStatus,
          notes: 'Customer arriving shortly.',
        },
        {
          customerName: 'Suresh B.',
          fileName: 'Insurance_Form.pdf',
          pageCount: 6,
          copies: 1,
          colorMode: 'bw' as ColorMode,
          sides: 'single' as PrintSides,
          paperSize: 'A4' as PaperSize,
          finishing: 'staple' as FinishingOption,
          paymentMethod: 'upi' as PaymentMethod,
          paymentStatus: 'paid' as const,
          status: 'ready' as JobStatus,
          notes: '',
        },
      ];

      for (const s of samples) {
        const jobId = generateJobId();
        const price = calculateJobPrice({
          shop,
          effectivePages: s.pageCount,
          copies: s.copies,
          colorMode: s.colorMode,
          sides: s.sides,
          paperSize: s.paperSize,
          finishing: s.finishing,
        });
        batch.set(doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', jobId), {
          jobId,
          shopId: DEFAULT_SHOP_ID,
          tokenNumber: generateTokenNumber(),
          pickupOtp: generatePickupOtp(),
          customerId: userUid,
          customerName: s.customerName,
          fileName: s.fileName,
          fileType: 'walkin',
          fileId: '',
          driveLink: '',
          fileSizeKb: 0,
          pageCount: s.pageCount,
          pageRange: 'All',
          effectivePages: s.pageCount,
          copies: s.copies,
          colorMode: s.colorMode,
          sides: s.sides,
          paperSize: s.paperSize,
          orientation: 'portrait',
          finishing: s.finishing,
          notes: s.notes,
          unitRate: price.unitRate,
          finishingCost: price.finishingCost,
          totalPrice: price.totalPrice,
          paymentMethod: s.paymentMethod,
          paymentStatus: s.paymentStatus,
          status: s.status,
          source: 'counter',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      onNotify('Added 3 sample print tasks to your queue.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${DEFAULT_SHOP_ID}/jobs`);
    } finally {
      setSeeding(false);
    }
  };

  if (!userUid || !isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl mx-auto text-center space-y-4">
        <h1 className="text-2xl font-semibold text-slate-900">Shop counter access required</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          {userUid
            ? `Signed in as ${userEmail || 'customer'}. Sign in with the shop owner account (${OWNER_EMAIL}) to manage the live print queue and pricing.`
            : `Sign in with the shop owner Google account (${OWNER_EMAIL}) to view incoming print jobs, preview uploaded files, and verify pickup OTPs.`}
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors cursor-pointer"
        >
          Sign In as Shop Owner
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold text-slate-900 tracking-tight">Shop print queue</h1>
          <p className="text-sm text-slate-500">
            {shop.name} · {shop.isOpen ? 'Accepting QR orders' : 'Orders paused'} · Click any job to preview and print.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Rates &amp; QR Poster
          </button>
          <button
            type="button"
            onClick={() => setWalkInOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Walk-in Job
          </button>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Queued</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">{metrics.queued}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Printing now</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-amber-700">{metrics.printing}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Ready for pickup</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-700">{metrics.ready}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-500">Collected revenue</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatMoney(metrics.revenue, shop.currency)}
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search token, OTP, customer, or file name"
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === opt.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="p-10 text-center space-y-4">
            <div className="w-11 h-11 mx-auto rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
              <Printer className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                {jobs.length === 0 ? 'No print jobs in the queue yet' : 'No matching jobs'}
              </h2>
              <p className="text-sm text-slate-500">
                {jobs.length === 0
                  ? 'Share your QR poster at the counter, add a walk-in job, or load sample tasks to test the flow.'
                  : 'Try clearing the search query or switching status filter.'}
              </p>
            </div>
            {jobs.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setWalkInOpen(true)}
                  className="px-4 py-2 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors cursor-pointer"
                >
                  Add Walk-in Job
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleLoadSamples}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {seeding ? 'Loading…' : 'Load 3 Sample Jobs'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Token</th>
                  <th className="py-3 px-4 whitespace-nowrap">Customer &amp; Document</th>
                  <th className="py-3 px-4 whitespace-nowrap">Print Specs</th>
                  <th className="py-3 px-4 whitespace-nowrap">OTP</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                  <th className="py-3 px-4 whitespace-nowrap">Payment</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJobs.map((job) => {
                  const nextAction: { label: string; next: JobStatus } | null =
                    job.status === 'queued'
                      ? { label: 'Start', next: 'printing' }
                      : job.status === 'printing'
                        ? { label: 'Ready', next: 'ready' }
                        : job.status === 'ready'
                          ? { label: 'Hand Over', next: 'completed' }
                          : null;

                  return (
                    <tr key={job.jobId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {job.tokenNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {job.source === 'qr' ? 'QR' : 'Counter'} · {formatRelativeTime(job.createdAt)}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-middle max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => onSelectJob(job)}
                          className="text-left group cursor-pointer max-w-full"
                        >
                          <div className="font-medium text-slate-900 group-hover:underline decoration-[#facc15] decoration-2 truncate">
                            {job.fileName}
                          </div>
                          <div className="text-xs text-slate-500 truncate">{job.customerName}</div>
                        </button>
                      </td>

                      <td className="py-3 px-4 align-middle whitespace-nowrap text-xs text-slate-600">
                        <div>
                          {job.colorMode === 'color' ? 'Color' : 'B&W'} ·{' '}
                          {job.sides === 'duplex' ? 'Duplex' : 'Single'} · {job.paperSize}
                        </div>
                        <div className="text-slate-500 tabular-nums">
                          {job.effectivePages} pg × {job.copies} · {FINISHING_LABEL[job.finishing]}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-middle font-mono font-semibold tracking-wider text-slate-800 tabular-nums whitespace-nowrap">
                        {job.pickupOtp}
                      </td>

                      <td className="py-3 px-4 align-middle text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatMoney(job.totalPrice, shop.currency)}
                      </td>

                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void onTogglePayment(job)}
                          className={`text-xs font-medium hover:underline cursor-pointer ${
                            job.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {job.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'} · {job.paymentMethod.toUpperCase()}
                        </button>
                      </td>

                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <span className={`text-xs font-medium ${getStatusTextClass(job.status)}`}>
                          {STATUS_LABEL[job.status]}
                        </span>
                      </td>

                      <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {nextAction && (
                            <button
                              type="button"
                              onClick={() => void onUpdateStatus(job, nextAction.next)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-md hover:bg-[#eab308] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {nextAction.label}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectJob(job)}
                            aria-label={`Open ${job.tokenNumber}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(job)}
                            aria-label={`Delete ${job.tokenNumber}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Walk-In Counter Job Modal */}
      {walkInOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="walkin-modal-title"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-4">
              <h2 id="walkin-modal-title" className="text-lg font-semibold text-slate-900">
                Add walk-in print job
              </h2>
              <button
                type="button"
                onClick={() => setWalkInOpen(false)}
                aria-label="Close modal"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Customer name</label>
                <input
                  type="text"
                  value={walkName}
                  onChange={(e) => setWalkName(e.target.value)}
                  maxLength={FIELD_LIMITS.customerNameMax}
                  placeholder="e.g. Ramesh"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Document name</label>
                <input
                  type="text"
                  value={walkFile}
                  onChange={(e) => setWalkFile(e.target.value)}
                  maxLength={FIELD_LIMITS.fileNameMax}
                  placeholder="e.g. WhatsApp Invoice.pdf"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Pages</label>
                <input
                  type="number"
                  min={1}
                  max={FIELD_LIMITS.pageCountMax}
                  value={walkPages}
                  onChange={(e) => setWalkPages(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={FIELD_LIMITS.copiesMax}
                  value={walkCopies}
                  onChange={(e) => setWalkCopies(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Color mode</label>
                <select
                  value={shop.colorEnabled ? walkColor : 'bw'}
                  disabled={!shop.colorEnabled}
                  onChange={(e) => setWalkColor(e.target.value as ColorMode)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="bw">Black &amp; White</option>
                  {shop.colorEnabled && <option value="color">Color</option>}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Sides</label>
                <select
                  value={shop.duplexEnabled ? walkSides : 'single'}
                  disabled={!shop.duplexEnabled}
                  onChange={(e) => setWalkSides(e.target.value as PrintSides)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="single">Single-sided</option>
                  {shop.duplexEnabled && <option value="duplex">Double-sided</option>}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Paper size</label>
                <select
                  value={
                    (walkPaper === 'A3' && !shop.a3Enabled) || (walkPaper === 'Legal' && !shop.legalEnabled)
                      ? 'A4'
                      : walkPaper
                  }
                  disabled={!shop.a3Enabled && !shop.legalEnabled}
                  onChange={(e) => setWalkPaper(e.target.value as PaperSize)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
                >
                  <option value="A4">A4</option>
                  {shop.a3Enabled && <option value="A3">A3</option>}
                  {shop.legalEnabled && <option value="Legal">Legal</option>}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Finishing</label>
                <select
                  value={walkFinishing}
                  onChange={(e) => setWalkFinishing(e.target.value as FinishingOption)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="none">No binding</option>
                  <option value="staple">Corner staple</option>
                  {shop.bindingEnabled && <option value="spiral">Spiral binding</option>}
                  {shop.bindingEnabled && <option value="softbind">Soft cover binding</option>}
                  {shop.laminationEnabled && <option value="laminate">Lamination</option>}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={walkPaid}
                  onChange={(e) => setWalkPaid(e.target.checked)}
                  className="rounded border-neutral-300 accent-[#111111]"
                />
                Already paid
              </label>
              <select
                value={walkPayMethod}
                onChange={(e) => setWalkPayMethod(e.target.value as PaymentMethod)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Note (optional)</label>
              <input
                type="text"
                value={walkNotes}
                onChange={(e) => setWalkNotes(e.target.value)}
                maxLength={FIELD_LIMITS.notesMax}
                placeholder="Urgent, collect in 10 mins"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Calculated total</p>
                <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatMoney(walkPrice.totalPrice, shop.currency)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWalkInOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={walkSaving}
                  onClick={() => void handleCreateWalkIn()}
                  className="px-4 py-2 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] cursor-pointer disabled:opacity-50"
                >
                  {walkSaving ? 'Adding…' : 'Add to Queue'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-job-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="space-y-1.5">
              <h2 id="delete-job-title" className="text-lg font-semibold text-slate-900">
                Delete order {pendingDelete.tokenNumber}?
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                This removes <strong>{pendingDelete.fileName}</strong> from your shop queue.
                {pendingDelete.driveLink
                  ? ' The saved copy in Google Drive will NOT be deleted.'
                  : ''}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await onDeleteJob(pendingDelete);
                    setPendingDelete(null);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
