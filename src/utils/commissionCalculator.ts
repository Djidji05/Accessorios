/**
 * Calculateur de commissions Option A (pourcentage appliqué sur le montant net envoyé).
 * Exemple à 10% (et 0% frais) :
 * - Client paie 1 100 DOP -> Net envoyé = 1 000 DOP | Commission = 100 DOP
 * - Client paie 1 000 DOP -> Net envoyé = 909 DOP   | Commission = 91 DOP
 */

// Date/heure de mise en service de la formule Option A.
// Toute transaction créée avant cette date conserve strictement l'ancien calcul de commission agent.
export const NET_COMMISSION_EFFECTIVE_FROM = '2026-12-03T02:40:00.000Z';
export const NET_COMMISSION_EFFECTIVE_FROM_MS = new Date(NET_COMMISSION_EFFECTIVE_FROM).getTime();

export function isNetCommissionTransaction(createdAt?: string | Date): boolean {
  if (!createdAt) return false;
  const ts = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (isNaN(ts)) return false;
  return ts >= NET_COMMISSION_EFFECTIVE_FROM_MS;
}

export function calculateInclusiveBreakdownDOP(
  grossDOP: number,
  feePercent: number,
  commPercent: number
): { netDOP: number; feeDOP: number; commissionDOP: number } {
  const safeGross = grossDOP > 0 ? Math.round(grossDOP) : 0;
  const feePct = feePercent > 0 ? feePercent : 0;
  const commPct = commPercent > 0 ? commPercent : 0;
  const totalPct = feePct + commPct;

  if (safeGross <= 0 || totalPct <= 0) {
    return { netDOP: safeGross, feeDOP: 0, commissionDOP: 0 };
  }

  const netDOP = Math.round(safeGross / (1 + totalPct / 100));
  const totalDeducted = Math.max(0, safeGross - netDOP);

  if (feePct === 0) {
    return { netDOP, feeDOP: 0, commissionDOP: totalDeducted };
  }
  if (commPct === 0) {
    return { netDOP, feeDOP: totalDeducted, commissionDOP: 0 };
  }

  const feeDOP = Math.round(totalDeducted * (feePct / totalPct));
  const commissionDOP = Math.max(0, totalDeducted - feeDOP);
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
  const totalPct = feePct + commPct;

  if (safeGross <= 0 || totalPct <= 0) {
    return { netUSD: safeGross, feeUSD: 0, commissionUSD: 0 };
  }

  const netUSD = Math.round((safeGross / (1 + totalPct / 100)) * 100) / 100;
  const totalDeducted = Math.max(0, Math.round((safeGross - netUSD) * 100) / 100);

  if (feePct === 0) {
    return { netUSD, feeUSD: 0, commissionUSD: totalDeducted };
  }
  if (commPct === 0) {
    return { netUSD, feeUSD: totalDeducted, commissionUSD: 0 };
  }

  const feeUSD = Math.round(totalDeducted * (feePct / totalPct) * 100) / 100;
  const commissionUSD = Math.max(0, Math.round((totalDeducted - feeUSD) * 100) / 100);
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
  if (isNetCommissionTransaction(tx.createdAt)) {
    const netDOP = Math.max(0, (tx.amountDOP || 0) - (tx.feeDOP || 0) - (tx.commissionDOP || 0));
    return netDOP > 0 ? Math.round((partDOP / netDOP) * 1000) / 10 : 0;
  }
  const gross = tx.amountDOP || 0;
  return gross > 0 ? Math.round((partDOP / gross) * 1000) / 10 : 0;
}

