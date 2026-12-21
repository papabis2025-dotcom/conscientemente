import assert from 'node:assert/strict';
import test from 'node:test';
import type { Subject } from '../src/modules/estudos/types.ts';
import type { Flashcard, FlashcardDeck } from '../src/modules/estudos/types/flashcards.ts';
import {
  computeFlashcardDashboardAnalytics,
  isFlashcardReviewCorrect,
} from '../src/modules/estudos/utils/flashcardDashboardAnalytics.ts';

const subject = (id: string, name: string, color = 'bg-blue-500'): Subject => ({
  id,
  name,
  color,
  topics: [],
});

const deck = (id: string, name: string, subjectIds: string[]): FlashcardDeck => ({
  id,
  user_id: 'u1',
  name,
  subject_ids: subjectIds,
  is_archived: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
});

const card = (id: string, deckId: string): Flashcard => ({
  id,
  user_id: 'u1',
  deck_id: deckId,
  card_type: 'basic',
  front: 'F',
  back: 'B',
  tags: [],
  source_type: 'manual',
  is_suspended: false,
  is_deleted: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
});

test('isFlashcardReviewCorrect considera Bom (3) e Fácil (4) como acertos e Difícil (2) e Novamente (1) como erros', () => {
  assert.equal(isFlashcardReviewCorrect(1), false);
  assert.equal(isFlashcardReviewCorrect(2), false);
  assert.equal(isFlashcardReviewCorrect(3), true);
  assert.equal(isFlashcardReviewCorrect(4), true);
});

test('computeFlashcardDashboardAnalytics calcula quantidade por período e assertividade por disciplina corretamente', () => {
  const subjects = [
    subject('s1', 'Direito Constitucional', 'bg-blue-500'),
    subject('s2', 'Direito Administrativo', 'bg-emerald-500'),
  ];
  const decks = [
    deck('d1', 'Constitucional', ['s1']),
    deck('d2', 'Administrativo', ['s2']),
  ];
  const cards = [card('c1', 'd1'), card('c2', 'd2')];

  // Hoje fixo: 2026-12-21 (Segunda)
  const today = new Date(2026, 11, 21, 12, 0, 0);
  const chartStartDate = new Date(2026, 0, 1);

  const logs = [
    // Constitucional: 1 Fácil (4=acerto), 1 Bom (3=acerto), 1 Difícil (2=erro), 1 Novamente (1=erro) => 50% (2/4)
    { card_id: 'c1', rating: 4, reviewed_at: '2026-12-21T10:00:00-03:00' },
    { card_id: 'c1', rating: 3, reviewed_at: '2026-12-21T11:00:00-03:00' },
    { card_id: 'c1', rating: 2, reviewed_at: '2026-12-20T10:00:00-03:00' },
    { card_id: 'c1', rating: 1, reviewed_at: '2026-12-20T11:00:00-03:00' },
    // Administrativo: 2 Bom (3=acerto), 0 erros => 100% (2/2)
    { card_id: 'c2', rating: 3, reviewed_at: '2026-12-21T09:00:00-03:00' },
    { card_id: 'c2', rating: 4, reviewed_at: '2026-12-19T09:00:00-03:00' },
    // Fora dos últimos 7 dias (não entra na semana)
    { card_id: 'c2', rating: 1, reviewed_at: '2026-12-01T09:00:00-03:00' },
  ];

  const result = computeFlashcardDashboardAnalytics({
    logs,
    cards,
    decks,
    allKnownSubjects: subjects,
    allowedSubjectIds: new Set(['s1', 's2']),
    filterByConcurso: true,
    period: 'semana',
    chartStartDate,
    today,
  });

  // Volume nos últimos 7 dias: 7 buckets terminando em Seg (21/12)
  assert.equal(result.volumeData.length, 7);
  const totalWeekReviews = result.volumeData.reduce((acc, p) => acc + p.count, 0);
  assert.equal(totalWeekReviews, 6);
  // Último bucket = 21/12 (3 revisões: 2 c1 + 1 c2)
  assert.equal(result.volumeData[6].count, 3);
  assert.equal(result.volumeData[6].correct, 3);
  assert.equal(result.volumeData[6].wrong, 0);
  // Penúltimo bucket = 20/12 (2 revisões: Difícil e Novamente => 0 acertos, 2 erros)
  assert.equal(result.volumeData[5].count, 2);
  assert.equal(result.volumeData[5].correct, 0);
  assert.equal(result.volumeData[5].wrong, 2);

  // Assertividade por disciplina ordenada da maior para a menor
  assert.equal(result.subjectAccuracyData.length, 2);
  assert.equal(result.subjectAccuracyData[0].name, 'Direito Administrativo');
  assert.equal(result.subjectAccuracyData[0].accuracy, 100);
  assert.equal(result.subjectAccuracyData[0].correct, 2);
  assert.equal(result.subjectAccuracyData[0].total, 2);

  assert.equal(result.subjectAccuracyData[1].name, 'Direito Constitucional');
  assert.equal(result.subjectAccuracyData[1].accuracy, 50);
  assert.equal(result.subjectAccuracyData[1].correct, 2);
  assert.equal(result.subjectAccuracyData[1].wrong, 2);
  assert.equal(result.subjectAccuracyData[1].total, 4);

  // Resumo geral do período (Desempenho Geral): 4 acertos em 6 revisões => 67%
  assert.equal(result.summary.total, 6);
  assert.equal(result.summary.correct, 4);
  assert.equal(result.summary.wrong, 2);
  assert.equal(result.summary.accuracy, 67);
});

test('computeFlashcardDashboardAnalytics reconhece disciplinas equivalentes entre concursos, fallback pelo nome do baralho e concurso_id', () => {
  const subjects = [
    subject('sub_conc_a', 'Português', 'bg-blue-500'),
    subject('sub_conc_b', 'Português', 'bg-emerald-500'),
    subject('sub_conc_b_dir', 'Direito Penal', 'bg-rose-500'),
  ];
  const decks: FlashcardDeck[] = [
    // Baralho sem subject_ids, mas com o mesmo nome da disciplina (normalizado)
    { ...deck('d_penal', 'Direito Penal', []), subject_ids: null },
    // Baralho vinculado apenas por concurso_id (sem disciplina)
    { ...deck('d_geral', 'Legislação Específica', []), subject_ids: null, concurso_id: 'conc_b' },
  ];
  const cards: Flashcard[] = [
    // Cartão vinculado diretamente à disciplina do Concurso A (mesmo nome no Concurso B)
    { ...card('c_port', 'd_inexistente'), subject_id: 'sub_conc_a' },
    // Cartão no baralho "Direito Penal" sem subject_ids
    card('c_penal', 'd_penal'),
    // Cartão no baralho do concurso B sem disciplina
    card('c_geral', 'd_geral'),
  ];

  const today = new Date(2026, 11, 21, 12, 0, 0);
  const chartStartDate = new Date(2026, 11, 15);
  const logs = [
    { card_id: 'c_port', rating: 4, reviewed_at: '2026-12-21T10:00:00-03:00' },
    { card_id: 'c_penal', rating: 2, reviewed_at: '2026-12-21T10:05:00-03:00' },
    { card_id: 'c_geral', rating: 3, reviewed_at: '2026-12-21T10:10:00-03:00' },
  ];

  const result = computeFlashcardDashboardAnalytics({
    logs,
    cards,
    decks,
    allKnownSubjects: subjects,
    allowedSubjectIds: new Set(['sub_conc_b', 'sub_conc_b_dir']),
    filterByConcurso: true,
    selectedConcursoId: 'conc_b',
    period: 'sempre',
    chartStartDate,
    today,
  });

  // Todos os 3 logs devem entrar no resumo geral e na soma do volume
  assert.equal(result.summary.total, 3);
  assert.equal(result.summary.correct, 2);
  assert.equal(result.summary.wrong, 1);
  const volumeSum = result.volumeData.reduce((acc, p) => acc + p.count, 0);
  assert.equal(volumeSum, result.summary.total);

  // Na análise por disciplina, Português (equivalente) e Direito Penal (fallback nome do baralho) devem aparecer
  const byName = new Map(result.subjectAccuracyData.map(s => [s.name, s]));
  assert.equal(byName.get('Português')?.accuracy, 100);
  assert.equal(byName.get('Direito Penal')?.accuracy, 0);
});
