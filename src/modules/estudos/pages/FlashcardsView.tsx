import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, RefreshCw, Settings2 } from 'lucide-react';
import { Subject } from '../types';
import {
  FlashcardDeck,
  CardWithState,
  FlashcardSettings,
  FlashcardSessionSummary
} from '../types/flashcards';
import { flashcardsApi } from '../services/flashcards/api';
import { listFlashcardsScheduledToday } from '../services/flashcards/dueCount';
import { FlashcardReviewSession } from '../components/flashcards/FlashcardReviewSession';
import { FlashcardEditor } from '../components/flashcards/FlashcardEditor';
import type { FlashcardDraft } from '../components/flashcards/FlashcardEditor';
import { FlashcardDeckManager } from '../components/flashcards/FlashcardDeckManager';
import { FlashcardBrowser } from '../components/flashcards/FlashcardBrowser';
import { FlashcardStats } from '../components/flashcards/FlashcardStats';
import { FlashcardSettingsModal } from '../components/flashcards/FlashcardSettingsModal';

interface FlashcardsViewProps {
  subjects: Subject[];
  allSubjects: Subject[];
  initialSubjectId?: string;
  initialReviewMode?: 'overdue';
  onConsumeAgendaTarget?: () => void;
}

type FlashcardSubTab = 'baralhos' | 'todos' | 'stats';

const actionClass = 'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50';

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  subjects,
  allSubjects,
  initialSubjectId,
  initialReviewMode,
  onConsumeAgendaTarget
}) => {
  const [subTab, setSubTab] = useState<FlashcardSubTab>(initialSubjectId ? 'todos' : 'baralhos');
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [cardsWithState, setCardsWithState] = useState<CardWithState[]>([]);
  const [dueQueue, setDueQueue] = useState<CardWithState[]>([]);
  const [queueCounts, setQueueCounts] = useState({
    overdue: 0,
    learning: 0,
    review: 0,
    newCards: 0,
    total: 0
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewDeckName, setReviewDeckName] = useState<string>('Revisão Geral');
  const [todayReviewMessage, setTodayReviewMessage] = useState('');

  const [editor, setEditor] = useState<{ deckId?: string; card?: CardWithState } | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settings, setSettings] = useState<FlashcardSettings>({
    new_cards_per_day: 20,
    max_reviews_per_day: 200,
    request_retention: 0.9,
    show_next_review_time: true,
    enable_keyboard_shortcuts: true,
    again_spacing: { value: 10, unit: 'minutes' },
    hard_spacing: { value: 1, unit: 'days' },
    good_spacing: { value: 3, unit: 'days' },
    easy_spacing: { value: 7, unit: 'days' },
    maximum_interval_days: 36500
  });

  const [statsSummary, setStatsSummary] = useState({
    reviewedToday: 0,
    streak: 0,
    retentionRate: 100,
    totalCards: 0,
    newCount: 0,
    learningCount: 0,
    reviewCount: 0,
    suspendedCount: 0
  });
  const [forecast, setForecast] = useState<{ date: string; count: number }[]>([]);
  const [heatmapData, setHeatmapData] = useState<Record<string, number>>({});

  // Carregar dados de forma consolidada e eficiente (sem polling)
  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [
        loadedDecks,
        loadedCards,
        queueRes,
        loadedSettings,
        loadedStats,
        loadedForecast,
        loadedHeatmap
      ] = await Promise.all([
        flashcardsApi.decks.list(),
        flashcardsApi.cards.list(),
        flashcardsApi.queue.getStudyQueue(),
        flashcardsApi.settings.get(),
        flashcardsApi.stats.getSummary(),
        flashcardsApi.stats.getForecast(14),
        flashcardsApi.stats.getHeatmapData()
      ]);

      setDecks(loadedDecks);
      setCardsWithState(loadedCards);
      setDueQueue(queueRes.dueCards);
      setQueueCounts(queueRes.counts);
      if (loadedSettings) setSettings(loadedSettings);
      setStatsSummary(loadedStats);
      setForecast(loadedForecast);
      setHeatmapData(loadedHeatmap);
    } catch (err) {
      console.error('Erro ao carregar módulo de flashcards:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const consumedInitialReviewRef = useRef(false);
  const maxReviewsRef = useRef(settings.max_reviews_per_day);
  maxReviewsRef.current = settings.max_reviews_per_day;

  const handleStartOverdueReview = useCallback(async () => {
    setIsLoading(true);
    setTodayReviewMessage('');
    try {
      const res = await flashcardsApi.queue.getStudyQueue({ mode: 'overdue_only' });
      if (res.dueCards.length > 0) {
        setDueQueue(res.dueCards);
        setReviewDeckName('Flashcards Atrasados');
        setIsReviewing(true);
        return;
      }
      const todayCards = await listFlashcardsScheduledToday(new Date(), maxReviewsRef.current);
      if (todayCards.length > 0) {
        setDueQueue(todayCards);
        setReviewDeckName('Revisões de hoje');
        setIsReviewing(true);
        return;
      }
      setTodayReviewMessage('Nenhum flashcard atrasado ou pendente para revisar hoje.');
    } catch (error) {
      console.error('Erro ao carregar flashcards atrasados:', error);
      setTodayReviewMessage('Não foi possível carregar os flashcards atrasados. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      await loadData();
      if (initialReviewMode === 'overdue' && !consumedInitialReviewRef.current) {
        consumedInitialReviewRef.current = true;
        onConsumeAgendaTarget?.();
        await handleStartOverdueReview();
      }
    };
    void init();
  }, [loadData, initialReviewMode, onConsumeAgendaTarget, handleStartOverdueReview]);

  // Iniciar revisão geral
  const handleStartGeneralReview = () => {
    if (dueQueue.length === 0) return;
    setReviewDeckName('Revisão Geral (Todos os Baralhos)');
    setIsReviewing(true);
  };

  const handleStartTodayReview = async () => {
    setIsLoading(true);
    setTodayReviewMessage('');
    try {
      const cards = await listFlashcardsScheduledToday(new Date(), settings.max_reviews_per_day);
      if (cards.length === 0) {
        setTodayReviewMessage('Nenhum flashcard com revisão marcada para hoje.');
        return;
      }
      setDueQueue(cards);
      setReviewDeckName('Revisões de hoje');
      setIsReviewing(true);
    } catch (error) {
      console.error('Erro ao carregar revisões do dia:', error);
      setTodayReviewMessage('Não foi possível carregar as revisões de hoje. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  // Iniciar revisão de um baralho específico
  const handleStartDeckReview = async (deckId: string, deckName: string) => {
    setIsLoading(true);
    try {
      const res = await flashcardsApi.queue.getStudyQueue({ deckId });
      if (res.dueCards.length === 0) {
        alert('Não há cartões pendentes de revisão para este baralho no momento!');
        return;
      }
      setDueQueue(res.dueCards);
      setReviewDeckName(deckName);
      setIsReviewing(true);
    } catch (e) {
      console.error('Erro ao carregar fila do baralho:', e);
    } finally {
      setIsLoading(false);
    }
  };

  // Iniciar revisão apenas de cartões em revisão/atrasados (coluna Revisar)
  const handleStartDeckReviewOnly = async (deckId: string, deckName: string) => {
    setIsLoading(true);
    setTodayReviewMessage('');
    try {
      const res = await flashcardsApi.queue.getStudyQueue({ deckId, mode: 'review_only' });
      if (res.dueCards.length === 0) {
        setTodayReviewMessage(`Nenhum flashcard atrasado ou pendente de revisão em "${deckName}".`);
        return;
      }
      setDueQueue(res.dueCards);
      setReviewDeckName(`${deckName} (Revisar)`);
      setIsReviewing(true);
    } catch (e) {
      console.error('Erro ao carregar revisões do baralho:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleStartReviewOnly = async () => {
    setIsLoading(true);
    setTodayReviewMessage('');
    try {
      const res = await flashcardsApi.queue.getStudyQueue({ mode: 'review_only' });
      if (res.dueCards.length === 0) {
        setTodayReviewMessage('Nenhum flashcard atrasado ou pendente na coluna Revisar.');
        return;
      }
      setDueQueue(res.dueCards);
      setReviewDeckName('Revisões Atrasadas / Pendentes');
      setIsReviewing(true);
    } catch (e) {
      console.error('Erro ao carregar revisões pendentes:', e);
    } finally {
      setIsLoading(false);
    }
  };

  // Callback de conclusão da sessão de estudo
  const handleFinishSession = (summary: FlashcardSessionSummary) => {
    setIsReviewing(false);
    loadData();
  };

  const handleSaveCard = async ({ id, deck_ids, cloze_text, ...card }: FlashcardDraft) => {
    let targetDeckIds = deck_ids.length ? deck_ids : decks.slice(0, 1).map(deck => deck.id);
    if (!targetDeckIds.length) {
      const defaultDeck = await flashcardsApi.decks.create({ name: 'Geral' });
      if (!defaultDeck) throw new Error('Não foi possível criar o baralho Geral.');
      setDecks(current => [...current, defaultDeck]);
      targetDeckIds = [defaultDeck.id];
    }
    const changes = { ...card, deck_id: targetDeckIds[0], deck_ids: targetDeckIds, cloze_text: cloze_text || null };
    if (id) {
      if (!await flashcardsApi.cards.update(id, changes)) throw new Error('Não foi possível salvar o cartão.');
    } else {
      if ((await flashcardsApi.cards.create(changes)).length === 0) throw new Error('Não foi possível criar o cartão.');
    }
    void loadData();
  };

  // Abrir editor para editar cartão existente
  const handleEditCard = (card: CardWithState) => {
    setEditor({ card });
  };

  // Criar baralho
  const handleCreateDeck = async (deckData: Partial<FlashcardDeck>) => {
    if (!await flashcardsApi.decks.create(deckData)) throw new Error('Sessão indisponível.');
    await loadData();
  };

  // Atualizar baralho
  const handleUpdateDeck = async (id: string, deckData: Partial<FlashcardDeck>) => {
    if (!await flashcardsApi.decks.update(id, deckData)) throw new Error('Sessão indisponível.');
    await loadData();
  };

  // Deletar baralho
  const handleDeleteDeck = async (id: string) => {
    if (window.confirm('Tem certeza que deseja excluir este baralho e todos os seus cartões?')) {
      await flashcardsApi.decks.delete(id);
      loadData();
    }
  };

  // Suspender / Reativar cartão
  const handleToggleSuspend = async (cardId: string, currentSuspended: boolean) => {
    await flashcardsApi.cards.toggleSuspend(cardId, !currentSuspended);
    loadData();
  };

  // Excluir cartão
  const handleDeleteCard = async (cardId: string) => {
    if (window.confirm('Excluir este flashcard?')) {
      await flashcardsApi.cards.delete(cardId, true);
      loadData();
    }
  };

  // Salvar configurações
  const handleSaveSettings = async (newSettings: Partial<FlashcardSettings>) => {
    const updated = await flashcardsApi.settings.update(newSettings);
    if (updated) setSettings(updated);
    loadData();
  };

  // TELA DE REVISÃO ATIVA
  if (isReviewing && dueQueue.length > 0) {
    return (
      <FlashcardReviewSession
        cardsQueue={dueQueue}
        decks={decks}
        deckName={reviewDeckName}
        onFinishSession={handleFinishSession}
        onExit={() => {
          setIsReviewing(false);
          loadData();
        }}
      />
    );
  }

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-300">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className="text-xl font-black uppercase tracking-tight text-zinc-900 dark:text-white sm:text-2xl">Flashcards</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setShowSettingsModal(true)}
            className={`${actionClass} border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800`}>
            <Settings2 size={15} aria-hidden="true" /> Ajustes
          </button>
          <button type="button" disabled={isLoading} onClick={() => {
            setEditor({});
          }} className={`${actionClass} bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200`}>
            <Plus size={16} aria-hidden="true" /> Adicionar flashcard
          </button>
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <nav aria-label="Seções de flashcards"
          className="flex flex-wrap gap-1 rounded-2xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {([
            ['baralhos', 'Baralhos'],
            ['todos', `Painel (${cardsWithState.length})`],
            ['stats', 'Estatísticas'],
          ] as const).map(([tab, label]) => (
            <button key={tab} type="button" aria-pressed={subTab === tab} onClick={() => setSubTab(tab)}
              className={`${actionClass} ${subTab === tab
                ? 'bg-zinc-900 text-white dark:bg-zinc-700'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}>
              {label}
            </button>
          ))}
        </nav>
        <button type="button" onClick={() => void loadData()} disabled={isLoading}
          className={`${actionClass} text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800`}>
          <RefreshCw size={14} aria-hidden="true" /> Sincronizar
        </button>
      </div>

      {/* CONTEÚDO DA SUB-ABA */}
      {subTab === 'baralhos' && (
        <FlashcardDeckManager
          decks={decks}
          subjects={allSubjects}
          reviewedToday={statsSummary.reviewedToday}
          studyTimeSecondsToday={statsSummary.reviewedToday * 12}
          onCreateDeck={handleCreateDeck}
          onUpdateDeck={handleUpdateDeck}
          onDeleteDeck={handleDeleteDeck}
          onStudyDeck={handleStartDeckReview}
          onStudyDeckReviewOnly={handleStartDeckReviewOnly}
          onStartReviewOnly={handleStartReviewOnly}
          onAddCard={deckId => setEditor({ deckId })}
          isLoading={isLoading}
          onStartGeneralReview={handleStartGeneralReview}
          onStartTodayReview={handleStartTodayReview}
          totalDueCount={queueCounts.total}
        />
      )}
      {subTab === 'baralhos' && todayReviewMessage && (
        <p role="status" className="text-center text-sm text-zinc-600 dark:text-zinc-300">{todayReviewMessage}</p>
      )}

      {subTab === 'todos' && (
        <FlashcardBrowser
          cardsWithState={cardsWithState}
          decks={decks}
          subjects={subjects}
          allSubjects={allSubjects}
          initialSubjectId={initialSubjectId}
          onToggleSuspend={handleToggleSuspend}
          onDeleteCard={handleDeleteCard}
          onEditCard={handleEditCard}
        />
      )}

      {subTab === 'stats' && (
        <FlashcardStats
          statsSummary={statsSummary}
          forecast={forecast}
          heatmapData={heatmapData}
        />
      )}

      {/* MODAL DO EDITOR DE FLASHCARDS (CRIAR E EDITAR) */}
      {editor && (
        <FlashcardEditor
          key={editor.card?.card.id ?? `new-card:${editor.deckId ?? ''}`}
          decks={decks}
          editingCard={editor.card}
          initialDeckId={editor.deckId}
          onSave={handleSaveCard}
          onClose={() => setEditor(null)}
        />
      )}

      {/* MODAL DE CONFIGURAÇÕES E ESPAÇAMENTOS */}
      {showSettingsModal && (
        <FlashcardSettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </div>
  );
};
