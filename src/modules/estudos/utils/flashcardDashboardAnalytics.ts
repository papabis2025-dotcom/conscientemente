import type { Subject } from '../types.ts';
import type { Flashcard, FlashcardDeck } from '../types/flashcards.ts';
import { getCardCurriculum, getCurriculumGroups, getDeckLineage, indexCurriculumGroups } from './flashcardCurriculum.ts';

const RATING_GOOD = 3;
const RATING_EASY = 4;

export type DashboardPeriod = 'semana' | 'mes' | 'ano' | 'sempre';

export interface FlashcardReviewLogLite {
  card_id: string;
  rating: number;
  reviewed_at: string;
}

export interface FlashcardSubjectAccuracy {
  name: string;
  colorClass: string;
  total: number;
  correct: number;
  wrong: number;
  accuracy: number;
}

export interface FlashcardVolumePoint {
  n: string;
  count: number;
  correct: number;
  wrong: number;
}

export interface FlashcardPeriodSummary {
  total: number;
  correct: number;
  wrong: number;
  accuracy: number;
}

/**
 * Regra de assertividade de Flashcards no Dashboard:
 * - Bom (3) e Fácil (4) = Acerto
 * - Novamente (1) e Difícil (2) = Erro
 */
export function isFlashcardReviewCorrect(rating: number): boolean {
  return rating === RATING_GOOD || rating === RATING_EASY;
}

/**
 * Converte um timestamp ISO (UTC ou com offset) para data local YYYY-MM-DD.
 */
export function toLocalDateKey(isoStr: string): string {
  if (!isoStr) return '';
  const parsed = new Date(isoStr);
  if (isNaN(parsed.getTime())) {
    return isoStr.split('T')[0] || '';
  }
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDateInDashboardPeriod(
  localDateKey: string,
  period: DashboardPeriod,
  today: Date,
  chartStartDate: Date
): boolean {
  if (!localDateKey) return false;
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const itemDate = new Date(`${localDateKey}T12:00:00`);
  if (isNaN(itemDate.getTime())) return false;

  if (period === 'semana') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return itemDate >= start && localDateKey <= todayStr;
  }
  if (period === 'mes') {
    return itemDate.getFullYear() === today.getFullYear() && itemDate.getMonth() === today.getMonth();
  }
  if (period === 'ano') {
    return itemDate.getFullYear() === today.getFullYear();
  }
  return itemDate >= chartStartDate;
}

function normalizeSubjectName(name: string): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Constrói o mapa card_id -> conjunto de nomes de disciplinas (filtrados pelo escopo atual).
 * Também considera equivalência de nomes entre concursos e fallback pelo nome do baralho raiz.
 */
export function buildCardSubjectsMap(
  cards: readonly Flashcard[],
  decks: readonly FlashcardDeck[],
  allKnownSubjects: readonly Subject[],
  allowedSubjectIds: ReadonlySet<string>
): Map<string, { name: string; colorClass: string }[]> {
  const deckMap = new Map<string, FlashcardDeck>(decks.map(d => [d.id, d]));
  const catalog = indexCurriculumGroups(getCurriculumGroups(allKnownSubjects));

  const subjectById = new Map<string, Subject>();
  const allowedByNormalizedName = new Map<string, Subject>();
  allKnownSubjects.forEach(s => {
    subjectById.set(s.id, s);
    if (allowedSubjectIds.has(s.id)) {
      const norm = normalizeSubjectName(s.name);
      if (norm && !allowedByNormalizedName.has(norm)) {
        allowedByNormalizedName.set(norm, s);
      }
    }
  });

  const result = new Map<string, { name: string; colorClass: string }[]>();

  cards.forEach(card => {
    const { subjectIds } = getCardCurriculum(card, deckMap, catalog);
    const expandedIds = new Set<string>();
    subjectIds.forEach(id => {
      expandedIds.add(id);
      const group = catalog.subjects.get(id);
      if (group) {
        group.ids.forEach(eqId => expandedIds.add(eqId));
      }
    });

    const matchedByName = new Map<string, { name: string; colorClass: string }>();

    expandedIds.forEach(subId => {
      if (!allowedSubjectIds.has(subId)) return;
      const sub = subjectById.get(subId);
      if (sub && !matchedByName.has(sub.name)) {
        matchedByName.set(sub.name, { name: sub.name, colorClass: sub.color });
      }
    });

    // Fallback: se o cartão/baralho não tem subject_id explícito, verifica se o nome do baralho raiz coincide com uma disciplina do escopo
    if (matchedByName.size === 0) {
      const deckIds = [card.deck_id, ...(card.deck_ids ?? [])].filter(Boolean);
      deckIds.forEach(dId => {
        const lineage = getDeckLineage(dId, deckMap);
        const root = lineage.at(-1);
        if (root?.name) {
          const matchedSub = allowedByNormalizedName.get(normalizeSubjectName(root.name));
          if (matchedSub && !matchedByName.has(matchedSub.name)) {
            matchedByName.set(matchedSub.name, { name: matchedSub.name, colorClass: matchedSub.color });
          }
        }
      });
    }

    if (matchedByName.size > 0) {
      result.set(card.id, Array.from(matchedByName.values()));
    }
  });

  return result;
}

/**
 * Calcula a série de quantidade de flashcards revisados para o widget "Volume de Estudo"
 * e as barras de assertividade por disciplina para o widget "Análise por Disciplina".
 */
export function computeFlashcardDashboardAnalytics(params: {
  logs: readonly FlashcardReviewLogLite[];
  cards: readonly Flashcard[];
  decks: readonly FlashcardDeck[];
  allKnownSubjects: readonly Subject[];
  allowedSubjectIds: ReadonlySet<string>;
  filterByConcurso: boolean;
  selectedConcursoId?: string | 'all';
  period: DashboardPeriod;
  chartStartDate: Date;
  today?: Date;
}): {
  volumeData: FlashcardVolumePoint[];
  subjectAccuracyData: FlashcardSubjectAccuracy[];
  summary: FlashcardPeriodSummary;
} {
  const {
    logs,
    cards,
    decks,
    allKnownSubjects,
    allowedSubjectIds,
    filterByConcurso,
    selectedConcursoId,
    period,
    chartStartDate,
  } = params;
  const today = params.today ? new Date(params.today) : new Date();

  const cardSubjectsMap = buildCardSubjectsMap(cards, decks, allKnownSubjects, allowedSubjectIds);
  const deckMap = new Map<string, FlashcardDeck>(decks.map(d => [d.id, d]));

  // Cartões vinculados diretamente ao concurso selecionado (mesmo sem disciplina preenchida)
  const concursoCardIds = new Set<string>();
  if (selectedConcursoId && selectedConcursoId !== 'all') {
    cards.forEach(card => {
      if (card.concurso_id === selectedConcursoId) {
        concursoCardIds.add(card.id);
        return;
      }
      const deckIds = [card.deck_id, ...(card.deck_ids ?? [])].filter(Boolean);
      for (const dId of deckIds) {
        const lineage = getDeckLineage(dId, deckMap);
        if (lineage.some(d => d.concurso_id === selectedConcursoId)) {
          concursoCardIds.add(card.id);
          return;
        }
      }
    });
  }

  // Filtra logs relevantes para o escopo (se um concurso/escolaridade específico está selecionado,
  // considera logs de cartões vinculados às disciplinas ou ao concurso selecionado; caso contrário, todos).
  const scopedLogs = logs.filter(log => {
    if (!filterByConcurso) return true;
    return cardSubjectsMap.has(log.card_id) || concursoCardIds.has(log.card_id);
  });

  // No período 'sempre', alinha o início ao 1º dia do mês de chartStartDate para consistência exata entre summary e volumeData
  const effectiveStartDate =
    period === 'sempre'
      ? new Date(chartStartDate.getFullYear(), chartStartDate.getMonth(), 1, 0, 0, 0, 0)
      : chartStartDate;

  // 1. Resumo geral do período e Análise por Disciplina (no período selecionado)
  let periodTotal = 0;
  let periodCorrect = 0;
  const subjectAgg: Record<string, { name: string; colorClass: string; total: number; correct: number }> = {};

  const periodScopedLogs = scopedLogs.filter(log => {
    const dateKey = toLocalDateKey(log.reviewed_at);
    return isDateInDashboardPeriod(dateKey, period, today, effectiveStartDate);
  });

  periodScopedLogs.forEach(log => {
    const hit = isFlashcardReviewCorrect(log.rating);
    periodTotal += 1;
    if (hit) periodCorrect += 1;

    const linkedSubjects = cardSubjectsMap.get(log.card_id);
    if (!linkedSubjects || linkedSubjects.length === 0) return;

    linkedSubjects.forEach(sub => {
      if (!subjectAgg[sub.name]) {
        subjectAgg[sub.name] = {
          name: sub.name,
          colorClass: sub.colorClass,
          total: 0,
          correct: 0,
        };
      }
      subjectAgg[sub.name].total += 1;
      if (hit) subjectAgg[sub.name].correct += 1;
    });
  });

  const summary: FlashcardPeriodSummary = {
    total: periodTotal,
    correct: periodCorrect,
    wrong: periodTotal - periodCorrect,
    accuracy: periodTotal > 0 ? Math.min(100, Math.round((periodCorrect / periodTotal) * 100)) : 0,
  };

  const subjectAccuracyData: FlashcardSubjectAccuracy[] = Object.values(subjectAgg)
    .filter(item => item.total > 0)
    .map(item => ({
      name: item.name,
      colorClass: item.colorClass,
      total: item.total,
      correct: item.correct,
      wrong: item.total - item.correct,
      accuracy: Math.min(100, Math.round((item.correct / item.total) * 100)),
    }))
    .sort((a, b) => b.accuracy - a.accuracy || b.total - a.total);

  // 2. Volume de Estudo (gráfico de quantidade de revisões por bucket de tempo)
  let volumeData: FlashcardVolumePoint[] = [];

  if (period === 'semana') {
    const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const buckets: (FlashcardVolumePoint & { dateStr: string })[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      buckets.push({ n: days[d.getDay()], count: 0, correct: 0, wrong: 0, dateStr });
    }

    scopedLogs.forEach(log => {
      const dateKey = toLocalDateKey(log.reviewed_at);
      const bucket = buckets.find(b => b.dateStr === dateKey);
      if (bucket) {
        bucket.count += 1;
        if (isFlashcardReviewCorrect(log.rating)) bucket.correct += 1;
        else bucket.wrong += 1;
      }
    });

    volumeData = buckets.map(({ n, count, correct, wrong }) => ({ n, count, correct, wrong }));
  } else if (period === 'mes') {
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const firstDayOfWeek = startOfMonth.getDay();
    const daysInMonth = endOfMonth.getDate();
    const weeksInMonth = Math.ceil((daysInMonth + firstDayOfWeek) / 7);

    const buckets: FlashcardVolumePoint[] = Array.from({ length: weeksInMonth }, (_, i) => ({
      n: `Sem ${i + 1}`,
      count: 0,
      correct: 0,
      wrong: 0,
    }));

    scopedLogs.forEach(log => {
      const dateKey = toLocalDateKey(log.reviewed_at);
      if (!dateKey) return;
      const [y, m, d] = dateKey.split('-').map(Number);
      if (y === today.getFullYear() && m - 1 === today.getMonth()) {
        const weekIndex = Math.floor((d - 1 + firstDayOfWeek) / 7);
        if (weekIndex >= 0 && weekIndex < weeksInMonth) {
          buckets[weekIndex].count += 1;
          if (isFlashcardReviewCorrect(log.rating)) buckets[weekIndex].correct += 1;
          else buckets[weekIndex].wrong += 1;
        }
      }
    });

    volumeData = buckets;
  } else if (period === 'ano') {
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const buckets: FlashcardVolumePoint[] = months.map(m => ({ n: m, count: 0, correct: 0, wrong: 0 }));
    const currentYear = today.getFullYear();

    scopedLogs.forEach(log => {
      const dateKey = toLocalDateKey(log.reviewed_at);
      if (!dateKey) return;
      const [y, m] = dateKey.split('-').map(Number);
      if (y === currentYear && m >= 1 && m <= 12) {
        const idx = m - 1;
        buckets[idx].count += 1;
        if (isFlashcardReviewCorrect(log.rating)) buckets[idx].correct += 1;
        else buckets[idx].wrong += 1;
      }
    });

    volumeData = buckets;
  } else {
    // 'sempre'
    const buckets: (FlashcardVolumePoint & { year: number; month: number })[] = [];
    const current = new Date(chartStartDate.getFullYear(), chartStartDate.getMonth(), 1);
    let loopLimit = 0;
    while (current <= today && loopLimit < 120) {
      loopLimit++;
      const mIdx = current.getMonth();
      const yVal = current.getFullYear();
      buckets.push({
        n: `${String(mIdx + 1).padStart(2, '0')}/${String(yVal).slice(-2)}`,
        count: 0,
        correct: 0,
        wrong: 0,
        year: yVal,
        month: mIdx,
      });
      current.setMonth(current.getMonth() + 1);
    }

    scopedLogs.forEach(log => {
      const dateKey = toLocalDateKey(log.reviewed_at);
      if (!dateKey) return;
      const [y, m] = dateKey.split('-').map(Number);
      const bucket = buckets.find(b => b.year === y && b.month === m - 1);
      if (bucket) {
        bucket.count += 1;
        if (isFlashcardReviewCorrect(log.rating)) bucket.correct += 1;
        else bucket.wrong += 1;
      }
    });

    volumeData = buckets.map(({ n, count, correct, wrong }) => ({ n, count, correct, wrong }));
  }

  return { volumeData, subjectAccuracyData, summary };
}
