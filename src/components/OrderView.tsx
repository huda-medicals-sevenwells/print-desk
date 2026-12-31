import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { PDFDocument } from 'pdf-lib';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import { FileText, Minus, Plus, Upload, X } from 'lucide-react';
import {
  auth,
  clearDriveAccessToken,
  db,
  ensureDriveAccessToken,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  DEFAULT_SHOP_ID,
  DEFAULT_UPI_ID,
  FIELD_LIMITS,
  FINISHING_LABEL,
  OWNER_EMAIL,
  STATIC_UPI_QR_IMAGE,
  type ColorMode,
  type FileKind,
  type FinishingOption,
  type PageOrientation,
  type PaperSize,
  type PaymentMethod,
  type PrintJob,
  type PrintSides,
  type ShopConfig,
} from '../types';
import {
  buildUpiUri,
  calculateJobPrice,
  detectFileKind,
  formatMoney,
  generateJobId,
  generatePickupOtp,
  generateTokenNumber,
  parsePageRange,
  sanitizeExternalUrl,
} from '../lib/pricing';
import { cacheLocalJobFile } from '../lib/localFileCache';
import { DriveAuthError, uploadFileToDrive } from '../lib/googleDrive';
import heroImage from '../assets/images/print_shop_hero_1798455108976.jpg';
import stackImage from '../assets/images/paper_stack_closeup_1798455110315.jpg';
import qrStandImage from '../assets/images/counter_qr_stand_1798455111732.jpg';

interface OrderViewProps {
  shop: ShopConfig;
  userUid: string | null;
  userDisplayName: string;
  onRequireSignIn: () => Promise<void>;
  onJobCreated: (job: PrintJob) => void;
  onOpenPoster: () => void;
}

const ACCEPTED_TYPES = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.txt';
const HERO_IMAGE = heroImage;
const STACK_IMAGE = stackImage;
const QR_STAND_IMAGE = qrStandImage;

export function OrderView({
  shop,
  userUid,
  userDisplayName,
  onRequireSignIn,
  onJobCreated,
  onOpenPoster,
}: OrderViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [fileName, setFileName] = useState('');
  const [fileType, setFileType] = useState<FileKind>('pdf');
  const [driveLink, setDriveLink] = useState('');
  const [pageCount, setPageCount] = useState(1);
  const [detectingPages, setDetectingPages] = useState(false);

  const [pageRange, setPageRange] = useState('All');
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>('bw');
  const [sides, setSides] = useState<PrintSides>('single');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [orientation, setOrientation] = useState<PageOrientation>('portrait');
  const [finishing, setFinishing] = useState<FinishingOption>('none');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [customerName, setCustomerName] = useState(userDisplayName || '');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (userDisplayName && !customerName) {
      setCustomerName(userDisplayName.slice(0, FIELD_LIMITS.customerNameMax));
    }
  }, [userDisplayName, customerName]);

  useEffect(() => {
    if (!shop.colorEnabled && colorMode === 'color') setColorMode('bw');
    if (!shop.duplexEnabled && sides === 'duplex') setSides('single');
    if (paperSize === 'A3' && !shop.a3Enabled) setPaperSize('A4');
    if (paperSize === 'Legal' && !shop.legalEnabled) setPaperSize('A4');
    if ((finishing === 'spiral' || finishing === 'softbind') && !shop.bindingEnabled) setFinishing('none');
    if (finishing === 'laminate' && !shop.laminationEnabled) setFinishing('none');
  }, [shop, colorMode, sides, paperSize, finishing]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const parsedRange = useMemo(() => parsePageRange(pageRange, pageCount), [pageRange, pageCount]);

  const pricing = useMemo(
    () =>
      calculateJobPrice({
        shop,
        effectivePages: parsedRange.effectivePages,
        copies,
        colorMode,
        sides,
        paperSize,
        finishing,
      }),
    [shop, parsedRange.effectivePages, copies, colorMode, sides, paperSize, finishing],
  );

  const handleFilePicked = async (file: File) => {
    setErrorMsg('');
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('File exceeds the 15 MB upload limit. Share a cloud link instead.');
      return;
    }

    const kind = detectFileKind(file.name, file.type);
    setSelectedFile(file);
    setFileName(file.name.slice(0, FIELD_LIMITS.fileNameMax));
    setFileType(kind);
    setPageRange('All');

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (kind === 'image') {
      setPreviewUrl(URL.createObjectURL(file));
      setPageCount(1);
      return;
    }
    setPreviewUrl('');

    if (kind === 'pdf') {
      setDetectingPages(true);
      try {
        const buffer = await file.arrayBuffer();
        const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
        const count = Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, pdf.getPageCount()));
        setPageCount(count);
      } catch {
        setPageCount(1);
      } finally {
        setDetectingPages(false);
      }
      return;
    }

    setPageCount(1);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFilePicked(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFilePicked(file);
  };

  const clearFile = () => {
    setSelectedFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setFileName('');
    setPageCount(1);
    setPageRange('All');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async () => {
    setErrorMsg('');
    if (!shop.isOpen) {
      setErrorMsg('The shop counter is currently paused. Please check back shortly.');
      return;
    }
    if (!selectedFile && !driveLink.trim() && !fileName.trim()) {
      setErrorMsg('Upload a document, paste a share link, or enter a document name.');
      return;
    }
    if (!parsedRange.valid) {
      setErrorMsg(parsedRange.error || 'Enter a valid page range.');
      return;
    }

    const safeDrive = driveLink.trim() ? sanitizeExternalUrl(driveLink) : '';
    if (driveLink.trim() && !safeDrive) {
      setErrorMsg('Please enter a valid http:// or https:// document link.');
      return;
    }

    if (!userUid) {
      await onRequireSignIn();
      return;
    }

    const finalCustomerName = (customerName.trim() || userDisplayName || 'Customer').slice(
      0,
      FIELD_LIMITS.customerNameMax,
    );
    const finalFileName = (fileName.trim() || selectedFile?.name || 'Counter Print Document').slice(
      0,
      FIELD_LIMITS.fileNameMax,
    );

    setSubmitting(true);
    try {
      const jobId = generateJobId();
      const tokenNumber = generateTokenNumber();
      let finalDriveLink = safeDrive;
      const uploadedFileId = '';
      if (selectedFile) {
        const currentUser = auth.currentUser;
        if (!currentUser) {
          throw new Error('Please sign in again before uploading your file.');
        }
        const runUpload = async (token: string) =>
          uploadFileToDrive({
            accessToken: token,
            file: selectedFile,
            tokenNumber,
            shareWithEmail: OWNER_EMAIL,
            uploaderEmail: currentUser.email || '',
          });

        try {
          let accessToken = await ensureDriveAccessToken();
          let uploadResult;
          try {
            uploadResult = await runUpload(accessToken);
          } catch (uploadErr) {
            if (uploadErr instanceof DriveAuthError) {
              clearDriveAccessToken();
              accessToken = await ensureDriveAccessToken();
              uploadResult = await runUpload(accessToken);
            } else {
              throw uploadErr;
            }
          }
          finalDriveLink = uploadResult.driveLink;
          cacheLocalJobFile(jobId, selectedFile);
        } catch (uploadErr) {
          if (uploadErr instanceof DriveAuthError) {
            clearDriveAccessToken();
          }
          throw uploadErr;
        }
      }
      const jobData: Omit<PrintJob, 'createdAt' | 'updatedAt'> = {
        jobId,
        shopId: DEFAULT_SHOP_ID,
        tokenNumber,
        pickupOtp: generatePickupOtp(),
        customerId: userUid,
        customerName: finalCustomerName,
        fileName: finalFileName,
        fileType: selectedFile ? fileType : 'walkin',
        fileId: uploadedFileId,
        driveLink: finalDriveLink,
        fileSizeKb: selectedFile ? Math.round(selectedFile.size / 1024) : 0,
        pageCount: Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, Math.floor(pageCount))),
        pageRange: parsedRange.normalized.slice(0, FIELD_LIMITS.pageRangeMax),
        effectivePages: parsedRange.effectivePages,
        copies: Math.max(1, Math.min(FIELD_LIMITS.copiesMax, Math.floor(copies))),
        colorMode,
        sides,
        paperSize,
        orientation,
        finishing,
        notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
        unitRate: pricing.unitRate,
        finishingCost: pricing.finishingCost,
        totalPrice: pricing.totalPrice,
        paymentMethod,
        paymentStatus: 'unpaid',
        status: 'queued',
        source: 'qr',
      };

      const jobRef = doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', jobId);
      try {
        await setDoc(jobRef, {
          ...jobData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `shops/${DEFAULT_SHOP_ID}/jobs/${jobId}`);
      }

      onJobCreated({
        ...jobData,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      clearFile();
      setDriveLink('');
      setNotes('');
      setCopies(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit print job.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-12">
      {/* Compact Hero Heading */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            {shop.name} · {shop.hours} · {shop.isOpen ? 'Accepting Orders' : 'Temporarily Paused'}
          </p>
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-slate-900 leading-[1.12]">
            Upload your file, choose print settings, collect with OTP.
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenPoster}
          className="self-start md:self-auto text-sm font-semibold text-[#111111] underline decoration-[#facc15] decoration-2 underline-offset-4 hover:decoration-[#111111] whitespace-nowrap shrink-0 cursor-pointer"
        >
          View counter QR poster &amp; rates
        </button>
      </section>

      {/* Main 2-Column Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Upload + Configuration */}
        <div className="lg:col-span-8 space-y-8">
          {/* 01. Upload Document */}
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">01. Upload document</h2>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`bg-white border border-dashed rounded-xl p-6 transition-colors ${
                dragging ? 'border-[#111111] bg-[#fefce8]' : 'border-neutral-300'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_TYPES}
                onChange={handleInputChange}
                className="sr-only"
                id="print-file-input"
              />

              {!selectedFile ? (
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-slate-900">
                        Drop PDF, image, DOCX, or text file here
                      </p>
                      <p className="text-xs text-slate-500">
                        PDF page count is detected automatically. Files are saved permanently in Google Drive (never auto-deleted) and shared with the shop for printing.
                      </p>
                    </div>
                  </div>
                  <label
                    htmlFor="print-file-input"
                    className="px-4 py-2 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Choose File
                  </label>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={fileName}
                        className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{fileName}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {fileType.toUpperCase()} · {Math.max(1, Math.round(selectedFile.size / 1024))} KB ·{' '}
                        {detectingPages ? 'Counting pages…' : `${pageCount} ${pageCount === 1 ? 'page' : 'pages'} detected`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearFile}
                    aria-label="Remove file"
                    className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="drive-link-input" className="block text-xs font-medium text-slate-700">
                  Or paste cloud link (optional, for files over 15 MB)
                </label>
                <input
                  id="drive-link-input"
                  type="url"
                  value={driveLink}
                  onChange={(e) => setDriveLink(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  maxLength={FIELD_LIMITS.driveLinkMax}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="manual-filename-input" className="block text-xs font-medium text-slate-700">
                  Document label
                </label>
                <input
                  id="manual-filename-input"
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="e.g. Semester Assignment PDF"
                  maxLength={FIELD_LIMITS.fileNameMax}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
                />
              </div>
            </div>
          </div>

          {/* 02. Print Preferences */}
          <div className="space-y-5 pt-6 border-t border-slate-200">
            <h2 className="text-lg font-semibold text-slate-900">02. Print settings</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {/* Color Mode */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">Color mode</span>
                {shop.colorEnabled ? (
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                    {([
                      { value: 'bw', label: 'Black & White' },
                      { value: 'color', label: 'Color' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setColorMode(opt.value)}
                        className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          colorMode === opt.value
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-800 flex items-center justify-between gap-2">
                    <span className="font-medium">Black &amp; White</span>
                    <span className="text-xs text-slate-500">Color unavailable</span>
                  </div>
                )}
              </div>

              {/* Sides */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">Print sides</span>
                {shop.duplexEnabled ? (
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                    {([
                      { value: 'single', label: 'Single-sided' },
                      { value: 'duplex', label: 'Double-sided' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSides(opt.value)}
                        className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          sides === opt.value
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-800 font-medium">
                    Single-sided
                  </div>
                )}
              </div>

              {/* Paper Size */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">Paper size</span>
                {shop.a3Enabled || shop.legalEnabled ? (
                  <div className={`grid gap-1 p-1 bg-slate-200/70 rounded-lg ${shop.a3Enabled && shop.legalEnabled ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {(['A4', ...(shop.a3Enabled ? ['A3'] : []), ...(shop.legalEnabled ? ['Legal'] : [])] as PaperSize[]).map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setPaperSize(size)}
                        className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          paperSize === size
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 text-sm bg-slate-100 border border-slate-200 rounded-lg text-slate-800 flex items-center justify-between gap-2">
                    <span className="font-medium">A4 Standard</span>
                    <span className="text-xs text-slate-500">Only size available</span>
                  </div>
                )}
              </div>

              {/* Orientation */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-700">Orientation</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                  {([
                    { value: 'portrait', label: 'Portrait' },
                    { value: 'landscape', label: 'Landscape' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setOrientation(opt.value)}
                      className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        orientation === opt.value
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Page count */}
              <div className="space-y-1.5">
                <label htmlFor="page-count-input" className="block text-xs font-medium text-slate-700">
                  Total pages
                </label>
                <input
                  id="page-count-input"
                  type="number"
                  min={1}
                  max={FIELD_LIMITS.pageCountMax}
                  value={pageCount}
                  onChange={(e) => {
                    const next = Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, Number(e.target.value) || 1));
                    setPageCount(next);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
                />
              </div>

              {/* Page range */}
              <div className="space-y-1.5">
                <label htmlFor="page-range-input" className="block text-xs font-medium text-slate-700">
                  Page range
                </label>
                <input
                  id="page-range-input"
                  type="text"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  maxLength={FIELD_LIMITS.pageRangeMax}
                  placeholder="All or 1-4, 7"
                  className={`w-full px-3.5 py-2.5 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 ${
                    parsedRange.valid ? 'border-neutral-300 focus:border-[#111111]' : 'border-red-400 focus:border-red-500'
                  }`}
                />
                {!parsedRange.valid && (
                  <p className="text-xs text-red-700">{parsedRange.error}</p>
                )}
              </div>

              {/* Copies stepper */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-700">Copies</span>
                <div className="flex items-center justify-between bg-white border border-neutral-300 rounded-lg p-1">
                  <button
                    type="button"
                    aria-label="Decrease copies"
                    onClick={() => setCopies((c) => Math.max(1, c - 1))}
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-neutral-100 rounded-md cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                    {copies}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase copies"
                    onClick={() => setCopies((c) => Math.min(FIELD_LIMITS.copiesMax, c + 1))}
                    className="w-9 h-8 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-neutral-100 rounded-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="finishing-select" className="block text-xs font-medium text-slate-700">
                  Finishing
                </label>
                <select
                  id="finishing-select"
                  value={finishing}
                  onChange={(e) => setFinishing(e.target.value as FinishingOption)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
                >
                  <option value="none">No binding ({formatMoney(0, shop.currency)})</option>
                  <option value="staple">Corner staple ({formatMoney(0, shop.currency)})</option>
                  {shop.bindingEnabled && (
                    <>
                      <option value="spiral">Spiral binding (+{formatMoney(shop.spiralBindRate, shop.currency)} / copy)</option>
                      <option value="softbind">Soft cover binding (+{formatMoney(shop.softBindRate, shop.currency)} / copy)</option>
                    </>
                  )}
                  {shop.laminationEnabled && (
                    <option value="laminate">Lamination (+{formatMoney(shop.laminationRate, shop.currency)} / sheet)</option>
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="customer-name-input" className="block text-xs font-medium text-slate-700">
                  Your name (for counter callout)
                </label>
                <input
                  id="customer-name-input"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  maxLength={FIELD_LIMITS.customerNameMax}
                  placeholder="e.g. Aarav K."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="notes-input" className="block text-xs font-medium text-slate-700">
                Special instructions (optional)
              </label>
              <textarea
                id="notes-input"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={FIELD_LIMITS.notesMax}
                placeholder="e.g. Print page 1 in color, thick cover sheet, wait until I arrive."
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#facc15]/60 focus:border-[#111111] resize-none"
              />
            </div>
          </div>
        </div>

        {/* Right: Sticky Print Ticket Summary */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-[#111111] text-white border border-neutral-800 rounded-xl p-6 space-y-5">
          <div className="space-y-1 border-b border-neutral-800 pb-4">
            <p className="text-xs font-medium text-neutral-400">Order Summary</p>
            <p className="text-3xl font-semibold text-[#facc15] font-mono tabular-nums tracking-tight">
              {formatMoney(pricing.totalPrice, shop.currency)}
            </p>
          </div>

          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-400">Selected pages</dt>
              <dd className="text-white font-mono tabular-nums">
                {parsedRange.effectivePages} × {copies} {copies === 1 ? 'copy' : 'copies'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-400">Sheets billed ({sides === 'duplex' ? 'double' : 'single'})</dt>
              <dd className="text-white font-mono tabular-nums">
                {pricing.sheetsNeeded} × {formatMoney(pricing.unitRate, shop.currency)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-400">Print subtotal</dt>
              <dd className="text-white font-mono tabular-nums">
                {formatMoney(pricing.printSubtotal, shop.currency)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-400">{FINISHING_LABEL[finishing]}</dt>
              <dd className="text-white font-mono tabular-nums">
                {formatMoney(pricing.finishingCost, shop.currency)}
              </dd>
            </div>
            {pricing.minChargeAdjustment > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-neutral-400">Min order fee ({formatMoney(shop.minOrderCharge, shop.currency)} min)</dt>
                <dd className="text-[#facc15] font-mono tabular-nums">
                  +{formatMoney(pricing.minChargeAdjustment, shop.currency)}
                </dd>
              </div>
            )}
          </dl>

          <div className="space-y-2 pt-4 border-t border-neutral-800">
            <span className="block text-xs font-medium text-neutral-300">Payment preference</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-neutral-900 rounded-lg">
              {([
                { value: 'upi', label: 'UPI at Pickup' },
                { value: 'cash', label: 'Cash at Counter' },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPaymentMethod(opt.value)}
                  className={`px-2.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    paymentMethod === opt.value
                      ? 'bg-[#facc15] text-[#111111]'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'upi' && shop.upiId.trim() && pricing.totalPrice > 0 && (
            <div className="flex items-center justify-between gap-3 pt-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-medium text-white">UPI Scan &amp; Pay</p>
                <p className="text-xs text-neutral-400 break-all">{shop.upiId}</p>
              </div>
              <div className="bg-white rounded-lg p-1 shrink-0">
                {shop.upiId.trim() === DEFAULT_UPI_ID ? (
                  <img
                    src={STATIC_UPI_QR_IMAGE}
                    alt="Huda Medicals UPI QR code"
                    className="w-[72px] h-[72px] object-contain"
                  />
                ) : (
                  <QRCodeSVG
                    value={buildUpiUri(shop.upiId, shop.name, pricing.totalPrice, 'Print Order')}
                    size={64}
                    level="M"
                  />
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-200 bg-red-950/80 border border-red-800 rounded-lg px-3 py-2 leading-relaxed">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={submitting || !shop.isOpen}
            onClick={handleSubmit}
            className="w-full py-3 px-4 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
          >
            {submitting
              ? 'Sending to shop…'
              : userUid
                ? 'Submit Print Job'
                : 'Sign In & Submit Job'}
          </button>

          <p className="text-xs text-neutral-400 leading-relaxed">
            {userUid
              ? 'You will receive a pickup token and 4-digit OTP immediately after submission.'
              : 'Sign in with Google once to send jobs to the counter queue and track live status.'}
          </p>
        </aside>
      </section>

      {/* Subtle Editorial Showcase Strip */}
      <section className="pt-8 border-t border-slate-200 space-y-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold text-slate-900">How counter pickup works</h2>
          <span className="text-xs text-slate-500">Zero app install required</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
              <img
                src={QR_STAND_IMAGE}
                alt="Tabletop QR code stand at the print shop counter"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 space-y-1.5">
              <p className="text-xs font-medium text-slate-500">01 · Scan at Counter</p>
              <h3 className="text-base font-semibold text-slate-900">Open directly from any phone</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Customers scan your printed standee QR to reach this upload page in seconds.
              </p>
            </div>
          </article>

          <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
              <img
                src={STACK_IMAGE}
                alt="Printed reports and color documents ready for finishing"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 space-y-1.5">
              <p className="text-xs font-medium text-slate-500">02 · Exact Quote Upfront</p>
              <h3 className="text-base font-semibold text-slate-900">Transparent per-page pricing</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Page count, duplex savings, color rate, and binding fees calculate live before sending.
              </p>
            </div>
          </article>

          <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
              <img
                src={HERO_IMAGE}
                alt="Modern print shop workstation and laser printer"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 space-y-1.5">
              <p className="text-xs font-medium text-slate-500">03 · Verify &amp; Collect</p>
              <h3 className="text-base font-semibold text-slate-900">Fast token &amp; OTP handover</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Staff prints straight from the live queue and releases sheets when your OTP matches.
              </p>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
