/**
 * Calculateur de commissions hybride (base 10%, adapté proportionnellement × taux / 10) :
 * - Tranches spéciales « + frais » pour les gros paliers ronds :
 *   4 900–5 599 -> 500 | 9 900–11 099 -> 1 000 | 14 900–16 599 -> 1 500
 *   19 900–22 099 -> 2 000 | 29 900–33 099 -> 3 000
 * - Grille fine universelle (+25 / +50 / +75 / +100 DOP) partout ailleurs :
 *   < 400 -> 25 | 400–799 -> 50 | 800–899 -> 75 | 900–1 299 -> 100 | 1 300–1 399 -> 125
 *   (ex: 11 300 -> 1 125, 11 500 -> 1 150, 11 800 -> 1 175, 33 399 -> 3 325, 42 000 -> 4 200)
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

  // Tranches spéciales pour les gros montants « + frais »
  if (g >= 4900 && g <= 5599) return 500;
  if (g >= 9900 && g <= 11099) return 1000;
  if (g >= 14900 && g <= 16599) return 1500;
  if (g >= 19900 && g <= 22099) return 2000;
  if (g >= 29900 && g <= 33099) return 3000;

  // Grille fine universelle (+25 / +50 / +75 / +100 DOP)
  const shifted = g - 400;
  const blockIndex = Math.floor(shifted / 500);
  const rem = shifted % 500;
  return (blockIndex + 1) * 50 + (rem >= 400 ? 25 : 0);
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
