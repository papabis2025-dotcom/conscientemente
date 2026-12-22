import React, { useMemo, useState } from 'react';
import { Transaction, FinCategoria, financasApi } from './api';
import {
  Calendar,
  CreditCard,
  RefreshCw,
  CheckCircle,
  Clock,
  Trash2,
  ChevronDown,
  ChevronUp,
  Search,
  Edit3,
  Repeat,
  TrendingUp,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  GroupedSeries,
  SeriesKind,
  buildUpdatedFutureTransactions,
  findSeriesContext,
  formatTransactionName,
  groupRecurringAndInstallmentTransactions,
  parseTransactionName,
} from './financeUtils';

interface ParcelasRecorrenciaProps {
  transactions: Transaction[];
  onUpdateTransactions: (transactions: Transaction[]) => void;
  inCategories?: FinCategoria[];
  outCategories?: FinCategoria[];
  paymentMethods?: FinCategoria[];
}

interface EditModalState {
  original: Transaction;
  name: string;
  amount: string;
  date: string;
  category: string;
  paymentMethod: string;
  pending: boolean;
  isIR: boolean;
  isAC: boolean;
}

interface PendingScopeConfirm {
  original: Transaction;
  updatedTarget: Transaction;
  futureItems: Transaction[];
  seriesLabel: string;
  baseName: string;
}

export const ParcelasRecorrencia: React.FC<ParcelasRecorrenciaProps> = ({
  transactions,
  onUpdateTransactions,
  inCategories = [],
  outCategories = [],
  paymentMethods = [],
}) => {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | SeriesKind>('all');
  const [flowFilter, setFlowFilter] = useState<'all' | 'saida' | 'entrada'>('all');
  const [hideCompleted, setHideCompleted] = useState<boolean>(() => {
    return localStorage.getItem('financas_hide_completed_contracts') === 'true';
  });

  const [editModal, setEditModal] = useState<EditModalState | null>(null);
  const [scopeConfirm, setScopeConfirm] = useState<PendingScopeConfirm | null>(null);

  const handleToggleHideCompleted = () => {
    setHideCompleted(prev => {
      const next = !prev;
      localStorage.setItem('financas_hide_completed_contracts', String(next));
      return next;
    });
  };

  const formatCurrency = (value: number) => {
    return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '—';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0].substring(2)}`;
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const togglePendingStatus = async (id: string, currentPending: boolean) => {
    try {
      const nextPending = !currentPending;
      await financasApi.updateTransaction(id, { pending: nextPending });
      onUpdateTransactions(transactions.map(t => (t.id === id ? { ...t, pending: nextPending } : t)));
    } catch (e) {
      console.error('Error toggling pending status:', e);
    }
  };

  const deleteTransaction = async (id: string) => {
    if (!window.confirm('Tem certeza que deseja excluir esta parcela/lançamento?')) return;
    try {
      await financasApi.deleteTransaction(id);
      onUpdateTransactions(transactions.filter(t => t.id !== id));
    } catch (e) {
      console.error('Error deleting transaction:', e);
    }
  };

  const deleteGroup = async (group: GroupedSeries) => {
    if (!window.confirm(`Tem certeza que deseja excluir TODOS os ${group.items.length} lançamentos de "${group.baseName}"?`)) return;
    try {
      for (const item of group.items) {
        await financasApi.deleteTransaction(item.id);
      }
      const idsToRemove = new Set(group.items.map(i => i.id));
      onUpdateTransactions(transactions.filter(t => !idsToRemove.has(t.id)));
    } catch (e) {
      console.error('Error deleting group:', e);
    }
  };

  const openEditItem = (item: Transaction) => {
    const meta = parseTransactionName(item.name);
    setEditModal({
      original: item,
      name: meta.baseName,
      amount: item.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      date: item.date,
      category: item.category,
      paymentMethod: item.paymentMethod || paymentMethods[0]?.name || '',
      pending: !!item.pending,
      isIR: meta.isIR,
      isAC: meta.isAC,
    });
  };

  const applyUpdatesToStateAndDb = async (updatesList: Transaction[]) => {
    const updatesMap = new Map(updatesList.map(u => [u.id, u]));
    onUpdateTransactions(transactions.map(t => updatesMap.get(t.id) || t));
    await Promise.all(
      updatesList.map(u =>
        financasApi.updateTransaction(u.id, u).catch(err => console.error('Error updating transaction:', err))
      )
    );
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;

    const cleanAmount = editModal.amount.replace(/\./g, '').replace(',', '.');
    const amountNum = parseFloat(cleanAmount);
    if (!editModal.name.trim() || isNaN(amountNum) || amountNum <= 0) return;

    const origMeta = parseTransactionName(editModal.original.name);
    const formattedName = formatTransactionName({
      baseName: editModal.name,
      isIR: editModal.isIR,
      isAC: editModal.isAC,
      installmentCurrent: origMeta.hasInstallmentSuffix ? origMeta.installmentCurrent : null,
      installmentTotal: origMeta.hasInstallmentSuffix ? origMeta.installmentTotal : null,
    });

    const updatedTarget: Transaction = {
      ...editModal.original,
      name: formattedName,
      amount: amountNum,
      date: editModal.date || editModal.original.date,
      category: editModal.category,
      pending: editModal.pending,
      ...(editModal.original.type === 'saida' ? { paymentMethod: editModal.paymentMethod } : {}),
    };

    const seriesCtx = findSeriesContext(editModal.original, transactions);
    if (seriesCtx && seriesCtx.futureItems.length > 0) {
      const seriesLabel =
        seriesCtx.kind === 'parcelamento'
          ? 'parcelamento'
          : seriesCtx.kind === 'fixo'
            ? 'lançamento fixo'
            : 'lançamento recorrente';
      setScopeConfirm({
        original: editModal.original,
        updatedTarget,
        futureItems: seriesCtx.futureItems,
        seriesLabel,
        baseName: seriesCtx.baseName,
      });
      setEditModal(null);
      return;
    }

    await applyUpdatesToStateAndDb([updatedTarget]);
    setEditModal(null);
  };

  const confirmScopeSingle = async () => {
    if (!scopeConfirm) return;
    await applyUpdatesToStateAndDb([scopeConfirm.updatedTarget]);
    setScopeConfirm(null);
  };

  const confirmScopeWithFutures = async () => {
    if (!scopeConfirm) return;
    const updatedFutures = buildUpdatedFutureTransactions({
      originalTarget: scopeConfirm.original,
      updatedTarget: scopeConfirm.updatedTarget,
      futureItems: scopeConfirm.futureItems,
    });
    await applyUpdatesToStateAndDb([scopeConfirm.updatedTarget, ...updatedFutures]);
    setScopeConfirm(null);
  };

  const allGroups = useMemo(
    () => groupRecurringAndInstallmentTransactions(transactions),
    [transactions]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allGroups.filter(g => {
      if (kindFilter !== 'all' && g.seriesKind !== kindFilter) return false;
      if (flowFilter !== 'all' && g.txType !== flowFilter) return false;
      if (q) {
        const hay = `${g.baseName} ${g.category} ${g.paymentMethod || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allGroups, kindFilter, flowFilter, searchQuery]);

  const activeGroups = useMemo(() => filteredGroups.filter(g => g.pendingAmount > 0), [filteredGroups]);
  const completedGroups = useMemo(() => filteredGroups.filter(g => g.pendingAmount === 0), [filteredGroups]);

  const groupsByCategory = useMemo(() => {
    const map: Record<string, GroupedSeries[]> = {};
    activeGroups.forEach(group => {
      const cat = group.category || 'Outro';
      if (!map[cat]) map[cat] = [];
      map[cat].push(group);
    });
    return map;
  }, [activeGroups]);

  const sortedCategories = useMemo(
    () => Object.keys(groupsByCategory).sort((a, b) => a.localeCompare(b)),
    [groupsByCategory]
  );

  // Resumo geral (respeitando filtros atuais)
  const totalContracts = filteredGroups.length;
  const totalSaidasPending = filteredGroups
    .filter(g => g.txType === 'saida')
    .reduce((acc, g) => acc + g.pendingAmount, 0);
  const totalEntradasPending = filteredGroups
    .filter(g => g.txType === 'entrada')
    .reduce((acc, g) => acc + g.pendingAmount, 0);
  const totalPaidAmount = filteredGroups.reduce((acc, g) => acc + g.paidAmount, 0);
  const monthlyOutCommitment = activeGroups
    .filter(g => g.txType === 'saida')
    .reduce((acc, g) => acc + g.monthlyAmount, 0);

  const kindBadgeConfig: Record<
    SeriesKind,
    { label: string; icon: React.ReactNode; activeBg: string; pillClass: string }
  > = {
    parcelamento: {
      label: 'Parcelado',
      icon: <CreditCard size={18} />,
      activeBg: 'bg-blue-50 dark:bg-blue-900/20 text-blue-500',
      pillClass: 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
    },
    recorrencia: {
      label: 'Recorrente',
      icon: <RefreshCw size={18} />,
      activeBg: 'bg-purple-50 dark:bg-purple-900/20 text-purple-500',
      pillClass: 'bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400',
    },
    fixo: {
      label: 'Fixo (Até cancelar)',
      icon: <Repeat size={18} />,
      activeBg: 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-500',
      pillClass: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400',
    },
  };

  const renderExpenseCard = (group: GroupedSeries) => {
    const isExpanded = expandedKeys.has(group.key);
    const progressPercent = group.totalCount > 0 ? Math.round((group.paidCount / group.totalCount) * 100) : 0;
    const isCompleted = group.pendingAmount === 0;
    const badge = kindBadgeConfig[group.seriesKind];
    const isEntrada = group.txType === 'entrada';

    return (
      <div
        key={group.key}
        className={`bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800/60 rounded-2xl shadow-sm overflow-hidden transition-all duration-300 hover:border-zinc-300 dark:hover:border-zinc-700 ${
          isCompleted ? 'opacity-80' : ''
        }`}
      >
        {/* Header do Card */}
        <div
          onClick={() => toggleExpand(group.key)}
          className="p-4 sm:p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 cursor-pointer select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`p-2.5 rounded-xl shrink-0 ${
                isCompleted ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-400 dark:text-zinc-500' : badge.activeBg
              }`}
            >
              {badge.icon}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={`text-sm font-bold truncate ${
                    isCompleted ? 'text-zinc-500 line-through' : 'text-zinc-800 dark:text-white'
                  }`}
                >
                  {group.baseName}
                </h3>
                <span
                  className={`text-2xs font-black uppercase px-2 py-0.5 rounded inline-flex items-center gap-1 ${
                    isEntrada
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-800/40'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-800/40'
                  }`}
                >
                  {isEntrada ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                  {isEntrada ? 'Entrada' : 'Saída'}
                </span>
                {isCompleted && (
                  <span className="bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 text-2xs font-black uppercase px-2 py-0.5 rounded">
                    Quitado
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span
                  className={`text-2xs font-black uppercase px-2 py-0.5 rounded ${
                    isCompleted ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400' : badge.pillClass
                  }`}
                >
                  {badge.label}
                </span>
                {group.paymentMethod && (
                  <span className="text-2xs font-bold text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800/80 px-2 py-0.5 rounded">
                    {group.paymentMethod}
                  </span>
                )}
                <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold flex items-center gap-1">
                  <Calendar size={10} /> {formatDate(group.startDate)} a {formatDate(group.endDate)}
                </span>
              </div>
            </div>
          </div>

          {/* Progresso & Valores */}
          <div className="flex flex-wrap items-center gap-5 w-full lg:w-auto justify-between lg:justify-end">
            {/* Barra de Progresso */}
            <div className="flex flex-col gap-1 w-28 sm:w-32">
              <div className="flex justify-between text-2xs font-bold text-zinc-500 dark:text-zinc-400 uppercase">
                <span>Progresso</span>
                <span>
                  {group.paidCount}/{group.totalCount}
                </span>
              </div>
              <div className="w-full h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    isEntrada ? 'bg-blue-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Valores */}
            <div className="flex items-center gap-4 text-right">
              <div>
                <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500">
                  {group.seriesKind === 'parcelamento' ? 'Parcela' : 'Mensal'}
                </p>
                <p
                  className={`text-xs font-extrabold ${
                    isCompleted ? 'text-zinc-500' : isEntrada ? 'text-blue-500' : 'text-emerald-500'
                  }`}
                >
                  {formatCurrency(group.monthlyAmount)}
                </p>
              </div>
              <div>
                <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500">Restante</p>
                <p className={`text-xs font-bold ${isCompleted ? 'text-zinc-400' : 'text-zinc-800 dark:text-white'}`}>
                  {formatCurrency(group.pendingAmount)}
                </p>
              </div>
              <div className="hidden sm:block">
                <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500">Total</p>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">{formatCurrency(group.totalAmount)}</p>
              </div>
            </div>

            {/* Ações */}
            <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
              <button
                onClick={() => deleteGroup(group)}
                className="p-2 hover:bg-rose-50 dark:hover:bg-rose-900/20 text-zinc-400 hover:text-rose-500 rounded-xl transition-colors"
                title="Excluir Série Inteira"
              >
                <Trash2 size={15} />
              </button>
              <button
                onClick={() => toggleExpand(group.key)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-lg transition-colors"
                title={isExpanded ? 'Recolher' : 'Expandir lançamentos'}
              >
                {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>
          </div>
        </div>

        {/* Lista de Parcelas / Lançamentos Expandida */}
        {isExpanded && (
          <div className="border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-950/30 p-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-zinc-400 dark:text-zinc-500 font-bold uppercase tracking-wider border-b border-zinc-200/70 dark:border-zinc-800">
                    <th className="pb-2 pl-3">Lançamento</th>
                    <th className="pb-2">Data</th>
                    <th className="pb-2">Valor</th>
                    <th className="pb-2">Situação</th>
                    <th className="pb-2 text-right pr-3">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/50">
                  {group.items.map((item, idx) => {
                    const meta = parseTransactionName(item.name);
                    const displayNum =
                      meta.hasInstallmentSuffix && meta.installmentCurrent && meta.installmentTotal
                        ? `${meta.installmentCurrent}/${meta.installmentTotal}`
                        : `#${idx + 1}`;

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-zinc-100/60 dark:hover:bg-zinc-900/40 transition-colors ${
                          !item.pending ? 'opacity-75' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-3 font-semibold text-zinc-700 dark:text-zinc-300">
                          {group.seriesKind === 'parcelamento' ? `Parcela ${displayNum}` : `Lançamento ${displayNum}`}
                        </td>
                        <td className="py-2.5 font-medium text-zinc-500 dark:text-zinc-400">
                          {formatDate(item.date)}
                        </td>
                        <td className="py-2.5 font-bold text-zinc-900 dark:text-white">
                          {formatCurrency(item.amount)}
                        </td>
                        <td className="py-2.5">
                          <button
                            onClick={() => togglePendingStatus(item.id, !!item.pending)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-2xs font-bold uppercase tracking-wide transition-colors ${
                              item.pending
                                ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/30'
                                : 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/30'
                            }`}
                          >
                            {item.pending ? (
                              <>
                                <Clock size={11} /> Pendente
                              </>
                            ) : (
                              <>
                                <CheckCircle size={11} /> {isEntrada ? 'Recebido' : 'Pago'}
                              </>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 text-right pr-3">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openEditItem(item)}
                              className="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-zinc-400 hover:text-blue-500 rounded-lg transition-colors"
                              title="Editar este lançamento (ou futuros)"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              onClick={() => deleteTransaction(item.id)}
                              className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-900/20 text-zinc-400 hover:text-rose-500 rounded-lg transition-colors"
                              title="Excluir este lançamento"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  const editCategoriesList =
    editModal?.original.type === 'entrada' ? inCategories : outCategories;

  return (
    <div className="space-y-6 max-w-[1240px] mx-auto pb-12 animate-in fade-in duration-300">
      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm">
          <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500 tracking-wider mb-1">
            Contratos & Séries
          </p>
          <p className="text-2xl font-black text-zinc-900 dark:text-white">{totalContracts}</p>
          <p className="text-2xs text-zinc-400 font-semibold mt-0.5">
            {activeGroups.length} ativo{activeGroups.length === 1 ? '' : 's'} • {completedGroups.length} quitado{completedGroups.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm">
          <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500 tracking-wider mb-1">
            Compromisso Mensal
          </p>
          <p className="text-2xl font-black text-rose-500">{formatCurrency(monthlyOutCommitment)}</p>
          <p className="text-2xs text-zinc-400 font-semibold mt-0.5">Saídas recorrentes ativas</p>
        </div>

        <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm">
          <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500 tracking-wider mb-1">
            Total Efetivado
          </p>
          <p className="text-2xl font-black text-emerald-500">{formatCurrency(totalPaidAmount)}</p>
          <p className="text-2xs text-zinc-400 font-semibold mt-0.5">Acumulado já quitado</p>
        </div>

        <div className="bg-white dark:bg-zinc-900/90 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800/60 shadow-sm">
          <p className="text-2xs font-black uppercase text-zinc-400 dark:text-zinc-500 tracking-wider mb-1">
            Restante Pendente
          </p>
          <p className="text-2xl font-black text-amber-500">{formatCurrency(totalSaidasPending)}</p>
          {totalEntradasPending > 0 && (
            <p className="text-2xs text-blue-500 font-bold mt-0.5">
              +{formatCurrency(totalEntradasPending)} a receber
            </p>
          )}
        </div>
      </div>

      {/* Barra de Título & Filtros */}
      <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800/60 p-4 rounded-2xl shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-zinc-800 dark:text-white uppercase tracking-tight">
              Parcelamentos, Recorrências & Fixos
            </h2>
            <p className="text-2xs text-zinc-500 dark:text-zinc-400 font-medium mt-0.5">
              Todos os seus gastos e ganhos parcelados, recorrentes ou fixos até o cancelamento em um só lugar.
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleHideCompleted}
            className={`px-3.5 py-2 rounded-xl text-2xs font-black uppercase tracking-widest transition-all flex items-center gap-1.5 shadow-sm border self-start md:self-auto ${
              hideCompleted
                ? 'bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-950/30 dark:border-rose-900/40 dark:text-rose-400'
                : 'bg-white border-zinc-200 text-zinc-700 dark:bg-zinc-900 dark:border-zinc-800 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
            }`}
          >
            {hideCompleted ? 'Mostrar Concluídos' : 'Ocultar Concluídos'}
          </button>
        </div>

        <div className="flex flex-col lg:flex-row gap-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800/60">
          {/* Busca */}
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar por nome, categoria ou cartão..."
              className="w-full pl-8 pr-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs font-semibold text-zinc-800 dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          {/* Filtro de Modalidade */}
          <div className="flex bg-zinc-100 dark:bg-zinc-900 rounded-xl p-1 gap-0.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'parcelamento', label: 'Parcelados' },
                { id: 'recorrencia', label: 'Recorrentes' },
                { id: 'fixo', label: 'Fixos' },
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setKindFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-2xs font-black uppercase tracking-wider whitespace-nowrap transition-colors ${
                  kindFilter === opt.id
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Filtro de Fluxo (Saídas / Entradas) */}
          <div className="flex bg-zinc-100 dark:bg-zinc-900 rounded-xl p-1 gap-0.5">
            {(
              [
                { id: 'all', label: 'Tudo' },
                { id: 'saida', label: 'Saídas' },
                { id: 'entrada', label: 'Entradas' },
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFlowFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-2xs font-black uppercase tracking-wider whitespace-nowrap transition-colors ${
                  flowFilter === opt.id
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeGroups.length === 0 && (hideCompleted || completedGroups.length === 0) ? (
        <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800/60 rounded-2xl p-12 text-center shadow-sm">
          <p className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">
            Nenhum parcelamento ou recorrência encontrado para os filtros selecionados.
          </p>
          <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
            Lançamentos criados como parcelados, recorrentes ou fixos (até o cancelamento) aparecerão aqui automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-8 animate-in fade-in duration-300">
          {/* Ativos agrupados por categoria */}
          {activeGroups.length > 0 && (
            <div className="space-y-6">
              {sortedCategories.map(categoryName => {
                const categoryGroups = groupsByCategory[categoryName];
                return (
                  <div key={categoryName} className="space-y-3">
                    <div className="flex items-center gap-2 px-1">
                      <h3 className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        {categoryName}
                      </h3>
                      <span className="text-2xs bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 px-2 py-0.5 rounded-full font-bold">
                        {categoryGroups.length} {categoryGroups.length === 1 ? 'série' : 'séries'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {categoryGroups.map(group => renderExpenseCard(group))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Concluídos */}
          {!hideCompleted && completedGroups.length > 0 && (
            <div className="space-y-4 pt-6 border-t border-zinc-200 dark:border-zinc-800/80">
              <div className="flex items-center justify-between px-1">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Contratos Concluídos (Quitados)
                  </h3>
                  <p className="text-2xs text-zinc-400 dark:text-zinc-500 font-medium">
                    Séries onde todos os lançamentos já foram efetivados.
                  </p>
                </div>
                <span className="text-2xs bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 px-2.5 py-0.5 rounded-full font-bold">
                  {completedGroups.length} quitado{completedGroups.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="space-y-3">
                {completedGroups.map(group => renderExpenseCard(group))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Edição */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-zinc-900 w-full max-w-md rounded-3xl p-6 shadow-2xl border border-zinc-200 dark:border-zinc-800 animate-in zoom-in-95">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-black uppercase tracking-wider text-zinc-900 dark:text-white">
                Editar Lançamento
              </h3>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-3">
              <div className="flex flex-col gap-1">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400">Nome</label>
                <input
                  type="text"
                  required
                  value={editModal.name}
                  onChange={e => setEditModal({ ...editModal, name: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-2xs font-black uppercase tracking-wider text-zinc-400">Valor (R$)</label>
                  <input
                    type="text"
                    required
                    value={editModal.amount}
                    onChange={e => setEditModal({ ...editModal, amount: e.target.value })}
                    className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-bold dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-2xs font-black uppercase tracking-wider text-zinc-400">Data</label>
                  <input
                    type="date"
                    required
                    value={editModal.date}
                    onChange={e => setEditModal({ ...editModal, date: e.target.value })}
                    className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-2xs font-black uppercase tracking-wider text-zinc-400">Categoria</label>
                  {editCategoriesList.length > 0 ? (
                    <select
                      value={editModal.category}
                      onChange={e => setEditModal({ ...editModal, category: e.target.value })}
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      {!editCategoriesList.some(c => c.name === editModal.category) && (
                        <option value={editModal.category}>{editModal.category}</option>
                      )}
                      {editCategoriesList.map(c => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={editModal.category}
                      onChange={e => setEditModal({ ...editModal, category: e.target.value })}
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none"
                    />
                  )}
                </div>

                {editModal.original.type === 'saida' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-2xs font-black uppercase tracking-wider text-zinc-400">Pagamento</label>
                    {paymentMethods.length > 0 ? (
                      <select
                        value={editModal.paymentMethod}
                        onChange={e => setEditModal({ ...editModal, paymentMethod: e.target.value })}
                        className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        {editModal.paymentMethod &&
                          !paymentMethods.some(m => m.name === editModal.paymentMethod) && (
                            <option value={editModal.paymentMethod}>{editModal.paymentMethod}</option>
                          )}
                        {paymentMethods.map(m => (
                          <option key={m.id} value={m.name}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={editModal.paymentMethod}
                        onChange={e => setEditModal({ ...editModal, paymentMethod: e.target.value })}
                        className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold dark:text-white outline-none"
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditModal({ ...editModal, pending: !editModal.pending })}
                  className={`flex-1 py-2.5 rounded-xl text-2xs font-black uppercase tracking-wider border transition-colors ${
                    editModal.pending
                      ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800/40'
                      : 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/40'
                  }`}
                >
                  {editModal.pending ? 'Pendente' : 'Efetivado'}
                </button>
                <button
                  type="submit"
                  className="flex-[2] py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-2xs font-black uppercase tracking-wider transition-colors shadow-md shadow-emerald-500/15"
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Escopo (Somente Atual vs Atual + Futuros) */}
      {scopeConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-zinc-900 w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-zinc-200 dark:border-zinc-800 animate-in zoom-in-95">
            <h3 className="text-base font-black text-zinc-950 dark:text-white mb-2 uppercase tracking-wider">
              Alterar Lançamentos Futuros?
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed font-semibold">
              Este item faz parte de um {scopeConfirm.seriesLabel} (<strong>{scopeConfirm.baseName}</strong>) e possui{' '}
              <strong>
                {scopeConfirm.futureItems.length}{' '}
                {scopeConfirm.futureItems.length === 1 ? 'lançamento futuro' : 'lançamentos futuros'}
              </strong>
              . Deseja aplicar as alterações somente neste lançamento ou em todos os futuros também?
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={confirmScopeSingle}
                className="w-full py-3 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-zinc-200 dark:border-zinc-700"
              >
                Alterar Somente Este
              </button>
              <button
                type="button"
                onClick={confirmScopeWithFutures}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-md shadow-emerald-500/15"
              >
                Alterar Este e {scopeConfirm.futureItems.length} Futuro{scopeConfirm.futureItems.length === 1 ? '' : 's'}
              </button>
              <button
                type="button"
                onClick={() => setScopeConfirm(null)}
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
