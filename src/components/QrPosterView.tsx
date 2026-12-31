import { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Printer } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_SHOP_ID,
  DEFAULT_UPI_ID,
  FIELD_LIMITS,
  OWNER_EMAIL,
  STATIC_UPI_QR_IMAGE,
  type CurrencyCode,
  type ShopConfig,
} from '../types';
import { formatMoney } from '../lib/pricing';

interface QrPosterViewProps {
  shop: ShopConfig;
  shopExists: boolean;
  userUid: string | null;
  isAdmin: boolean;
  onRequireSignIn: () => Promise<void>;
  onShopUpdated: (next: ShopConfig) => void;
  onNotify: (msg: string) => void;
}

export function QrPosterView({
  shop,
  shopExists,
  userUid,
  isAdmin,
  onRequireSignIn,
  onShopUpdated,
  onNotify,
}: QrPosterViewProps) {
  const [form, setForm] = useState<ShopConfig>(shop);
  const [saving, setSaving] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    setForm(shop);
  }, [shop]);

  const orderUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}?view=order`
    : 'https://huda-medicals-sevenwells.github.io/?view=order';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(orderUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSave = async () => {
    if (!userUid || !isAdmin) return;
    setSaving(true);
    try {
      const cleaned: Omit<ShopConfig, 'createdAt' | 'updatedAt'> = {
        shopId: DEFAULT_SHOP_ID,
        ownerId: shopExists && shop.ownerId ? shop.ownerId : userUid,
        name: (form.name.trim() || 'Huda Medicals (Seven Wells)').slice(0, FIELD_LIMITS.shopNameMax),
        tagline: form.tagline.trim().slice(0, FIELD_LIMITS.taglineMax),
        address: form.address.trim().slice(0, FIELD_LIMITS.addressMax),
        hours: form.hours.trim().slice(0, FIELD_LIMITS.hoursMax),
        currency: form.currency,
        upiId: form.upiId.trim().slice(0, FIELD_LIMITS.upiIdMax),
        bwSingleRate: Math.max(0, Math.min(1000, Number(form.bwSingleRate) || 0)),
        bwDuplexRate: Math.max(0, Math.min(1000, Number(form.bwDuplexRate) || 0)),
        colorSingleRate: Math.max(0, Math.min(1000, Number(form.colorSingleRate) || 0)),
        colorDuplexRate: Math.max(0, Math.min(1000, Number(form.colorDuplexRate) || 0)),
        spiralBindRate: Math.max(0, Math.min(5000, Number(form.spiralBindRate) || 0)),
        softBindRate: Math.max(0, Math.min(5000, Number(form.softBindRate) || 0)),
        laminationRate: Math.max(0, Math.min(5000, Number(form.laminationRate) || 0)),
        a3Multiplier: Math.max(1, Math.min(10, Number(form.a3Multiplier) || 1)),
        minOrderCharge: Math.max(0, Math.min(1000, Number(form.minOrderCharge) || 0)),
        colorEnabled: Boolean(form.colorEnabled),
        duplexEnabled: Boolean(form.duplexEnabled),
        a3Enabled: Boolean(form.a3Enabled),
        legalEnabled: Boolean(form.legalEnabled),
        bindingEnabled: Boolean(form.bindingEnabled),
        laminationEnabled: Boolean(form.laminationEnabled),
        phone: form.phone.trim().slice(0, FIELD_LIMITS.phoneMax),
        website: form.website.trim().slice(0, FIELD_LIMITS.websiteMax),
        isOpen: Boolean(form.isOpen),
      };

      const shopRef = doc(db, 'shops', DEFAULT_SHOP_ID);
      if (!shopExists) {
        await setDoc(shopRef, {
          ...cleaned,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(shopRef, {
          name: cleaned.name,
          tagline: cleaned.tagline,
          address: cleaned.address,
          hours: cleaned.hours,
          currency: cleaned.currency,
          upiId: cleaned.upiId,
          bwSingleRate: cleaned.bwSingleRate,
          bwDuplexRate: cleaned.bwDuplexRate,
          colorSingleRate: cleaned.colorSingleRate,
          colorDuplexRate: cleaned.colorDuplexRate,
          spiralBindRate: cleaned.spiralBindRate,
          softBindRate: cleaned.softBindRate,
          laminationRate: cleaned.laminationRate,
          a3Multiplier: cleaned.a3Multiplier,
          minOrderCharge: cleaned.minOrderCharge,
          colorEnabled: cleaned.colorEnabled,
          duplexEnabled: cleaned.duplexEnabled,
          a3Enabled: cleaned.a3Enabled,
          legalEnabled: cleaned.legalEnabled,
          bindingEnabled: cleaned.bindingEnabled,
          laminationEnabled: cleaned.laminationEnabled,
          phone: cleaned.phone,
          website: cleaned.website,
          isOpen: cleaned.isOpen,
          updatedAt: serverTimestamp(),
        });
      }
      onShopUpdated(cleaned);
      onNotify('Shop settings and rate card saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `shops/${DEFAULT_SHOP_ID}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold text-slate-900 tracking-tight">Counter QR poster &amp; rates</h1>
          <p className="text-sm text-slate-500">
            Print this A4 standee for your desk so walk-in customers can scan and upload directly.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyUrl}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedUrl ? 'Copied Link' : 'Copy Order Link'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print A4 Poster
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Printable Counter QR Standee */}
        <section className="print-only-area lg:col-span-6 bg-white border-2 border-[#111111] rounded-xl overflow-hidden text-center">
          <div className="bg-[#111111] text-white px-8 py-6 border-b-4 border-[#facc15] space-y-1.5">
            <p className="text-xs font-medium text-[#facc15]">Self-Service Document Printing</p>
            <h2 className="text-3xl font-bold text-white tracking-tight">{form.name}</h2>
            <p className="text-sm text-neutral-300 max-w-sm mx-auto leading-relaxed">
              {form.tagline}
            </p>
          </div>
          <div className="p-8 md:p-10 space-y-6">

          <div className="inline-flex flex-col items-center gap-3 p-6 bg-slate-50 border border-slate-200 rounded-xl">
            <QRCodeSVG value={orderUrl} size={210} level="H" includeMargin={false} />
            <p className="text-sm font-semibold text-slate-900">Scan with phone camera to print</p>
            <p className="text-xs font-mono text-slate-500 break-all max-w-[260px]">{orderUrl}</p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-left pt-4 border-t border-slate-200">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-slate-900">01. Upload</p>
              <p className="text-xs text-slate-500">Send PDF or photo from phone</p>
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-slate-900">02. Configure</p>
              <p className="text-xs text-slate-500">B&amp;W, color, duplex, copies</p>
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-slate-900">03. Collect</p>
              <p className="text-xs text-slate-500">Show your 4-digit pickup OTP</p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 text-left space-y-2">
            <p className="text-xs font-semibold text-slate-900">Current Rate Card (A4)</p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">B&amp;W Single</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {formatMoney(form.bwSingleRate, form.currency)}
                </span>
              </div>
              {form.duplexEnabled && (
                <div className="flex justify-between">
                  <span className="text-slate-600">B&amp;W Double / sheet</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.bwDuplexRate, form.currency)}
                  </span>
                </div>
              )}
              {form.colorEnabled && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Color Single</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.colorSingleRate, form.currency)}
                  </span>
                </div>
              )}
              {form.colorEnabled && form.duplexEnabled && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Color Double / sheet</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.colorDuplexRate, form.currency)}
                  </span>
                </div>
              )}
              {form.bindingEnabled && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Spiral Binding</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.spiralBindRate, form.currency)}
                  </span>
                </div>
              )}
              {form.laminationEnabled && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Lamination</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.laminationRate, form.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-600">Finishing</span>
                <span className="font-medium text-slate-900">
                  {form.bindingEnabled ? 'Staple / Bind' : 'Staple only'}
                </span>
              </div>
              {form.minOrderCharge > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Minimum Order</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatMoney(form.minOrderCharge, form.currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1 text-xs text-slate-500">
            <p>{form.address} · {form.hours}</p>
            {(form.phone || form.website) && (
              <p>
                {form.phone && <span className="tabular-nums">Phone: {form.phone}</span>}
                {form.phone && form.website && <span aria-hidden="true"> · </span>}
                {form.website && (
                  <a
                    href={form.website.startsWith('http') ? form.website : `https://${form.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#111111] underline decoration-[#facc15] decoration-2 underline-offset-2 break-all"
                  >
                    {form.website.replace(/^https?:\/\//, '')}
                  </a>
                )}
              </p>
            )}
          </div>
          </div>
        </section>

        {/* Shop Settings & Rate Editor */}
        <section className="no-print lg:col-span-6 bg-white border border-neutral-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-slate-900">Shop details &amp; pricing</h2>
              <p className="text-xs text-slate-500">
                Changes sync live to the customer order calculator and counter QR poster.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.isOpen}
                onChange={(e) => setForm((prev) => ({ ...prev, isOpen: e.target.checked }))}
                className="rounded border-neutral-300 accent-[#111111]"
              />
              Open for orders
            </label>
          </div>

          {!isAdmin && (
            <div className="bg-[#fefce8] border border-[#facc15]/60 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#111111] leading-relaxed">
                Sign in with the shop owner account ({OWNER_EMAIL}) to edit rates and shop details.
              </p>
              <button
                type="button"
                onClick={onRequireSignIn}
                className="px-3.5 py-2 text-xs font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Owner Sign In
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Shop name</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.name}
                maxLength={FIELD_LIMITS.shopNameMax}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Poster tagline</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.tagline}
                maxLength={FIELD_LIMITS.taglineMax}
                onChange={(e) => setForm((prev) => ({ ...prev, tagline: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Shop address / location</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.address}
                maxLength={FIELD_LIMITS.addressMax}
                onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Hours</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.hours}
                maxLength={FIELD_LIMITS.hoursMax}
                onChange={(e) => setForm((prev) => ({ ...prev, hours: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Currency</label>
              <select
                disabled={!isAdmin}
                value={form.currency}
                onChange={(e) => setForm((prev) => ({ ...prev, currency: e.target.value as CurrencyCode }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">UPI ID (optional)</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.upiId}
                maxLength={FIELD_LIMITS.upiIdMax}
                placeholder="yourshop@upi"
                onChange={(e) => setForm((prev) => ({ ...prev, upiId: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Phone number</label>
              <input
                type="tel"
                disabled={!isAdmin}
                value={form.phone}
                maxLength={FIELD_LIMITS.phoneMax}
                placeholder="9962269992"
                onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Website URL</label>
              <input
                type="url"
                disabled={!isAdmin}
                value={form.website}
                maxLength={FIELD_LIMITS.websiteMax}
                placeholder="https://huda-medicals-sevenwells.github.io/"
                onChange={(e) => setForm((prev) => ({ ...prev, website: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Available services</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {([
                { key: 'duplexEnabled', label: 'Double-sided (Duplex)' },
                { key: 'colorEnabled', label: 'Color printing' },
                { key: 'legalEnabled', label: 'Legal paper' },
                { key: 'a3Enabled', label: 'A3 paper' },
                { key: 'bindingEnabled', label: 'Spiral & soft bind' },
                { key: 'laminationEnabled', label: 'Lamination' },
              ] as const).map((toggle) => (
                <label
                  key={toggle.key}
                  className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={Boolean(form[toggle.key])}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        [toggle.key]: e.target.checked,
                      }))
                    }
                    className="rounded border-neutral-300 accent-[#111111]"
                  />
                  <span>{toggle.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Per-page &amp; finishing rates</h3>
            <div className="grid grid-cols-2 gap-4">
              {([
                { key: 'bwSingleRate', label: 'B&W Single (A4)' },
                { key: 'bwDuplexRate', label: 'B&W Double (A4)' },
                { key: 'minOrderCharge', label: 'Minimum order charge' },
                { key: 'colorSingleRate', label: 'Color Single (A4)' },
                { key: 'colorDuplexRate', label: 'Color Double (A4)' },
                { key: 'spiralBindRate', label: 'Spiral Binding' },
                { key: 'softBindRate', label: 'Soft Binding' },
                { key: 'laminationRate', label: 'Lamination / sheet' },
                { key: 'a3Multiplier', label: 'A3 Multiplier' },
              ] as const).map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">{field.label}</label>
                  <input
                    type="number"
                    step="0.5"
                    min={field.key === 'a3Multiplier' ? 1 : 0}
                    disabled={!isAdmin}
                    value={form[field.key]}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        [field.key]: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-[#111111] focus:ring-2 focus:ring-[#facc15]/60"
                  />
                </div>
              ))}
            </div>
          </div>

          {form.upiId.trim() === DEFAULT_UPI_ID && (
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-slate-900">Verified Shop UPI QR</p>
                <p className="text-xs text-slate-500 break-all">{DEFAULT_UPI_ID}</p>
              </div>
              <img
                src={STATIC_UPI_QR_IMAGE}
                alt="Cleaned Huda Medicals UPI QR code"
                className="w-20 h-20 object-contain border border-slate-200 rounded-lg p-1 bg-white shrink-0"
              />
            </div>
          )}

          {isAdmin && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="w-full py-2.5 px-4 text-sm font-semibold text-[#111111] bg-[#facc15] rounded-lg hover:bg-[#eab308] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Saving changes…' : shopExists ? 'Save Shop Settings' : 'Initialize Shop Settings'}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
