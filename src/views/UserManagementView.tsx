import React, { useState, useEffect, useCallback } from 'react';
import { 
  Users, 
  UserCheck, 
  UserPlus, 
  SlidersHorizontal, 
  Lock, 
  Check, 
  X, 
  Shield, 
  Search, 
  Power,
  Sparkles,
  MapPin,
  Mail,
  Cpu,
  User as UserIcon,
  ShieldAlert,
  Building2,
  Key,
  Eye,
  EyeOff,
  AtSign,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Clock,
  Layers,
  Edit3,
  Copy,
  Save,
  RotateCcw,
  FileDown,
  Calendar,
  DollarSign,
  TrendingUp,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  ChevronDown,
  Camera,
  Upload,
  Image as ImageIcon,
  Trash2
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useApp } from '../context/AppContext';
import { OperatorCode, Role, User, CommissionRateHistoryItem } from '../types';
import { api } from '../services/api';
import { Pagination } from '../components/Pagination';
import { DateRangePicker, DateRange } from '../components/DateRangePicker';
import { compressImage } from '../utils/imageCompressor';
import { getAgentCommissionBaseDOP } from '../utils/commissionCalculator';

export const UserManagementView: React.FC = () => {
  const { 
    permissions, 
    updateUserPermissions, 
    currentUser, 
    availableUsers, 
    addUser, 
    updateUser,
    toggleUserStatus,
    activeTab,
    setActiveTab,
    transactions,
    settlements,
    t
  } = useApp();

  const [subTab, setSubTab] = useState<'user_list' | 'create_user' | 'permissions_matrix'>(
    activeTab === 'create_user' 
      ? 'create_user' 
      : activeTab === 'permissions_matrix' 
        ? 'permissions_matrix' 
        : 'user_list'
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [userPage, setUserPage] = useState<number>(1);
  const USERS_PAGE_SIZE = 10;
  
  // Full-page User Inspection State (NO POPUP DIV MODAL)
  const [inspectedUser, setInspectedUser] = useState<User | null>(null);

  // Filtre Calendrier Universel (même calendrier que Trésorerie, Tableau de Bord, etc.)
  const [selectedDateRange, setSelectedDateRange] = useState<DateRange>({
    preset: 'last_7_days',
    startDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    endDate: new Date(),
    label: '7 derniers jours',
  });

  const currentYearNow = new Date().getFullYear();
  const currentWeekNumberNow = (() => {
    const now = new Date();
    const date = new Date(now.getTime());
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
    const week1 = new Date(date.getFullYear(), 0, 4);
    return 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
  })();

  const [selectedWeekYear, setSelectedWeekYear] = useState<number>(currentYearNow);
  const [selectedWeekNo, setSelectedWeekNo] = useState<number>(currentWeekNumberNow);
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());

  const getWeekRange = (year: number, weekNo: number) => {
    const jan4 = new Date(year, 0, 4);
    const day = jan4.getDay();
    const diffToMonday = (day === 0 ? -6 : 1) - day;
    const firstMonday = new Date(jan4);
    firstMonday.setDate(jan4.getDate() + diffToMonday);
    firstMonday.setHours(0, 0, 0, 0);

    const start = new Date(firstMonday);
    start.setDate(firstMonday.getDate() + (weekNo - 1) * 7);
    start.setHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);

    const fmt = (d: Date) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });

    return {
      weekNo,
      year,
      start,
      end,
      startDateStr: start.toISOString().split('T')[0],
      endDateStr: end.toISOString().split('T')[0],
      label: `Semaine ${weekNo} (${fmt(start)} - ${fmt(end)}/${year})`,
      shortLabel: `Semaine ${weekNo}`,
      isCurrent: year === currentYearNow && weekNo === currentWeekNumberNow,
    };
  };

  const allWeeksOfYear = React.useMemo(() => {
    const weeks = [];
    for (let w = 1; w <= 52; w++) {
      weeks.push(getWeekRange(selectedWeekYear, w));
    }
    return weeks;
  }, [selectedWeekYear]);

  const selectedWeekInfo = React.useMemo(() => {
    return getWeekRange(selectedWeekYear, selectedWeekNo);
  }, [selectedWeekYear, selectedWeekNo]);

  const goToPrevWeek = () => {
    if (selectedWeekNo > 1) {
      setSelectedWeekNo(prev => prev - 1);
    } else {
      setSelectedWeekYear(prev => prev - 1);
      setSelectedWeekNo(52);
    }
  };

  const goToNextWeek = () => {
    if (selectedWeekNo < 52) {
      setSelectedWeekNo(prev => prev + 1);
    } else {
      setSelectedWeekYear(prev => prev + 1);
      setSelectedWeekNo(1);
    }
  };

  const goToCurrentWeek = () => {
    setSelectedWeekYear(currentYearNow);
    setSelectedWeekNo(currentWeekNumberNow);
  };

  const monthNames = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  const isDateInFilter = (dateStr: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return false;

    const { preset, startDate, endDate } = selectedDateRange;
    const now = new Date();

    if (preset === 'today') {
      return d.toDateString() === now.toDateString();
    }
    if (preset === 'yesterday') {
      const yest = new Date();
      yest.setDate(now.getDate() - 1);
      return d.toDateString() === yest.toDateString();
    }
    if (preset === 'last_7_days') {
      const s = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      s.setHours(0, 0, 0, 0);
      return d >= s;
    }
    if (preset === 'this_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      firstDay.setHours(0, 0, 0, 0);
      return d >= firstDay;
    }
    if (preset === 'last_30_days') {
      const s = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      s.setHours(0, 0, 0, 0);
      return d >= s;
    }
    if (preset === 'last_month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      firstDay.setHours(0, 0, 0, 0);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      return d >= firstDay && d <= lastDay;
    }
    if (startDate && endDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      return d >= s && d <= e;
    }
    return true;
  };

  // Commission rate history cache map: userId -> CommissionRateHistoryItem[]
  const [commissionHistoryMap, setCommissionHistoryMap] = useState<Record<string, CommissionRateHistoryItem[]>>({});

  // Helper to load commission history for a user
  const loadCommissionHistory = useCallback(async (userId: string) => {
    // 1. Check local storage first
    let localHistory: CommissionRateHistoryItem[] = [];
    try {
      const raw = localStorage.getItem(`dalexis_commission_history_${userId}`);
      if (raw) localHistory = JSON.parse(raw);
    } catch {
      localHistory = [];
    }

    // 2. Fetch from backend API
    try {
      const serverHistory = await api.users.getCommissionHistory(userId);
      if (Array.isArray(serverHistory) && serverHistory.length > 0) {
        setCommissionHistoryMap(prev => ({ ...prev, [userId]: serverHistory }));
        return serverHistory;
      }
    } catch {
      // Backend offline or error -> fallback to local history
    }

    if (localHistory.length > 0) {
      setCommissionHistoryMap(prev => ({ ...prev, [userId]: localHistory }));
      return localHistory;
    }
    return [];
  }, []);

  // Compute effective commission rate for a specific transaction date
  const getEffectiveRateForDate = (txDateStr: string, user: User): number => {
    const history = commissionHistoryMap[user.id];
    const defaultRate = (user.commissionRate !== undefined && user.commissionRate !== null) ? user.commissionRate : 1.0;
    if (!history || history.length === 0) {
      return defaultRate;
    }
    const txTime = new Date(txDateStr).getTime();
    // Sort ascending by effectiveFrom
    const sorted = [...history].sort((a, b) => new Date(a.effectiveFrom).getTime() - new Date(b.effectiveFrom).getTime());
    // Find the latest history entry with effectiveFrom <= txTime
    let applicableRate = defaultRate;
    for (const h of sorted) {
      if (new Date(h.effectiveFrom).getTime() <= txTime) {
        applicableRate = h.rate;
      }
    }
    return applicableRate;
  };

  // Helper to compute activity statistics for any user over the selected period
  const getUserPeriodStats = (user: User) => {
    const userTx = transactions.filter(t => {
      const nameMatch = (t.assignedToName && t.assignedToName.toLowerCase().includes(user.name.toLowerCase())) ||
                        (t.createdByName && t.createdByName.toLowerCase().includes(user.name.toLowerCase()));
      const nodeMatch = (t.createdByNode && t.createdByNode === user.nodeId) ||
                        (t.assignedToNode && t.assignedToNode === user.nodeId);
      const userMatch = user.username && (
        (t.createdByName && t.createdByName.toLowerCase().includes(user.username.toLowerCase())) ||
        (t.assignedToName && t.assignedToName.toLowerCase().includes(user.username.toLowerCase()))
      );
      return nameMatch || nodeMatch || userMatch;
    });

    const periodTx = userTx.filter(t => isDateInFilter(t.createdAt));
    const volumeDOP = periodTx.reduce((sum, t) => sum + (t.amountDOP || 0), 0);
    const txCount = periodTx.length;
    // Calculate commission with time-aware effective rate for each transaction
    const commissionDOP = periodTx.reduce((sum, t) => {
      if (t.serviceType === 'haiti_inbound_cash') return sum;
      const rateForTx = getEffectiveRateForDate(t.createdAt, user);
      if (rateForTx <= 0) return sum;
      return sum + Math.round(getAgentCommissionBaseDOP(t) * (rateForTx / 100));
    }, 0);

    const userSettlements = settlements.filter(s => 
      s.agentId === user.id || 
      s.agentName.toLowerCase() === user.name.toLowerCase() ||
      (user.username && s.agentName.toLowerCase().includes(user.username.toLowerCase()))
    );

    let depositedDOP = 0;
    userSettlements.forEach(s => {
      if (s.deposits && s.deposits.length > 0) {
        s.deposits.forEach(d => {
          if (isDateInFilter(d.date)) {
            depositedDOP += (d.amount || 0);
          }
        });
      }
    });

    const netExpected = Math.max(0, volumeDOP - commissionDOP);
    const dueDOP = user.role === 'agent_haiti' ? 0 : Math.max(0, netExpected - depositedDOP);

    return {
      volumeDOP,
      txCount,
      commissionDOP,
      depositedDOP,
      dueDOP,
    };
  };

  // Synchronize when activeTab changes
  React.useEffect(() => {
    setInspectedUser(null);
    if (activeTab === 'create_user') setSubTab('create_user');
    else if (activeTab === 'permissions_matrix') setSubTab('permissions_matrix');
    else if (activeTab === 'user_list' || activeTab === 'users') setSubTab('user_list');
  }, [activeTab]);

  const AVATAR_PRESETS = [
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
  ];

  const handleAvatarFile = async (file: File, isEdit: boolean) => {
    try {
      const compressed = await compressImage(file, 256, 256, 0.8);
      if (compressed) {
        if (isEdit) {
          setEditFormData((prev) => ({ ...prev, avatar: compressed }));
        } else {
          setFormData((prev) => ({ ...prev, avatar: compressed }));
        }
      }
    } catch (err) {
      console.error('Erreur compression avatar:', err);
    }
  };

  // Form State for New User (with Username & Password)
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    role: 'agent_rd' as Role,
    location: 'Agence Santo Domingo',
    nodeId: `node-agent-${Math.floor(100 + Math.random() * 900)}`,
    avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    status: 'online' as 'online' | 'busy' | 'offline',
    commissionRate: 1.0
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%&*';
    let generated = 'Dx#';
    for (let i = 0; i < 7; i++) {
      generated += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setFormData((prev) => ({ ...prev, password: generated }));
    setShowPassword(true);
  };

  const autoGenerateUsername = () => {
    if (formData.name) {
      const parts = formData.name.trim().toLowerCase().split(/\s+/);
      const suggested = parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1]}` : parts[0];
      const clean = suggested.replace(/[^a-z0-9]/g, '');
      setFormData((prev) => ({ ...prev, username: clean }));
    }
  };

  // State for Editing Inspected User
  const [isEditingUser, setIsEditingUser] = useState(false);
  const [editFormData, setEditFormData] = useState({
    name: '',
    username: '',
    email: '',
    role: 'agent_rd' as Role,
    location: '',
    commissionRate: 1.0,
    avatar: '',
  });
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [saveUserMsg, setSaveUserMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // State for Quick Password Modification & Reveal
  const [quickPassword, setQuickPassword] = useState('');
  const [showQuickPassword, setShowQuickPassword] = useState(true);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [lastAssignedPassword, setLastAssignedPassword] = useState<string | null>(null);

  const handleStartEdit = (user: User) => {
    setEditFormData({
      name: user.name,
      username: user.username || user.email.split('@')[0],
      email: user.email,
      role: user.role,
      location: user.location,
      commissionRate: user.commissionRate !== undefined ? user.commissionRate : 1.0,
      avatar: user.avatar || '',
    });
    setEditPassword('');
    setShowEditPassword(false);
    setSaveUserMsg(null);
    setIsEditingUser(true);
  };

  const handleSaveUser = async () => {
    if (!inspectedUser) return;
    setIsSavingUser(true);
    setSaveUserMsg(null);

    const payload: Partial<User> & { password?: string } = {
      name: editFormData.name,
      username: editFormData.username,
      email: editFormData.email,
      role: editFormData.role,
      location: editFormData.location,
      commissionRate: Number(editFormData.commissionRate),
      avatar: editFormData.avatar,
    };

    if (editPassword && editPassword.trim()) {
      payload.password = editPassword.trim();
    }

    try {
      const res = await updateUser(inspectedUser.id, payload);
      if (res.success && res.user) {
        setInspectedUser(res.user);
        setSaveUserMsg({ type: 'success', text: res.message });
        setIsEditingUser(false);
        if (editPassword.trim()) {
          setLastAssignedPassword(editPassword.trim());
        }
        // Refresh commission rate history after update
        loadCommissionHistory(inspectedUser.id);
      } else {
        setSaveUserMsg({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setSaveUserMsg({ type: 'error', text: err?.message || 'Erreur lors de la mise à jour.' });
    } finally {
      setIsSavingUser(false);
    }
  };

  const generateQuickPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%&*';
    let generated = 'Dx#';
    for (let i = 0; i < 7; i++) {
      generated += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setQuickPassword(generated);
    setShowQuickPassword(true);
  };

  const handleUpdatePasswordOnly = async () => {
    if (!inspectedUser || !quickPassword.trim()) return;
    setIsUpdatingPassword(true);
    setPasswordMsg(null);

    try {
      const res = await updateUser(inspectedUser.id, { password: quickPassword.trim() });
      if (res.success) {
        setLastAssignedPassword(quickPassword.trim());
        setPasswordMsg({ type: 'success', text: 'Nouveau mot de passe enregistré avec succès pour cet agent !' });
        setQuickPassword('');
      } else {
        setPasswordMsg({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setPasswordMsg({ type: 'error', text: err?.message || 'Erreur lors de la modification du mot de passe.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPassword(true);
    setTimeout(() => setCopiedPassword(false), 2000);
  };

  // Load commission rate history when inspecting an agent
  useEffect(() => {
    if (inspectedUser) {
      loadCommissionHistory(inspectedUser.id);
    }
  }, [inspectedUser, loadCommissionHistory]);

  // Load commission rate history for all agents on mount for accurate calculations
  useEffect(() => {
    availableUsers.forEach(u => {
      loadCommissionHistory(u.id);
    });
  }, [availableUsers, loadCommissionHistory]);

  const allOperators: OperatorCode[] = ['moncash', 'natcash', 'digicel', 'natcom', 'claro', 'altice', 'zelle'];

  const filteredUsers = availableUsers.filter((u) => {
    return (
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.username && u.username.toLowerCase().includes(searchQuery.toLowerCase())) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.nodeId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.location.toLowerCase().includes(searchQuery.toLowerCase())
    );
  });

  const userTotalPages = Math.ceil(filteredUsers.length / USERS_PAGE_SIZE) || 1;
  const paginatedUsers = filteredUsers.slice((userPage - 1) * USERS_PAGE_SIZE, userPage * USERS_PAGE_SIZE);

  React.useEffect(() => {
    setUserPage(1);
  }, [searchQuery, selectedDateRange]);

  const toggleOperatorPermission = (userId: string, operator: OperatorCode) => {
    const userPerm = permissions.find(p => p.userId === userId);
    if (!userPerm) return;

    if (userPerm.role === 'gestionnaire' && (operator === 'natcash' || operator === 'natcom')) {
      alert("Les transferts Natcash et Natcom sont réservés aux agents d'exécution.");
      return;
    }

    const currentServices = userPerm.servicesAllowed || [];
    const isAllowed = currentServices.includes(operator);
    
    const updatedServices = isAllowed 
      ? currentServices.filter(s => s !== operator)
      : [...currentServices, operator];

    updateUserPermissions(userId, { servicesAllowed: updatedServices });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.email) {
      setFormMsg({ type: 'error', text: 'Veuillez remplir le nom et le courriel.' });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await addUser(formData);
      if (res.success) {
        setFormMsg({ type: 'success', text: res.message });
        setFormData({
          name: '',
          username: '',
          email: '',
          password: '',
          role: 'agent_rd',
          location: 'Agence Santo Domingo',
          nodeId: `node-agent-${Math.floor(100 + Math.random() * 900)}`,
          avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
          status: 'online',
          commissionRate: 1.0
        });
        setShowPassword(false);
      } else {
        setFormMsg({ type: 'error', text: res.message });
      }
    } catch (err: any) {
      setFormMsg({ type: 'error', text: err?.message || 'Erreur lors de la création de l\'utilisateur.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  /* -------------------------------------------------------------------------- */
  /* FULL-PAGE USER DETAILS VIEW (RENDERED WHEN ADMIN CLICKS VOIR UTILISATEUR)  */
  /* -------------------------------------------------------------------------- */
  if (inspectedUser) {
    const userPerm = permissions.find(p => p.userId === inspectedUser.id);
    const isOffline = inspectedUser.status === 'offline';

    // Transactions matching this user
    const userTx = transactions.filter(t => {
      const nameMatch = (t.assignedToName && t.assignedToName.toLowerCase().includes(inspectedUser.name.toLowerCase())) ||
                        (t.createdByName && t.createdByName.toLowerCase().includes(inspectedUser.name.toLowerCase()));
      const nodeMatch = (t.createdByNode && t.createdByNode === inspectedUser.nodeId) ||
                        (t.assignedToNode && t.assignedToNode === inspectedUser.nodeId);
      const userMatch = inspectedUser.username && (
        (t.createdByName && t.createdByName.toLowerCase().includes(inspectedUser.username.toLowerCase())) ||
        (t.assignedToName && t.assignedToName.toLowerCase().includes(inspectedUser.username.toLowerCase()))
      );
      return nameMatch || nodeMatch || userMatch;
    });

    // Settlements matching this user
    const userSettlements = settlements.filter(s => 
      s.agentId === inspectedUser.id || 
      s.agentName.toLowerCase() === inspectedUser.name.toLowerCase() ||
      (inspectedUser.username && s.agentName.toLowerCase().includes(inspectedUser.username.toLowerCase()))
    );

    // Period-filtered transactions using the dynamic date range calendar
    const periodTx = userTx.filter(t => isDateInFilter(t.createdAt));
    const periodVolumeDOP = periodTx.reduce((sum, t) => sum + (t.amountDOP || 0), 0);
    const periodTxCount = periodTx.length;

    // Commission agent on period (time-aware using historical commission rates)
    const periodCommissionDOP = periodTx.reduce((sum, t) => {
      if (t.serviceType === 'haiti_inbound_cash') return sum;
      const rateForTx = getEffectiveRateForDate(t.createdAt, inspectedUser);
      if (rateForTx <= 0) return sum;
      return sum + Math.round(getAgentCommissionBaseDOP(t) * (rateForTx / 100));
    }, 0);

    // Service breakdown
    const servicesList: { code: OperatorCode; name: string; brandColor: string; bgBadge: string }[] = [
      { code: 'moncash', name: 'MonCash', brandColor: '#EF4444', bgBadge: 'bg-red-50 text-red-700 border-red-200' },
      { code: 'natcash', name: 'Natcash', brandColor: '#2563EB', bgBadge: 'bg-blue-50 text-blue-700 border-blue-200' },
      { code: 'digicel', name: 'Digicel Top-up', brandColor: '#DC2626', bgBadge: 'bg-rose-50 text-rose-700 border-rose-200' },
      { code: 'claro', name: 'Claro RD', brandColor: '#D97706', bgBadge: 'bg-amber-50 text-amber-700 border-amber-200' },
      { code: 'altice', name: 'Altice RD', brandColor: '#4F46E5', bgBadge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
      { code: 'natcom', name: 'Natcom Top-up', brandColor: '#0891B2', bgBadge: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
      { code: 'zelle', name: 'Zelle USA', brandColor: '#7C3AED', bgBadge: 'bg-purple-50 text-purple-700 border-purple-200' },
    ];

    const periodServiceBreakdown = servicesList.map(svc => {
      const txs = periodTx.filter(t => t.operator === svc.code);
      const count = txs.length;
      const volumeDOP = txs.reduce((sum, t) => sum + (t.amountDOP || 0), 0);
      const commDOP = txs.reduce((sum, t) => {
        if (t.serviceType === 'haiti_inbound_cash') return sum;
        const rateForTx = getEffectiveRateForDate(t.createdAt, inspectedUser);
        if (rateForTx <= 0) return sum;
        return sum + Math.round(getAgentCommissionBaseDOP(t) * (rateForTx / 100));
      }, 0);
      const percentage = periodVolumeDOP > 0 ? Math.round((volumeDOP / periodVolumeDOP) * 100) : 0;
      return {
        ...svc,
        count,
        volumeDOP,
        commDOP,
        percentage,
      };
    });

    // Period deposits to Admin
    const periodDepositsList: Array<{ amount: number; date: string; note: string; recordedBy: string }> = [];
    userSettlements.forEach(s => {
      if (s.deposits && s.deposits.length > 0) {
        s.deposits.forEach(d => {
          if (isDateInFilter(d.date)) {
            periodDepositsList.push(d);
          }
        });
      } else if (s.amountDeposited > 0 && isDateInFilter(s.startDate)) {
        periodDepositsList.push({
          amount: s.amountDeposited,
          date: s.startDate,
          note: 'Dépôt hebdomadaire enregistré',
          recordedBy: 'Admin',
        });
      }
    });

    const periodDepositedToAdmin = periodDepositsList.reduce((sum, d) => sum + d.amount, 0);

    // Net expected on period and debt due to admin
    const periodNetExpected = Math.max(0, periodVolumeDOP - periodCommissionDOP);
    const periodDueToAdmin = Math.max(0, periodNetExpected - periodDepositedToAdmin);

    // Cumulative totals
    const totalCollectedAllTime = userTx.reduce((sum, t) => sum + (t.amountDOP || 0), 0);
    const totalDepositedAllTime = userSettlements.reduce((sum, s) => sum + s.amountDeposited, 0);
    const totalCommissionsAllTime = userTx.reduce((sum, t) => {
      if (t.serviceType === 'haiti_inbound_cash') return sum;
      const rateForTx = getEffectiveRateForDate(t.createdAt, inspectedUser);
      if (rateForTx <= 0) return sum;
      return sum + Math.round(getAgentCommissionBaseDOP(t) * (rateForTx / 100));
    }, 0);
    const cumulativeDebtAllTime = userSettlements.length > 0 
      ? userSettlements.reduce((sum, s) => sum + s.remainingBalance, 0)
      : Math.max(0, (totalCollectedAllTime - totalCommissionsAllTime) - totalDepositedAllTime);

    // PDF Download Generator Function
    const handleDownloadPDF = () => {
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const periodLabel = selectedDateRange.label;

      // Header Background Banner
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, 210, 34, 'F');

      // Brand Name
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(255, 255, 255);
      doc.text("ALEXIS TRANSFERENCIA", 14, 13);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text("Plateforme de Gestion & Transferts Transfrontaliers (RD - Haïti)", 14, 19);
      doc.text("Direction Financière & Contrôle des Opérations", 14, 24);

      // Right Title Badge
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(52, 211, 153);
      doc.text("FICHE AGENT & BILAN FINANCIER", 196, 13, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(226, 232, 240);
      doc.text(`Période filtrée : ${periodLabel.toUpperCase()}`, 196, 19, { align: 'right' });
      doc.text(`Date d'export : ${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`, 196, 24, { align: 'right' });

      // 1. Profil Employé Card
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(14, 40, 182, 25, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(`Employé : ${inspectedUser.name}`, 18, 47);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(`Identifiant : @${inspectedUser.username || inspectedUser.email.split('@')[0]}`, 18, 53);
      doc.text(`Courriel : ${inspectedUser.email}`, 18, 59);

      doc.text(`Code Guichet : ${inspectedUser.nodeId}`, 105, 47);
      doc.text(`Rôle : ${inspectedUser.role.toUpperCase()}`, 105, 53);
      doc.text(`Agence : ${inspectedUser.location}`, 105, 59);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(16, 185, 129);
      doc.text(`Taux Commission : ${inspectedUser.commissionRate !== undefined ? inspectedUser.commissionRate : 1.0}%`, 160, 47);
      doc.setTextColor(inspectedUser.status === 'offline' ? 225 : 16, inspectedUser.status === 'offline' ? 29 : 185, 72);
      doc.text(`Statut : ${inspectedUser.status.toUpperCase()}`, 160, 53);

      // 2. Synthèse Financière (4 Boxes)
      const boxes = [
        { title: "VOLUME TOTAL TRAITÉ", val: `${periodVolumeDOP.toLocaleString()} DOP`, sub: `${periodTxCount} transactions`, fill: [239, 246, 255], border: [147, 197, 253], textCol: [30, 58, 138] },
        { title: "DÉPOSÉ À L'ADMIN", val: `${periodDepositedToAdmin.toLocaleString()} DOP`, sub: "Versements confirmés", fill: [236, 253, 245], border: [110, 231, 183], textCol: [6, 95, 70] },
        { title: "MONTANT DÛ ADMIN", val: inspectedUser.role === 'agent_haiti' ? '—' : `${periodDueToAdmin.toLocaleString()} DOP`, sub: inspectedUser.role === 'agent_haiti' ? 'Non applicable (Agent Haïti)' : periodDueToAdmin > 0 ? "🔴 Reste à reverser" : "🟢 Tout Payé (0 DOP)", fill: [255, 241, 242], border: [254, 205, 211], textCol: [159, 18, 57] },
        { title: "COMMISSIONS AGENT", val: `+${periodCommissionDOP.toLocaleString()} DOP`, sub: "Gains de l'employé", fill: [245, 243, 255], border: [216, 180, 254], textCol: [91, 33, 182] },
      ];

      boxes.forEach((b, i) => {
        const x = 14 + (i * 46.5);
        doc.setFillColor(b.fill[0], b.fill[1], b.fill[2]);
        doc.setDrawColor(b.border[0], b.border[1], b.border[2]);
        doc.roundedRect(x, 70, 43, 22, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(b.textCol[0], b.textCol[1], b.textCol[2]);
        doc.text(b.title, x + 3, 76);

        doc.setFontSize(10);
        doc.text(b.val, x + 3, 83);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(b.sub, x + 3, 88);
      });

      // 3. Répartition des Transactions Divisée par Service
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text("RÉPARTITION DES TRANSACTIONS PAR SERVICE / OPÉRATEUR", 14, 100);

      // Table Header
      doc.setFillColor(30, 41, 59);
      doc.rect(14, 104, 182, 7, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      doc.text("SERVICE / OPÉRATEUR", 18, 108.5);
      doc.text("NB TRANSACTIONS", 80, 108.5);
      doc.text("VOLUME EFFECTUÉ (DOP)", 118, 108.5);
      doc.text("COMMISSIONS (DOP)", 156, 108.5);
      doc.text("PART %", 184, 108.5);

      let curY = 111;
      periodServiceBreakdown.forEach((svc, idx) => {
        const isEven = idx % 2 === 0;
        doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
        doc.rect(14, curY, 182, 6.5, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(14, curY + 6.5, 196, curY + 6.5);

        doc.setFont('helvetica', svc.count > 0 ? 'bold' : 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(15, 23, 42);
        doc.text(svc.name, 18, curY + 4.5);
        doc.text(String(svc.count), 85, curY + 4.5);
        doc.text(`${svc.volumeDOP.toLocaleString()} DOP`, 122, curY + 4.5);
        doc.text(`${svc.commDOP.toLocaleString()} DOP`, 160, curY + 4.5);
        doc.text(`${svc.percentage}%`, 186, curY + 4.5);

        curY += 6.5;
      });

      // Total Row
      doc.setFillColor(241, 245, 249);
      doc.rect(14, curY, 182, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text("TOTAL PÉRIODE", 18, curY + 4.5);
      doc.text(String(periodTxCount), 85, curY + 4.5);
      doc.text(`${periodVolumeDOP.toLocaleString()} DOP`, 122, curY + 4.5);
      doc.text(`${periodCommissionDOP.toLocaleString()} DOP`, 160, curY + 4.5);
      doc.text("100%", 186, curY + 4.5);

      curY += 13;

      // 4. Historique des Versements / Dépôts Versés à l'Admin
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text("DÉTAIL DES DÉPÔTS & VERSEMENTS EFFECTUÉS À L'ADMINISTRATION", 14, curY);

      curY += 4;
      doc.setFillColor(30, 41, 59);
      doc.rect(14, curY, 182, 7, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      doc.text("DATE & HEURE", 18, curY + 4.5);
      doc.text("MONTANT DÉPOSÉ (DOP)", 75, curY + 4.5);
      doc.text("NOTE / RÉFÉRENCE", 120, curY + 4.5);
      doc.text("ENREGISTRÉ PAR", 168, curY + 4.5);

      curY += 7;

      if (periodDepositsList.length === 0) {
        doc.setFillColor(255, 255, 255);
        doc.rect(14, curY, 182, 8, 'F');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text("Aucun dépôt enregistré pour cet agent sur la période sélectionnée.", 18, curY + 5.5);
        curY += 8;
      } else {
        periodDepositsList.slice(0, 7).forEach((dep, idx) => {
          const isEven = idx % 2 === 0;
          doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
          doc.rect(14, curY, 182, 6.5, 'F');
          doc.setDrawColor(226, 232, 240);
          doc.line(14, curY + 6.5, 196, curY + 6.5);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(15, 23, 42);
          doc.text(dep.date || '-', 18, curY + 4.5);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(37, 99, 235);
          doc.text(`${dep.amount.toLocaleString()} DOP`, 75, curY + 4.5);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(71, 85, 105);
          doc.text(dep.note || 'Versement guichet', 120, curY + 4.5);
          doc.text(dep.recordedBy || 'Admin', 168, curY + 4.5);

          curY += 6.5;
        });
      }

      // 5. Signatures & Validation
      const signY = 250;
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(14, signY, 85, 26, 2, 2);
      doc.roundedRect(111, signY, 85, 26, 2, 2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text("SIGNATURE & ACCORD DE L'AGENT", 18, signY + 6);
      doc.text("VISA DIRECTION & VALIDATION ADMIN", 115, signY + 6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(148, 163, 184);
      doc.text(`Certifié exact par ${inspectedUser.name}`, 18, signY + 22);
      doc.text("Tampon & Signature Direction Générale", 115, signY + 22);

      // Footer
      doc.setFontSize(6.5);
      doc.setTextColor(148, 163, 184);
      doc.text("Alexis Transferencia - Document Officiel de Contrôle de Caisse et Supervision Bancaire - Tous droits réservés", 105, 288, { align: 'center' });

      // Trigger download
      const safeName = inspectedUser.name.replace(/[^a-zA-Z0-9]/g, '_');
      const safePeriod = selectedDateRange.label.replace(/[^a-zA-Z0-9]/g, '_');
      doc.save(`Rapport_Agent_${safeName}_${safePeriod}.pdf`);
    };

    return (
      <div className="p-3 sm:p-6 space-y-4 sm:space-y-6 max-w-[1400px] mx-auto animate-in fade-in pb-28 md:pb-6">
        
        {/* Navigation Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={() => {
                setInspectedUser(null);
                setIsEditingUser(false);
                setSaveUserMsg(null);
                setPasswordMsg(null);
              }}
              className="p-2 sm:px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors flex items-center gap-1.5 font-bold text-xs whitespace-nowrap flex-shrink-0 cursor-pointer"
              title="Retour à la Liste"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline whitespace-nowrap">Retour à la Liste</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                <span className="hidden sm:inline">Fiche Profil Employé Nœud</span>
                <span className="sm:hidden">Profil Employé</span>
                <span className="font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg text-xs sm:text-sm border border-blue-200 shrink-0">
                  {inspectedUser.nodeId}
                </span>
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 font-medium mt-0.5 truncate sm:whitespace-normal">
                <span className="hidden sm:inline">Supervision des privilèges, gestion du mot de passe et modification des informations agent.</span>
                <span className="sm:hidden">Gestion des accès & privilèges</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-nowrap self-end sm:self-auto shrink-0">
            {currentUser.role === 'admin' && (
              <button
                onClick={() => {
                  if (isEditingUser) {
                    setIsEditingUser(false);
                  } else {
                    handleStartEdit(inspectedUser);
                  }
                }}
                className={`p-2.5 sm:px-4 sm:py-2.5 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 whitespace-nowrap flex-shrink-0 cursor-pointer ${
                  isEditingUser
                    ? 'bg-slate-800 hover:bg-slate-900 text-white'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
                title={isEditingUser ? 'Fermer le Mode Édition' : 'Modifier les Informations'}
              >
                <Edit3 className="w-4 h-4" />
                <span className="hidden sm:inline">{isEditingUser ? 'Fermer le Mode Édition' : 'Modifier les Informations'}</span>
              </button>
            )}

            {currentUser.role === 'admin' && inspectedUser.id !== currentUser.id && (
              <button
                onClick={() => {
                  toggleUserStatus(inspectedUser.id);
                  setInspectedUser({
                    ...inspectedUser,
                    status: isOffline ? 'online' : 'offline'
                  });
                }}
                className={`p-2.5 sm:px-4 sm:py-2.5 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 whitespace-nowrap flex-shrink-0 cursor-pointer ${
                  isOffline 
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white' 
                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                }`}
                title={isOffline ? 'Activer le Compte' : 'Désactiver le Compte'}
              >
                <Power className="w-4 h-4" />
                <span className="hidden sm:inline">{isOffline ? 'Activer le Compte' : 'Désactiver le Compte'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Global Action Feedback Alert Messages */}
        {saveUserMsg && (
          <div className={`p-4 rounded-2xl text-xs font-extrabold flex items-center justify-between shadow-2xs animate-in fade-in ${
            saveUserMsg.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
          }`}>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>{saveUserMsg.text}</span>
            </div>
            <button onClick={() => setSaveUserMsg(null)} className="underline text-white text-xs">Fermer</button>
          </div>
        )}

        {passwordMsg && (
          <div className={`p-4 rounded-2xl text-xs font-extrabold flex items-center justify-between shadow-2xs animate-in fade-in ${
            passwordMsg.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
          }`}>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>{passwordMsg.text}</span>
            </div>
            <button onClick={() => setPasswordMsg(null)} className="underline text-white text-xs">Fermer</button>
          </div>
        )}

        {/* 2-Column Full-Page User View */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Main Left: Profile Identity, Edit Form & Password Management */}
          <div className="lg:col-span-2 space-y-6">
            
            {/* FULL EDIT USER PROFILE CARD (WHEN ADMIN CLICKS MODIFIER) */}
            {isEditingUser ? (
              <div className="bg-white rounded-2xl border-2 border-blue-500/30 p-6 space-y-6 shadow-sm animate-in fade-in">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200">
                      <Edit3 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-black text-slate-900 text-base">Modifier le Profil & Identifiants</h3>
                      <p className="text-xs text-slate-500 font-medium">Modification des informations personnelles, du rôle et du mot de passe</p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-lg font-bold">
                    {inspectedUser.nodeId}
                  </span>
                </div>

                {/* Photo de Profil (Avatar) */}
                <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                      <Camera className="w-4 h-4 text-blue-600" />
                      <span>Photo de Profil</span>
                    </label>
                    {editFormData.avatar && (
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, avatar: '' })}
                        className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Supprimer la photo</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    <div className="relative group flex-shrink-0">
                      {editFormData.avatar ? (
                        <img 
                          src={editFormData.avatar} 
                          alt="Aperçu" 
                          className="w-20 h-20 rounded-2xl object-cover border-2 border-blue-400 shadow-md"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-2xl bg-slate-200 text-slate-600 font-black text-xl flex items-center justify-center border-2 border-dashed border-slate-300">
                          {editFormData.name ? editFormData.name.charAt(0).toUpperCase() : <UserIcon className="w-8 h-8 opacity-40" />}
                        </div>
                      )}
                      <label 
                        htmlFor="edit-avatar-upload" 
                        className="absolute inset-0 bg-black/40 text-white rounded-2xl flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer text-[10px] font-bold"
                      >
                        <Camera className="w-5 h-5 mb-0.5" />
                        Changer
                      </label>
                      <input
                        id="edit-avatar-upload"
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleAvatarFile(file, true);
                        }}
                      />
                    </div>

                    <div className="flex-1 space-y-2 w-full">
                      <div className="flex items-center gap-2">
                        <label 
                          htmlFor="edit-avatar-upload"
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Téléverser depuis l'appareil</span>
                        </label>
                        <span className="text-[10px] text-slate-400 font-medium">JPEG, PNG ou WebP</span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Modèles :</span>
                        {AVATAR_PRESETS.map((preset, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setEditFormData({ ...editFormData, avatar: preset })}
                            className={`w-7 h-7 rounded-full overflow-hidden border-2 transition-all cursor-pointer ${
                              editFormData.avatar === preset ? 'border-blue-600 ring-2 ring-blue-200 scale-110' : 'border-slate-200 hover:border-slate-400 opacity-70 hover:opacity-100'
                            }`}
                          >
                            <img src={preset} alt={`Modèle ${idx + 1}`} className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>

                      <input
                        type="url"
                        value={editFormData.avatar}
                        onChange={(e) => setEditFormData({ ...editFormData, avatar: e.target.value })}
                        placeholder="Ou collez l'URL d'une image (https://...)"
                        className="w-full bg-white border border-slate-200 text-[11px] font-mono text-slate-700 px-3 py-1.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-sans">
                  {/* Nom Complet */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Nom Complet de l'Employé *</label>
                    <input
                      type="text"
                      value={editFormData.name}
                      onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      required
                    />
                  </div>

                  {/* Nom d'utilisateur (Username) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Nom d'Utilisateur (Username) *</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 font-bold text-xs">
                        @
                      </div>
                      <input
                        type="text"
                        value={editFormData.username}
                        onChange={(e) => setEditFormData({ ...editFormData, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })}
                        className="w-full bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 pl-7 pr-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        required
                      />
                    </div>
                  </div>

                  {/* Courriel Professionnel */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Courriel Professionnel *</label>
                    <input
                      type="email"
                      value={editFormData.email}
                      onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      required
                    />
                  </div>

                  {/* Rôle Système */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Rôle Système & Privilèges *</label>
                    <select
                      value={editFormData.role}
                      onChange={(e) => setEditFormData({ ...editFormData, role: e.target.value as Role })}
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    >
                      <option value="agent_rd">Agent RD (Guichet Saisie Rep. Dom.)</option>
                      <option value="agent_haiti">Agent Haïti (Décaissement Natcash/Natcom)</option>
                      <option value="gestionnaire">Gestionnaire (Flux MonCash/Digicel)</option>
                      <option value="admin">Administrateur Système (Accès Global)</option>
                    </select>
                  </div>

                  {/* Localisation Agence */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Localisation / Agence Physique *</label>
                    <input
                      type="text"
                      value={editFormData.location}
                      onChange={(e) => setEditFormData({ ...editFormData, location: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      required
                    />
                  </div>

                  {/* Taux de Commission Agent (%) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Taux de Commission Agent (%) *</label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={editFormData.commissionRate}
                        onChange={(e) => setEditFormData({ ...editFormData, commissionRate: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 pl-3.5 pr-8 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        required
                      />
                      <span className="absolute inset-y-0 right-0 pr-3 flex items-center font-mono font-bold text-xs text-slate-400">%</span>
                    </div>
                  </div>

                  {/* Modifier Mot de passe (Optionnel dans la fiche) */}
                  <div className="sm:col-span-2 pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">Changer le Mot de Passe (Optionnel)</label>
                      <button
                        type="button"
                        onClick={() => {
                          const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%&*';
                          let gen = 'Dx#';
                          for (let i = 0; i < 7; i++) gen += chars.charAt(Math.floor(Math.random() * chars.length));
                          setEditPassword(gen);
                          setShowEditPassword(true);
                        }}
                        className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        Générer sécurisé
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showEditPassword ? 'text' : 'password'}
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder="Laisser vide pour conserver le mot de passe actuel..."
                        className="w-full bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 pl-3.5 pr-20 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                      <div className="absolute inset-y-0 right-0 pr-3 flex items-center gap-1.5">
                        {editPassword && (
                          <button
                            type="button"
                            onClick={() => copyToClipboard(editPassword)}
                            className="text-slate-400 hover:text-blue-600 transition-colors p-1"
                            title="Copier le mot de passe"
                          >
                            {copiedPassword ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowEditPassword(!showEditPassword)}
                          className="text-slate-400 hover:text-slate-700 transition-colors p-1"
                          title={showEditPassword ? "Masquer" : "Afficher"}
                        >
                          {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">Si vous saisissez un nouveau mot de passe, il remplacera l'ancien avec hachage bcrypt.</p>
                  </div>
                </div>

                {/* Form Buttons */}
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setIsEditingUser(false)}
                    className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-200 transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveUser}
                    disabled={isSavingUser}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs px-6 py-2.5 rounded-xl transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingUser ? 'Enregistrement en cours...' : 'Enregistrer les Modifications'}</span>
                  </button>
                </div>
              </div>
            ) : (
              /* STANDARD IDENTITY CARD */
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-6 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-4">
                    <img 
                      src={inspectedUser.avatar} 
                      alt={inspectedUser.name} 
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-slate-200 shadow-sm"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-black text-slate-900 text-lg">{inspectedUser.name}</h3>
                        {inspectedUser.username && (
                          <span className="text-xs bg-slate-100 text-slate-700 font-mono px-2 py-0.5 rounded-md font-bold border border-slate-200">
                            @{inspectedUser.username}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        {inspectedUser.email}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-nowrap flex-shrink-0">
                    {currentUser.role === 'admin' && (
                      <button
                        onClick={() => handleStartEdit(inspectedUser)}
                        className="p-2 sm:px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors font-bold text-xs flex items-center gap-1 border border-slate-200 whitespace-nowrap flex-shrink-0 cursor-pointer"
                        title="Modifier les données de cet agent"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                        <span className="hidden sm:inline whitespace-nowrap">Modifier</span>
                      </button>
                    )}
                    <span className={`px-2.5 sm:px-3 py-1 rounded-xl text-[10px] sm:text-xs font-extrabold uppercase tracking-wider whitespace-nowrap flex-shrink-0 ${
                      inspectedUser.role === 'admin' ? 'bg-purple-100 text-purple-900 border border-purple-200' :
                      inspectedUser.role === 'agent_rd' ? 'bg-blue-100 text-blue-900 border border-blue-200' :
                      inspectedUser.role === 'agent_haiti' ? 'bg-emerald-100 text-emerald-900 border border-emerald-200' :
                      'bg-amber-100 text-amber-900 border border-amber-200'
                    }`}>
                      {inspectedUser.role.replace('_', ' ')}
                    </span>
                    <span className={`px-2.5 sm:px-3 py-1 text-[10px] sm:text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 ${
                      isOffline ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isOffline ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
                      <span className="hidden sm:inline whitespace-nowrap">{isOffline ? 'INACTIF' : 'ACTIF EN LIGNE'}</span>
                      <span className="sm:hidden whitespace-nowrap">{isOffline ? 'OFF' : 'ON'}</span>
                    </span>
                  </div>
                </div>

                {/* BLOC STATISTIQUES, FILTRE TEMPOREL & RAPPORT PDF */}
                <div className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-xs space-y-5">
                  
                  {/* Barre d'outils : Calendrier par Semaine & Téléchargement PDF */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-blue-600" />
                        <h4 className="font-black text-slate-900 text-xs sm:text-sm tracking-tight">
                          <span className="hidden sm:inline">Statistiques d'Activité & Bilan Financier</span>
                          <span className="sm:hidden">Activité & Bilan Financier</span>
                        </h4>
                      </div>
                      <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                        <span className="hidden sm:inline">Filtrage par semaine avec division par service.</span>
                        <span className="sm:hidden">Filtrage hebdomadaire par service.</span>
                      </p>
                    </div>

                    {/* Bouton Télécharger Rapport PDF */}
                    <button
                      type="button"
                      onClick={handleDownloadPDF}
                      className="p-2 sm:px-3.5 sm:py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95 self-start sm:self-auto"
                      title="Télécharger le rapport complet au format PDF"
                    >
                      <FileDown className="w-4 h-4 text-blue-200" />
                      <span className="hidden sm:inline">Télécharger PDF</span>
                    </button>
                  </div>

                  {/* Calendrier de sélection identique à Trésorerie & Dashboard */}
                  <div className="bg-slate-50/90 border border-slate-200/90 p-3 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5 mr-1">
                        <Calendar className="w-4 h-4 text-blue-600" />
                        <span>{t('filter_period', 'Période & Calendrier :')}</span>
                      </span>
                      <DateRangePicker value={selectedDateRange} onChange={setSelectedDateRange} align="left" />
                    </div>

                    <div className="flex items-center gap-2 text-xs font-bold text-slate-500 bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
                      <Clock className="w-3.5 h-3.5 text-blue-500" />
                      <span>{selectedDateRange.label}</span>
                    </div>
                  </div>

                  {/* 4 Cartes KPIs Financiers sur la Période */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    
                    {/* 1. Volume Total Traité (Argent Effectué) */}
                    <div className="bg-blue-50/70 border border-blue-200/80 p-4 rounded-2xl space-y-1">
                      <div className="flex items-center justify-between text-blue-700">
                        <span className="text-[10px] font-black uppercase tracking-wider">Argent Effectué</span>
                        <DollarSign className="w-4 h-4 text-blue-600" />
                      </div>
                      <p className="text-xl font-black text-slate-900 font-mono">
                        {periodVolumeDOP.toLocaleString()} DOP
                      </p>
                      <p className="text-[10px] text-blue-600 font-bold">
                        {periodTxCount} transactions sur la période
                      </p>
                    </div>

                    {/* 2. Dépôts Versés à l'Admin */}
                    <div className="bg-emerald-50/70 border border-emerald-200/80 p-4 rounded-2xl space-y-1">
                      <div className="flex items-center justify-between text-emerald-700">
                        <span className="text-[10px] font-black uppercase tracking-wider">Déposé à l'Admin</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      </div>
                      <p className="text-xl font-black text-emerald-700 font-mono">
                        {inspectedUser.role === 'agent_haiti' ? '—' : `${periodDepositedToAdmin.toLocaleString()} DOP`}
                      </p>
                      <p className="text-[10px] text-emerald-600 font-bold">
                        {inspectedUser.role === 'agent_haiti' ? 'Non applicable (Agent Haïti)' : `${periodDepositsList.length} versements enregistrés`}
                      </p>
                    </div>

                    {/* 3. Montant Dû à l'Admin (Dette) */}
                    <div className={`p-4 rounded-2xl border space-y-1 ${
                      inspectedUser.role === 'agent_haiti'
                        ? 'bg-slate-50 border-slate-200/80'
                        : periodDueToAdmin > 0
                        ? 'bg-rose-50/80 border-rose-200/80'
                        : 'bg-emerald-50/60 border-emerald-200/70'
                    }`}>
                      <div className="flex items-center justify-between">
                        <span className={`text-[10px] font-black uppercase tracking-wider ${
                          inspectedUser.role === 'agent_haiti'
                            ? 'text-slate-500'
                            : periodDueToAdmin > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}>
                          Dû à l'Admin
                        </span>
                        {inspectedUser.role === 'agent_haiti' ? (
                          <span className="text-xs text-slate-400 font-bold">—</span>
                        ) : periodDueToAdmin > 0 ? (
                          <AlertCircle className="w-4 h-4 text-rose-600" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        )}
                      </div>
                      <p className={`text-xl font-black font-mono ${
                        inspectedUser.role === 'agent_haiti'
                          ? 'text-slate-400'
                          : periodDueToAdmin > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}>
                        {inspectedUser.role === 'agent_haiti' ? '—' : `${periodDueToAdmin.toLocaleString()} DOP`}
                      </p>
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                        inspectedUser.role === 'agent_haiti'
                          ? 'bg-slate-200/70 text-slate-600'
                          : periodDueToAdmin > 0 ? 'bg-rose-200/70 text-rose-900' : 'bg-emerald-200/70 text-emerald-900'
                      }`}>
                        {inspectedUser.role === 'agent_haiti' ? '— (Non applicable)' : periodDueToAdmin > 0 ? '🔴 Reste à reverser' : '🟢 Tout Réglé (0 DOP)'}
                      </span>
                    </div>

                    {/* 4. Commissions Récoltées par l'Agent */}
                    <div className="bg-purple-50/70 border border-purple-200/80 p-4 rounded-2xl space-y-1">
                      <div className="flex items-center justify-between text-purple-700">
                        <span className="text-[10px] font-black uppercase tracking-wider">Commission Agent</span>
                        <TrendingUp className="w-4 h-4 text-purple-600" />
                      </div>
                      <p className="text-xl font-black text-purple-700 font-mono">
                        +{periodCommissionDOP.toLocaleString()} DOP
                      </p>
                      <p className="text-[10px] text-purple-600 font-bold">
                        Taux appliqué : {inspectedUser.commissionRate !== undefined ? inspectedUser.commissionRate : 1.0}%
                      </p>
                    </div>

                  </div>

                  {/* Division des Transactions par Service / Opérateur */}
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <Layers className="w-4 h-4 text-slate-500" />
                        <span>Transactions Effectuées par Service ({periodTxCount})</span>
                      </h5>
                      <span className="text-[11px] text-slate-400 font-mono">
                        Période : {selectedDateRange.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {periodServiceBreakdown.map((svc) => (
                        <div
                          key={svc.code}
                          className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 hover:bg-white hover:border-slate-300 transition-all"
                        >
                          <div className="flex items-center justify-between">
                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase border ${svc.bgBadge}`}>
                              {svc.name}
                            </span>
                            <span className="text-xs font-black font-mono text-slate-900">
                              {svc.count} tx
                            </span>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between items-baseline text-xs font-mono">
                              <span className="text-[10px] text-slate-400 font-medium">Volume :</span>
                              <span className="font-extrabold text-slate-900">{svc.volumeDOP.toLocaleString()} DOP</span>
                            </div>
                            <div className="flex justify-between items-baseline text-xs font-mono">
                              <span className="text-[10px] text-slate-400 font-medium">Commission :</span>
                              <span className="font-bold text-emerald-600">+{svc.commDOP.toLocaleString()} DOP</span>
                            </div>
                          </div>

                          {/* Barre de progression (%) */}
                          <div className="space-y-0.5 pt-1">
                            <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.max(svc.percentage, svc.count > 0 ? 5 : 0)}%`,
                                  backgroundColor: svc.brandColor,
                                }}
                              />
                            </div>
                            <div className="text-right text-[9px] font-mono font-bold text-slate-400">
                              {svc.percentage}% du volume
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Historique des Dépôts Versés à l'Admin */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Dépôts Remis à l'Admin ({periodDepositsList.length})</span>
                      </h5>
                      <span className="text-xs font-black font-mono text-emerald-600">
                        Total : {periodDepositedToAdmin.toLocaleString()} DOP
                      </span>
                    </div>

                    {periodDepositsList.length === 0 ? (
                      <div className="p-3 bg-slate-50 rounded-xl text-center text-xs text-slate-400 font-medium">
                        Aucun versement spécifique enregistré pour cet agent sur cette période.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {periodDepositsList.map((dep, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/60 text-xs font-mono"
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                              <span className="text-slate-500 font-semibold">{dep.date}</span>
                              <span className="text-slate-400 text-[11px]">— {dep.note || 'Versement'}</span>
                            </div>
                            <span className="font-black text-emerald-700">
                              +{dep.amount.toLocaleString()} DOP
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Situation Cumulée Globale (All-Time) */}
                  <div className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-sans ${
                    inspectedUser.role === 'agent_haiti'
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : cumulativeDebtAllTime > 0
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  }`}>
                    <div className="flex items-center gap-2 font-bold">
                      {inspectedUser.role === 'agent_haiti' ? (
                        <span className="text-slate-400 font-mono font-bold">—</span>
                      ) : cumulativeDebtAllTime > 0 ? (
                        <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      )}
                      <span>
                        Situation Globale Cumulée (Toutes périodes confondues) :
                      </span>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-black font-mono self-start sm:self-auto ${
                      inspectedUser.role === 'agent_haiti'
                        ? 'bg-slate-200 text-slate-700'
                        : cumulativeDebtAllTime > 0 ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                    }`}>
                      {inspectedUser.role === 'agent_haiti' ? '— NON APPLICABLE (AGENT HAÏTI)' : cumulativeDebtAllTime > 0 ? `🔴 DETTE GLOBALE : ${cumulativeDebtAllTime.toLocaleString()} DOP` : '🟢 AUCUNE DETTE EN COURS'}
                    </span>
                  </div>

                </div>

                {/* Node Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs font-sans">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Code Agence / Guichet</span>
                    <p className="font-mono font-black text-slate-900 text-sm">{inspectedUser.nodeId}</p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Nom d'Utilisateur</span>
                    <p className="font-mono font-black text-blue-600 text-sm">
                      {inspectedUser.username ? `@${inspectedUser.username}` : `@${inspectedUser.email.split('@')[0]}`}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Taux de Commission</span>
                    <p className="font-mono font-black text-emerald-600 text-sm">
                      {inspectedUser.commissionRate !== undefined ? `${inspectedUser.commissionRate}%` : '1.0%'}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Localisation Agence</span>
                    <p className="font-bold text-slate-900 text-sm flex items-center gap-1.5 truncate">
                      <MapPin className="w-4 h-4 text-blue-600 flex-shrink-0" />
                      <span className="truncate">{inspectedUser.location}</span>
                    </p>
                  </div>
                </div>

                {/* Allowed Operators List */}
                <div className="space-y-3 pt-2">
                  <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                    Services & Opérateurs Autorisés
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {allOperators.map((op) => {
                      const isAllowed = userPerm?.servicesAllowed?.includes(op);
                      return (
                        <div 
                          key={op}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                            isAllowed 
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                              : 'bg-slate-100 text-slate-400 border-slate-200 opacity-60'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${isAllowed ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                          <span className="capitalize">{op}</span>
                          <span className="text-[10px] uppercase font-mono font-semibold">
                            {isAllowed ? 'Actif' : 'Bloqué'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Historique Temporel des Taux de Commission */}
                <div className="space-y-3 pt-4 border-t border-slate-200/80">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-emerald-600" />
                      <span>Historique des Taux de Commission de l'Agent</span>
                    </h4>
                    <span className="text-[11px] font-bold text-slate-400">
                      Taux actuel : <strong className="text-emerald-700">{inspectedUser.commissionRate !== undefined ? `${inspectedUser.commissionRate}%` : '1.0%'}</strong>
                    </span>
                  </div>

                  {(() => {
                    const history = commissionHistoryMap[inspectedUser.id] || [];
                    if (history.length === 0) {
                      return (
                        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs text-slate-500 font-medium flex items-center justify-between">
                          <span>Taux fixe appliqué depuis la création : <strong>{inspectedUser.commissionRate !== undefined ? `${inspectedUser.commissionRate}%` : '1.0%'}</strong></span>
                          <span className="text-[10px] text-slate-400 font-bold uppercase">Aucune modification historique</span>
                        </div>
                      );
                    }
                    const sortedHistory = [...history].sort((a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime());
                    return (
                      <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] tracking-wider">
                            <tr>
                              <th className="px-4 py-2.5">Date d'Application</th>
                              <th className="px-4 py-2.5 text-center">Taux (%)</th>
                              <th className="px-4 py-2.5">Modifié par</th>
                              <th className="px-4 py-2.5 text-right">Statut</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {sortedHistory.map((item, idx) => {
                              const isLatest = idx === 0;
                              const dateFormatted = new Date(item.effectiveFrom).toLocaleString('fr-FR', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              });
                              return (
                                <tr key={item.id || idx} className={isLatest ? 'bg-emerald-50/50 font-bold' : 'hover:bg-slate-50'}>
                                  <td className="px-4 py-2.5 text-slate-800 font-mono">{dateFormatted}</td>
                                  <td className="px-4 py-2.5 text-center">
                                    <span className={`px-2 py-0.5 rounded-lg font-mono font-black ${isLatest ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                                      {item.rate}%
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-600">{item.changedBy || 'Admin'}</td>
                                  <td className="px-4 py-2.5 text-right">
                                    {isLatest ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-600 text-white uppercase">En vigueur</span>
                                    ) : (
                                      <span className="text-slate-400 text-[10px] font-semibold">Période passée</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>

              </div>
            )}

            {/* SECURITY & PASSWORD MANAGEMENT CARD */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-5 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/80">
                    <Key className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 text-base">Sécurité & Gestion du Mot de Passe</h3>
                    <p className="text-xs text-slate-500 font-medium">Réinitialisation, visualisation et transmission du mot de passe pour cet agent</p>
                  </div>
                </div>
                <span className="text-[10px] font-extrabold font-mono bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-lg self-start sm:self-auto">
                  Gestion Admin
                </span>
              </div>

              {/* Dernier mot de passe généré ou défini */}
              {lastAssignedPassword && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5 text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Dernier mot de passe attribué à cet agent :
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(lastAssignedPassword)}
                      className="px-2.5 py-1 bg-white text-emerald-700 hover:bg-emerald-100 border border-emerald-300 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-2xs transition-all"
                    >
                      {copiedPassword ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPassword ? 'Copié !' : 'Copier'}</span>
                    </button>
                  </div>
                  <div className="p-2.5 bg-white rounded-lg border border-emerald-200 font-mono text-base font-black text-slate-900 select-all tracking-wider">
                    {lastAssignedPassword}
                  </div>
                  <p className="text-[11px] text-emerald-700 font-medium">
                    Vous pouvez copier ce mot de passe et le transmettre directement à l'employé pour sa connexion.
                  </p>
                </div>
              )}

              {/* Saisie & Génération Rapide */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">Définir / Réinitialiser le Mot de Passe de l'Agent</label>
                  <button
                    type="button"
                    onClick={generateQuickPassword}
                    className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Générer un mot de passe fort
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <input
                      type={showQuickPassword ? 'text' : 'password'}
                      value={quickPassword}
                      onChange={(e) => setQuickPassword(e.target.value)}
                      placeholder="Saisissez ou générez un nouveau mot de passe..."
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 pl-3.5 pr-20 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center gap-1.5">
                      {quickPassword && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(quickPassword)}
                          className="text-slate-400 hover:text-blue-600 transition-colors p-1"
                          title="Copier le mot de passe"
                        >
                          {copiedPassword ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowQuickPassword(!showQuickPassword)}
                        className="text-slate-400 hover:text-slate-700 transition-colors p-1"
                        title={showQuickPassword ? "Masquer" : "Afficher"}
                      >
                        {showQuickPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleUpdatePasswordOnly}
                    disabled={!quickPassword.trim() || isUpdatingPassword || currentUser.role !== 'admin'}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Key className="w-4 h-4" />
                    <span>{isUpdatingPassword ? 'Enregistrement...' : 'Appliquer ce Mot de Passe'}</span>
                  </button>
                </div>

                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-[11px] text-slate-500 font-medium space-y-1">
                  <p className="flex items-center gap-1.5 font-bold text-slate-700">
                    <Shield className="w-3.5 h-3.5 text-blue-600" />
                    Sécurité Cryptographique (Bcrypt) :
                  </p>
                  <p>
                    Conformément aux normes bancaires et de sécurité, les mots de passe sont hachés de manière irréversible avec bcrypt en base de données. L'administrateur peut à tout moment définir un nouveau mot de passe pour un agent, le révéler en clair ici et le copier pour le lui transmettre.
                  </p>
                </div>
              </div>
            </div>

          </div>

          {/* Right Column: User Metrics & Quick Admin Actions */}
          <div className="space-y-6">
            
            {/* Quick Actions Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3 shadow-2xs">
              <h3 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider border-b border-slate-100 pb-3">
                Actions Administrateur Rapides
              </h3>

              <div className="space-y-2 text-xs">
                {currentUser.role === 'admin' && (
                  <button
                    onClick={() => {
                      if (isEditingUser) setIsEditingUser(false);
                      else handleStartEdit(inspectedUser);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-bold border border-slate-200/70 transition-colors flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <Edit3 className="w-4 h-4 text-blue-600" />
                      Modifier les coordonnées
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">Édition</span>
                  </button>
                )}

                {currentUser.role === 'admin' && (
                  <button
                    onClick={() => {
                      setIsEditingUser(false);
                      generateQuickPassword();
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-amber-50 hover:text-amber-800 text-slate-700 font-bold border border-slate-200/70 transition-colors flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <Key className="w-4 h-4 text-amber-600" />
                      Générer nouveau mot de passe
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">Sécurité</span>
                  </button>
                )}

                {currentUser.role === 'admin' && inspectedUser.id !== currentUser.id && (
                  <button
                    onClick={() => {
                      toggleUserStatus(inspectedUser.id);
                      setInspectedUser({
                        ...inspectedUser,
                        status: isOffline ? 'online' : 'offline'
                      });
                    }}
                    className={`w-full text-left p-2.5 rounded-xl font-bold border transition-colors flex items-center justify-between ${
                      isOffline
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Power className="w-4 h-4" />
                      {isOffline ? 'Réactiver le compte' : 'Suspendre le compte'}
                    </span>
                    <span className="text-[10px] uppercase font-mono">{isOffline ? 'Inactif' : 'Actif'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Stats Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4 shadow-2xs">
              <h3 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider border-b border-slate-100 pb-3">
                Statistiques d'Activité Employé
              </h3>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-500 font-semibold">Transactions Traitées:</span>
                  <span className="font-mono font-black text-slate-900 text-sm">{userTx.length}</span>
                </div>

                <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-500 font-semibold">Plafond Max Transaction:</span>
                  <span className="font-mono font-black text-emerald-600 text-sm">
                    {userPerm?.maxSingleTransactionDOP.toLocaleString() || '100 000'} Pesos
                  </span>
                </div>

                <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-slate-500 font-semibold">Autorisation Annulation:</span>
                  <span className={`font-bold text-[11px] px-2 py-0.5 rounded ${
                    userPerm?.canCancelTransaction ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                  }`}>
                    {userPerm?.canCancelTransaction ? 'AUTORISÉ' : 'RESTREINT'}
                  </span>
                </div>
              </div>
            </div>

          </div>

        </div>

      </div>
    );
  }

  /* -------------------------------------------------------------------------- */
  /* MAIN USER MANAGEMENT VIEW                                                  */
  /* -------------------------------------------------------------------------- */
  return (
    <div className="p-3 sm:p-6 space-y-4 sm:space-y-6 max-w-[1600px] mx-auto pb-28 md:pb-6">
      
      {/* 1. PAGE HEADER & SUBTAB NAVIGATION */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight flex items-center gap-2 truncate">
              <Users className="w-5 h-5 text-blue-600 flex-shrink-0" />
              <span className="truncate">{t('users_title', 'Gestion des Utilisateurs')}</span>
            </h2>
            <span className="bg-blue-100 text-blue-800 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0">
              {availableUsers.length} {t('accounts_count', 'Comptes')}
            </span>
          </div>
          <p className="text-xs text-slate-500 font-medium mt-1">
            {t('users_subtitle', 'Supervision des rôles employés, création des accès Nœud et configuration des privilèges.')}
          </p>
        </div>

        {/* TAB NAVIGATION BUTTONS: RESPONSIVE PILLS */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80 self-start sm:self-auto flex-shrink-0 flex-wrap">
          
          <button
            onClick={() => {
              setSubTab('user_list');
              setActiveTab('user_list');
            }}
            title={t('sub_user_list', 'Liste & Rôles')}
            className={`px-3 py-2 rounded-xl transition-all flex items-center gap-2 text-xs font-bold ${
              subTab === 'user_list' 
                ? 'bg-slate-900 text-white shadow-2xs' 
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <UserCheck className="w-4 h-4 text-blue-400 flex-shrink-0" />
            <span>{t('list_tab', 'Liste')}</span>
          </button>

          <button
            onClick={() => {
              setSubTab('create_user');
              setActiveTab('create_user');
            }}
            title={t('sub_create_user', 'Créer un Utilisateur')}
            className={`px-3 py-2 rounded-xl transition-all flex items-center gap-2 text-xs font-bold ${
              subTab === 'create_user' 
                ? 'bg-slate-900 text-white shadow-2xs' 
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <UserPlus className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{t('create_tab', 'Créer')}</span>
          </button>

          <button
            onClick={() => {
              setSubTab('permissions_matrix');
              setActiveTab('permissions_matrix');
            }}
            title={t('permissions_matrix_title', 'Matrice de Permissions')}
            className={`px-3 py-2 rounded-xl transition-all flex items-center gap-2 text-xs font-bold ${
              subTab === 'permissions_matrix' 
                ? 'bg-slate-900 text-white shadow-2xs' 
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <span>{t('matrix_tab', 'Matrice')}</span>
          </button>

        </div>
      </div>

      {currentUser.role !== 'admin' && (
        <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-xs font-bold flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span>{t('readonly_access_note', "Accès en Lecture Seule : Seul l'Administrateur peut activer/désactiver des comptes employés ou modifier la matrice.")}</span>
        </div>
      )}

      {/* SUB-VIEW 1: LISTE DES UTILISATEURS */}
      {subTab === 'user_list' && (
        <div className="space-y-4">
          
          {/* Calendrier de Filtrage par Calendrier & DateRangePicker */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 mr-1">
                <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
                  <Calendar className="w-4 h-4" />
                </div>
                <span>{t('filter_period', 'Période & Calendrier :')}</span>
              </div>
              <DateRangePicker value={selectedDateRange} onChange={setSelectedDateRange} align="left" />
            </div>

            <div className="flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
              <Clock className="w-3.5 h-3.5 text-blue-500" />
              <span>{selectedDateRange.label}</span>
            </div>
          </div>
          
          {/* Search Control Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par nom, email, rôle, identifiant nœud ou agence..."
                className="w-full bg-slate-50 border border-slate-200 text-xs text-slate-800 pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/10 font-medium"
              />
            </div>

            <div className="flex items-center gap-2 text-xs font-bold text-slate-400 flex-shrink-0">
              <span>{filteredUsers.length} / {availableUsers.length} Utilisateurs</span>
            </div>
          </div>

          {/* 📱 MOBILE CARD VIEW (md:hidden) */}
          <div className="space-y-3 md:hidden">
            {paginatedUsers.map((user) => {
              const isOffline = user.status === 'offline';
              const userStats = getUserPeriodStats(user);

              return (
                <div 
                  key={user.id}
                  onClick={() => {
                    setInspectedUser(user);
                    setIsEditingUser(false);
                    setSaveUserMsg(null);
                    setPasswordMsg(null);
                    setLastAssignedPassword(null);
                  }}
                  className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3 shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={user.avatar} className="w-10 h-10 rounded-full object-cover border border-slate-200 flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="font-extrabold text-slate-900 text-sm truncate">{user.name}</h4>
                          {user.username && (
                            <span className="text-[10px] bg-slate-100 text-slate-600 font-mono px-1.5 py-0.5 rounded font-bold border border-slate-200">
                              @{user.username}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 font-mono truncate">{user.email}</p>
                      </div>
                    </div>

                    <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full inline-flex items-center gap-1 flex-shrink-0 ${
                      isOffline ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isOffline ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
                      {isOffline ? 'INACTIF' : 'ACTIF'}
                    </span>
                  </div>

                  {/* Performance Ribbon pour la semaine/période choisie */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block uppercase tracking-wider">
                        Volume ({selectedDateRange.label})
                      </span>
                      <span className="font-black text-slate-900 font-mono text-sm">
                        {userStats.volumeDOP.toLocaleString()} DOP
                      </span>
                      <span className="text-[10px] text-blue-600 font-bold block">
                        {userStats.txCount} transaction{userStats.txCount > 1 ? 's' : ''}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block uppercase tracking-wider">
                        Dû Admin
                      </span>
                      {user.role === 'agent_haiti' ? (
                        <span className="font-black font-mono text-sm text-slate-400">
                          —
                        </span>
                      ) : (
                        <span className={`font-black font-mono text-sm ${userStats.dueDOP > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {userStats.dueDOP.toLocaleString()} DOP
                        </span>
                      )}
                      <span className="text-[10px] text-purple-700 font-bold block">
                        +{userStats.commissionDOP.toLocaleString()} DOP com.
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                    <span className={`px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider ${
                      user.role === 'admin' ? 'bg-purple-100 text-purple-900 border border-purple-200' :
                      user.role === 'agent_rd' ? 'bg-blue-100 text-blue-900 border border-blue-200' :
                      user.role === 'agent_haiti' ? 'bg-emerald-100 text-emerald-900 border border-emerald-200' :
                      'bg-amber-100 text-amber-900 border border-amber-200'
                    }`}>
                      {user.role.replace('_', ' ')}
                    </span>

                    <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-800 font-extrabold text-xs border border-blue-200 font-mono">
                      Com.: {user.commissionRate !== undefined ? `${user.commissionRate}%` : '1.0%'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <div className="flex items-center gap-1 font-mono">
                      <Cpu className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                      <span className="font-bold text-slate-700">{user.nodeId}</span>
                    </div>
                    <div className="flex items-center gap-1 truncate max-w-[180px]">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                      <span className="font-semibold truncate">{user.location}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => {
                        setInspectedUser(user);
                        setIsEditingUser(false);
                        setSaveUserMsg(null);
                        setPasswordMsg(null);
                        setLastAssignedPassword(null);
                      }}
                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Fiche & PDF</span>
                    </button>

                    {currentUser.role === 'admin' && user.id !== currentUser.id && (
                      <button
                        onClick={() => toggleUserStatus(user.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                          isOffline
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                            : 'bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{isOffline ? 'Activer' : 'Désactiver'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Mobile Users Pagination */}
            {filteredUsers.length > USERS_PAGE_SIZE && (
              <Pagination
                currentPage={userPage}
                totalPages={userTotalPages}
                onPageChange={setUserPage}
                totalItems={filteredUsers.length}
                itemsPerPage={USERS_PAGE_SIZE}
                compact
              />
            )}
          </div>

          {/* 💻 DESKTOP TABLE VIEW (hidden md:block) */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <span className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">
                {t('employee_accounts_directory', 'Répertoire des Comptes Employés & Performance')}
              </span>
              <span className="text-[11px] text-blue-600 font-bold bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200/80">
                {selectedDateRange.label}
              </span>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[950px]">
                {/* Table Header Row */}
                <div className="grid grid-cols-12 gap-3 px-5 py-3 bg-slate-50/40 text-[11px] font-black text-slate-400 uppercase tracking-wider border-b border-slate-100 items-center">
                  <div className="col-span-3">{t('user_email_header', 'Utilisateur / Courriel')}</div>
                  <div className="col-span-2">{t('role_privilege_header', 'Rôle / Privilège')}</div>
                  <div className="col-span-2">{t('activity_header', 'Activité')} ({selectedDateRange.label})</div>
                  <div className="col-span-2">{t('due_admin_deposited', 'Dû Admin / Déposé')}</div>
                  <div className="col-span-1 text-center">{t('commissions_header', 'Commissions')}</div>
                  <div className="col-span-1 text-center">{t('user_status', 'Statut')}</div>
                  <div className="col-span-1 text-center">{t('actions', 'Actions')}</div>
                </div>

                {/* Table Body Rows */}
                <div className="divide-y divide-slate-100 text-xs font-medium">
                  {paginatedUsers.map((user) => {
                    const isOffline = user.status === 'offline';
                    const userStats = getUserPeriodStats(user);

                    return (
                      <div 
                        key={user.id} 
                        onClick={() => {
                          setInspectedUser(user);
                          setIsEditingUser(false);
                          setSaveUserMsg(null);
                          setPasswordMsg(null);
                          setLastAssignedPassword(null);
                        }}
                        className="grid grid-cols-12 gap-3 px-5 py-3.5 items-center hover:bg-slate-50/80 transition-colors cursor-pointer"
                        title={t('click_view_user_sheet', 'Cliquer pour voir la fiche utilisateur complète et télécharger le PDF')}
                      >
                        
                        {/* 1. Utilisateur / Profil */}
                        <div className="col-span-3 flex items-center gap-3 min-w-0">
                          <img src={user.avatar} className="w-8 h-8 rounded-full object-cover border border-slate-200 flex-shrink-0" />
                          <div className="truncate">
                            <div className="flex items-center gap-1.5 truncate">
                              <p className="font-extrabold text-slate-900 truncate">{user.name}</p>
                              {user.username && (
                                <span className="text-[10px] bg-slate-100 text-slate-600 font-mono px-1.5 py-0.5 rounded font-bold border border-slate-200">
                                  @{user.username}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 truncate flex items-center gap-1 font-mono">
                              {user.email}
                            </p>
                          </div>
                        </div>

                        {/* 2. Rôle & Responsabilité */}
                        <div className="col-span-2 flex items-center">
                          <span className={`px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider ${
                            user.role === 'admin' ? 'bg-purple-100 text-purple-900 border border-purple-200' :
                            user.role === 'agent_rd' ? 'bg-blue-100 text-blue-900 border border-blue-200' :
                            user.role === 'agent_haiti' ? 'bg-emerald-100 text-emerald-900 border border-emerald-200' :
                            'bg-amber-100 text-amber-900 border border-amber-200'
                          }`}>
                            {user.role.replace('_', ' ')}
                          </span>
                        </div>

                        {/* 3. Activité Période : Volume et nb transactions */}
                        <div className="col-span-2">
                          <p className="font-black text-slate-900 font-mono text-xs">
                            {userStats.volumeDOP.toLocaleString()} DOP
                          </p>
                          <p className="text-[10px] text-blue-600 font-bold">
                            {userStats.txCount} {t('tx_count_label', 'transactions')}
                          </p>
                        </div>

                        {/* 4. Dû Admin / Déposé */}
                        <div className="col-span-2">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-400 font-bold">{t('due_colon', 'Dû:')}</span>
                            {user.role === 'agent_haiti' ? (
                              <span className="font-mono font-extrabold text-xs text-slate-400">
                                —
                              </span>
                            ) : (
                              <span className={`font-mono font-extrabold text-xs ${userStats.dueDOP > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {userStats.dueDOP.toLocaleString()} DOP
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 font-medium">
                            {user.role === 'agent_haiti' ? '—' : `${t('deposited_colon', 'Déposé:')} ${userStats.depositedDOP.toLocaleString()} DOP`}
                          </p>
                        </div>

                        {/* 5. Commissions Agent */}
                        <div className="col-span-1 text-center font-mono">
                          <span className="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-800 font-extrabold text-xs border border-purple-200 whitespace-nowrap">
                            +{userStats.commissionDOP.toLocaleString()}
                          </span>
                        </div>

                        {/* 6. Statut Compte */}
                        <div className="col-span-1 text-center">
                          <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full inline-flex items-center gap-1 ${
                            isOffline 
                              ? 'bg-rose-100 text-rose-800' 
                              : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isOffline ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
                            {isOffline ? t('inactive', 'INACTIF') : t('active', 'ACTIF')}
                          </span>
                        </div>

                        {/* 7. Actions Admin */}
                        <div className="col-span-1 flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                          
                          {/* Bouton Voir Fiche & Rapport PDF */}
                          <button
                            onClick={() => {
                              setInspectedUser(user);
                              setIsEditingUser(false);
                              setSaveUserMsg(null);
                              setPasswordMsg(null);
                              setLastAssignedPassword(null);
                            }}
                            className="p-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold transition-all flex items-center justify-center shadow-2xs cursor-pointer"
                            title="Ouvrir la Fiche Complète & Télécharger le PDF"
                          >
                            <Eye className="w-3.5 h-3.5 text-white" />
                          </button>

                          {/* Bouton Activer / Désactiver */}
                          {currentUser.role === 'admin' && user.id !== currentUser.id && (
                            <button
                              onClick={() => toggleUserStatus(user.id)}
                              className={`p-1.5 rounded-xl text-[11px] font-bold transition-all flex items-center justify-center cursor-pointer ${
                                isOffline
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                  : 'bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100'
                              }`}
                              title={isOffline ? "Activer le compte" : "Désactiver le compte"}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                          )}

                        </div>

                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Desktop Users Pagination */}
            {filteredUsers.length > USERS_PAGE_SIZE && (
              <div className="p-4 border-t border-slate-100 bg-slate-50/50">
                <Pagination
                  currentPage={userPage}
                  totalPages={userTotalPages}
                  onPageChange={setUserPage}
                  totalItems={filteredUsers.length}
                  itemsPerPage={USERS_PAGE_SIZE}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: FORMULAIRE D'AJOUT D'UN NOUVEL UTILISATEUR */}
      {subTab === 'create_user' && (
        <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 space-y-6 animate-in fade-in">
          <div className="border-b border-slate-100 pb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/80">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">{t('create_new_employee_account', 'Créer un Nouveau Compte Employé')}</h3>
                <p className="text-xs text-slate-500 font-medium">{t('assign_credentials_desc', 'Attribution des identifiants et configuration des accès agence')}</p>
              </div>
            </div>
          </div>

          {formMsg && (
            <div className={`p-4 rounded-2xl text-xs font-extrabold flex items-center justify-between shadow-2xs ${
              formMsg.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
            }`}>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5" />
                <span>{formMsg.text}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('user_list');
                    setActiveTab('user_list');
                  }}
                  className="px-3 py-1 bg-white text-slate-900 rounded-lg text-xs font-extrabold hover:bg-slate-100"
                >
                  {t('view_list_arrow', 'Voir la Liste →')}
                </button>
                <button onClick={() => setFormMsg(null)} className="underline text-white text-xs">{t('close', 'Fermer')}</button>
              </div>
            </div>
          )}

          <form onSubmit={handleCreateSubmit} className="space-y-6 text-xs font-sans">
            
            {/* Identity & Contact Section */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  {t('identity_credentials_title', '1. Identité & Identifiants de Connexion')}
                </h4>
                <span className="text-[11px] text-slate-400 font-medium">
                  {t('credentials_required_desc', "Identifiants requis pour l'accès au portail")}
                </span>
              </div>

              {/* Photo de profil (Avatar) */}
              <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <Camera className="w-4 h-4 text-emerald-600" />
                    <span>Photo de Profil de l'Agent</span>
                  </label>
                  {formData.avatar && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, avatar: '' })}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Réinitialiser</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="relative group flex-shrink-0">
                    {formData.avatar ? (
                      <img 
                        src={formData.avatar} 
                        alt="Aperçu" 
                        className="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-500 shadow-md"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-2xl bg-slate-200 text-slate-600 font-black text-xl flex items-center justify-center border-2 border-dashed border-slate-300">
                        {formData.name ? formData.name.charAt(0).toUpperCase() : <UserIcon className="w-8 h-8 opacity-40" />}
                      </div>
                    )}
                    <label 
                      htmlFor="create-avatar-upload" 
                      className="absolute inset-0 bg-black/40 text-white rounded-2xl flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer text-[10px] font-bold"
                    >
                      <Camera className="w-5 h-5 mb-0.5" />
                      Choisir
                    </label>
                    <input
                      id="create-avatar-upload"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleAvatarFile(file, false);
                      }}
                    />
                  </div>

                  <div className="flex-1 space-y-2 w-full">
                    <div className="flex items-center gap-2">
                      <label 
                        htmlFor="create-avatar-upload"
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Téléverser depuis l'appareil / Caméra</span>
                      </label>
                      <span className="text-[10px] text-slate-400 font-medium">JPEG, PNG ou WebP</span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Modèles :</span>
                      {AVATAR_PRESETS.map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setFormData({ ...formData, avatar: preset })}
                          className={`w-7 h-7 rounded-full overflow-hidden border-2 transition-all cursor-pointer ${
                            formData.avatar === preset ? 'border-emerald-600 ring-2 ring-emerald-200 scale-110' : 'border-slate-200 hover:border-slate-400 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={preset} alt={`Modèle ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>

                    <input
                      type="url"
                      value={formData.avatar}
                      onChange={(e) => setFormData({ ...formData, avatar: e.target.value })}
                      placeholder="Ou collez l'URL d'une image (https://...)"
                      className="w-full bg-white border border-slate-200 text-[11px] font-mono text-slate-700 px-3 py-1.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Nom Complet */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('employee_fullname', "Nom Complet de l'Employé *")}</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData((prev) => {
                        const parts = val.trim().toLowerCase().split(/\s+/);
                        const autoUser = parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1]}` : parts[0];
                        const cleanAuto = autoUser.replace(/[^a-z0-9]/g, '');
                        return {
                          ...prev,
                          name: val,
                          username: !prev.username || prev.username === cleanAuto ? cleanAuto : prev.username,
                        };
                      });
                    }}
                    placeholder="ex: Pierre Emmanuel Joseph"
                    className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    required
                  />
                </div>

                {/* Nom d'utilisateur (Username) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">{t('username_star', "Nom d'utilisateur (Username) *")}</label>
                    <button
                      type="button"
                      onClick={autoGenerateUsername}
                      className="text-[10px] font-bold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      {t('suggest', 'Suggérer')}
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 font-bold text-xs">
                      @
                    </div>
                    <input
                      type="text"
                      value={formData.username}
                      onChange={(e) => setFormData({ ...formData, username: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })}
                      placeholder="ex: pemmanuel"
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 pl-7 pr-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 font-mono"
                      required
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">{t('unique_username_desc', 'Identifiant unique court utilisé lors de la connexion.')}</p>
                </div>

                {/* Courriel Professionnel */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('professional_email_star', 'Courriel Professionnel *')}</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="p.emmanuel@dalexistransfer.com"
                    className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    required
                  />
                </div>

                {/* Mot de passe Initial */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">{t('initial_password_star', 'Mot de Passe Initial *')}</label>
                    <button
                      type="button"
                      onClick={generateStrongPassword}
                      className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline flex items-center gap-1"
                    >
                      <Key className="w-3 h-3" />
                      {t('generate_secure', 'Générer sécurisé')}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      placeholder="Min. 6 caractères"
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 pl-3.5 pr-10 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 transition-colors"
                      title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">{t('first_conn_pwd_desc', "Mot de passe pour la première connexion de l'agent.")}</p>
                </div>
              </div>
            </div>

            {/* Role & Location Section */}
            <div className="space-y-4">
              <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider border-b border-slate-100 pb-2">
                {t('role_and_assignment_title', '2. Rôle Système & Affectation Agence')}
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('system_role_star', 'Rôle Système & Privilèges *')}</label>
                  <select
                    value={formData.role}
                    onChange={(e) => {
                      const newRole = e.target.value as Role;
                      setFormData({ 
                        ...formData, 
                        role: newRole,
                        nodeId: `node-${newRole}-${Math.floor(100 + Math.random() * 900)}`
                      });
                    }}
                    className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  >
                    <option value="agent_rd">{t('agent_rd_role', 'Agent RD (Guichet Saisie Rep. Dom.)')}</option>
                    <option value="agent_haiti">{t('agent_haiti_role', 'Agent Haïti (Décaissement Natcash/Natcom)')}</option>
                    <option value="gestionnaire">{t('gestionnaire_role', 'Gestionnaire (Flux MonCash/Digicel)')}</option>
                    <option value="admin">{t('admin_role', 'Administrateur Système (Accès Global)')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('location_agency_star', 'Localisation / Agence Physique *')}</label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    placeholder="ex: Agence Santo Domingo"
                    className="w-full bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 px-3.5 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('agent_commission_rate_star', 'Taux de Commission Agent (%) *')}</label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={formData.commissionRate}
                      onChange={(e) => setFormData({ ...formData, commissionRate: parseFloat(e.target.value) || 0 })}
                      placeholder="ex: 1.0"
                      className="w-full bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 pl-3.5 pr-8 py-2.5 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                      required
                    />
                    <span className="absolute inset-y-0 right-0 pr-3 flex items-center font-mono font-bold text-xs text-slate-400">%</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setSubTab('user_list');
                  setActiveTab('user_list');
                }}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-200"
              >
                {t('cancel', 'Annuler')}
              </button>

              <button
                type="submit"
                disabled={currentUser.role !== 'admin' || isSubmitting}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs px-6 py-2.5 rounded-xl transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isSubmitting ? t('saving', 'Enregistrement en cours...') : t('save_new_user', 'Enregistrer le Nouvel Utilisateur')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-VIEW 3: MATRICE DE MODÉLISATION DES PERMISSIONS */}
      {subTab === 'permissions_matrix' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden space-y-4 animate-in fade-in">
          
          <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60">
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-cyan-600" />
                <span>{t('permissions_matrix_title', 'Matrice de Modélisation des Permissions Nœud')}</span>
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {t('matrix_modeling_desc', 'Modélisation dynamique des autorisations par opérateur et plafonds de transaction.')}
              </p>
            </div>

            <span className="text-[11px] font-bold text-slate-500 font-mono bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs self-start sm:self-auto">
              Contrôle d'Accès JSONB Dynamic
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="divide-y divide-slate-100">
              {permissions.map((perm) => (
                <div key={perm.userId} className="py-4 space-y-3">
                  
                  {/* User Header & Max Limit */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-slate-900 text-white font-black text-xs flex items-center justify-center">
                        {perm.userName.charAt(0)}
                      </div>
                      <div>
                        <p className="font-extrabold text-slate-900 text-sm">{perm.userName}</p>
                        <p className="text-[11px] text-slate-400 font-semibold capitalize">{perm.role.replace('_', ' ')}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-start sm:self-auto">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{t('max_transaction_ceiling', 'Plafond Max Transaction')}</span>
                        {currentUser.role === 'admin' ? (
                          <div className="flex items-center gap-1 justify-end mt-0.5">
                            <input
                              type="number"
                              step="10000"
                              min="0"
                              value={perm.maxSingleTransactionDOP}
                              onChange={(e) => updateUserPermissions(perm.userId, { maxSingleTransactionDOP: parseInt(e.target.value) || 0 })}
                              className="w-24 bg-slate-50 border border-slate-200 text-xs font-mono font-bold text-slate-900 px-2 py-0.5 rounded-lg text-right focus:outline-none focus:ring-1 focus:ring-blue-500"
                            />
                            <span className="text-[11px] font-mono font-bold text-slate-500">DOP</span>
                          </div>
                        ) : (
                          <span className="font-mono font-black text-slate-900 text-xs">{perm.maxSingleTransactionDOP.toLocaleString()} Pesos</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className={`px-2.5 py-0.5 text-[10px] font-extrabold rounded-md ${
                          perm.canCancelTransaction ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {perm.canCancelTransaction ? t('cancel_allowed', 'Annulation Autorisée') : t('cancel_restricted', 'Annulation Restreinte')}
                        </span>
                        <span className={`px-2.5 py-0.5 text-[10px] font-extrabold rounded-md ${
                          perm.canManageKillSwitch ? 'bg-purple-100 text-purple-900' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {perm.canManageKillSwitch ? t('service_security_allowed', 'Sécurité Services Autorisée') : t('service_security_restricted', 'Sécurité Services Restreinte')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Operator Permission Toggles Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-1">
                    {allOperators.map((op) => {
                      const isForbiddenGestionnaire = perm.role === 'gestionnaire' && (op === 'natcash' || op === 'natcom');
                      const isAllowed = !isForbiddenGestionnaire && perm.servicesAllowed?.includes(op);
                      
                      return (
                        <button
                          key={op}
                          disabled={currentUser.role !== 'admin' || isForbiddenGestionnaire}
                          onClick={() => toggleOperatorPermission(perm.userId, op)}
                          className={`p-2.5 rounded-xl border flex items-center justify-between transition-all ${
                            isForbiddenGestionnaire
                              ? 'bg-amber-50/50 border-amber-200 text-amber-800 opacity-60'
                              : isAllowed 
                                ? (op === 'zelle' ? 'bg-purple-50/80 border-purple-300 text-purple-950 shadow-2xs hover:bg-purple-100' : 'bg-emerald-50/70 border-emerald-300 text-emerald-900 shadow-2xs hover:bg-emerald-100')
                                : 'bg-slate-50 border-slate-200 text-slate-400 opacity-60 hover:opacity-100'
                          } disabled:cursor-not-allowed cursor-pointer`}
                          title={isForbiddenGestionnaire ? "Interdit : Un gestionnaire/superviseur ne peut pas effectuer de transactions Natcash et Natcom." : undefined}
                        >
                          <span className="capitalize text-xs font-extrabold">{op === 'zelle' ? '🇺🇸 Zelle' : op}</span>
                          <span className={`w-5 h-5 rounded-md flex items-center justify-center ${
                            isForbiddenGestionnaire 
                              ? 'bg-amber-200 text-amber-800 font-mono text-[9px] font-black' 
                              : isAllowed 
                                ? (op === 'zelle' ? 'bg-purple-600 text-white' : 'bg-emerald-600 text-white')
                                : 'bg-slate-200 text-slate-400'
                          }`}>
                            {isForbiddenGestionnaire ? '✕' : isAllowed ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                </div>
              ))}
            </div>
          </div>

        </div>
      )}

    </div>
  );
};
