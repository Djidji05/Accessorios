import { 
  User, 
  Transaction, 
  AccountBalance, 
  KillSwitchItem, 
  UserPermissionMatrix, 
  AuditLog, 
  OperatorCode, 
  ServiceType,
  WeeklyDepositRecord 
} from '../types';

const API_BASE_URL = (import.meta as any).env?.VITE_API_URL || '/api';

// Helper pour effectuer des requêtes fetch avec gestion d'erreurs
async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('dalexis_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Timeout de 25 secondes avec AbortController pour éviter les connexions bloquées HTTP/2
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });
    clearTimeout(timeoutId);

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401 && !endpoint.includes('/auth/login')) {
        localStorage.removeItem('dalexis_token');
        window.dispatchEvent(new CustomEvent('dalexis_auth_unauthorized'));
      }
      throw new Error(data.error || `Erreur requête HTTP (${response.status})`);
    }

    return data as T;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err?.name === 'AbortError') {
      throw new Error('Délai d\'attente dépassé (timeout 25s)');
    }
    throw err;
  }
}

export const api = {
  // 1. Healthcheck
  health: () => request<{ status: string; service: string }>('/health'),

  // 2. Authentification & Profil
  auth: {
    login: (identifier: string, password: string) => 
      request<{ success: boolean; token: string; user: User; permissions: UserPermissionMatrix | null }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: identifier, username: identifier, identifier, password }),
      }),
    getMe: () => request<{ user: User; permissions: UserPermissionMatrix | null }>('/auth/me'),
    getUsers: () => request<User[]>('/auth/users'),
  },

  // 3. Transactions & Guichet
  transactions: {
    getAll: async (params?: { status?: string; operator?: string; search?: string; limit?: number; page?: number }) => {
      const query = new URLSearchParams();
      if (params?.status) query.append('status', params.status);
      if (params?.operator) query.append('operator', params.operator);
      if (params?.search) query.append('search', params.search);
      if (params?.limit) query.append('limit', String(params.limit));
      if (params?.page) query.append('page', String(params.page));
      const qs = query.toString();
      const txs = await request<Transaction[]>(`/transactions${qs ? `?${qs}` : ''}`);
      const token = localStorage.getItem('dalexis_token');
      if (Array.isArray(txs)) {
        return txs.map(t => {
          const rawProof = t.proofUrl || t.zelleProofUrl || t.haitiInboundProofUrl;
          const finalProof = rawProof && rawProof.startsWith('/api/') && token && !rawProof.includes('token=')
            ? `${rawProof}?token=${encodeURIComponent(token)}`
            : rawProof;
          const isHaitiInbound =
            t.serviceType === 'haiti_inbound_cash' ||
            t.senderName === 'Client Haïti' ||
            t.receiverName === 'Client Guichet RD' ||
            Boolean(t.referenceNumber?.startsWith('#INB-'));
          const isZelle = t.operator === 'zelle';
          const rate = t.exchangeRate || 2.35;
          const computedFeeDOP = isHaitiInbound
            ? 0
            : (t.feeDOP !== undefined && t.feeDOP !== null ? t.feeDOP : 0);
          const computedCommDOP = isHaitiInbound
            ? 0
            : (t.commissionDOP !== undefined && t.commissionDOP !== null ? t.commissionDOP : 0);
          const netDOP = isHaitiInbound ? (t.amountDOP || 0) : Math.max(0, (t.amountDOP || 0) - computedFeeDOP - computedCommDOP);
          const computedHTG = isHaitiInbound
            ? (t.amountHTG && t.amountHTG > 0 ? t.amountHTG : Math.round((t.amountDOP || 0) * rate))
            : Math.round(netDOP * rate);

          const zRate = (t.exchangeRate && t.exchangeRate > 10) ? t.exchangeRate : 58;
          return {
            ...t,
            serviceType: isHaitiInbound ? 'haiti_inbound_cash' : t.serviceType,
            feeDOP: computedFeeDOP,
            commissionDOP: computedCommDOP,
            amountHTG: computedHTG,
            netPayoutAmount: isHaitiInbound
              ? (t.amountDOP || 0)
              : isZelle
              ? Math.max(0, (t.amountDOP || 0) - computedFeeDOP - computedCommDOP)
              : t.netPayoutAmount,
            zelleFeeUSD: isZelle ? (t.zelleFeeUSD ?? (t.feeDOP !== undefined && t.feeDOP !== null ? Math.round((t.feeDOP / zRate) * 100) / 100 : (t.amountUSD ? Number((t.amountUSD * 0.005).toFixed(2)) : 0))) : t.zelleFeeUSD,
            zelleCommissionUSD: isZelle ? (t.zelleCommissionUSD ?? (t.commissionDOP !== undefined && t.commissionDOP !== null ? Math.round((t.commissionDOP / zRate) * 100) / 100 : (t.amountUSD ? Number((t.amountUSD * 0.01).toFixed(2)) : 0))) : t.zelleCommissionUSD,
            proofUrl: finalProof || t.zelleProofUrl || t.haitiInboundProofUrl,
            zelleProofUrl: isZelle ? (finalProof || t.zelleProofUrl) : t.zelleProofUrl,
            zelleStatus: isZelle
              ? (t.status === 'completed' ? 'approved' : t.status === 'cancelled' ? 'rejected' : 'pending_admin_check')
              : t.zelleStatus,
            haitiInboundProofUrl: isHaitiInbound ? (finalProof || t.haitiInboundProofUrl) : t.haitiInboundProofUrl,
            haitiInboundStatus: isHaitiInbound
              ? (t.status === 'completed' ? 'approved' : t.status === 'cancelled' ? 'rejected' : 'pending_admin_check')
              : t.haitiInboundStatus,
          };
        });
      }
      return txs;
    },
    create: async (data: {
      senderName: string;
      senderPhone: string;
      receiverName: string;
      receiverPhone: string;
      operator: OperatorCode;
      serviceType: ServiceType;
      amountDOP: number;
      amountHTG?: number;
      amountUSD?: number;
      feeDOP: number;
      commissionDOP: number;
      proofUrl?: string;
      proofNotes?: string;
      currentUserId?: string;
    }) => {
      const res = await request<{ success: boolean; message: string; transaction: Transaction }>('/transactions', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      const token = localStorage.getItem('dalexis_token');
      if (res?.transaction) {
        const finalProof = res.transaction.proofUrl && res.transaction.proofUrl.startsWith('/api/') && token && !res.transaction.proofUrl.includes('token=')
          ? `${res.transaction.proofUrl}?token=${encodeURIComponent(token)}`
          : (res.transaction.proofUrl || data.proofUrl);
        const isHaitiInbound =
          res.transaction.serviceType === 'haiti_inbound_cash' ||
          data.serviceType === 'haiti_inbound_cash' ||
          res.transaction.senderName === 'Client Haïti';
        const isZelle = res.transaction.operator === 'zelle';
        const rate = res.transaction.exchangeRate || 2.35;
        const computedFeeDOP = isHaitiInbound
          ? 0
          : (res.transaction.feeDOP !== undefined && res.transaction.feeDOP !== null ? res.transaction.feeDOP : (data.feeDOP || 0));
        const computedCommDOP = isHaitiInbound
          ? 0
          : (res.transaction.commissionDOP !== undefined && res.transaction.commissionDOP !== null ? res.transaction.commissionDOP : (data.commissionDOP || 0));
        const netDOP = isHaitiInbound ? res.transaction.amountDOP : Math.max(0, res.transaction.amountDOP - computedFeeDOP - computedCommDOP);
        res.transaction = {
          ...res.transaction,
          serviceType: isHaitiInbound ? 'haiti_inbound_cash' : res.transaction.serviceType,
          feeDOP: computedFeeDOP,
          commissionDOP: computedCommDOP,
          amountHTG: isHaitiInbound
            ? (data.amountHTG || res.transaction.amountHTG || Math.round(res.transaction.amountDOP * rate))
            : Math.round(netDOP * rate),
          netPayoutAmount: isHaitiInbound
            ? res.transaction.amountDOP
            : isZelle
            ? Math.max(0, res.transaction.amountDOP - computedFeeDOP - computedCommDOP)
            : res.transaction.netPayoutAmount,
          proofUrl: finalProof,
          zelleProofUrl: isZelle ? (finalProof || data.proofUrl) : res.transaction.zelleProofUrl,
          zelleStatus: isZelle ? 'pending_admin_check' : res.transaction.zelleStatus,
          haitiInboundProofUrl: isHaitiInbound ? (finalProof || data.proofUrl) : res.transaction.haitiInboundProofUrl,
          haitiInboundStatus: isHaitiInbound ? 'pending_admin_check' : res.transaction.haitiInboundStatus,
        };
      }
      return res;
    },
    complete: async (id: string, proofNotes: string, proofUrl?: string, actorName?: string) => {
      const cleanProofUrl = proofUrl || undefined;
      const res = await request<{ success: boolean; message: string; transaction: Transaction }>(`/transactions/${id}/complete`, {
        method: 'PATCH',
        body: JSON.stringify({ proofNotes, proofUrl: cleanProofUrl, actorName }),
      });
      const token = localStorage.getItem('dalexis_token');
      if (token && res?.transaction?.proofUrl && res.transaction.proofUrl.startsWith('/api/') && !res.transaction.proofUrl.includes('token=')) {
        res.transaction.proofUrl = `${res.transaction.proofUrl}?token=${encodeURIComponent(token)}`;
      }
      return res;
    },
    cancel: (id: string, reason: string, actorName?: string) =>
      request<{ success: boolean; message: string; transaction: Transaction }>(`/transactions/${id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason, actorName }),
      }),
    update: (id: string, fields: Partial<Transaction>) =>
      request<{ success: boolean; message: string; transaction: Transaction }>(`/transactions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(fields),
      }),
  },

  // 4. Trésorerie
  treasury: {
    getBalances: () => request<AccountBalance[]>('/treasury/balances'),
    recharge: (data: { accountId: string; amount: number; note?: string; actorName?: string }) =>
      request<{ success: boolean; message: string; account: AccountBalance }>('/treasury/recharge', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    getStats: (startDate?: string, endDate?: string) => {
      const query = new URLSearchParams();
      if (startDate) query.append('startDate', startDate);
      if (endDate) query.append('endDate', endDate);
      const qs = query.toString();
      return request<{ count: number; totalVolumeDOP: number; totalVolumeHTG: number; totalFeesDOP: number }>(
        `/treasury/stats${qs ? `?${qs}` : ''}`
      );
    },
  },

  // 5. Kill-Switch Opérateurs
  killSwitch: {
    getAll: () => request<KillSwitchItem[]>('/kill-switch'),
    toggle: (operator: OperatorCode, reason?: string, actorName?: string) =>
      request<{ success: boolean; message: string; item: KillSwitchItem }>('/kill-switch/toggle', {
        method: 'POST',
        body: JSON.stringify({ operator, reason, actorName }),
      }),
  },

  // 6. Taux de change officiel & commissions par service
  rates: {
    get: () => request<{ baseCurrency: string; targetCurrency: string; rate: number; usdRate?: number; commissions?: Record<string, number>; fees?: Record<string, number> }>('/rates').catch(() => ({ baseCurrency: 'DOP', targetCurrency: 'HTG', rate: 2.35, usdRate: 58.0 })),
    update: (rate: number, actorName?: string, currency: 'DOP' | 'USD' = 'DOP') =>
      request<{ success: boolean; message: string; rate: { rate: number } }>('/rates', {
        method: 'PUT',
        body: JSON.stringify({ rate, actorName, currency }),
      }),
    updateRates: (data: { rate?: number; currency?: string; actorName?: string; commissions?: Record<string, number>; fees?: Record<string, number>; serviceKey?: string; commissionRate?: number; feeRate?: number }) =>
      request<{ success: boolean; message: string; commissions?: Record<string, number>; fees?: Record<string, number> }>('/rates', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },

  // 7. Logs d'audit
  audit: {
    getLogs: (params?: { targetType?: string; priority?: string }) => {
      const query = new URLSearchParams();
      if (params?.targetType) query.append('targetType', params.targetType);
      if (params?.priority) query.append('priority', params.priority);
      const qs = query.toString();
      return request<AuditLog[]>(`/audit-logs${qs ? `?${qs}` : ''}`).catch(() => []);
    },
  },

  // 8. Gestion des utilisateurs & permissions
  users: {
    getAll: () => request<{ users: User[]; permissions: UserPermissionMatrix[] }>('/users'),
    create: (data: Partial<User> & { password?: string }) =>
      request<{ success: boolean; message: string; user: User }>('/users', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<User> & { password?: string }) =>
      request<{ success: boolean; message: string; user: User }>(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    toggleStatus: (id: string) => request<{ success: boolean; status: 'online' | 'busy' | 'offline' }>(`/users/${id}/status`, {
      method: 'PATCH',
    }),
    updatePermissions: (id: string, permissions: Partial<UserPermissionMatrix>) =>
      request<{ success: boolean; permissions: UserPermissionMatrix }>(`/users/${id}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify(permissions),
      }),
    getCommissionHistory: (id: string) =>
      request<import('../types').CommissionRateHistoryItem[]>(`/users/${id}/commission-history`).catch(() => []),
  },

  // 9. Notifications et Service Email
  email: {
    getStatus: () => request<{
      isConfigured: boolean;
      provider: 'resend' | 'smtp' | 'simulation';
      providerLabel: string;
      smtpHost: string;
      smtpPort: number;
      smtpSecure: boolean;
      smtpUser: string;
      hasSmtpPass: boolean;
      smtpFrom: string;
      hasResendKey: boolean;
      resendFrom: string;
      frontendUrl?: string;
      adminNotificationEmails: string[];
      slaEngine: { isRunning: boolean; trackedPendingCount: number };
      supportedLanguages: string[];
    }>('/email/status'),
    updateConfig: (data: {
      provider?: 'gmail' | 'resend' | 'smtp' | 'simulation';
      smtpHost?: string;
      smtpPort?: number;
      smtpSecure?: boolean;
      smtpUser?: string;
      smtpPass?: string;
      smtpFrom?: string;
      resendApiKey?: string;
      resendFrom?: string;
      frontendUrl?: string;
      adminNotificationEmails?: string | string[];
    }) => request<{ success: boolean; message: string; status: any }>('/email/config', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    verify: () => request<{ success: boolean; message: string }>('/email/verify', {
      method: 'POST',
    }),
    sendTest: (to: string, lang?: string) => request<{ success: boolean; simulated: boolean; message: string }>('/email/test', {
      method: 'POST',
      body: JSON.stringify({ to, lang }),
    }),
    triggerSlaCheck: () => request<{ success: boolean; message: string; details: any }>('/email/sla-check', {
      method: 'POST',
    }),
  },

  // 10. Versements & Dépôts hebdomadaires des agents (Base de données MySQL)
  settlements: {
    getDeposits: (agentId?: string, weekLabel?: string) => {
      const query = new URLSearchParams();
      if (agentId) query.append('agentId', agentId);
      if (weekLabel && weekLabel !== 'all') query.append('weekLabel', weekLabel);
      const qs = query.toString();
      return request<WeeklyDepositRecord[]>(`/settlements/deposits${qs ? `?${qs}` : ''}`).catch(() => []);
    },
    recordDeposit: (data: { agentId: string; agentName: string; weekLabel: string; amount: number; note?: string; currency?: string }) =>
      request<{ success: boolean; message: string; deposit: WeeklyDepositRecord }>('/settlements/deposits', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    clearDeposits: (agentId?: string, weekLabel?: string) =>
      request<{ success: boolean; message: string; count: number }>('/settlements/deposits/clear', {
        method: 'POST',
        body: JSON.stringify({ agentId, weekLabel }),
      }),
  },
};

