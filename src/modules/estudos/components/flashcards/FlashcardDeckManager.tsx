import React, { useMemo, useState, useRef } from 'react';
import { Plus } from 'lucide-react';
import { FlashcardDeck } from '../../types/flashcards';
import { Subject } from '../../types';
import { ColorPickerPalette } from '../ColorPickerPalette';
import { getColorHex } from '../../utils/colors';
import { getCurriculumGroups, getDeckLineage, getDeckSubjectIds } from '../../utils/flashcardCurriculum';
import { RichTextToolbar } from './RichTextToolbar';
import { ConfirmModal } from '../../../../components/ConfirmModal';
import { showToast } from '../../../../components/Toast';

interface FlashcardDeckManagerProps {
  decks: FlashcardDeck[];
  subjects: Subject[];
  reviewedToday?: number;
  studyTimeSecondsToday?: number;
  onCreateDeck: (deckData: Partial<FlashcardDeck>) => Promise<void>;
  onUpdateDeck: (id: string, deckData: Partial<FlashcardDeck>) => Promise<void>;
  onDeleteDeck: (id: string) => Promise<void>;
  onStudyDeck: (deckId: string, deckName: string) => void;
  onStudyDeckReviewOnly?: (deckId: string, deckName: string) => void;
  onStartReviewOnly?: () => void;
  onAddCard: (deckId?: string) => void;
  isLoading?: boolean;
  onStartGeneralReview?: () => void;
  onStartTodayReview: () => void;
  totalDueCount?: number;
}

const countsClass = 'grid shrink-0 grid-cols-[repeat(4,2.5rem)_3.25rem] items-center text-center sm:grid-cols-[repeat(4,4.75rem)_3.25rem]';

export const FlashcardDeckManager: React.FC<FlashcardDeckManagerProps> = ({
  decks,
  subjects,
  reviewedToday = 0,
  studyTimeSecondsToday = 0,
  onCreateDeck,
  onUpdateDeck,
  onDeleteDeck,
  onStudyDeck,
  onStudyDeckReviewOnly,
  onStartReviewOnly,
  onAddCard,
  isLoading = false,
  onStartGeneralReview,
  onStartTodayReview,
  totalDueCount = 0
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editingDeck, setEditingDeck] = useState<FlashcardDeck | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState<string>('');
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [linksChanged, setLinksChanged] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [color, setColor] = useState('#3b82f6');
  const [activeMenuDeckId, setActiveMenuDeckId] = useState<string | null>(null);
  const [deckToDelete, setDeckToDelete] = useState<FlashcardDeck | null>(null);
  const descriptionTextareaRef = useRef<HTMLTextAreaElement>(null);
  const deckMap = useMemo(() => new Map(decks.map(deck => [deck.id, deck])), [decks]);
  const groups = useMemo(() => getCurriculumGroups(subjects), [subjects]);
  const inheritedIds = getDeckSubjectIds(getDeckLineage(parentId, deckMap)) ?? [];
  const inheritedGroups = groups.filter(group => group.ids.some(id => inheritedIds.includes(id)));

  const handleOpenCreate = (parentDeckId?: string) => {
    setEditingDeck(null);
    setName('');
    setDescription('');
    setParentId(parentDeckId || '');
    setSubjectIds([]);
    setTopicIds([]);
    setLinksChanged(false);
    setSaveError('');
    setColor('#3b82f6');
    setActiveMenuDeckId(null);
    setShowModal(true);
  };

  const handleOpenEdit = (deck: FlashcardDeck) => {
    setEditingDeck(deck);
    setName(deck.name);
    setDescription(deck.description || '');
    setParentId(deck.parent_id || '');
    setSubjectIds(deck.subject_ids ?? (deck.subject_id ? [deck.subject_id] : []));
    setTopicIds(deck.topic_ids ?? (deck.topic_id ? [deck.topic_id] : []));
    setLinksChanged(false);
    setSaveError('');
    setColor(deck.color || '#3b82f6');
    setActiveMenuDeckId(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    const changes: Partial<FlashcardDeck> = {
      name: name.trim(),
      description: description.trim(),
      parent_id: parentId || null,
      color,
    };
    if (linksChanged || (editingDeck && (editingDeck.parent_id || '') !== parentId)) {
      if (parentId) {
        changes.topic_ids = inheritedGroups
          .flatMap(group => group.topics)
          .filter(topic => topic.ids.some(id => topicIds.includes(id)))
          .flatMap(topic => topic.ids);
        changes.topic_id = changes.topic_ids[0] ?? null;
        if (editingDeck && !editingDeck.parent_id) {
          changes.subject_ids = [];
          changes.subject_id = null;
        }
      } else {
        changes.subject_ids = groups
          .filter(group => group.ids.some(id => subjectIds.includes(id)))
          .flatMap(group => group.ids);
        changes.subject_id = changes.subject_ids[0] ?? null;
        if (editingDeck?.parent_id) {
          changes.topic_ids = [];
          changes.topic_id = null;
        }
      }
    }

    setIsSaving(true);
    setSaveError('');
    try {
      if (editingDeck) await onUpdateDeck(editingDeck.id, changes);
      else await onCreateDeck(changes);
      setShowModal(false);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      setSaveError(code === 'PGRST204' || code === '42703'
        ? 'A atualização dos vínculos de flashcards precisa ser aplicada no Supabase.'
        : 'Não foi possível salvar o baralho. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleGroup = (ids: string[], update: React.Dispatch<React.SetStateAction<string[]>>) => {
    setLinksChanged(true);
    update(current => ids.some(id => current.includes(id))
      ? current.filter(id => !ids.includes(id))
      : [...current, ...ids]);
  };

  // Separar baralhos raízes e sub-baralhos
  const rootDecks = decks.filter(d => !d.parent_id);
  const subDecksMap = new Map<string, FlashcardDeck[]>();
  decks.forEach(d => {
    if (d.parent_id) {
      const list = subDecksMap.get(d.parent_id) || [];
      list.push(d);
      subDecksMap.set(d.parent_id, list);
    }
  });

  // Estatística no formato Anki: "Estudado(s) X cartão em Y segundo(s) hoje (Zs/card)"
  const sPerCard = reviewedToday > 0 ? (studyTimeSecondsToday / reviewedToday).toFixed(1) : '0';
  const timeUnit = studyTimeSecondsToday === 1 ? 'segundo' : 'segundos';
  const cardUnit = reviewedToday === 1 ? 'cartão' : 'cartões';
  const ankiSummaryText = `Estudado(s) ${reviewedToday} ${cardUnit} em ${studyTimeSecondsToday} ${timeUnit} hoje (${sPerCard}s/card)`;

  const renderDeckRow = (deck: FlashcardDeck, level: number = 0) => {
    const subDecks = subDecksMap.get(deck.id) || [];
    const newCount = deck.new_count ?? 0;
    const learningCount = deck.learning_count ?? 0;
    const reviewCount = deck.due_count ?? 0;

    // Cor definida pelo usuário (com fallback para a disciplina)
    const linkedIds = getDeckSubjectIds(getDeckLineage(deck.id, deckMap));
    const linkedSubject = subjects.find(subject => linkedIds?.includes(subject.id));
    const deckColor = deck.color || (linkedSubject?.color ? getColorHex(linkedSubject.color) : '#3b82f6');

    return (
      <React.Fragment key={deck.id}>
        <div
          onClick={() => onStudyDeck(deck.id, deck.name)}
          className="group relative flex items-center justify-between py-2.5 px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors cursor-pointer"
        >
          {/* NOME DO BARALHO E COR */}
          <div
            className="flex items-center gap-2.5 min-w-0 flex-1 pr-4 sm:pr-8"
            style={{ paddingLeft: `${level * 20}px` }}
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
              style={{ backgroundColor: deckColor }}
              title={`Cor: ${deckColor}`}
            />
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {deck.name}
            </span>
          </div>

          {/* COLUNAS ANKI: NOVO, APRENDER, REVISAR */}
          <div className={`${countsClass} text-xs font-semibold tabular-nums`}>
            {/* NOVO (AZUL) */}
            <span
              className={`${
                newCount > 0
                  ? 'text-blue-500 dark:text-blue-400 font-bold'
                  : 'text-zinc-400 dark:text-zinc-600'
              }`}
            >
              {newCount}
            </span>

            {/* APRENDER (VERMELHO / LARANJA) */}
            <span
              className={`${
                learningCount > 0
                  ? 'text-rose-500 dark:text-rose-400 font-bold'
                  : 'text-zinc-400 dark:text-zinc-600'
              }`}
            >
              {learningCount}
            </span>

            {/* REVISAR (VERDE) */}
            <button
              type="button"
              disabled={reviewCount === 0 || isLoading}
              onClick={(e) => {
                e.stopPropagation();
                if (reviewCount > 0 && onStudyDeckReviewOnly) {
                  onStudyDeckReviewOnly(deck.id, deck.name);
                }
              }}
              title={reviewCount > 0 ? `Revisar apenas atrasados/pendentes de ${deck.name} (${reviewCount})` : 'Nenhum cartão para revisar neste baralho'}
              className={`justify-self-center rounded-md px-1.5 py-0.5 transition-colors ${
                reviewCount > 0
                  ? 'text-emerald-500 dark:text-emerald-400 font-bold hover:bg-emerald-500/15 cursor-pointer'
                  : 'text-zinc-400 dark:text-zinc-600 cursor-default'
              }`}
            >
              {reviewCount}
            </button>

            {/* TOTAL DE CARTÕES */}
            <span
              className="text-zinc-700 dark:text-zinc-300 font-bold"
              title={`Total de cartões neste baralho: ${deck.card_count ?? 0}`}
            >
              {deck.card_count ?? 0}
            </span>

            {/* ATALHOS DO BARALHO */}
            <div className="relative flex items-center justify-end" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => onAddCard(deck.id)}
                className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-md"
                title="Adicionar flashcard"
                aria-label={`Adicionar flashcard em ${deck.name}`}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setActiveMenuDeckId(activeMenuDeckId === deck.id ? null : deck.id)}
                className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-md transition-opacity text-sm cursor-pointer"
                title="Opções do Baralho"
              >
                ⚙
              </button>

              {activeMenuDeckId === deck.id && (
                <div className="absolute right-0 top-8 z-30 w-44 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl py-1 text-xs font-medium animate-in zoom-in-95">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(deck)}
                    className="w-full text-left px-3 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                  >
                    Renomear / Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenCreate(deck.id)}
                    className="w-full text-left px-3 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                  >
                    Criar Sub-baralho
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeckToDelete(deck);
                      setActiveMenuDeckId(null);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 cursor-pointer"
                  >
                    Excluir Baralho
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* SUB-BARALHOS */}
        {subDecks.map(sub => renderDeckRow(sub, level + 1))}
      </React.Fragment>
    );
  };

  const totalReviewCount = useMemo(
    () => decks.reduce((acc, deck) => acc + (deck.due_count ?? 0), 0),
    [decks]
  );

  return (
    <div className="w-full space-y-4 pb-8">
      {/* TABELA PRINCIPAL ESTILO ANKI */}
      <div className="mx-auto w-fit max-w-full space-y-1 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:p-4">
        {/* CABEÇALHO DA TABELA */}
        <div className="flex items-center justify-between pb-3 mb-1 border-b border-zinc-200/80 dark:border-zinc-800/80 px-3 text-xs font-bold text-zinc-800 dark:text-zinc-200">
          <span className="flex-1 pr-4 sm:pr-8">Baralho</span>
          <div className={`${countsClass} text-2xs sm:text-xs`}>
            <span className="text-blue-600 dark:text-blue-400" title="Novos cartões hoje">Novo</span>
            <span className="text-rose-600 dark:text-rose-400" title="Em aprendizagem hoje">Aprender</span>
            <button
              type="button"
              disabled={totalReviewCount === 0 || isLoading || !onStartReviewOnly}
              onClick={() => onStartReviewOnly?.()}
              className={`justify-self-center text-emerald-600 dark:text-emerald-400 ${
                totalReviewCount > 0 && onStartReviewOnly
                  ? 'hover:underline cursor-pointer'
                  : 'cursor-default'
              }`}
              title={totalReviewCount > 0 ? `Revisar apenas atrasados/pendentes (${totalReviewCount})` : 'Revisões pendentes hoje'}
            >
              Revisar
            </button>
            <span className="font-bold text-zinc-700 dark:text-zinc-300" title="Quantidade total de cartões no baralho">Total</span>
          </div>
        </div>

        {/* LINHAS DE BARALHO */}
        {decks.length === 0 ? (
          <div className="py-12 text-center text-zinc-400 text-xs">
            Nenhum baralho criado ainda. Clique em "Criar Baralho" abaixo para começar.
          </div>
        ) : (
          <div className="space-y-0.5">
            {rootDecks.map(d => renderDeckRow(d, 0))}
          </div>
        )}
      </div>

      {/* RESUMO DE HOJE (ANKI STATS TEXT) */}
      <div className="text-center text-xs text-zinc-500 dark:text-zinc-400 font-medium">
        {ankiSummaryText}
      </div>

      {/* BOTÕES DE AÇÃO INFERIORES ESTILO ANKI PILLS */}
      <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
        <button
          type="button"
          onClick={() => handleOpenCreate()}
          className="px-5 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-bold transition-all shadow-xs cursor-pointer border border-zinc-200/60 dark:border-zinc-700/60"
        >
          Criar Baralho
        </button>

        {totalDueCount > 0 && onStartGeneralReview && (
          <button
            type="button"
            onClick={onStartGeneralReview}
            className="px-5 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            Revisar Todos ({totalDueCount})
          </button>
        )}

        <button
          type="button"
          onClick={onStartTodayReview}
          disabled={isLoading}
          className="px-5 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-bold transition-all shadow-xs cursor-pointer border border-zinc-200/60 dark:border-zinc-700/60 disabled:opacity-50"
        >
          Revisar Hoje
        </button>
      </div>

      {/* MODAL DE CRIAÇÃO / EDIÇÃO DE BARALHO COM CORES DE DISCIPLINAS */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-4">
              <div>
                <h3 className="text-base font-black uppercase tracking-tight text-zinc-900 dark:text-white">
                  {editingDeck ? 'Editar Baralho' : 'Novo Baralho'}
                </h3>
                <p className="text-xs text-zinc-400">Defina o nome, hierarquia e a cor personalizada</p>
              </div>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => setShowModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 mb-1 block">
                  Nome do Baralho *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Direito Penal, Informática, Legislação Especial"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-bold text-zinc-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500"
                  autoFocus
                />
              </div>

              {/* SUB-BARALHO / HIERARQUIA */}
              <div>
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 mb-1 block">
                  Baralho Pai (Para criar sub-baralho)
                </label>
                <select
                  value={parentId}
                  onChange={e => setParentId(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 outline-none"
                >
                  <option value="">Nenhum (Baralho Principal)</option>
                  {decks
                    .filter(d => !editingDeck || !getDeckLineage(d.id, deckMap).some(ancestor => ancestor.id === editingDeck.id))
                    .map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </div>

              <fieldset>
                <legend className="text-2xs font-black uppercase tracking-wider text-zinc-400 mb-1">
                  {parentId ? 'Assuntos vinculados (opcional)' : 'Disciplinas vinculadas (opcional)'}
                </legend>
                <div className="max-h-48 overflow-y-auto space-y-2 rounded-xl border border-zinc-200 dark:border-zinc-700 p-2.5 text-xs">
                  {parentId ? (
                    inheritedGroups.some(group => group.topics.length > 0) ? inheritedGroups.map(group => group.topics.length > 0 && (
                      <div key={group.key} role="group" aria-label={group.name} className="space-y-1">
                        <p className="font-semibold">{group.name}</p>
                        {group.topics.map(topic => (
                          <label key={topic.key} className="flex items-center gap-2 pl-2 cursor-pointer">
                            <input type="checkbox" checked={topic.ids.some(id => topicIds.includes(id))}
                              onChange={() => toggleGroup(topic.ids, setTopicIds)} />
                            {topic.name}
                          </label>
                        ))}
                      </div>
                    )) : (
                      <p className="text-zinc-500">
                        {inheritedGroups.length ? 'As disciplinas deste baralho ainda não têm assuntos cadastrados.' : 'Vincule as disciplinas no baralho principal para selecionar assuntos.'}
                      </p>
                    )
                  ) : groups.length > 0 ? groups.map(group => (
                    <label key={group.key} className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={group.ids.some(id => subjectIds.includes(id))}
                        onChange={() => toggleGroup(group.ids, setSubjectIds)} />
                      {group.name}
                    </label>
                  )) : <p className="text-zinc-500">Nenhuma disciplina cadastrada.</p>}
                </div>
              </fieldset>

              {/* DESCRIÇÃO COM EDITOR RICO */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Descrição / Orientações do Baralho (Opcional)
                </label>
                <RichTextToolbar
                  textareaRef={descriptionTextareaRef}
                  value={description}
                  onChange={setDescription}
                />
                <textarea
                  ref={descriptionTextareaRef}
                  rows={3}
                  placeholder="Ex: Orientações de estudo, regras mnemônicas, anotações com marcação..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full p-3 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-900 dark:text-white outline-none focus:ring-1 focus:ring-indigo-500 leading-relaxed"
                />
              </div>

              {/* SELETOR DE COR IDÊNTICO AO DE DISCIPLINAS */}
              <div className="pt-1">
                <ColorPickerPalette
                  selectedColor={color}
                  onSelectColor={hex => setColor(hex)}
                  title="Cor do Baralho (Mesmas Opções de Disciplinas)"
                />
              </div>

              {saveError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{saveError}</p>}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-zinc-600 dark:text-zinc-400 font-bold uppercase text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 font-bold uppercase text-xs rounded-xl shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Salvando…' : editingDeck ? 'Salvar Baralho' : 'Criar Baralho'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO */}
      <ConfirmModal
        isOpen={!!deckToDelete}
        title="Excluir Baralho?"
        message={`Tem certeza que deseja excluir o baralho "${deckToDelete?.name}" e todos os seus cartões? Esta ação não pode ser desfeita.`}
        confirmLabel="Sim, Excluir"
        isDestructive={true}
        onCancel={() => setDeckToDelete(null)}
        onConfirm={async () => {
          if (deckToDelete) {
            await onDeleteDeck(deckToDelete.id);
            showToast('Baralho excluído com sucesso!', 'info');
            setDeckToDelete(null);
          }
        }}
      />
    </div>
  );
};
