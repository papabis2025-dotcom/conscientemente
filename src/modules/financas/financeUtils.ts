import type { Transaction, TransactionType } from './api';

export interface ParsedTxMeta {
  isIR: boolean;
  isAC: boolean;
  cleanName: string; // Nome sem [IR] e sem [AC], mas mantendo (X/Y) se existir
  baseName: string; // Nome sem [IR], sem [AC] e sem sufixo (X/Y)
  installmentCurrent: number | null;
  installmentTotal: number | null;
  hasInstallmentSuffix: boolean;
}

export type SeriesKind = 'parcelamento' | 'recorrencia' | 'fixo';

export interface GroupedSeries {
  key: string;
  baseName: string;
  txType: TransactionType;
  seriesKind: SeriesKind;
  category: string;
  paymentMethod?: string;
  startDate: string;
  endDate: string;
  monthlyAmount: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  totalCount: number;
  paidCount: number;
  items: Transaction[];
}

export interface SeriesContext {
  kind: SeriesKind;
  baseName: string;
  allInSeries: Transaction[];
  futureItems: Transaction[];
}

const INSTALLMENT_SUFFIX_REGEX = /^(.*?)\s*\(?(\d+)\/(\d+)\)?$/;

/**
 * Remove tags [IR] e [AC] em qualquer ordem no início (ou no meio) do nome,
 * e extrai informações de parcelamento (X/Y).
 */
export function parseTransactionName(rawName: string): ParsedTxMeta {
  const safeName = (rawName || '').trim();
  const isIR = /\[IR\]/i.test(safeName);
  const isAC = /\[AC\]/i.test(safeName);

  const cleanName = safeName
    .replace(/\[IR\]\s*/gi, '')
    .replace(/\[AC\]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const match = cleanName.match(INSTALLMENT_SUFFIX_REGEX);
  if (match) {
    const baseName = match[1].trim();
    const current = parseInt(match[2], 10);
    const total = parseInt(match[3], 10);
    if (baseName && !isNaN(current) && !isNaN(total) && total > 1 && current >= 1 && current <= total) {
      return {
        isIR,
        isAC,
        cleanName,
        baseName,
        installmentCurrent: current,
        installmentTotal: total,
        hasInstallmentSuffix: true,
      };
    }
  }

  return {
    isIR,
    isAC,
    cleanName,
    baseName: cleanName,
    installmentCurrent: null,
    installmentTotal: null,
    hasInstallmentSuffix: false,
  };
}

/**
 * Monta o nome formatado com prefixos [IR] / [AC] e sufixo opcional (X/Y).
 */
export function formatTransactionName(opts: {
  baseName: string;
  isIR?: boolean;
  isAC?: boolean;
  installmentCurrent?: number | null;
  installmentTotal?: number | null;
}): string {
  const cleanBase = opts.baseName
    .replace(/\[IR\]\s*/gi, '')
    .replace(/\[AC\]\s*/gi, '')
    .trim();

  const prefixes: string[] = [];
  if (opts.isIR) prefixes.push('[IR]');
  if (opts.isAC) prefixes.push('[AC]');

  const suffix =
    opts.installmentCurrent != null &&
    opts.installmentTotal != null &&
    opts.installmentTotal > 1
      ? ` (${opts.installmentCurrent}/${opts.installmentTotal})`
      : '';

  return `${prefixes.length ? prefixes.join(' ') + ' ' : ''}${cleanBase}${suffix}`.trim();
}

/**
 * Retorna a quantidade de dias em um determinado ano/mês (mês 1-12).
 */
export function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

/**
 * Monta uma data YYYY-MM-DD válida fazendo clamp do dia ao último dia do mês.
 */
export function buildSafeDate(yearMonth: string, day: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return `${yearMonth}-01`;
  }
  const maxDay = getDaysInMonth(year, month);
  const clampedDay = Math.min(Math.max(Math.floor(day) || 1, 1), maxDay);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Adiciona N meses a uma data YYYY-MM-DD preservando o dia alvo (com clamp seguro, ex: 31/01 + 1 mês => 28/02).
 */
export function addMonthsSafe(dateStr: string, monthsToAdd: number, preferredDay?: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const [year, month, day] = parts;
  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const targetDay = preferredDay ?? day;
  return buildSafeDate(
    `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}`,
    targetDay
  );
}

/**
 * Calcula a diferença em meses (newDate - oldDate) usando apenas ano e mês.
 */
export function diffInMonths(oldDateStr: string, newDateStr: string): number {
  const [oy, om] = oldDateStr.split('-').map(Number);
  const [ny, nm] = newDateStr.split('-').map(Number);
  if ([oy, om, ny, nm].some(isNaN)) return 0;
  return (ny - oy) * 12 + (nm - om);
}

function normalizeKey(value: string | undefined): string {
  return (value || '').trim().toLowerCase();
}

/**
 * Identifica se uma transação pertence a uma série (parcelamento, fixo [AC] ou recorrência)
 * e retorna todos os itens da série e os itens futuros em relação à transação alvo.
 */
export function findSeriesContext(target: Transaction, allTransactions: Transaction[]): SeriesContext | null {
  const meta = parseTransactionName(target.name);
  const baseKey = normalizeKey(meta.baseName);

  // 1. Parcelado / Numerado (X/Y)
  if (meta.hasInstallmentSuffix && meta.installmentTotal && meta.installmentCurrent) {
    const allInSeries = allTransactions
      .filter(t => {
        if (t.type !== target.type) return false;
        const m = parseTransactionName(t.name);
        return (
          m.hasInstallmentSuffix &&
          m.installmentTotal === meta.installmentTotal &&
          normalizeKey(m.baseName) === baseKey
        );
      })
      .sort((a, b) => {
        const ma = parseTransactionName(a.name);
        const mb = parseTransactionName(b.name);
        if (ma.installmentCurrent !== mb.installmentCurrent) {
          return (ma.installmentCurrent || 0) - (mb.installmentCurrent || 0);
        }
        return a.date.localeCompare(b.date);
      });

    const futureItems = allInSeries.filter(t => {
      if (t.id === target.id) return false;
      const m = parseTransactionName(t.name);
      if (m.installmentCurrent != null && meta.installmentCurrent != null) {
        return m.installmentCurrent > meta.installmentCurrent;
      }
      return t.date > target.date;
    });

    const isPixOrCash =
      target.paymentMethod?.toLowerCase().includes('pix') ||
      target.paymentMethod?.toLowerCase().includes('dinheiro');

    return {
      kind: isPixOrCash ? 'recorrencia' : 'parcelamento',
      baseName: meta.baseName,
      allInSeries,
      futureItems,
    };
  }

  // 2. Fixo / Até o cancelamento ([AC])
  if (meta.isAC) {
    const allInSeries = allTransactions
      .filter(t => {
        if (t.type !== target.type) return false;
        const m = parseTransactionName(t.name);
        return m.isAC && normalizeKey(m.baseName) === baseKey;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const futureItems = allInSeries.filter(t => t.id !== target.id && t.date > target.date);

    return {
      kind: 'fixo',
      baseName: meta.baseName,
      allInSeries,
      futureItems,
    };
  }

  // 3. Recorrência implícita (mesmo tipo, mesmo nome base, mesma categoria, ocorrendo em >= 2 meses distintos)
  const sameNamed = allTransactions
    .filter(t => {
      if (t.type !== target.type) return false;
      const m = parseTransactionName(t.name);
      if (m.hasInstallmentSuffix || m.isAC) return false;
      return (
        normalizeKey(m.baseName) === baseKey &&
        normalizeKey(t.category) === normalizeKey(target.category)
      );
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const distinctMonths = new Set(sameNamed.map(t => t.date.substring(0, 7)));
  if (sameNamed.length >= 2 && distinctMonths.size >= 2) {
    const density = sameNamed.length / distinctMonths.size;
    // Evita agrupar compras esporádicas repetidas várias vezes no mesmo mês (ex: "Uber", "Padaria")
    if (density <= 1.25) {
      const futureItems = sameNamed.filter(t => t.id !== target.id && t.date > target.date);
      return {
        kind: 'recorrencia',
        baseName: meta.baseName,
        allInSeries: sameNamed,
        futureItems,
      };
    }
  }

  return null;
}

export interface FuturePropagationInput {
  originalTarget: Transaction;
  updatedTarget: Transaction;
  futureItems: Transaction[];
}

/**
 * Gera a lista de transações atualizadas para os lançamentos futuros de uma série,
 * preservando o número da parcela (X/Y) de cada futuro, ajustando o dia/mês se houve deslocamento,
 * e preservando o status `pending` individual de cada lançamento futuro.
 */
export function buildUpdatedFutureTransactions({
  originalTarget,
  updatedTarget,
  futureItems,
}: FuturePropagationInput): Transaction[] {
  const newMeta = parseTransactionName(updatedTarget.name);
  const monthDelta = diffInMonths(originalTarget.date, updatedTarget.date);
  const originalDay = parseInt(originalTarget.date.split('-')[2] || '1', 10);
  const newDay = parseInt(updatedTarget.date.split('-')[2] || '1', 10);
  const dayChanged = !isNaN(newDay) && newDay !== originalDay;

  return futureItems.map(futureTx => {
    const futureMeta = parseTransactionName(futureTx.name);

    const nextName = formatTransactionName({
      baseName: newMeta.baseName,
      isIR: newMeta.isIR,
      isAC: newMeta.isAC,
      installmentCurrent: futureMeta.hasInstallmentSuffix ? futureMeta.installmentCurrent : null,
      installmentTotal: futureMeta.hasInstallmentSuffix ? futureMeta.installmentTotal : null,
    });

    let nextDate = futureTx.date;
    if (monthDelta !== 0 || dayChanged) {
      const preferredDay = dayChanged ? newDay : parseInt(futureTx.date.split('-')[2] || '1', 10);
      nextDate = addMonthsSafe(futureTx.date, monthDelta, preferredDay);
    }

    const updatedFuture: Transaction = {
      ...futureTx,
      type: updatedTarget.type,
      name: nextName,
      amount: updatedTarget.amount,
      category: updatedTarget.category,
      date: nextDate,
      dayOnly: updatedTarget.dayOnly ?? futureTx.dayOnly,
      // Mantém o status pending individual de cada lançamento futuro
      pending: futureTx.pending,
      paymentMethod: updatedTarget.type === 'saida' ? updatedTarget.paymentMethod : undefined,
    };

    return updatedFuture;
  });
}

/**
 * Agrupa TODOS os parcelamentos, recorrências (inclusive entradas e qualquer forma de pagamento)
 * e lançamentos fixos [AC] para exibição na aba "Parcelamento e Recorrências".
 */
export function groupRecurringAndInstallmentTransactions(transactions: Transaction[]): GroupedSeries[] {
  const grouped: Record<string, GroupedSeries> = {};

  // Passo 1: Identificar candidatos de recorrência implícita (sem [AC] e sem X/Y)
  const implicitCandidates: Record<string, Transaction[]> = {};
  transactions.forEach(t => {
    const meta = parseTransactionName(t.name);
    if (meta.hasInstallmentSuffix || meta.isAC) return;
    if (!meta.baseName) return;

    const key = `${t.type}__${normalizeKey(meta.baseName)}__${normalizeKey(t.category)}`;
    if (!implicitCandidates[key]) {
      implicitCandidates[key] = [];
    }
    implicitCandidates[key].push(t);
  });

  const validImplicitIds = new Set<string>();
  Object.values(implicitCandidates).forEach(items => {
    if (items.length < 2) return;
    const months = new Set(items.map(i => i.date.substring(0, 7)));
    if (months.size < 2) return;
    const density = items.length / months.size;
    if (density > 1.25) return;
    items.forEach(i => validImplicitIds.add(i.id));
  });

  // Passo 2: Agrupar todas as transações que se encaixam em parcelamento, fixo [AC] ou recorrência
  transactions.forEach(t => {
    const meta = parseTransactionName(t.name);

    if (meta.hasInstallmentSuffix && meta.installmentTotal) {
      const isPixOrCash =
        t.paymentMethod?.toLowerCase().includes('pix') ||
        t.paymentMethod?.toLowerCase().includes('dinheiro');
      const seriesKind: SeriesKind = isPixOrCash ? 'recorrencia' : 'parcelamento';
      const key = `${seriesKind}_${t.type}_${normalizeKey(meta.baseName)}_${meta.installmentTotal}`;

      if (!grouped[key]) {
        grouped[key] = {
          key,
          baseName: meta.baseName,
          txType: t.type,
          seriesKind,
          category: t.category || 'Outro',
          paymentMethod: t.paymentMethod,
          startDate: t.date,
          endDate: t.date,
          monthlyAmount: t.amount,
          totalAmount: 0,
          paidAmount: 0,
          pendingAmount: 0,
          totalCount: 0,
          paidCount: 0,
          items: [],
        };
      }
      grouped[key].items.push(t);
      return;
    }

    if (meta.isAC) {
      const key = `fixo_${t.type}_${normalizeKey(meta.baseName)}`;
      if (!grouped[key]) {
        grouped[key] = {
          key,
          baseName: meta.baseName,
          txType: t.type,
          seriesKind: 'fixo',
          category: t.category || 'Outro',
          paymentMethod: t.paymentMethod,
          startDate: t.date,
          endDate: t.date,
          monthlyAmount: t.amount,
          totalAmount: 0,
          paidAmount: 0,
          pendingAmount: 0,
          totalCount: 0,
          paidCount: 0,
          items: [],
        };
      }
      grouped[key].items.push(t);
      return;
    }

    if (validImplicitIds.has(t.id)) {
      const key = `recorr_${t.type}_${normalizeKey(meta.baseName)}_${normalizeKey(t.category)}`;
      if (!grouped[key]) {
        grouped[key] = {
          key,
          baseName: meta.baseName,
          txType: t.type,
          seriesKind: 'recorrencia',
          category: t.category || 'Outro',
          paymentMethod: t.paymentMethod,
          startDate: t.date,
          endDate: t.date,
          monthlyAmount: t.amount,
          totalAmount: 0,
          paidAmount: 0,
          pendingAmount: 0,
          totalCount: 0,
          paidCount: 0,
          items: [],
        };
      }
      grouped[key].items.push(t);
    }
  });

  // Passo 3: Calcular métricas e ordenar itens de cada grupo
  const result = Object.values(grouped).map(group => {
    group.items.sort((a, b) => a.date.localeCompare(b.date));
    group.startDate = group.items[0].date;
    group.endDate = group.items[group.items.length - 1].date;
    // Usa o valor do item mais recente (ou próximo pendente) como valor mensal atual
    const nextPending = group.items.find(i => i.pending);
    group.monthlyAmount = (nextPending || group.items[group.items.length - 1]).amount;
    group.category = (nextPending || group.items[0]).category || 'Outro';
    group.paymentMethod = (nextPending || group.items[0]).paymentMethod;

    const firstMeta = parseTransactionName(group.items[0].name);
    if (firstMeta.hasInstallmentSuffix && firstMeta.installmentTotal) {
      const maxTotalInst = group.items.reduce((max, item) => {
        const m = parseTransactionName(item.name);
        return m.installmentTotal && m.installmentTotal > max ? m.installmentTotal : max;
      }, group.items.length);

      const pendingItems = group.items.filter(i => i.pending);
      const pendingAmount = pendingItems.reduce((sum, i) => sum + i.amount, 0);
      const existingPaidAmount = group.items.filter(i => !i.pending).reduce((sum, i) => sum + i.amount, 0);
      const missingCount = Math.max(0, maxTotalInst - group.items.length);
      const estimatedEarlierPaid = missingCount * group.items[0].amount;

      group.totalCount = maxTotalInst;
      group.paidCount = Math.max(0, maxTotalInst - pendingItems.length);
      group.pendingAmount = pendingAmount;
      group.paidAmount = existingPaidAmount + estimatedEarlierPaid;
      group.totalAmount = group.paidAmount + group.pendingAmount;
    } else {
      group.totalCount = group.items.length;
      group.paidCount = group.items.filter(i => !i.pending).length;
      group.totalAmount = group.items.reduce((sum, i) => sum + i.amount, 0);
      group.pendingAmount = group.items.filter(i => i.pending).reduce((sum, i) => sum + i.amount, 0);
      group.paidAmount = group.items.filter(i => !i.pending).reduce((sum, i) => sum + i.amount, 0);
    }

    return group;
  });

  // Ordenar: mais recentes primeiro
  result.sort((a, b) => b.startDate.localeCompare(a.startDate));
  return result;
}
