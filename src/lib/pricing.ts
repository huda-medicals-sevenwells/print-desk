import {
  CURRENCY_SYMBOL,
  FIELD_LIMITS,
  type ColorMode,
  type CurrencyCode,
  type FileKind,
  type FinishingOption,
  type PaperSize,
  type PrintSides,
  type ShopConfig,
} from '../types';

export function formatMoney(amount: number, currency: CurrencyCode = 'INR'): string {
  const symbol = CURRENCY_SYMBOL[currency] || '₹';
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `${symbol}${safe.toFixed(2)}`;
}

export function parsePageRange(raw: string, totalPages: number): {
  valid: boolean;
  effectivePages: number;
  normalized: string;
  error?: string;
} {
  const maxPages = Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, Math.floor(totalPages)));
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'all') {
    return { valid: true, effectivePages: maxPages, normalized: 'All' };
  }

  const pages = new Set<number>();
  const parts = trimmed.split(',');
  for (const part of parts) {
    const token = part.trim();
    if (!token) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    const singleMatch = /^(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < start || end > maxPages) {
        return {
          valid: false,
          effectivePages: maxPages,
          normalized: raw.trim().slice(0, FIELD_LIMITS.pageRangeMax),
          error: `Enter ranges between 1 and ${maxPages}.`,
        };
      }
      for (let i = start; i <= end; i += 1) {
        pages.add(i);
      }
    } else if (singleMatch) {
      const pageNum = Number(singleMatch[1]);
      if (pageNum < 1 || pageNum > maxPages) {
        return {
          valid: false,
          effectivePages: maxPages,
          normalized: raw.trim().slice(0, FIELD_LIMITS.pageRangeMax),
          error: `Page ${pageNum} is outside 1–${maxPages}.`,
        };
      }
      pages.add(pageNum);
    } else {
      return {
        valid: false,
        effectivePages: maxPages,
        normalized: raw.trim().slice(0, FIELD_LIMITS.pageRangeMax),
        error: 'Use format like "1-4, 7" or "All".',
      };
    }
  }

  if (pages.size === 0) {
    return { valid: true, effectivePages: maxPages, normalized: 'All' };
  }

  return {
    valid: true,
    effectivePages: Math.min(FIELD_LIMITS.pageCountMax, pages.size),
    normalized: raw.trim().slice(0, FIELD_LIMITS.pageRangeMax),
  };
}

export interface PriceBreakdown {
  unitRate: number;
  sheetsNeeded: number;
  printSubtotal: number;
  finishingCost: number;
  rawTotal: number;
  minChargeAdjustment: number;
  totalPrice: number;
}

export function calculateJobPrice(params: {
  shop: ShopConfig;
  effectivePages: number;
  copies: number;
  colorMode: ColorMode;
  sides: PrintSides;
  paperSize: PaperSize;
  finishing: FinishingOption;
}): PriceBreakdown {
  const { shop, effectivePages, copies, colorMode, sides, paperSize, finishing } = params;
  const safePages = Math.max(1, Math.min(FIELD_LIMITS.pageCountMax, Math.floor(effectivePages)));
  const safeCopies = Math.max(1, Math.min(FIELD_LIMITS.copiesMax, Math.floor(copies)));

  let baseRate = shop.bwSingleRate;
  if (colorMode === 'bw' && sides === 'single') baseRate = shop.bwSingleRate;
  if (colorMode === 'bw' && sides === 'duplex') baseRate = shop.bwDuplexRate;
  if (colorMode === 'color' && sides === 'single') baseRate = shop.colorSingleRate;
  if (colorMode === 'color' && sides === 'duplex') baseRate = shop.colorDuplexRate;

  const sizeMultiplier = paperSize === 'A3' ? Math.max(1, shop.a3Multiplier) : paperSize === 'Legal' ? 1.2 : 1;
  const unitRate = Number((baseRate * sizeMultiplier).toFixed(2));

  // Duplex rates represent cost per sheet (2 printed sides) or per double-sided pair
  const billingUnits = sides === 'duplex' ? Math.ceil(safePages / 2) : safePages;
  const sheetsNeeded = billingUnits * safeCopies;
  const printSubtotal = Number((sheetsNeeded * unitRate).toFixed(2));

  let perCopyFinish = 0;
  if (finishing === 'spiral') perCopyFinish = shop.spiralBindRate;
  if (finishing === 'softbind') perCopyFinish = shop.softBindRate;
  if (finishing === 'laminate') perCopyFinish = shop.laminationRate * Math.max(1, Math.ceil(safePages / 2));
  const finishingCost = Number((perCopyFinish * safeCopies).toFixed(2));

  const rawTotal = Number((printSubtotal + finishingCost).toFixed(2));
  const minCharge = Number.isFinite(shop.minOrderCharge) ? Math.max(0, shop.minOrderCharge) : 0;
  const totalWithMin = rawTotal > 0 ? Math.max(rawTotal, minCharge) : minCharge;
  const totalPrice = Number(Math.min(100000, totalWithMin).toFixed(2));
  const minChargeAdjustment = Number(Math.max(0, totalPrice - rawTotal).toFixed(2));

  return {
    unitRate,
    sheetsNeeded,
    printSubtotal,
    finishingCost,
    rawTotal,
    minChargeAdjustment,
    totalPrice,
  };
}

export function generateJobId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `job-${Date.now().toString(36)}-${randomPart}`;
}

export function generateTokenNumber(): string {
  const num = 100 + Math.floor(Math.random() * 899);
  const letter = String.fromCharCode(65 + Math.floor(Math.random() * 6));
  return `${letter}-${num}`;
}

export function generatePickupOtp(): string {
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function detectFileKind(fileName: string, mimeType: string): FileKind {
  const lower = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/.test(lower)) return 'image';
  if (lower.endsWith('.docx') || mimeType.includes('wordprocessingml')) return 'docx';
  if (mimeType === 'text/plain' || lower.endsWith('.txt')) return 'text';
  return 'walkin';
}

export function sanitizeExternalUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, FIELD_LIMITS.driveLinkMax);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function formatRelativeTime(value: unknown): string {
  if (!value) return 'Just now';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date || Number.isNaN(date.getTime())) return 'Just now';

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function buildUpiUri(upiId: string, shopName: string, amount: number, note: string): string {
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: shopName.trim(),
    am: amount.toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 40),
  });
  return `upi://pay?${params.toString()}`;
}

export function buildWhatsAppOrderLink(params: {
  phone: string;
  tokenNumber: string;
  pickupOtp: string;
  fileName: string;
  customerName: string;
  colorMode: ColorMode;
  sides: PrintSides;
  effectivePages: number;
  copies: number;
  finishingLabel: string;
  totalLabel: string;
  driveLink?: string;
}): string {
  const digits = params.phone.replace(/[^0-9]/g, '');
  if (!digits) return '';
  const fullNumber = digits.length === 10 ? `91${digits}` : digits;
  const lines = [
    `Print Order ${params.tokenNumber} (OTP: ${params.pickupOtp})`,
    `Name: ${params.customerName}`,
    `File: ${params.fileName}`,
    `Specs: ${params.colorMode === 'color' ? 'Color' : 'B&W'}, ${params.sides === 'duplex' ? 'Double-sided' : 'Single-sided'}, A4, ${params.effectivePages} pg x ${params.copies}, ${params.finishingLabel}`,
    `Total: ${params.totalLabel}`,
    params.driveLink ? `Link: ${params.driveLink}` : 'Attaching document file here.',
  ];
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}
