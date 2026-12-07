/**
 * Calculateur de commissions hybride (base 10%, adapté proportionnellement × taux / 10) :
 * - Tranches spéciales « + frais » + ponts anti-chute sur les paliers ronds :
 *   2 900–3 399 -> 300 | 3 900–4 499 -> 400
 *   4 900–5 599 -> 500 | 5 900–6 699 -> 600 | 6 700–6 799 -> 650 | 6 800–6 899 -> 675
 *   6 900–7 799 -> 700 | 7 800–7 899 -> 775 | 7 900–8 899 -> 800 | 8 900–9 999 -> 900
 *   10 000–11 099 -> 1 000 | 14 900–16 599 -> 1 500 (pont 16 600–16 699 -> 1 600)
 *   19 900–22 099 -> 2 000 (pont 22 100–22 199 -> 2 100)
 *   29 900–33 099 -> 3 000 ... 89 900–99 099 -> 9 000, 100 000–110 099 -> 10 000 (ponts +100 DOP)
 * - Grille fine universelle (+25 / +50 / +75 / +100 DOP) partout ailleurs :
 *   < 400 -> 25 | 400–799 -> 50 | 800–899 -> 75 | 900–1 299 -> 100 | 1 300–1 399 -> 125
 */

// Date/heure de mise en service du nouveau barème.
// Toute transaction créée avant cette date conserve strictement l'ancien calcul de commission agent.
export const NET_COMMISSION_EFFECTIVE_FROM = '2026-12-03T05:15:00.000Z';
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

  // Tranches spéciales « + frais » & ponts anti-chute
  if (g >= 2900 && g <= 3399) return 300;
  if (g >= 3900 && g <= 4499) return 400;
  if (g >= 4900 && g <= 5599) return 500;
  if (g >= 5900 && g <= 6699) return 600;
  if (g >= 6700 && g <= 6799) return 650;
  if (g >= 6800 && g <= 6899) return 675;
  if (g >= 6900 && g <= 7799) return 700;
  if (g >= 7800 && g <= 7899) return 775;
  if (g >= 7900 && g <= 8899) return 800;
  if (g >= 8900 && g <= 9999) return 900;
  if (g >= 10000 && g <= 11099) return 1000;
  if (g >= 14900 && g <= 16599) return 1500;
  if (g >= 16600 && g <= 16699) return 1600;
  if (g >= 19900 && g <= 22099) return 2000;
  if (g >= 22100 && g <= 22199) return 2100;
  for (let k = 3; k <= 10; k++) {
    const flatStart = k === 10 ? 100000 : k * 10000 - 100;
    const flatEnd = k * 11000 + 99;
    const bridgeEnd = k * 11100 + 99;
    if (g >= flatStart && g <= flatEnd) return k * 1000;
    if (g > flatEnd && g <= bridgeEnd) {
      return k * 1000 + (Math.floor((g - flatEnd - 1) / 100) + 1) * 100;
    }
  }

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
  const maxTotalDeduct = safeGross < 50 ? Math.floor(safeGross * 0.5) : safeGross;
  const rawFee = feePct > 0 ? Math.round(base10 * (feePct / 10)) : 0;
  const rawComm = commPct > 0 ? Math.round(base10 * (commPct / 10)) : 0;

  const feeDOP = feePct > 0 ? Math.min(maxTotalDeduct, rawFee) : 0;
  const commissionDOP = commPct > 0
    ? Math.min(Math.max(0, maxTotalDeduct - feeDOP), rawComm)
    : 0;
  const netDOP = Math.max(0, safeGross - feeDOP - commissionDOP);
  return { netDOP, feeDOP, commissionDOP };
}

export function calculatePercentageBreakdownDOP(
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

  const feeDOP = feePct > 0 ? Math.min(safeGross, Math.round(safeGross * (feePct / 100))) : 0;
  const commissionDOP = commPct > 0
    ? Math.min(Math.max(0, safeGross - feeDOP), Math.round(safeGross * (commPct / 100)))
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
