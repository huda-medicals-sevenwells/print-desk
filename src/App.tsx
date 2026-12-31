import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  clearDriveAccessToken,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogleDrive,
} from './firebase';
import {
  DEFAULT_SHOP_CONFIG,
  DEFAULT_SHOP_ID,
  OWNER_EMAIL,
  type AppView,
  type JobStatus,
  type PrintJob,
  type ShopConfig,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OrderView } from './components/OrderView';
import { MyJobsView } from './components/MyJobsView';
import { ShopQueueView } from './components/ShopQueueView';
import { QrPosterView } from './components/QrPosterView';
import { JobReceiptModal } from './components/JobReceiptModal';
import { PrintPreviewModal } from './components/PrintPreviewModal';

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'order';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'my-jobs' || param === 'queue' || param === 'poster' || param === 'order') {
    return param;
  }
  return 'order';
}

function PrintDeskApp() {
  const [view, setView] = useState<AppView>(getInitialView);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [shop, setShop] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [shopExists, setShopExists] = useState(false);

  const [myJobs, setMyJobs] = useState<PrintJob[]>([]);
  const [myJobsLoading, setMyJobsLoading] = useState(false);

  const [queueJobs, setQueueJobs] = useState<PrintJob[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);

  const [receiptJob, setReceiptJob] = useState<PrintJob | null>(null);
  const [previewJob, setPreviewJob] = useState<PrintJob | null>(null);
  const [toast, setToast] = useState<string>('');

  const isAdmin = Boolean(
    user && user.emailVerified && user.email === OWNER_EMAIL,
  );

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load shop config once on mount and auto-initialize if owner signs in for first time
  useEffect(() => {
    let active = true;
    const loadShop = async () => {
      const shopRef = doc(db, 'shops', DEFAULT_SHOP_ID);
      try {
        const snap = await getDoc(shopRef);
        if (!active) return;
        if (snap.exists()) {
          setShop({ ...DEFAULT_SHOP_CONFIG, ...(snap.data() as Partial<ShopConfig>) });
          setShopExists(true);
        } else {
          setShopExists(false);
        }
      } catch {
        // Keep default shop rates if offline or unreadable
      }
    };
    void loadShop();
    return () => {
      active = false;
    };
  }, [user?.uid]);

  // Ensure default shop document exists once owner logs in
  useEffect(() => {
    if (!authReady || !isAdmin || !user || shopExists) return;
    const bootstrapShop = async () => {
      const shopRef = doc(db, 'shops', DEFAULT_SHOP_ID);
      try {
        const snap = await getDoc(shopRef);
        if (snap.exists()) {
          setShop({ ...DEFAULT_SHOP_CONFIG, ...(snap.data() as Partial<ShopConfig>) });
          setShopExists(true);
          return;
        }
        const initial: Omit<ShopConfig, 'createdAt' | 'updatedAt'> = {
          ...DEFAULT_SHOP_CONFIG,
          ownerId: user.uid,
        };
        await setDoc(shopRef, {
          ...initial,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setShop(initial);
        setShopExists(true);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `shops/${DEFAULT_SHOP_ID}`);
      }
    };
    void bootstrapShop();
  }, [authReady, isAdmin, user, shopExists]);

  // Subscribe to customer's own jobs when signed in
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setMyJobs([]);
      return;
    }
    setMyJobsLoading(true);
    const jobsPath = `shops/${DEFAULT_SHOP_ID}/jobs`;
    const q = query(
      collection(db, 'shops', DEFAULT_SHOP_ID, 'jobs'),
      where('customerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PrintJob);
        setMyJobs(list);
        setMyJobsLoading(false);
      },
      (err) => {
        setMyJobsLoading(false);
        handleFirestoreError(err, OperationType.LIST, jobsPath);
      },
    );
    return unsub;
  }, [authReady, user]);

  // Subscribe to full shop queue when owner is signed in
  useEffect(() => {
    if (!authReady || !isAdmin) {
      setQueueJobs([]);
      return;
    }
    setQueueLoading(true);
    const jobsPath = `shops/${DEFAULT_SHOP_ID}/jobs`;
    const q = query(
      collection(db, 'shops', DEFAULT_SHOP_ID, 'jobs'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PrintJob);
        setQueueJobs(list);
        setQueueLoading(false);
        setPreviewJob((curr) =>
          curr ? list.find((item) => item.jobId === curr.jobId) || curr : null,
        );
      },
      (err) => {
        setQueueLoading(false);
        handleFirestoreError(err, OperationType.LIST, jobsPath);
      },
    );
    return unsub;
  }, [authReady, isAdmin]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogleDrive();
      notify('Signed in with Google Drive ready.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      if (!msg.includes('popup-closed-by-user')) {
        notify('Could not sign in with Google. Please try again.');
      }
    }
  };

  const handleSignOut = async () => {
    clearDriveAccessToken();
    await signOut(auth);
    setView('order');
    notify('Signed out.');
  };

  const handleUpdateJobStatus = async (job: PrintJob, nextStatus: JobStatus) => {
    const jobRef = doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', job.jobId);
    try {
      await updateDoc(jobRef, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      notify(`${job.tokenNumber} marked ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${DEFAULT_SHOP_ID}/jobs/${job.jobId}`);
    }
  };

  const handleTogglePayment = async (job: PrintJob) => {
    const nextPayment = job.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    const jobRef = doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', job.jobId);
    try {
      await updateDoc(jobRef, {
        paymentStatus: nextPayment,
        updatedAt: serverTimestamp(),
      });
      notify(`${job.tokenNumber} marked ${nextPayment}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${DEFAULT_SHOP_ID}/jobs/${job.jobId}`);
    }
  };

  const handleDeleteJob = async (job: PrintJob) => {
    const jobRef = doc(db, 'shops', DEFAULT_SHOP_ID, 'jobs', job.jobId);
    try {
      await deleteDoc(jobRef);
      if (job.fileId && auth.currentUser) {
        void auth.currentUser.getIdToken().then((token) =>
          fetch(`/api/files/${encodeURIComponent(job.fileId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }),
        ).catch(() => {
          // Non-blocking cleanup
        });
      }
      if (previewJob?.jobId === job.jobId) setPreviewJob(null);
      notify(`Deleted ${job.tokenNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${DEFAULT_SHOP_ID}/jobs/${job.jobId}`);
    }
  };

  const navItems: { id: AppView; label: string }[] = [
    { id: 'order', label: 'Order Print' },
    { id: 'my-jobs', label: 'My Jobs' },
    { id: 'queue', label: 'Shop Queue' },
    { id: 'poster', label: 'QR Poster' },
  ];

  const handleNavClick = (next: AppView) => {
    setView(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', next);
      window.history.replaceState({}, '', url.toString());
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f6f2] text-[#111111]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="no-print sticky top-0 z-40 bg-[#111111] text-white border-b-2 border-[#facc15]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => handleNavClick('order')}
            className="font-display text-lg font-bold tracking-tight text-[#facc15] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Huda Medicals
          </button>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-300" aria-label="Primary">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-[#facc15] border-[#facc15]'
                      : 'border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 text-xs font-semibold text-white bg-neutral-800 border border-neutral-700 rounded-lg hover:bg-neutral-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="px-4 py-2 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Compact mobile nav bar */}
        <nav className="md:hidden flex items-center gap-1 px-4 pb-2 overflow-x-auto" aria-label="Mobile navigation">
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-[#facc15] text-[#111111]' : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-8 md:py-10">
        {view === 'order' && (
          <OrderView
            shop={shop}
            userUid={user?.uid || null}
            userDisplayName={user?.displayName || ''}
            onRequireSignIn={handleSignIn}
            onJobCreated={(job) => {
              setReceiptJob(job);
              notify(`Order ${job.tokenNumber} sent to counter queue.`);
            }}
            onOpenPoster={() => handleNavClick('poster')}
          />
        )}

        {view === 'my-jobs' && (
          <MyJobsView
            jobs={myJobs}
            shop={shop}
            loading={myJobsLoading}
            userUid={user?.uid || null}
            onRequireSignIn={handleSignIn}
            onStartOrder={() => handleNavClick('order')}
            onOpenReceipt={(job) => setReceiptJob(job)}
            onCancelJob={(job) => handleUpdateJobStatus(job, 'cancelled')}
          />
        )}

        {view === 'queue' && (
          <ShopQueueView
            jobs={queueJobs}
            shop={shop}
            loading={queueLoading}
            userUid={user?.uid || null}
            userEmail={user?.email || null}
            isAdmin={isAdmin}
            onRequireSignIn={handleSignIn}
            onSelectJob={(job) => setPreviewJob(job)}
            onUpdateStatus={handleUpdateJobStatus}
            onTogglePayment={handleTogglePayment}
            onDeleteJob={handleDeleteJob}
            onOpenSettings={() => handleNavClick('poster')}
            onNotify={notify}
          />
        )}

        {view === 'poster' && (
          <QrPosterView
            shop={shop}
            shopExists={shopExists}
            userUid={user?.uid || null}
            isAdmin={isAdmin}
            onRequireSignIn={handleSignIn}
            onShopUpdated={(next) => {
              setShop(next);
              setShopExists(true);
            }}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="no-print border-t border-neutral-800 bg-[#111111] text-neutral-300">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <span>{shop.name} · {shop.address}</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-neutral-400">{shop.hours}</span>
            {shop.phone && (
              <>
                <span aria-hidden="true" className="text-neutral-600">·</span>
                <a
                  href={`tel:${shop.phone.replace(/[^0-9+]/g, '')}`}
                  className="text-white hover:text-[#facc15] font-medium tabular-nums"
                >
                  {shop.phone}
                </a>
              </>
            )}
            {shop.website && (
              <>
                <span aria-hidden="true" className="text-neutral-600">·</span>
                <a
                  href={shop.website.startsWith('http') ? shop.website : `https://${shop.website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#facc15] hover:underline font-medium"
                >
                  Visit Website
                </a>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Modals */}
      {receiptJob && (
        <JobReceiptModal
          job={receiptJob}
          shop={shop}
          onClose={() => setReceiptJob(null)}
          onTrackJobs={
            view === 'order'
              ? () => {
                  setReceiptJob(null);
                  handleNavClick('my-jobs');
                }
              : undefined
          }
        />
      )}

      {previewJob && (
        <PrintPreviewModal
          job={previewJob}
          shop={shop}
          isAdmin={isAdmin}
          onClose={() => setPreviewJob(null)}
          onUpdateStatus={handleUpdateJobStatus}
          onTogglePayment={handleTogglePayment}
        />
      )}

      {/* Subtle Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 right-5 z-50 bg-[#111111] text-[#facc15] border border-[#facc15]/40 text-xs font-semibold px-4 py-2.5 rounded-lg shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PrintDeskApp />
    </ErrorBoundary>
  );
}
