import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAgendaTarget } from '../../hooks/useAgendaTarget';
import { parseLocalDate } from '../../utils/dateUtils';
import {
  LayoutTemplate,
  Wallet,
  TrendingUp,
  TrendingDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Calendar,
  PieChart as PieChartIcon,
  Edit3,
  Menu,
  RefreshCw,
  FileText,
  Search,
  Check,
  X,
  Calculator,
  CalendarPlus,
  Repeat,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { financasApi, Transaction, TransactionType, FinCategoria } from './api';
import { ParcelasRecorrencia } from './ParcelasRecorrencia';
import { ImpostoRenda } from './ImpostoRenda';
import AjustesFinancas from './AjustesFinancas';
import ResumoAnual from './ResumoAnual';
import {
  addMonthsSafe,
  buildSafeDate,
  buildUpdatedFutureTransactions,
  findSeriesContext,
  formatTransactionName,
  parseTransactionName,
} from './financeUtils';

export type { TransactionType, Transaction, FinCategoria };

const CHART_COLORS = [
  '#3b82f6',
  '#f43f5e',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#6366f1',
];

const DEFAULT_ENTRADA_CATEGORIES: FinCategoria[] = [
  'Trabalho',
  'Outros',
  'Investimentos',
  'Extra',
  'Cashback',
  'Reserva',
  'Residual',
].map((c, i) => ({ id: `in_${i}`, name: c, color: CHART_COLORS[i % CHART_COLORS.length] }));

const DEFAULT_SAIDA_CATEGORIES: FinCategoria[] = [
  'Alimentação',
  'Item para casa',
  'Desconhecido',
  'Esporte',
  'Educação',
  'Etapa',
  'Extra',
  'Gasolina',
  'Higiene',
  'Investimento',
  'Lazer',
  'Mercado',
  'Moradia',
  'Outro',
  'Refeição',
  'Vestuário',
  'Saúde',
  'Trabalho',
  'Veículo',
  'Viagem',
].map((c, i) => ({ id: `out_${i}`, name: c, color: CHART_COLORS[(i + 3) % CHART_COLORS.length] }));

const DEFAULT_PAYMENT_METHODS: FinCategoria[] = [
  'Pix / Dinheiro',
  'Inter',
  'Banrisul',
  'Mercado Pago',
  'Caixa Econômica',
].map((c, i) => ({ id: `pay_${i}`, name: c, color: CHART_COLORS[i % CHART_COLORS.length] }));

type FrequencyMode = 'unico' | 'parcelado' | 'recorrente' | 'fixo';

interface PendingEditConfirm {
  originalTarget: Transaction;
  updatedTarget: Transaction;
  futureItems: Transaction[];
  seriesLabel: string;
  baseName: string;
  clearFormAfter: boolean;
}

interface DeleteModalState {
  isOpen: boolean;
  tx: Transaction;
  seriesLabel: string;
  baseName: string;
  futureItems: Transaction[];
  allInSeries: Transaction[];
}

const formatMonthLabel = (yearMonth: string) => {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!y || !m) return yearMonth;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleString('pt-BR', { month: 'short', year: 'numeric' }).replace('. de ', '/');
};

const FinancasApp: React.FC = () => {
  const [activeTab, setActiveTabState] = useState<'dashboard' | 'anual' | 'recorrencia' | 'imposto' | 'ajustes'>('dashboard');

  const setActiveTab = (tab: 'dashboard' | 'anual' | 'recorrencia' | 'imposto' | 'ajustes') => {
    setActiveTabState(tab);
    localStorage.setItem('financas_active_tab', tab);
    window.dispatchEvent(new Event('local-settings-changed'));
  };

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    return localStorage.getItem('global_sidebar_collapsed') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('isSidebarCollapsed_financas', String(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  useEffect(() => {
    const handleSidebarSync = () => {
      setIsSidebarCollapsed(localStorage.getItem('global_sidebar_collapsed') === 'true');
    };
    window.addEventListener('global-sidebar-state-changed', handleSidebarSync);
    return () => window.removeEventListener('global-sidebar-state-changed', handleSidebarSync);
  }, []);

  const [inCategories, setInCategories] = useState<FinCategoria[]>(DEFAULT_ENTRADA_CATEGORIES);
  const [outCategories, setOutCategories] = useState<FinCategoria[]>(DEFAULT_SAIDA_CATEGORIES);
  const [paymentMethods, setPaymentMethods] = useState<FinCategoria[]>(DEFAULT_PAYMENT_METHODS);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const loadData = async () => {
      try {
        const trans = await financasApi.listTransactions();
        if (!isMounted) return;
        setTransactions(trans);

        const config = await financasApi.loadConfig();
        if (config && isMounted) {
          if (config.fin_in_categories) setInCategories(config.fin_in_categories as FinCategoria[]);
          if (config.fin_out_categories) setOutCategories(config.fin_out_categories as FinCategoria[]);
          if (config.fin_payment_methods) setPaymentMethods(config.fin_payment_methods as FinCategoria[]);
        }
      } catch (err) {
        console.error('Failed to load finance data:', err);
      } finally {
        if (isMounted) setIsLoaded(true);
      }
    };
    loadData();

    const handleWindowFocus = () => {
      loadData();
    };

    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('local-storage-sync', handleWindowFocus);
    return () => {
      isMounted = false;
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('local-storage-sync', handleWindowFocus);
    };
  }, []);

  const initialConfigSavedRef = useRef(false);
  useEffect(() => {
    if (!isLoaded) return;
    if (!initialConfigSavedRef.current) {
      initialConfigSavedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      financasApi
        .saveConfig({
          fin_in_categories: inCategories,
          fin_out_categories: outCategories,
          fin_payment_methods: paymentMethods,
        })
        .catch(err => console.error('Error saving finance config:', err));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [inCategories, outCategories, paymentMethods, isLoaded]);

  const agendaTarget = useAgendaTarget('financas');
  const [currentDate, setCurrentDate] = useState(() => (agendaTarget ? parseLocalDate(agendaTarget.date) : new Date()));
  const openedAgendaTransaction = useRef(false);

  const currentMonthStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  const todayMonthStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

  // Estado do formulário
  const [txType, setTxType] = useState<TransactionType>('saida');
  const [txName, setTxName] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txMonth, setTxMonth] = useState(currentMonthStr);
  const [txDate, setTxDate] = useState('');
  const [txMethod, setTxMethod] = useState('');
  const [txPending, setTxPending] = useState(false);
  const [txIsIR, setTxIsIR] = useState(false);
  const [txFrequency, setTxFrequency] = useState<FrequencyMode>('unico');
  const [txInstallments, setTxInstallments] = useState('');
  const [txInstallmentNum, setTxInstallmentNum] = useState('1');
  const [txRecurrences, setTxRecurrences] = useState('');
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingOriginalHasAC, setEditingOriginalHasAC] = useState(false);
  const [otherMonthFeedback, setOtherMonthFeedback] = useState<string | null>(null);

  const datePickerRef = useRef<HTMLInputElement>(null);
  const [activeChartTab, setActiveChartTab] = useState<'cartoes' | 'saidas' | 'entradas'>('cartoes');

  // Modais de confirmação
  const [editScopeModal, setEditScopeModal] = useState<PendingEditConfirm | null>(null);
  const [deleteModalConfig, setDeleteModalConfig] = useState<DeleteModalState | null>(null);

  // Busca e filtros do Dashboard
  const [searchQuery, setSearchQuery] = useState('');
  const [inSort, setInSort] = useState<'date' | 'value' | 'category' | 'name'>('date');
  const [outSort, setOutSort] = useState<'date' | 'value' | 'category' | 'name' | 'paymentMethod'>('date');
  const [inStatusFilter, setInStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [outStatusFilter, setOutStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [outMethodFilter, setOutMethodFilter] = useState<string>('all');

  // Seleção de itens com o mouse para somar valores
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const lastClickedRef = useRef<{ id: string; type: TransactionType } | null>(null);

  // Sincronizar mês do formulário com o mês visualizado (quando não estiver editando)
  useEffect(() => {
    if (!editingTxId) {
      setTxMonth(currentMonthStr);
    }
    setSelectedTxIds(new Set());
    lastClickedRef.current = null;
  }, [currentMonthStr, editingTxId]);

  // Limpar seleção com tecla Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedTxIds.size > 0) {
        setSelectedTxIds(new Set());
        lastClickedRef.current = null;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedTxIds.size]);

  useEffect(() => {
    const targetType = sessionStorage.getItem('openAddFinancasType');
    if (targetType === 'entrada' || targetType === 'saida') {
      sessionStorage.removeItem('openAddFinancasType');
      setTxType(targetType as TransactionType);
      setActiveTab('dashboard');
      setTimeout(() => {
        const inputEl = document.querySelector('input[placeholder="Ex: Supermercado"]');
        if (inputEl) (inputEl as HTMLInputElement).focus();
      }, 100);
    }
  }, []);

  // Atualizar seleções caso a categoria ativa seja apagada ou mude o tipo
  useEffect(() => {
    if (txType === 'entrada') {
      if (inCategories.length > 0 && (!txCategory || !inCategories.find(c => c.name === txCategory))) {
        setTxCategory(inCategories[0].name);
      }
    } else {
      if (outCategories.length > 0 && (!txCategory || !outCategories.find(c => c.name === txCategory))) {
        setTxCategory(outCategories[0].name);
      }
      if (paymentMethods.length > 0 && (!txMethod || !paymentMethods.find(m => m.name === txMethod))) {
        setTxMethod(paymentMethods[0].name);
      }
    }
  }, [txType, inCategories, outCategories, paymentMethods, txCategory, txMethod]);

  const monthTransactions = useMemo(() => {
    return transactions.filter(t => t.date.startsWith(currentMonthStr));
  }, [transactions, currentMonthStr]);

  const availableOutMethods = useMemo(() => {
    const methods = new Set<string>();
    monthTransactions
      .filter(t => t.type === 'saida')
      .forEach(t => {
        if (t.paymentMethod) methods.add(t.paymentMethod);
      });
    return Array.from(methods);
  }, [monthTransactions]);

  const unfilteredEntradas = useMemo(
    () => monthTransactions.filter(t => t.type === 'entrada'),
    [monthTransactions]
  );

  const unfilteredSaidas = useMemo(
    () => monthTransactions.filter(t => t.type === 'saida'),
    [monthTransactions]
  );

  const totalEntradas = useMemo(
    () => unfilteredEntradas.reduce((acc, t) => acc + t.amount, 0),
    [unfilteredEntradas]
  );
  const totalSaidas = useMemo(
    () => unfilteredSaidas.reduce((acc, t) => acc + t.amount, 0),
    [unfilteredSaidas]
  );
  const saldo = totalEntradas - totalSaidas;

  const totalEntradasPendentes = useMemo(
    () => unfilteredEntradas.filter(t => t.pending).reduce((acc, t) => acc + t.amount, 0),
    [unfilteredEntradas]
  );
  const totalSaidasPendentes = useMemo(
    () => unfilteredSaidas.filter(t => t.pending).reduce((acc, t) => acc + t.amount, 0),
    [unfilteredSaidas]
  );
  const saldoEfetivado =
    (totalEntradas - totalEntradasPendentes) - (totalSaidas - totalSaidasPendentes);
  const expenseRatio = totalEntradas > 0 ? Math.min(100, Math.round((totalSaidas / totalEntradas) * 100)) : 0;

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const entradas = useMemo(() => {
    let filtered = monthTransactions.filter(t => t.type === 'entrada');
    if (inStatusFilter === 'pending') filtered = filtered.filter(t => t.pending);
    else if (inStatusFilter === 'paid') filtered = filtered.filter(t => !t.pending);
    if (normalizedSearch) {
      filtered = filtered.filter(t =>
        `${t.name} ${t.category}`.toLowerCase().includes(normalizedSearch)
      );
    }
    const sorted = [...filtered];
    if (inSort === 'date') sorted.sort((a, b) => b.date.localeCompare(a.date));
    if (inSort === 'value') sorted.sort((a, b) => b.amount - a.amount);
    if (inSort === 'category') sorted.sort((a, b) => a.category.localeCompare(b.category));
    if (inSort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    return sorted;
  }, [monthTransactions, inSort, inStatusFilter, normalizedSearch]);

  const saidas = useMemo(() => {
    let filtered = monthTransactions.filter(t => t.type === 'saida');
    if (outStatusFilter === 'pending') filtered = filtered.filter(t => t.pending);
    else if (outStatusFilter === 'paid') filtered = filtered.filter(t => !t.pending);
    if (outMethodFilter !== 'all') {
      filtered = filtered.filter(t => (t.paymentMethod || '') === outMethodFilter);
    }
    if (normalizedSearch) {
      filtered = filtered.filter(t =>
        `${t.name} ${t.category} ${t.paymentMethod || ''}`.toLowerCase().includes(normalizedSearch)
      );
    }
    const sorted = [...filtered];
    if (outSort === 'date') sorted.sort((a, b) => b.date.localeCompare(a.date));
    if (outSort === 'value') sorted.sort((a, b) => b.amount - a.amount);
    if (outSort === 'category') sorted.sort((a, b) => a.category.localeCompare(b.category));
    if (outSort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    if (outSort === 'paymentMethod') {
      sorted.sort((a, b) => (a.paymentMethod || '').localeCompare(b.paymentMethod || ''));
    }
    return sorted;
  }, [monthTransactions, outSort, outStatusFilter, outMethodFilter, normalizedSearch]);

  const filteredEntradasTotal = useMemo(
    () => entradas.reduce((sum, t) => sum + t.amount, 0),
    [entradas]
  );
  const filteredSaidasTotal = useMemo(
    () => saidas.reduce((sum, t) => sum + t.amount, 0),
    [saidas]
  );

  // Resumo dos itens selecionados com o mouse
  const selectionSummary = useMemo(() => {
    if (selectedTxIds.size === 0) {
      return { count: 0, inCount: 0, outCount: 0, inTotal: 0, outTotal: 0, netTotal: 0 };
    }
    let inCount = 0;
    let outCount = 0;
    let inTotal = 0;
    let outTotal = 0;
    monthTransactions.forEach(t => {
      if (!selectedTxIds.has(t.id)) return;
      if (t.type === 'entrada') {
        inCount++;
        inTotal += t.amount;
      } else {
        outCount++;
        outTotal += t.amount;
      }
    });
    return {
      count: inCount + outCount,
      inCount,
      outCount,
      inTotal,
      outTotal,
      netTotal: inTotal - outTotal,
    };
  }, [selectedTxIds, monthTransactions]);

  const handleToggleSelectTx = (
    tx: Transaction,
    list: Transaction[],
    e: React.MouseEvent
  ) => {
    if (e.shiftKey && lastClickedRef.current && lastClickedRef.current.type === tx.type) {
      const startIdx = list.findIndex(item => item.id === lastClickedRef.current?.id);
      const endIdx = list.findIndex(item => item.id === tx.id);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedTxIds(prev => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            next.add(list[i].id);
          }
          return next;
        });
        lastClickedRef.current = { id: tx.id, type: tx.type };
        return;
      }
    }

    setSelectedTxIds(prev => {
      const next = new Set(prev);
      if (next.has(tx.id)) next.delete(tx.id);
      else next.add(tx.id);
      return next;
    });
    lastClickedRef.current = { id: tx.id, type: tx.type };
  };

  const handleSelectAllInList = (list: Transaction[]) => {
    if (list.length === 0) return;
    const allSelected = list.every(t => selectedTxIds.has(t.id));
    setSelectedTxIds(prev => {
      const next = new Set(prev);
      list.forEach(t => {
        if (allSelected) next.delete(t.id);
        else next.add(t.id);
      });
      return next;
    });
  };

  const gastosPorCartao = useMemo(() => {
    const totals: Record<string, number> = {};
    monthTransactions
      .filter(t => t.type === 'saida')
      .forEach(s => {
        const method = s.paymentMethod || 'Pix / Dinheiro';
        totals[method] = (totals[method] || 0) + s.amount;
      });
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [monthTransactions]);

  const gastosPorCategoria = useMemo(() => {
    const totals: Record<string, number> = {};
    monthTransactions
      .filter(t => t.type === 'saida')
      .forEach(s => {
        totals[s.category] = (totals[s.category] || 0) + s.amount;
      });
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [monthTransactions]);

  const entradasPorCategoria = useMemo(() => {
    const totals: Record<string, number> = {};
    monthTransactions
      .filter(t => t.type === 'entrada')
      .forEach(s => {
        totals[s.category] = (totals[s.category] || 0) + s.amount;
      });
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [monthTransactions]);

  const changeMonth = (offset: number) => {
    const newDate = new Date(currentDate);
    newDate.setDate(1);
    newDate.setMonth(newDate.getMonth() + offset);
    setCurrentDate(newDate);
  };

  const goToYearMonth = (yearMonth: string) => {
    const [y, m] = yearMonth.split('-').map(Number);
    if (!isNaN(y) && !isNaN(m)) {
      setCurrentDate(new Date(y, m - 1, 1));
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  const resetForm = useCallback(
    (keepMonth?: string) => {
      setEditingTxId(null);
      setEditingOriginalHasAC(false);
      setTxName('');
      setTxAmount('');
      setTxDate('');
      setTxMonth(keepMonth || currentMonthStr);
      setTxPending(false);
      setTxIsIR(false);
      setTxFrequency('unico');
      setTxInstallments('');
      setTxInstallmentNum('1');
      setTxRecurrences('');
    },
    [currentMonthStr]
  );

  const startEditTransaction = useCallback((t: Transaction) => {
    const meta = parseTransactionName(t.name);
    setEditingTxId(t.id);
    setEditingOriginalHasAC(meta.isAC);
    setTxType(t.type);
    setTxName(meta.cleanName);
    setTxIsIR(meta.isIR);
    setTxAmount(t.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    setTxCategory(t.category);

    if (t.date) {
      const parts = t.date.split('-');
      if (parts.length >= 3) {
        setTxMonth(`${parts[0]}-${parts[1]}`);
        setTxDate(parseInt(parts[2], 10).toString());
      } else {
        setTxDate(t.date);
      }
    } else {
      setTxDate('');
    }

    setTxPending(t.pending || false);
    setTxMethod(t.paymentMethod || '');
    setTxFrequency('unico');
    setTxInstallments('');
    setTxInstallmentNum('1');
    setTxRecurrences('');

    setTimeout(() => {
      const inputEl = document.querySelector('input[placeholder="Ex: Supermercado"]');
      if (inputEl) (inputEl as HTMLInputElement).focus();
    }, 50);
  }, []);

  useEffect(() => {
    if (!agendaTarget?.id || openedAgendaTransaction.current) return;
    const transaction = transactions.find(item => item.id === agendaTarget.id);
    if (!transaction) return;
    openedAgendaTransaction.current = true;
    startEditTransaction(transaction);
  }, [agendaTarget, transactions, startEditTransaction]);

  const applyBatchUpdates = useCallback((updatedList: Transaction[]) => {
    const map = new Map(updatedList.map(u => [u.id, u]));
    setTransactions(prev => prev.map(t => map.get(t.id) || t));
    updatedList.forEach(u => {
      financasApi.updateTransaction(u.id, u).catch(err => console.error('Error updating transaction:', err));
    });
  }, []);

  const handleAddTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!txName.trim() || !txAmount.trim()) return;

    const targetMonth = txMonth || currentMonthStr;
    const dayOnly = true;
    let finalDate: string;

    if (!txDate) {
      const today = new Date();
      if (targetMonth === todayMonthStr) {
        finalDate = buildSafeDate(targetMonth, today.getDate());
      } else {
        finalDate = buildSafeDate(targetMonth, 1);
      }
    } else {
      const dayNum = parseInt(txDate, 10);
      finalDate = buildSafeDate(targetMonth, isNaN(dayNum) ? 1 : dayNum);
    }

    const cleanAmount = txAmount.replace(/\./g, '').replace(',', '.');
    const amountNum = parseFloat(cleanAmount);
    if (isNaN(amountNum) || amountNum <= 0) return;

    if (editingTxId) {
      const originalTx = transactions.find(t => t.id === editingTxId);
      if (!originalTx) {
        resetForm();
        return;
      }

      const inputMeta = parseTransactionName(txName);
      const formattedName = formatTransactionName({
        baseName: inputMeta.baseName,
        isIR: txType === 'saida' && txIsIR,
        isAC: editingOriginalHasAC || inputMeta.isAC,
        installmentCurrent: inputMeta.hasInstallmentSuffix ? inputMeta.installmentCurrent : null,
        installmentTotal: inputMeta.hasInstallmentSuffix ? inputMeta.installmentTotal : null,
      });

      const updatedTx: Transaction = {
        id: editingTxId,
        type: txType,
        name: formattedName,
        amount: amountNum,
        category: txCategory,
        date: finalDate,
        pending: txPending,
        dayOnly,
        ...(txType === 'saida' ? { paymentMethod: txMethod } : {}),
      };

      // Verifica se pertence a uma série recorrente / parcelada / fixa com lançamentos futuros
      const seriesCtx = findSeriesContext(originalTx, transactions);
      if (seriesCtx && seriesCtx.futureItems.length > 0) {
        const seriesLabel =
          seriesCtx.kind === 'parcelamento'
            ? 'parcelamento'
            : seriesCtx.kind === 'fixo'
              ? 'lançamento fixo'
              : 'lançamento recorrente';
        setEditScopeModal({
          originalTarget: originalTx,
          updatedTarget: updatedTx,
          futureItems: seriesCtx.futureItems,
          seriesLabel,
          baseName: seriesCtx.baseName,
          clearFormAfter: true,
        });
        return;
      }

      applyBatchUpdates([updatedTx]);
      resetForm();
      return;
    }

    // Criação de novo lançamento
    const totalParcelas = txFrequency === 'parcelado' ? parseInt(txInstallments, 10) || 0 : 0;
    const currentParcela = txFrequency === 'parcelado' ? parseInt(txInstallmentNum, 10) || 1 : 0;
    const isParcelado =
      txFrequency === 'parcelado' &&
      totalParcelas > 1 &&
      currentParcela >= 1 &&
      currentParcela <= totalParcelas;

    const totalRecurrencias = txFrequency === 'recorrente' ? parseInt(txRecurrences, 10) || 0 : 0;
    const isRecorrente = txFrequency === 'recorrente' && totalRecurrencias > 1;
    const isFixo = txFrequency === 'fixo';

    const preferredDay = parseInt(finalDate.split('-')[2] || '1', 10);

    const buildTx = (dateStr: string, instCurr?: number, instTot?: number, forcePending?: boolean): Transaction => ({
      id: crypto.randomUUID(),
      type: txType,
      name: formatTransactionName({
        baseName: txName,
        isIR: txType === 'saida' && txIsIR,
        isAC: isFixo,
        installmentCurrent: instCurr ?? null,
        installmentTotal: instTot ?? null,
      }),
      amount: amountNum,
      category: txCategory,
      date: dateStr,
      pending: forcePending !== undefined ? forcePending : txPending,
      dayOnly,
      ...(txType === 'saida' ? { paymentMethod: txMethod } : {}),
    });

    const newTransactions: Transaction[] = [];

    if (isParcelado) {
      newTransactions.push(buildTx(finalDate, currentParcela, totalParcelas));
      const remaining = totalParcelas - currentParcela;
      for (let i = 1; i <= remaining; i++) {
        const futureDate = addMonthsSafe(finalDate, i, preferredDay);
        newTransactions.push(buildTx(futureDate, currentParcela + i, totalParcelas));
      }
    } else if (isRecorrente) {
      newTransactions.push(buildTx(finalDate, 1, totalRecurrencias));
      for (let i = 1; i < totalRecurrencias; i++) {
        const futureDate = addMonthsSafe(finalDate, i, preferredDay);
        newTransactions.push(buildTx(futureDate, i + 1, totalRecurrencias));
      }
    } else if (isFixo) {
      newTransactions.push(buildTx(finalDate));
      for (let i = 1; i <= 11; i++) {
        const futureDate = addMonthsSafe(finalDate, i, preferredDay);
        newTransactions.push(buildTx(futureDate));
      }
    } else {
      newTransactions.push(buildTx(finalDate));
    }

    newTransactions.forEach(item => {
      financasApi.createTransaction(item).catch(err => console.error('Error creating transaction:', err));
    });

    setTransactions(prev => [...prev, ...newTransactions]);

    if (targetMonth !== currentMonthStr) {
      setOtherMonthFeedback(targetMonth);
    } else {
      setOtherMonthFeedback(null);
    }

    resetForm(currentMonthStr);
  };

  const confirmEditSingle = () => {
    if (!editScopeModal) return;
    applyBatchUpdates([editScopeModal.updatedTarget]);
    if (editScopeModal.clearFormAfter) resetForm();
    setEditScopeModal(null);
  };

  const confirmEditWithFutures = () => {
    if (!editScopeModal) return;
    const updatedFutures = buildUpdatedFutureTransactions({
      originalTarget: editScopeModal.originalTarget,
      updatedTarget: editScopeModal.updatedTarget,
      futureItems: editScopeModal.futureItems,
    });
    applyBatchUpdates([editScopeModal.updatedTarget, ...updatedFutures]);
    if (editScopeModal.clearFormAfter) resetForm();
    setEditScopeModal(null);
  };

  const togglePending = (id: string) => {
    setTransactions(prev =>
      prev.map(t => {
        if (t.id === id) {
          const newPending = !t.pending;
          financasApi
            .updateTransaction(id, { pending: newPending })
            .catch(err => console.error('Error updating transaction:', err));
          return { ...t, pending: newPending };
        }
        return t;
      })
    );
  };

  const toggleImpostoRenda = (id: string) => {
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;

    const meta = parseTransactionName(tx.name);
    const updatedTx: Transaction = {
      ...tx,
      name: formatTransactionName({
        baseName: meta.baseName,
        isIR: !meta.isIR,
        isAC: meta.isAC,
        installmentCurrent: meta.hasInstallmentSuffix ? meta.installmentCurrent : null,
        installmentTotal: meta.hasInstallmentSuffix ? meta.installmentTotal : null,
      }),
    };

    const seriesCtx = findSeriesContext(tx, transactions);
    if (seriesCtx && seriesCtx.futureItems.length > 0) {
      const seriesLabel =
        seriesCtx.kind === 'parcelamento'
          ? 'parcelamento'
          : seriesCtx.kind === 'fixo'
            ? 'lançamento fixo'
            : 'lançamento recorrente';
      setEditScopeModal({
        originalTarget: tx,
        updatedTarget: updatedTx,
        futureItems: seriesCtx.futureItems,
        seriesLabel,
        baseName: seriesCtx.baseName,
        clearFormAfter: false,
      });
      return;
    }

    applyBatchUpdates([updatedTx]);
  };

  const deleteTransaction = (id: string) => {
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;

    const seriesCtx = findSeriesContext(tx, transactions);
    if (seriesCtx && seriesCtx.allInSeries.length > 1) {
      const seriesLabel =
        seriesCtx.kind === 'parcelamento'
          ? 'parcelamento'
          : seriesCtx.kind === 'fixo'
            ? 'lançamento fixo'
            : 'lançamento recorrente';
      setDeleteModalConfig({
        isOpen: true,
        tx,
        seriesLabel,
        baseName: seriesCtx.baseName,
        futureItems: seriesCtx.futureItems,
        allInSeries: seriesCtx.allInSeries,
      });
      return;
    }

    if (confirm('Tem certeza que deseja excluir este lançamento?')) {
      setTransactions(prev => prev.filter(t => t.id !== id));
      setSelectedTxIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      financasApi.deleteTransaction(id).catch(err => console.error('Error deleting transaction:', err));
    }
  };

  const executeDeleteIds = (ids: string[]) => {
    const idSet = new Set(ids);
    setTransactions(prev => prev.filter(t => !idSet.has(t.id)));
    setSelectedTxIds(prev => {
      const next = new Set(prev);
      ids.forEach(i => next.delete(i));
      return next;
    });
    ids.forEach(deleteId => {
      financasApi
        .deleteTransaction(deleteId)
        .catch(err => console.error('Error deleting transaction:', err));
    });
    setDeleteModalConfig(null);
  };

  const monthName = currentDate.toLocaleString('pt-BR', { month: 'short', year: 'numeric' });
  const fullMonthTitle = currentDate.toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
  const isDifferentTargetMonth = !editingTxId && txMonth !== currentMonthStr;

  const renderChartBars = (
    items: [string, number][],
    emptyLabel: string,
    getColor: (name: string, idx: number) => string
  ) => {
    if (items.length === 0) {
      return (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-2xs text-zinc-400 font-semibold uppercase tracking-wider">{emptyLabel}</p>
        </div>
      );
    }
    const total = items.reduce((sum, [_, val]) => sum + val, 0) || 1;
    return (
      <div className="space-y-3 py-1">
        {items.map(([name, val], index) => {
          const color = getColor(name, index);
          const percentage = (val / total) * 100;
          return (
            <div key={name} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-2xs font-bold text-zinc-800 dark:text-zinc-200">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span className="truncate">{name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-extrabold text-2xs">{formatCurrency(val)}</span>
                  <span className="text-2xs px-1.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 min-w-[38px] text-center font-bold">
                    {percentage.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="w-full bg-zinc-100 dark:bg-zinc-800/70 h-2 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${percentage}%`, backgroundColor: color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-screen bg-transparent text-zinc-900 dark:text-zinc-100 font-sans overflow-hidden relative">
      {/* Backdrop for mobile when sidebar is open */}
      {!isSidebarCollapsed && (
        <div
          onClick={() => setIsSidebarCollapsed(true)}
          className="fixed inset-0 z-40 bg-zinc-950/60 backdrop-blur-xs md:hidden animate-in fade-in duration-200"
        />
      )}

      {/* Floating Menu Button on Mobile */}
      {isSidebarCollapsed && (
        <button
          onClick={() => setIsSidebarCollapsed(false)}
          className="md:hidden fixed bottom-6 left-6 z-40 w-10 h-10 bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-full flex items-center justify-center shadow-md active:scale-90 transition-all cursor-pointer animate-in zoom-in duration-200"
        >
          <Menu size={18} />
        </button>
      )}

      {/* Sidebar Lateral */}
      <aside
        className={`fixed md:relative z-50 md:z-20 h-screen bg-white/95 dark:bg-zinc-900/95 md:bg-white/60 md:dark:bg-zinc-900/60 border-r border-zinc-200/80 dark:border-zinc-800/80 flex flex-col transition-all duration-300 backdrop-blur-xl shrink-0 ${
          isSidebarCollapsed ? 'w-64 md:w-20 -translate-x-full md:translate-x-0' : 'w-64 translate-x-0'
        }`}
      >
        <button
          onClick={() => {
            const next = !isSidebarCollapsed;
            setIsSidebarCollapsed(next);
            localStorage.setItem('global_sidebar_collapsed', String(next));
            localStorage.setItem('isSidebarCollapsed_financas', String(next));
            window.dispatchEvent(new Event('global-sidebar-state-changed'));
          }}
          className="absolute -right-3 top-9 w-6 h-6 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white shadow-sm z-50 hover:scale-110 transition-transform cursor-pointer"
          title={isSidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        >
          {isSidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        <div className={`flex-1 flex flex-col min-h-0 ${isSidebarCollapsed ? 'p-3' : 'p-5'}`}>
          <div className={`flex items-center gap-3 text-emerald-500 mb-8 ${isSidebarCollapsed ? 'justify-center' : ''}`}>
            <Wallet size={28} className="drop-shadow-sm shrink-0" />
            {!isSidebarCollapsed && (
              <span className="text-xl font-black uppercase tracking-widest text-zinc-900 dark:text-white animate-in fade-in slide-in-from-left-4 duration-300">
                Finanças
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {!isSidebarCollapsed && (
              <span className="text-2xs font-bold text-zinc-400 uppercase tracking-widest">Navegação</span>
            )}
            <div className="flex flex-col gap-1 mb-4">
              <button
                onClick={() => setActiveTab('dashboard')}
                className={`rounded-xl flex items-center transition-all text-xs font-bold uppercase tracking-wider ${
                  isSidebarCollapsed ? 'justify-center p-3' : 'p-3 gap-3'
                } ${
                  activeTab === 'dashboard'
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                    : 'text-zinc-500 hover:bg-white dark:hover:bg-zinc-800'
                }`}
                title={isSidebarCollapsed ? 'Dashboard' : ''}
              >
                <TrendingUp size={16} className="shrink-0" />
                {!isSidebarCollapsed && <span>Dashboard</span>}
              </button>
              <button
                onClick={() => setActiveTab('anual')}
                className={`rounded-xl flex items-center transition-all text-xs font-bold uppercase tracking-wider ${
                  isSidebarCollapsed ? 'justify-center p-3' : 'p-3 gap-3'
                } ${
                  activeTab === 'anual'
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                    : 'text-zinc-500 hover:bg-white dark:hover:bg-zinc-800'
                }`}
                title={isSidebarCollapsed ? 'Resumo Anual' : ''}
              >
                <Calendar size={16} className="shrink-0" />
                {!isSidebarCollapsed && <span>Resumo Anual</span>}
              </button>
              <button
                onClick={() => setActiveTab('recorrencia')}
                className={`rounded-xl flex items-center transition-all text-xs font-bold uppercase tracking-wider ${
                  isSidebarCollapsed ? 'justify-center p-3' : 'p-3 gap-3'
                } ${
                  activeTab === 'recorrencia'
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                    : 'text-zinc-500 hover:bg-white dark:hover:bg-zinc-800'
                }`}
                title={isSidebarCollapsed ? 'Parcelamento e Recorrência' : ''}
              >
                <RefreshCw size={16} className="shrink-0" />
                {!isSidebarCollapsed && <span>Parcelas e Recorrências</span>}
              </button>
              <button
                onClick={() => setActiveTab('imposto')}
                className={`rounded-xl flex items-center transition-all text-xs font-bold uppercase tracking-wider ${
                  isSidebarCollapsed ? 'justify-center p-3' : 'p-3 gap-3'
                } ${
                  activeTab === 'imposto'
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                    : 'text-zinc-500 hover:bg-white dark:hover:bg-zinc-800'
                }`}
                title={isSidebarCollapsed ? 'Imposto de Renda' : ''}
              >
                <FileText size={16} className="shrink-0" />
                {!isSidebarCollapsed && <span>Imposto de Renda</span>}
              </button>
              <button
                onClick={() => setActiveTab('ajustes')}
                className={`rounded-xl flex items-center transition-all text-xs font-bold uppercase tracking-wider ${
                  isSidebarCollapsed ? 'justify-center p-3' : 'p-3 gap-3'
                } ${
                  activeTab === 'ajustes'
                    ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                    : 'text-zinc-500 hover:bg-white dark:hover:bg-zinc-800'
                }`}
                title={isSidebarCollapsed ? 'Ajustes' : ''}
              >
                <Wallet size={16} className="shrink-0" />
                {!isSidebarCollapsed && <span>Ajustes</span>}
              </button>
            </div>

            <div className="flex flex-col gap-2 mt-4">
              {!isSidebarCollapsed && (
                <span className="text-2xs font-bold text-zinc-400 uppercase tracking-widest">Calendário</span>
              )}
              <div
                className={`flex items-center justify-between bg-zinc-100 dark:bg-zinc-800 rounded-xl p-1 ${
                  isSidebarCollapsed ? 'flex-col gap-1' : ''
                }`}
              >
                <button
                  onClick={() => changeMonth(-1)}
                  className="p-1 hover:bg-white dark:hover:bg-zinc-700 rounded-lg transition-colors"
                  title="Mês anterior"
                >
                  <ChevronLeft size={14} />
                </button>
                <span
                  className={`font-bold uppercase tracking-wider text-center ${
                    isSidebarCollapsed ? 'text-2xs leading-tight my-0.5' : 'text-xs'
                  }`}
                >
                  {isSidebarCollapsed
                    ? currentDate.toLocaleString('pt-BR', { month: 'narrow' })
                    : monthName.replace('. de ', '/')}
                </span>
                <button
                  onClick={() => changeMonth(1)}
                  className="p-1 hover:bg-white dark:hover:bg-zinc-700 rounded-lg transition-colors"
                  title="Próximo mês"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className={`mt-auto border-t border-zinc-200/70 dark:border-zinc-800/70 ${isSidebarCollapsed ? 'p-3' : 'p-5'}`}>
          <button
            onClick={() => (window.location.hash = '')}
            className={`w-full flex items-center justify-center ${
              isSidebarCollapsed ? 'p-3' : 'gap-2 py-2.5 px-4'
            } bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200/70 dark:border-zinc-700/70 rounded-xl transition-colors font-bold text-xs uppercase tracking-wider cursor-pointer`}
            title="Voltar ao Hub"
          >
            <LayoutTemplate size={16} className="shrink-0" />
            {!isSidebarCollapsed && <span>Voltar ao Hub</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 overflow-hidden flex flex-col bg-transparent">
        {activeTab === 'ajustes' ? (
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <AjustesFinancas
              inCategories={inCategories}
              setInCategories={setInCategories}
              outCategories={outCategories}
              setOutCategories={setOutCategories}
              paymentMethods={paymentMethods}
              setPaymentMethods={setPaymentMethods}
            />
          </div>
        ) : activeTab === 'anual' ? (
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <ResumoAnual
              transactions={transactions}
              inCategories={inCategories}
              outCategories={outCategories}
              paymentMethods={paymentMethods}
            />
          </div>
        ) : activeTab === 'recorrencia' ? (
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <ParcelasRecorrencia
              transactions={transactions}
              onUpdateTransactions={setTransactions}
              inCategories={inCategories}
              outCategories={outCategories}
              paymentMethods={paymentMethods}
            />
          </div>
        ) : activeTab === 'imposto' ? (
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <ImpostoRenda
              transactions={transactions}
              onUpdateTransactions={setTransactions}
              outCategories={outCategories}
              paymentMethods={paymentMethods}
            />
          </div>
        ) : (
          <div className="max-w-[1480px] mx-auto w-full h-full flex flex-col gap-4 overflow-hidden animate-in fade-in duration-300">
            {/* Barra Superior do Dashboard */}
            <header className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-zinc-900/90 px-4 py-3 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center bg-zinc-100 dark:bg-zinc-900 rounded-xl p-1 border border-zinc-200/70 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => changeMonth(-1)}
                    className="p-1.5 hover:bg-white dark:hover:bg-zinc-800 rounded-lg transition-colors text-zinc-600 dark:text-zinc-300"
                    title="Mês anterior"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span className="px-3 text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100 capitalize min-w-[130px] text-center">
                    {fullMonthTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeMonth(1)}
                    className="p-1.5 hover:bg-white dark:hover:bg-zinc-800 rounded-lg transition-colors text-zinc-600 dark:text-zinc-300"
                    title="Próximo mês"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                {currentMonthStr !== todayMonthStr && (
                  <button
                    type="button"
                    onClick={() => setCurrentDate(new Date())}
                    className="px-2.5 py-1.5 rounded-xl text-2xs font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
                  >
                    Hoje
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 flex-1 sm:max-w-md justify-end">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar lançamento, categoria ou cartão..."
                    className="w-full pl-8 pr-8 py-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs font-semibold text-zinc-800 dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <span className="hidden xl:inline-flex items-center gap-1.5 text-2xs font-bold text-zinc-400 dark:text-zinc-500 whitespace-nowrap">
                  <Calculator size={12} /> Clique nos itens para somar
                </span>
              </div>
            </header>

            {/* Grid Principal de 3 Colunas */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-5 overflow-hidden">
              {/* Coluna 1: Visão Geral, Formulário e Gráficos */}
              <section className="flex flex-col gap-4 h-full min-h-0 overflow-y-auto custom-scrollbar pr-1 pb-20 lg:pb-6">
                {/* Saldo Card */}
                <div
                  className={`p-4 rounded-2xl shadow-lg shrink-0 transition-all bg-gradient-to-br ${
                    saldo < 0
                      ? 'from-rose-500 to-red-600 shadow-rose-500/20 text-white'
                      : 'from-emerald-500 to-teal-600 shadow-emerald-500/20 text-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="opacity-90 font-bold uppercase tracking-widest text-2xs mb-0.5">
                        Saldo Previsto do Mês
                      </p>
                      <h2 className="text-2xl font-black tracking-tight">{formatCurrency(saldo)}</h2>
                    </div>
                    <div className="text-right">
                      <p className="opacity-85 font-bold uppercase tracking-wider text-2xs">Efetivado</p>
                      <p className="text-xs font-extrabold">{formatCurrency(saldoEfetivado)}</p>
                    </div>
                  </div>
                  {totalEntradas > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-white/20">
                      <div className="flex justify-between text-2xs font-bold opacity-90 mb-1">
                        <span>Comprometimento das Entradas</span>
                        <span>{expenseRatio}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-black/20 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-white rounded-full transition-all duration-500"
                          style={{ width: `${expenseRatio}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Cards Entradas e Saídas */}
                <div className="grid grid-cols-2 gap-3 shrink-0">
                  <div className="bg-white dark:bg-zinc-900/90 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-blue-500 mb-1">
                      <TrendingUp size={14} />
                      <span className="text-2xs font-black uppercase tracking-wider">Entradas</span>
                    </div>
                    <p className="text-base font-black text-zinc-900 dark:text-white leading-tight">
                      {formatCurrency(totalEntradas)}
                    </p>
                    <span className="text-2xs text-amber-500 font-semibold mt-0.5" title="Valor marcado como pendente">
                      {formatCurrency(totalEntradasPendentes)} pendente
                    </span>
                  </div>
                  <div className="bg-white dark:bg-zinc-900/90 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 text-rose-500 mb-1">
                      <TrendingDown size={14} />
                      <span className="text-2xs font-black uppercase tracking-wider">Saídas</span>
                    </div>
                    <p className="text-base font-black text-zinc-900 dark:text-white leading-tight">
                      {formatCurrency(totalSaidas)}
                    </p>
                    <span className="text-2xs text-amber-500 font-semibold mt-0.5" title="Valor marcado como pendente">
                      {formatCurrency(totalSaidasPendentes)} pendente
                    </span>
                  </div>
                </div>

                {/* Caixa Única de Transação */}
                <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      {editingTxId ? 'Editar Lançamento' : 'Novo Lançamento'}
                    </h3>

                    <div className="flex bg-zinc-100 dark:bg-zinc-900 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => setTxType('saida')}
                        className={`flex items-center gap-1 px-3 py-1.5 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${
                          txType === 'saida'
                            ? 'bg-rose-500 text-white shadow-sm'
                            : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                        }`}
                      >
                        <TrendingDown size={10} /> Saída
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxType('entrada')}
                        className={`flex items-center gap-1 px-3 py-1.5 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${
                          txType === 'entrada'
                            ? 'bg-blue-500 text-white shadow-sm'
                            : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                        }`}
                      >
                        <TrendingUp size={10} /> Entrada
                      </button>
                    </div>
                  </div>

                  {/* Aviso após lançar em outro mês */}
                  {otherMonthFeedback && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 text-2xs font-bold text-blue-700 dark:text-blue-300">
                      <span>Lançado em {formatMonthLabel(otherMonthFeedback)}!</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            goToYearMonth(otherMonthFeedback);
                            setOtherMonthFeedback(null);
                          }}
                          className="underline font-black uppercase tracking-wider hover:text-blue-900 dark:hover:text-white"
                        >
                          Ir para o mês
                        </button>
                        <button
                          type="button"
                          onClick={() => setOtherMonthFeedback(null)}
                          className="text-blue-400 hover:text-blue-600"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleAddTransaction} className="space-y-2.5">
                    {/* Mês/Ano + Dia */}
                    <div className="grid grid-cols-5 gap-2">
                      <div className="col-span-3 flex flex-col gap-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1">
                          <CalendarPlus size={10} /> Mês / Ano
                        </label>
                        <input
                          type="month"
                          value={txMonth}
                          onChange={e => {
                            if (e.target.value) setTxMonth(e.target.value);
                          }}
                          className={`w-full bg-zinc-50 dark:bg-zinc-950 border rounded-lg px-2 py-1.5 text-xs outline-none focus:ring-1 dark:text-white font-semibold ${
                            isDifferentTargetMonth
                              ? 'border-amber-400 dark:border-amber-600 focus:ring-amber-500'
                              : 'border-zinc-200 dark:border-zinc-800 focus:ring-emerald-500'
                          }`}
                        />
                      </div>

                      <div className="col-span-2 flex flex-col gap-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                          Dia (1-31)
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="Ex: 19"
                            value={txDate}
                            onChange={e => {
                              const raw = e.target.value.replace(/\D/g, '');
                              if (raw === '') {
                                setTxDate('');
                              } else {
                                const num = parseInt(raw, 10);
                                if (num >= 1 && num <= 31) setTxDate(num.toString());
                              }
                            }}
                            className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg pl-2.5 pr-7 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 dark:text-white font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (datePickerRef.current) {
                                if ('showPicker' in HTMLInputElement.prototype) {
                                  try {
                                    datePickerRef.current.showPicker();
                                  } catch {
                                    datePickerRef.current.click();
                                  }
                                } else {
                                  datePickerRef.current.click();
                                }
                              }
                            }}
                            title="Selecionar data completa no calendário"
                            className="absolute right-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 p-1 transition-colors"
                          >
                            <Calendar size={13} />
                          </button>
                          <input
                            ref={datePickerRef}
                            type="date"
                            className="sr-only pointer-events-none"
                            value={buildSafeDate(txMonth || currentMonthStr, parseInt(txDate || '1', 10))}
                            onChange={e => {
                              if (e.target.value) {
                                const [y, m, d] = e.target.value.split('-');
                                if (y && m) setTxMonth(`${y}-${m}`);
                                const pickedDay = parseInt(d, 10);
                                if (!isNaN(pickedDay)) setTxDate(pickedDay.toString());
                              }
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {isDifferentTargetMonth && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-2xs font-bold text-amber-700 dark:text-amber-400">
                        <span>Será lançado em {formatMonthLabel(txMonth)}</span>
                        <button
                          type="button"
                          onClick={() => setTxMonth(currentMonthStr)}
                          className="underline font-black uppercase hover:text-amber-900 dark:hover:text-amber-200"
                        >
                          Usar mês atual
                        </button>
                      </div>
                    )}

                    {/* Nome */}
                    <div className="flex flex-col gap-1">
                      <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                        Nome / Descrição
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Supermercado"
                        value={txName}
                        onChange={e => setTxName(e.target.value)}
                        className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 dark:text-white font-semibold"
                      />
                    </div>

                    {/* Categoria e Valor */}
                    <div className="flex gap-2">
                      <div className="w-1/2 flex flex-col gap-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                          Categoria
                        </label>
                        <select
                          value={txCategory}
                          onChange={e => setTxCategory(e.target.value)}
                          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer dark:text-white font-semibold"
                        >
                          {txType === 'entrada'
                            ? inCategories.map(c => (
                                <option key={c.id} value={c.name}>
                                  {c.name}
                                </option>
                              ))
                            : outCategories.map(c => (
                                <option key={c.id} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                        </select>
                      </div>
                      <div className="w-1/2 flex flex-col gap-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                          Valor (R$)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0,00"
                          value={txAmount}
                          onChange={e => {
                            let val = e.target.value.replace(/[^0-9,.]/g, '');
                            const parts = val.split(/[,.]/);
                            if (parts.length > 2) {
                              const sep = val.includes(',') ? ',' : '.';
                              val = parts[0] + sep + parts.slice(1).join('');
                            }
                            setTxAmount(val);
                          }}
                          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 font-bold dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Forma de Pagamento (Saídas) */}
                    {txType === 'saida' && (
                      <div className="flex flex-col gap-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                          Forma de Pagamento
                        </label>
                        <select
                          value={txMethod}
                          onChange={e => setTxMethod(e.target.value)}
                          className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer dark:text-white font-semibold"
                        >
                          {paymentMethods.map(m => (
                            <option key={m.id} value={m.name}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Frequência (Novo lançamento - funciona para Saídas E Entradas) */}
                    {!editingTxId && (
                      <div className="flex flex-col gap-1.5 pt-1">
                        <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1">
                          <Repeat size={10} /> Frequência
                        </label>
                        <div className="grid grid-cols-4 gap-1 bg-zinc-100 dark:bg-zinc-900 p-0.5 rounded-lg">
                          {(
                            [
                              { id: 'unico', label: 'Único' },
                              { id: 'parcelado', label: 'Parcelado' },
                              { id: 'recorrente', label: 'Recorrente' },
                              { id: 'fixo', label: 'Fixo' },
                            ] as const
                          ).map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setTxFrequency(opt.id)}
                              className={`py-1.5 rounded-md text-2xs font-black uppercase tracking-wider transition-colors ${
                                txFrequency === opt.id
                                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                                  : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        {txFrequency === 'parcelado' && (
                          <div className="space-y-1 pt-1 animate-in fade-in duration-150">
                            <div className="flex gap-2 items-center">
                              <div className="flex-1 flex flex-col gap-0.5">
                                <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold">
                                  Parcela atual
                                </span>
                                <input
                                  type="number"
                                  min="1"
                                  placeholder="Ex: 1"
                                  value={txInstallmentNum}
                                  onChange={e => setTxInstallmentNum(e.target.value)}
                                  className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 dark:text-white font-semibold"
                                />
                              </div>
                              <span className="text-zinc-400 dark:text-zinc-500 font-black text-sm mt-4">/</span>
                              <div className="flex-1 flex flex-col gap-0.5">
                                <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold">
                                  Total de parcelas
                                </span>
                                <input
                                  type="number"
                                  min="2"
                                  placeholder="Ex: 10"
                                  value={txInstallments}
                                  onChange={e => setTxInstallments(e.target.value)}
                                  className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 dark:text-white font-semibold"
                                />
                              </div>
                            </div>
                            {txInstallments &&
                              txInstallmentNum &&
                              parseInt(txInstallments, 10) > 1 &&
                              parseInt(txInstallmentNum, 10) >= 1 &&
                              parseInt(txInstallmentNum, 10) <= parseInt(txInstallments, 10) && (
                                <p className="text-2xs text-amber-600 dark:text-amber-400 font-bold">
                                  ✦ {parseInt(txInstallments, 10) - parseInt(txInstallmentNum, 10)} parcela(s) futura(s)
                                  serão geradas automaticamente.
                                </p>
                              )}
                          </div>
                        )}

                        {txFrequency === 'recorrente' && (
                          <div className="space-y-1 pt-1 animate-in fade-in duration-150">
                            <div className="flex items-center gap-2">
                              <span className="text-2xs text-zinc-500 dark:text-zinc-400 font-bold uppercase whitespace-nowrap">
                                Repetir por
                              </span>
                              <input
                                type="number"
                                min="2"
                                placeholder="Ex: 12"
                                value={txRecurrences}
                                onChange={e => setTxRecurrences(e.target.value)}
                                className="w-24 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-emerald-500 dark:text-white font-semibold"
                              />
                              <span className="text-2xs text-zinc-500 dark:text-zinc-400 font-bold uppercase">
                                meses
                              </span>
                            </div>
                            {txRecurrences && parseInt(txRecurrences, 10) > 1 && (
                              <p className="text-2xs text-amber-600 dark:text-amber-400 font-bold">
                                ✦ {parseInt(txRecurrences, 10) - 1} lançamento(s) futuro(s) serão gerados
                                automaticamente.
                              </p>
                            )}
                          </div>
                        )}

                        {txFrequency === 'fixo' && (
                          <p className="text-2xs text-emerald-600 dark:text-emerald-400 font-bold pt-0.5">
                            ✦ Até o cancelamento: 12 meses serão gerados automaticamente e aparecerão em Parcelas e
                            Recorrências.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Dedutível IR */}
                    {txType === 'saida' && (
                      <button
                        type="button"
                        onClick={() => setTxIsIR(!txIsIR)}
                        className={`w-full border rounded-lg py-2 text-2xs font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5 ${
                          txIsIR
                            ? 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:border-rose-500/30'
                            : 'bg-zinc-50 text-zinc-500 border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <FileText size={12} />
                        {txIsIR ? 'Dedutível Imposto de Renda (IR)' : 'Marcar como Dedutível IR'}
                      </button>
                    )}

                    {/* Botões de Ação */}
                    <div className="flex gap-2 items-center pt-2 border-t border-zinc-100 dark:border-zinc-800/60">
                      <button
                        type="button"
                        onClick={() => setTxPending(!txPending)}
                        className={`flex-1 border rounded-lg py-2 text-2xs font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-1 ${
                          txPending
                            ? 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/30'
                            : 'bg-zinc-50 text-zinc-500 border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {txPending ? <Clock size={11} /> : <CheckCircle2 size={11} />}
                        {txPending ? 'Pendente' : 'Efetivado'}
                      </button>
                      <button
                        disabled={!txName.trim() || !txAmount.trim()}
                        type="submit"
                        className={`flex-[2] text-white rounded-lg py-2 font-black text-2xs uppercase tracking-wider transition-colors disabled:opacity-50 ${
                          txType === 'saida'
                            ? 'bg-rose-500 hover:bg-rose-600 shadow-md shadow-rose-500/15'
                            : 'bg-blue-500 hover:bg-blue-600 shadow-md shadow-blue-500/15'
                        }`}
                      >
                        {editingTxId ? 'Salvar Alterações' : `Lançar ${txType === 'saida' ? 'Saída' : 'Entrada'}`}
                      </button>
                    </div>
                    {editingTxId && (
                      <button
                        type="button"
                        onClick={() => resetForm()}
                        className="w-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-lg py-2 text-2xs font-black uppercase tracking-wider transition-colors border border-zinc-200 dark:border-zinc-700"
                      >
                        Cancelar Edição
                      </button>
                    )}
                  </form>
                </div>

                {/* Gráficos / Distribuição */}
                <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm flex flex-col min-h-[340px]">
                  <div className="flex items-center justify-between mb-3 shrink-0">
                    <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-tight text-zinc-800 dark:text-zinc-100">
                      <PieChartIcon size={14} className="text-zinc-400" /> Distribuição
                    </h3>
                    <div className="flex bg-zinc-100 dark:bg-zinc-900 rounded-lg p-0.5">
                      {(
                        [
                          { id: 'cartoes', label: 'Cartões' },
                          { id: 'saidas', label: 'Saídas' },
                          { id: 'entradas', label: 'Entradas' },
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.id}
                          onClick={() => setActiveChartTab(tab.id)}
                          className={`px-2 py-1 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${
                            activeChartTab === tab.id
                              ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                              : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex-1 w-full min-h-0 relative overflow-y-auto custom-scrollbar pr-1">
                    {activeChartTab === 'cartoes' &&
                      renderChartBars(
                        gastosPorCartao,
                        'Nenhum gasto registrado',
                        (name, idx) =>
                          paymentMethods.find(c => c.name === name)?.color ||
                          CHART_COLORS[idx % CHART_COLORS.length]
                      )}
                    {activeChartTab === 'saidas' &&
                      renderChartBars(
                        gastosPorCategoria,
                        'Nenhum gasto registrado',
                        (name, idx) =>
                          outCategories.find(c => c.name === name)?.color ||
                          CHART_COLORS[(idx + 3) % CHART_COLORS.length]
                      )}
                    {activeChartTab === 'entradas' &&
                      renderChartBars(
                        entradasPorCategoria,
                        'Nenhuma entrada registrada',
                        (name, idx) =>
                          inCategories.find(c => c.name === name)?.color ||
                          CHART_COLORS[(idx + 6) % CHART_COLORS.length]
                      )}
                  </div>
                </div>
              </section>

              {/* Coluna 2: Entradas */}
              <section className="flex flex-col h-full min-h-0 bg-white dark:bg-zinc-900/90 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm overflow-hidden">
                <div className="p-3.5 bg-blue-50/60 dark:bg-blue-950/20 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-black uppercase tracking-tight text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                        <TrendingUp size={16} /> Entradas
                      </h3>
                      <span className="text-2xs font-black px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300">
                        {entradas.length}
                      </span>
                    </div>
                    <span className="text-xs font-black text-blue-600 dark:text-blue-400">
                      {formatCurrency(filteredEntradasTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-2xs">
                    <div className="flex items-center gap-2">
                      <select
                        value={inStatusFilter}
                        onChange={e => setInStatusFilter(e.target.value as 'all' | 'pending' | 'paid')}
                        className="text-2xs uppercase font-bold tracking-wider bg-transparent text-zinc-500 dark:text-zinc-400 outline-none cursor-pointer"
                      >
                        <option value="all">Status: Todos</option>
                        <option value="pending">Status: Pendente</option>
                        <option value="paid">Status: Efetivado</option>
                      </select>
                      <span className="text-zinc-300 dark:text-zinc-700">•</span>
                      <select
                        value={inSort}
                        onChange={e => setInSort(e.target.value as 'date' | 'value' | 'category' | 'name')}
                        className="text-2xs uppercase font-bold tracking-wider bg-transparent text-zinc-500 dark:text-zinc-400 outline-none cursor-pointer"
                      >
                        <option value="date">Data</option>
                        <option value="value">Valor</option>
                        <option value="category">Categoria</option>
                        <option value="name">Nome</option>
                      </select>
                    </div>

                    {entradas.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSelectAllInList(entradas)}
                        className="text-2xs font-black uppercase tracking-wider text-blue-500 hover:text-blue-600 transition-colors"
                      >
                        {entradas.every(t => selectedTxIds.has(t.id)) ? 'Desmarcar' : 'Selecionar'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 custom-scrollbar pb-20 lg:pb-16">
                  {entradas.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center py-20 text-zinc-400 text-xs font-semibold">
                      Nenhuma entrada encontrada neste mês.
                    </div>
                  ) : (
                    <ul className="space-y-1.5">
                      {entradas.map(t => {
                        const isSelected = selectedTxIds.has(t.id);
                        const meta = parseTransactionName(t.name);
                        return (
                          <li
                            key={t.id}
                            onClick={e => handleToggleSelectTx(t, entradas, e)}
                            className={`group flex items-center justify-between p-2.5 rounded-xl transition-all border cursor-pointer select-none ${
                              isSelected
                                ? 'bg-blue-50 dark:bg-blue-950/35 border-blue-400 dark:border-blue-500/70 ring-1 ring-blue-400/40'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50 border-transparent hover:border-zinc-200/70 dark:hover:border-zinc-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-2xs shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-blue-500 text-white shadow-sm'
                                    : 'bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                }`}
                              >
                                {isSelected ? (
                                  <Check size={14} strokeWidth={3} />
                                ) : t.dayOnly ? (
                                  t.date.split('-')[2]
                                ) : (
                                  new Date(`${t.date}T12:00:00`).getDate()
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100 truncate">
                                    {meta.cleanName}
                                  </p>
                                  {meta.isAC && (
                                    <span className="text-2xs font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 leading-none">
                                      Fixo
                                    </span>
                                  )}
                                </div>
                                <p className="text-2xs font-bold uppercase tracking-wider text-zinc-400 truncate">
                                  {t.category}
                                </p>
                              </div>
                            </div>
                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={e => e.stopPropagation()}
                            >
                              <button
                                onClick={() => togglePending(t.id)}
                                className={`p-1 rounded-lg transition-colors ${
                                  t.pending
                                    ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950 opacity-100'
                                    : 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950 opacity-0 group-hover:opacity-100'
                                }`}
                                title={
                                  t.pending
                                    ? 'Pendente (Clique para Efetivar)'
                                    : 'Efetivado (Clique para Pendente)'
                                }
                              >
                                {t.pending ? <Clock size={14} /> : <CheckCircle2 size={14} />}
                              </button>
                              <span
                                className={`font-extrabold text-xs ${
                                  t.pending ? 'text-amber-500' : 'text-blue-600 dark:text-blue-400'
                                }`}
                              >
                                {formatCurrency(t.amount)}
                              </span>
                              <button
                                onClick={() => startEditTransaction(t)}
                                className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-blue-500 p-1 transition-opacity"
                                title="Editar"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                onClick={() => deleteTransaction(t.id)}
                                className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-rose-500 p-1 transition-opacity"
                                title="Excluir"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              {/* Coluna 3: Saídas */}
              <section className="flex flex-col h-full min-h-0 bg-white dark:bg-zinc-900/90 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm overflow-hidden">
                <div className="p-3.5 bg-rose-50/60 dark:bg-rose-950/20 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-black uppercase tracking-tight text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                        <TrendingDown size={16} /> Saídas
                      </h3>
                      <span className="text-2xs font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300">
                        {saidas.length}
                      </span>
                    </div>
                    <span className="text-xs font-black text-rose-600 dark:text-rose-400">
                      {formatCurrency(filteredSaidasTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 flex-wrap text-2xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <select
                        value={outStatusFilter}
                        onChange={e => setOutStatusFilter(e.target.value as 'all' | 'pending' | 'paid')}
                        className="text-2xs uppercase font-bold tracking-wider bg-transparent text-zinc-500 dark:text-zinc-400 outline-none cursor-pointer"
                      >
                        <option value="all">Status: Todos</option>
                        <option value="pending">Pendente</option>
                        <option value="paid">Pago</option>
                      </select>
                      <span className="text-zinc-300 dark:text-zinc-700">•</span>
                      <select
                        value={outMethodFilter}
                        onChange={e => setOutMethodFilter(e.target.value)}
                        className="text-2xs uppercase font-bold tracking-wider bg-transparent text-zinc-500 dark:text-zinc-400 outline-none cursor-pointer max-w-[100px] truncate"
                      >
                        <option value="all">Forma: Todas</option>
                        {availableOutMethods.map(m => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      <span className="text-zinc-300 dark:text-zinc-700">•</span>
                      <select
                        value={outSort}
                        onChange={e =>
                          setOutSort(e.target.value as 'date' | 'value' | 'category' | 'name' | 'paymentMethod')
                        }
                        className="text-2xs uppercase font-bold tracking-wider bg-transparent text-zinc-500 dark:text-zinc-400 outline-none cursor-pointer"
                      >
                        <option value="date">Data</option>
                        <option value="value">Valor</option>
                        <option value="category">Categ</option>
                        <option value="name">Nome</option>
                        <option value="paymentMethod">Pagto</option>
                      </select>
                    </div>

                    {saidas.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSelectAllInList(saidas)}
                        className="text-2xs font-black uppercase tracking-wider text-rose-500 hover:text-rose-600 transition-colors"
                      >
                        {saidas.every(t => selectedTxIds.has(t.id)) ? 'Desmarcar' : 'Selecionar'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 custom-scrollbar pb-20 lg:pb-16">
                  {saidas.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center py-20 text-zinc-400 text-xs font-semibold">
                      Nenhuma saída encontrada neste mês.
                    </div>
                  ) : (
                    <ul className="space-y-1.5">
                      {saidas.map(t => {
                        const isSelected = selectedTxIds.has(t.id);
                        const meta = parseTransactionName(t.name);
                        const isLastInstallment =
                          meta.hasInstallmentSuffix &&
                          meta.installmentCurrent != null &&
                          meta.installmentTotal != null &&
                          meta.installmentCurrent === meta.installmentTotal;

                        return (
                          <li
                            key={t.id}
                            onClick={e => handleToggleSelectTx(t, saidas, e)}
                            className={`group flex items-center justify-between p-2.5 rounded-xl transition-all border cursor-pointer select-none ${
                              isSelected
                                ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-400 dark:border-rose-500/70 ring-1 ring-rose-400/40'
                                : isLastInstallment
                                  ? 'bg-amber-50/70 dark:bg-amber-900/15 border-amber-300/60 dark:border-amber-600/40 hover:bg-amber-50 dark:hover:bg-amber-900/25'
                                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50 border-transparent hover:border-zinc-200/70 dark:hover:border-zinc-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-2xs shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-rose-500 text-white shadow-sm'
                                    : isLastInstallment
                                      ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400'
                                      : 'bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isSelected ? (
                                  <Check size={14} strokeWidth={3} />
                                ) : t.dayOnly ? (
                                  t.date.split('-')[2]
                                ) : (
                                  new Date(`${t.date}T12:00:00`).getDate()
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="font-bold text-xs text-zinc-800 dark:text-zinc-100 truncate">
                                    {meta.cleanName}
                                  </p>
                                  {meta.isIR && (
                                    <span className="text-2xs font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-800/50 leading-none">
                                      IR
                                    </span>
                                  )}
                                  {meta.isAC && (
                                    <span className="text-2xs font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/50 leading-none">
                                      Fixo
                                    </span>
                                  )}
                                  {isLastInstallment && (
                                    <span className="text-2xs font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-400/20 dark:bg-amber-500/25 text-amber-700 dark:text-amber-400 border border-amber-300/50 dark:border-amber-500/40 leading-none">
                                      Última Parcela
                                    </span>
                                  )}
                                </div>
                                <p className="text-2xs font-bold uppercase tracking-wider text-zinc-400 flex gap-1.5 truncate">
                                  <span className="truncate">{t.category}</span>
                                  {t.paymentMethod && (
                                    <>
                                      <span className="text-zinc-300 dark:text-zinc-700">•</span>
                                      <span className="truncate">{t.paymentMethod}</span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={e => e.stopPropagation()}
                            >
                              <button
                                onClick={() => toggleImpostoRenda(t.id)}
                                className={`p-1 rounded-lg transition-colors ${
                                  meta.isIR
                                    ? 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950 opacity-100'
                                    : 'text-zinc-400 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 opacity-0 group-hover:opacity-100'
                                }`}
                                title={
                                  meta.isIR
                                    ? 'Remover do Imposto de Renda'
                                    : 'Enviar para Imposto de Renda'
                                }
                              >
                                <FileText size={14} />
                              </button>
                              <button
                                onClick={() => togglePending(t.id)}
                                className={`p-1 rounded-lg transition-colors ${
                                  t.pending
                                    ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950 opacity-100'
                                    : 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950 opacity-0 group-hover:opacity-100'
                                }`}
                                title={
                                  t.pending
                                    ? 'Pendente (Clique para Efetivar)'
                                    : 'Efetivado (Clique para Pendente)'
                                }
                              >
                                {t.pending ? <Clock size={14} /> : <CheckCircle2 size={14} />}
                              </button>
                              <span
                                className={`font-extrabold text-xs ${
                                  t.pending ? 'text-amber-500' : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatCurrency(t.amount)}
                              </span>
                              <button
                                onClick={() => startEditTransaction(t)}
                                className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-blue-500 p-1 transition-opacity"
                                title="Editar"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                onClick={() => deleteTransaction(t.id)}
                                className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-rose-500 p-1 transition-opacity"
                                title="Excluir"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Barra Flutuante de Soma dos Itens Selecionados */}
      {activeTab === 'dashboard' && selectionSummary.count > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[95vw] animate-in slide-in-from-bottom-4 fade-in duration-200">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5 px-4 sm:px-5 py-3 rounded-2xl bg-zinc-900/95 dark:bg-zinc-800/95 text-white shadow-2xl border border-zinc-700/80 backdrop-blur-md">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <Calculator size={15} />
              </div>
              <div>
                <p className="text-2xs font-bold uppercase tracking-wider text-zinc-400 leading-none">
                  Selecionados
                </p>
                <p className="text-xs font-black">
                  {selectionSummary.count} {selectionSummary.count === 1 ? 'item' : 'itens'}
                </p>
              </div>
            </div>

            <div className="h-7 w-px bg-zinc-700 hidden sm:block" />

            {selectionSummary.inCount > 0 && selectionSummary.outCount === 0 && (
              <div>
                <p className="text-2xs font-bold uppercase tracking-wider text-blue-400 leading-none">
                  Soma Entradas
                </p>
                <p className="text-base font-black text-blue-300">
                  {formatCurrency(selectionSummary.inTotal)}
                </p>
              </div>
            )}

            {selectionSummary.outCount > 0 && selectionSummary.inCount === 0 && (
              <div>
                <p className="text-2xs font-bold uppercase tracking-wider text-rose-400 leading-none">
                  Soma Saídas
                </p>
                <p className="text-base font-black text-rose-300">
                  {formatCurrency(selectionSummary.outTotal)}
                </p>
              </div>
            )}

            {selectionSummary.inCount > 0 && selectionSummary.outCount > 0 && (
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-2xs font-bold uppercase tracking-wider text-blue-400 leading-none">
                    Entradas ({selectionSummary.inCount})
                  </p>
                  <p className="text-xs font-black text-blue-300">
                    +{formatCurrency(selectionSummary.inTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-2xs font-bold uppercase tracking-wider text-rose-400 leading-none">
                    Saídas ({selectionSummary.outCount})
                  </p>
                  <p className="text-xs font-black text-rose-300">
                    -{formatCurrency(selectionSummary.outTotal)}
                  </p>
                </div>
                <div>
                  <p className="text-2xs font-bold uppercase tracking-wider text-zinc-400 leading-none">
                    Saldo
                  </p>
                  <p
                    className={`text-sm font-black ${
                      selectionSummary.netTotal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {formatCurrency(selectionSummary.netTotal)}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedTxIds(new Set());
                lastClickedRef.current = null;
              }}
              className="ml-1 px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 dark:bg-zinc-700 dark:hover:bg-zinc-600 text-2xs font-black uppercase tracking-wider text-zinc-200 flex items-center gap-1 transition-colors"
              title="Limpar seleção (Esc)"
            >
              <X size={12} /> Limpar
            </button>
          </div>
        </div>
      )}

      {/* Modal de Confirmação ao Alterar Lançamento Recorrente / Parcelado */}
      {editScopeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-zinc-900 w-full max-w-sm rounded-3xl p-6 shadow-2xl relative animate-in zoom-in-95 border border-zinc-200 dark:border-zinc-800">
            <h3 className="text-base font-black text-zinc-950 dark:text-white mb-2 uppercase tracking-wider">
              Alterar Lançamentos Futuros?
            </h3>

            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed font-semibold">
              Esta transação faz parte de um {editScopeModal.seriesLabel} (
              <strong>{editScopeModal.baseName}</strong>) e possui{' '}
              <strong>
                {editScopeModal.futureItems.length}{' '}
                {editScopeModal.futureItems.length === 1 ? 'lançamento futuro' : 'lançamentos futuros'}
              </strong>
              . Deseja aplicar as alterações somente no lançamento atual ou também em todos os futuros?
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={confirmEditSingle}
                className="w-full py-3 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-zinc-200 dark:border-zinc-700"
              >
                Alterar Somente o Atual
              </button>
              <button
                type="button"
                onClick={confirmEditWithFutures}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-md shadow-emerald-500/15"
              >
                Alterar Atual e {editScopeModal.futureItems.length} Futuro
                {editScopeModal.futureItems.length === 1 ? '' : 's'}
              </button>
              <button
                type="button"
                onClick={() => setEditScopeModal(null)}
                className="w-full py-2.5 bg-transparent hover:bg-zinc-50 dark:hover:bg-zinc-950 text-zinc-500 dark:text-zinc-400 rounded-xl font-bold text-xs transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão */}
      {deleteModalConfig?.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-zinc-900 w-full max-w-sm rounded-3xl p-6 shadow-2xl relative animate-in zoom-in-95 border border-zinc-200 dark:border-zinc-800">
            <h3 className="text-base font-black text-zinc-950 dark:text-white mb-2 uppercase tracking-wider">
              Excluir Lançamento
            </h3>

            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed font-semibold">
              Este lançamento faz parte de um {deleteModalConfig.seriesLabel} (
              <strong>{deleteModalConfig.baseName}</strong>). Como deseja prosseguir com a exclusão?
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => executeDeleteIds([deleteModalConfig.tx.id])}
                className="w-full py-3 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-zinc-200 dark:border-zinc-700"
              >
                Excluir Apenas Este
              </button>
              {deleteModalConfig.futureItems.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    executeDeleteIds([
                      deleteModalConfig.tx.id,
                      ...deleteModalConfig.futureItems.map(i => i.id),
                    ])
                  }
                  className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-md shadow-amber-500/15"
                >
                  Excluir Este e {deleteModalConfig.futureItems.length} Futuro
                  {deleteModalConfig.futureItems.length === 1 ? '' : 's'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  executeDeleteIds(deleteModalConfig.allInSeries.map(i => i.id))
                }
                className="w-full py-3 bg-rose-500 hover:bg-rose-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-md shadow-rose-500/15"
              >
                Excluir Toda a Série ({deleteModalConfig.allInSeries.length})
              </button>
              <button
                type="button"
                onClick={() => setDeleteModalConfig(null)}
                className="w-full py-2.5 bg-transparent hover:bg-zinc-50 dark:hover:bg-zinc-950 text-zinc-500 dark:text-zinc-400 rounded-xl font-bold text-xs transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FinancasApp;
