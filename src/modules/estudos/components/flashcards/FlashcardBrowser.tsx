import React, { useState, useMemo } from 'react';
import { CardWithState, FlashcardDeck, State } from '../../types/flashcards';
import { Subject } from '../../types';
import { sanitizeFlashcardHtml } from '../../utils/sanitizeFlashcardHtml';
import { getCardCurriculum, getCurriculumGroups, getDeckLineage, indexCurriculumGroups } from '../../utils/flashcardCurriculum';

interface FlashcardBrowserProps {
  cardsWithState: CardWithState[];
  decks: FlashcardDeck[];
  subjects: Subject[];
  allSubjects: Subject[];
  initialSubjectId?: string;
  onToggleSuspend: (id: string, currentSuspended: boolean) => Promise<void>;
  onDeleteCard: (id: string) => Promise<void>;
  onEditCard: (card: CardWithState) => void;
}

export const FlashcardBrowser: React.FC<FlashcardBrowserProps> = ({
  cardsWithState,
  decks,
  subjects,
  allSubjects,
  initialSubjectId,
  onToggleSuspend,
  onDeleteCard,
  onEditCard
}) => {
  const [search, setSearch] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
  const [subjectSelection, setSubjectSelection] = useState<string | null>(null);
  const [topicSelection, setTopicSelection] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');

  const deckMap = useMemo(() => new Map(decks.map(deck => [deck.id, deck])), [decks]);
  const groups = useMemo(() => getCurriculumGroups(allSubjects), [allSubjects]);
  const filterGroups = useMemo(() => getCurriculumGroups(subjects), [subjects]);
  const catalog = useMemo(() => indexCurriculumGroups(groups), [groups]);
  const activeSubject = filterGroups.find(group => group.key === subjectSelection ||
    (subjectSelection === null && initialSubjectId && group.ids.includes(initialSubjectId)));
  const topicOptions = (activeSubject ? [activeSubject] : filterGroups).flatMap(group => group.topics.map(topic => ({
    ...topic,
    key: JSON.stringify([group.key, topic.key]),
    name: activeSubject ? topic.name : `${group.name} · ${topic.name}`,
  })));
  const activeTopic = topicOptions.find(topic => topic.key === topicSelection);
  const cardCurricula = useMemo(() => new Map(cardsWithState.map(({ card }) => [
    card.id, getCardCurriculum(card, deckMap, catalog),
  ])), [cardsWithState, deckMap, catalog]);
  const deckPaths = useMemo(() => new Map(decks.map(deck => [
    deck.id, getDeckLineage(deck.id, deckMap).reverse().map(ancestor => ancestor.name).join(' › '),
  ])), [decks, deckMap]);

  // Mapear todas as tags existentes
  const allTags = useMemo(() => {
    const set = new Set<string>();
    cardsWithState.forEach(c => c.card.tags.forEach(t => set.add(t)));
    return Array.from(set).sort();
  }, [cardsWithState]);

  // Filtragem dos cartões
  const filteredCards = useMemo(() => {
    const now = new Date();
    return cardsWithState.filter(item => {
      // 1. Deck
      if (selectedDeckId !== 'all') {
        const matchesDeck = item.card.deck_id === selectedDeckId ||
          (Array.isArray(item.card.deck_ids) && item.card.deck_ids.includes(selectedDeckId));
        if (!matchesDeck) return false;
      }

      // 2. Disciplina e assunto
      const curriculum = cardCurricula.get(item.card.id);
      if (activeSubject && !activeSubject.ids.some(id => curriculum?.subjectIds.has(id))) return false;
      if (activeTopic && !activeTopic.ids.some(id => curriculum?.topicIds.has(id))) return false;

      // 3. Tag
      if (selectedTag !== 'all' && !item.card.tags.includes(selectedTag)) return false;

      // 4. Status
      if (selectedStatus === 'suspended') {
        if (!item.card.is_suspended) return false;
      } else if (selectedStatus === 'new') {
        if (item.scheduling.state !== State.New || item.card.is_suspended) return false;
      } else if (selectedStatus === 'learning') {
        if ((item.scheduling.state !== State.Learning && item.scheduling.state !== State.Relearning) || item.card.is_suspended) return false;
      } else if (selectedStatus === 'review') {
        if (item.scheduling.state !== State.Review || item.card.is_suspended) return false;
      } else if (selectedStatus === 'due') {
        if (new Date(item.scheduling.due_at) > now || item.card.is_suspended) return false;
      }

      // 5. Busca textual
      if (search.trim()) {
        const s = search.toLowerCase();
        const front = item.card.front.toLowerCase();
        const back = item.card.back.toLowerCase();
        const cloze = (item.card.cloze_text || '').toLowerCase();
        const tagsStr = item.card.tags.join(' ').toLowerCase();
        if (!front.includes(s) && !back.includes(s) && !cloze.includes(s) && !tagsStr.includes(s)) {
          return false;
        }
      }

      return true;
    });
  }, [cardsWithState, cardCurricula, selectedDeckId, activeSubject, activeTopic, selectedStatus, selectedTag, search]);

  const getStateBadge = (state: State, isSuspended: boolean) => {
    if (isSuspended) {
      return (
        <span className="px-2 py-0.5 rounded-md text-2xs font-bold uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
          Suspenso
        </span>
      );
    }
    switch (state) {
      case State.New:
        return (
          <span className="px-2 py-0.5 rounded-md text-2xs font-bold uppercase bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/50">
            Novo
          </span>
        );
      case State.Learning:
      case State.Relearning:
        return (
          <span className="px-2 py-0.5 rounded-md text-2xs font-bold uppercase bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200/50">
            Aprendendo
          </span>
        );
      case State.Review:
        return (
          <span className="px-2 py-0.5 rounded-md text-2xs font-bold uppercase bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200/50">
            Revisão
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {/* BARRA DE FILTROS E BUSCA */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 shadow-sm space-y-3">
        <div>
          <input
            type="text"
            placeholder="Pesquisar por pergunta, resposta ou #tag... (Clique em qualquer cartão para editar)"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full px-4 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {/* BARALHO */}
          <select
            value={selectedDeckId}
            onChange={e => setSelectedDeckId(e.target.value)}
            className="p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="all">Todos os Baralhos</option>
            {decks.map(d => (
              <option key={d.id} value={d.id}>
                {deckPaths.get(d.id)}
              </option>
            ))}
          </select>

          {/* DISCIPLINA */}
          <select
            aria-label="Filtrar por disciplina"
            value={activeSubject?.key ?? ''}
            onChange={e => {
              setSubjectSelection(e.target.value);
              setTopicSelection('');
            }}
            className="p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="">Todas as Disciplinas</option>
            {filterGroups.map(group => (
              <option key={group.key} value={group.key}>
                {group.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por assunto"
            value={activeTopic?.key ?? ''}
            onChange={e => setTopicSelection(e.target.value)}
            className="p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="">Todos os Assuntos</option>
            {topicOptions.map(topic => <option key={topic.key} value={topic.key}>{topic.name}</option>)}
          </select>

          {/* STATUS */}
          <select
            value={selectedStatus}
            onChange={e => setSelectedStatus(e.target.value)}
            className="p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="all">Todos os Estados</option>
            <option value="new">Novos</option>
            <option value="learning">Aprender</option>
            <option value="review">Revisar</option>
            <option value="suspended">Suspensos</option>
          </select>

          {/* TAGS */}
          <select
            value={selectedTag}
            onChange={e => setSelectedTag(e.target.value)}
            className="p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
          >
            <option value="all">Todas as Tags</option>
            {allTags.map(t => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* CONTADOR DE RESULTADOS */}
      <div className="flex items-center justify-between px-2 text-xs font-bold text-zinc-500 dark:text-zinc-400">
        <span>{filteredCards.length} {filteredCards.length === 1 ? 'cartão encontrado' : 'cartões encontrados'} (Clique no cartão para editar)</span>
      </div>

      {/* LISTA / TABELA DE CARTÕES */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm overflow-hidden">
        {filteredCards.length === 0 ? (
          <div className="p-12 text-center text-zinc-400 text-xs">
            Nenhum flashcard encontrado com os filtros aplicados.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredCards.map(item => {
              const cardDecks = (item.card.deck_ids && item.card.deck_ids.length > 0)
                ? item.card.deck_ids
                : [item.card.deck_id];
              const curriculum = cardCurricula.get(item.card.id);
              const subjectGroups = groups.filter(group => group.ids.some(id => curriculum?.subjectIds.has(id)));
              const dueDate = new Date(item.scheduling.due_at).toLocaleDateString('pt-BR');

              return (
                <div
                  key={item.card.id}
                  onClick={() => onEditCard(item)}
                  className="p-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 cursor-pointer group"
                >
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      {getStateBadge(item.scheduling.state, item.card.is_suspended)}
                      {cardDecks.filter(id => deckPaths.has(id)).map(id => (
                        <span key={id} className="text-2xs font-black uppercase text-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded">
                          {deckPaths.get(id)}
                        </span>
                      ))}
                      {subjectGroups.map(group => (
                        <span key={group.key} className="text-2xs font-bold text-zinc-500 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded">
                          {group.name}
                        </span>
                      ))}
                      {item.card.card_type === 'cloze' && (
                        <span className="text-2xs font-bold text-amber-500 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded">
                          Cloze
                        </span>
                      )}
                      {item.card.card_type === 'true_false' && (
                        <span className="text-2xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded">
                          Certo / Errado
                        </span>
                      )}
                    </div>
                    {groups.flatMap(group => group.topics.filter(topic => topic.ids.some(id => curriculum?.topicIds.has(id)))
                      .map(topic => (
                        <span key={JSON.stringify([group.key, topic.key])} title={group.name} className="mr-2 text-2xs text-zinc-500">
                          {topic.name}
                        </span>
                      )))}

                    <div
                      className="font-bold text-xs sm:text-sm text-zinc-900 dark:text-white line-clamp-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors"
                      dangerouslySetInnerHTML={{ __html: sanitizeFlashcardHtml(item.card.front) }}
                    />

                    {item.card.card_type !== 'cloze' && (
                      <div
                        className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1"
                        dangerouslySetInnerHTML={{ __html: sanitizeFlashcardHtml(item.card.back) }}
                      />
                    )}

                    {item.card.tags.length > 0 && (
                      <div className="flex items-center gap-1 pt-1 flex-wrap">
                        {item.card.tags.map(t => (
                          <span key={t} className="text-2xs font-bold text-zinc-400 bg-zinc-100 dark:bg-zinc-800/80 px-1.5 py-0.5 rounded">
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center" onClick={e => e.stopPropagation()}>
                    <div className="text-right text-2xs font-mono text-zinc-400 hidden md:block">
                      <div>Próx: <strong className="text-zinc-700 dark:text-zinc-200">{dueDate}</strong></div>
                      <div>Reps: {item.scheduling.reps} (Lapses: {item.scheduling.lapses})</div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditCard(item)}
                        className="px-2.5 py-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                        title="Editar Cartão"
                      >
                        Editar
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSuspend(item.card.id, item.card.is_suspended)}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                          item.card.is_suspended
                            ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                            : 'text-zinc-500 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-700'
                        }`}
                        title={item.card.is_suspended ? 'Reativar Cartão' : 'Suspender Cartão'}
                      >
                        {item.card.is_suspended ? 'Reativar' : 'Suspender'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteCard(item.card.id)}
                        className="px-2 py-1 text-xs font-bold text-zinc-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                        title="Excluir Cartão"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
