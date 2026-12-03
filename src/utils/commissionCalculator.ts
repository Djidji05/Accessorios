/**
 * Calculateur de commissions à 2 zones (base 10%, adapté proportionnellement × taux / 10) :
 * Zone 1 (1 – 4 899 DOP) : tranches de 500 DOP (+25 sur .300/.800)
 * - 1 - 399 DOP     -> 25 DOP
 * - 400 - 799 DOP   -> 50 DOP  (ex: 550 -> 500 net)
 * - 800 - 899 DOP   -> 75 DOP
 * - 900 - 1 299 DOP -> 100 DOP (ex: 1000 -> 900 net, 1100 -> 1000 net)
 * - 1 300 - 1 399   -> 125 DOP, etc. jusqu'à 4 800 - 4 899 -> 475 DOP
 * Zone 2 (>= 4 900 DOP) : tranches élargies de 1 100 DOP (+100 DOP par tranche)
 * - 4 900 - 5 599 DOP   -> 500 DOP (ex: 5000 -> 4500, 5400 -> 4900, 5500 -> 5000)
 * - 5 600 - 6 699 DOP   -> 600 DOP (ex: 6600 -> 6000)
 * - 10 000 - 11 099 DOP -> 1 000 DOP (ex: 10000 -> 9000, 11000 -> 10000)
 * - 21 000 - 22 099 DOP -> 2 000 DOP (ex: 22000 -> 20000), etc. à l'infini.
 */

// Date/heure de mise en service du nouveau barème.
// Toute transaction créée avant cette date conserve strictement l'ancien calcul de commission agent.
export const NET_COMMISSION_EFFECTIVE_FROM = '2026-12-03T02:40:00.000Z';
export const NET_COMMISSION_EFFECTIVE_FROM_MS = new Date(NET_COMMISSION_EFFECTIVE_FROM).getTime();

export function isNetCommissionTransaction(createdAt?: string | Date): boolean {
  if (!createdAt) return false;
  const ts = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (isNaN(ts)) return false;
  return ts >= NET_COMMISSION_EFFECTIVE_FROM_MS;
}

export function getBaseTier10DOP(grossDOP: number): number {
  const g = Math.round(grossDOP);
  if (g <= 0) return 0;
  if (g < 400) return 25;
  if (g < 4900) {
    const shifted = g - 400;
    const blockIndex = Math.floor(shifted / 500);
    const rem = shifted % 500;
    return (blockIndex + 1) * 50 + (rem >= 400 ? 25 : 0);
  }
  if (g < 5600) return 500;
  return 600 + Math.floor((g - 5600) / 1100) * 100;
}

export function calculateInclusiveBreakdownDOP(
  grossDOP: number,
  feePercent: number,
  commPercent: number
): { netDOP: number; feeDOP: number; commissionDOP: number } {
  const safeGross = grossDOP > 0 ? Math.round(grossDOP) : 0;
  const feePct = feePercent > 0 ? feePercent : 0;
  const commPct = commPercent > 0 ? commPercent : 0;

  if (safeGross <= 0 || (feePct <= 0 && commPct <= 0)) {
    return { netDOP: safeGross, feeDOP: 0, commissionDOP: 0 };
  }

  const base10 = getBaseTier10DOP(safeGross);
  const feeDOP = feePct > 0 ? Math.min(safeGross, Math.round(base10 * (feePct / 10))) : 0;
  const commissionDOP = commPct > 0
    ? Math.min(Math.max(0, safeGross - feeDOP), Math.round(base10 * (commPct / 10)))
    : 0;
  const netDOP = Math.max(0, safeGross - feeDOP - commissionDOP);
  return { netDOP, feeDOP, commissionDOP };
}

export function calculateInclusiveBreakdownUSD(
  grossUSD: number,
  feePercent: number,
  commPercent: number
): { netUSD: number; feeUSD: number; commissionUSD: number } {
  const safeGross = grossUSD > 0 ? Math.round(grossUSD * 100) / 100 : 0;
  const feePct = feePercent > 0 ? feePercent : 0;
  const commPct = commPercent > 0 ? commPercent : 0;

  if (safeGross <= 0 || (feePct <= 0 && commPct <= 0)) {
    return { netUSD: safeGross, feeUSD: 0, commissionUSD: 0 };
  }

  const feeUSD = feePct > 0 ? Math.min(safeGross, Math.round(safeGross * (feePct / 100) * 100) / 100) : 0;
  const commissionUSD = commPct > 0
    ? Math.min(Math.max(0, Math.round((safeGross - feeUSD) * 100) / 100), Math.round(safeGross * (commPct / 100) * 100) / 100)
    : 0;
  const netUSD = Math.max(0, Math.round((safeGross - feeUSD - commissionUSD) * 100) / 100);
  return { netUSD, feeUSD, commissionUSD };
}

export function getAgentCommissionBaseDOP(tx: {
  createdAt?: string | Date;
  amountDOP?: number;
  feeDOP?: number;
  commissionDOP?: number;
}): number {
  const gross = tx.amountDOP || 0;
  if (!isNetCommissionTransaction(tx.createdAt)) {
    return gross;
  }
  return Math.max(0, gross - (tx.feeDOP || 0) - (tx.commissionDOP || 0));
}

export function getDisplayedServiceRatePercent(
  tx: {
    createdAt?: string | Date;
    amountDOP?: number;
    feeDOP?: number;
    commissionDOP?: number;
  },
  partDOP: number
): number {
  const gross = tx.amountDOP || 0;
  if (isNetCommissionTransaction(tx.createdAt)) {
    const base10 = getBaseTier10DOP(gross);
    return base10 > 0 ? Math.round((partDOP / base10) * 100) / 10 : 0;
  }
  return gross > 0 ? Math.round((partDOP / gross) * 1000) / 10 : 0;
}
