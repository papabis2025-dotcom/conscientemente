import React, { useState, useRef, useEffect, useMemo } from 'react';
import { FlashcardDeck, FlashcardType, Flashcard, CardWithState } from '../../types/flashcards';
import { RichTextToolbar } from './RichTextToolbar';
import { getDeckLineage } from '../../utils/flashcardCurriculum';
import { formatTrueFalseBack, parseTrueFalseBack, TrueFalseAnswer } from '../../utils/trueFalseFlashcard';

export interface FlashcardDraft {
  id?: string;
  deck_ids: string[];
  card_type: FlashcardType;
  front: string;
  back: string;
  cloze_text?: string;
  tags: string[];
}

interface FlashcardEditorProps {
  decks: FlashcardDeck[];
  initialDeckId?: string;
  editingCard?: CardWithState | Flashcard | null;
  onSave: (cardData: FlashcardDraft) => Promise<void>;
  onClose: () => void;
}

export const FlashcardEditor: React.FC<FlashcardEditorProps> = ({
  decks,
  initialDeckId,
  editingCard,
  onSave,
  onClose,
}) => {
  const targetCard: Flashcard | null = editingCard
    ? ('card' in editingCard ? (editingCard as CardWithState).card : (editingCard as Flashcard))
    : null;

  // Baralhos selecionados (permite múltiplos baralhos tanto na criação quanto na edição)
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>(() => {
    if (targetCard) {
      return [...new Set([targetCard.deck_id, ...(targetCard.deck_ids ?? [])])].filter(id => decks.some(deck => deck.id === id));
    }
    if (initialDeckId && decks.some(deck => deck.id === initialDeckId)) return [initialDeckId];
    if (decks.length > 0) return [decks[0].id];
    return [];
  });
  const [showOtherLink, setShowOtherLink] = useState(false);

  const initialParsedTf = targetCard?.card_type === 'true_false'
    ? parseTrueFalseBack(targetCard.back)
    : null;

  const [cardType, setCardType] = useState<FlashcardType>(targetCard?.card_type || 'basic');
  const [front, setFront] = useState(targetCard?.front || '');
  const [back, setBack] = useState(initialParsedTf ? initialParsedTf.explanation : (targetCard?.back || ''));
  const [tfAnswer, setTfAnswer] = useState<TrueFalseAnswer>(initialParsedTf?.answer || 'CERTO');
  const [clozeText, setClozeText] = useState(targetCard?.cloze_text || targetCard?.front || '');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>(targetCard?.tags || []);
  const [isSaving, setIsSaving] = useState(false);
  const [successToast, setSuccessToast] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const isEditMode = !!targetCard;
  const deckMap = useMemo(() => new Map(decks.map(deck => [deck.id, deck])), [decks]);
  const deckPaths = useMemo(() => new Map(decks.map(deck => [
    deck.id, getDeckLineage(deck.id, deckMap).reverse().map(ancestor => ancestor.name).join(' › '),
  ])), [decks, deckMap]);
  const availableDecks = decks.filter(deck => !selectedDeckIds.includes(deck.id));

  const clozeTextareaRef = useRef<HTMLTextAreaElement>(null);
  const frontTextareaRef = useRef<HTMLTextAreaElement>(null);
  const backTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Selecionar o primeiro deck disponível caso a lista inicial esteja vazia
  useEffect(() => {
    if (selectedDeckIds.length === 0 && decks.length > 0) {
      setSelectedDeckIds([decks[0].id]);
    }
  }, [decks, selectedDeckIds]);

  // Inserir lacuna (Cloze): insere marcador {{c1::palavra}}
  const handleInsertCloze = () => {
    const textarea = clozeTextareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = clozeText.substring(start, end) || 'palavra';

    // Determinar o índice do cloze (usa c1 como padrão para todos serem ocultados no mesmo cartão)
    const before = clozeText.substring(0, start);
    const after = clozeText.substring(end);
    const replacement = `{{c1::${selectedText}}}`;

    setClozeText(before + replacement + after);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + 6, start + 6 + selectedText.length);
    }, 40);
  };

  // Atalhos de teclado no formulário (Ctrl+Enter para salvar)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit(false);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'C' || e.key === 'c')) {
        if (cardType === 'cloze') {
          e.preventDefault();
          handleInsertCloze();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [front, back, clozeText, cardType, selectedDeckIds, tags, isSaving, onSave, targetCard]);

  const handleAddTag = () => {
    const clean = tagInput.trim().replace(/^#/, '');
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const handleSubmit = async (createAnother: boolean) => {
    if (isSaving) return;

    if (cardType === 'cloze') {
      if (!clozeText.trim()) return;
    } else if (cardType === 'true_false') {
      if (!front.trim()) return;
    } else {
      if (!front.trim() || !back.trim()) return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const computedBack =
        cardType === 'cloze'
          ? 'Cloze revelado'
          : cardType === 'true_false'
            ? formatTrueFalseBack(tfAnswer, back)
            : back;

      await onSave({
        id: targetCard?.id,
        deck_ids: selectedDeckIds,
        card_type: cardType,
        front: cardType === 'cloze' ? clozeText : front,
        back: computedBack,
        cloze_text: cardType === 'cloze' ? clozeText : undefined,
        tags,
      });

      if (createAnother) {
        setFront('');
        setBack('');
        setClozeText('');
        setSuccessToast(true);
        setTimeout(() => setSuccessToast(false), 2000);
        if (cardType === 'cloze') {
          clozeTextareaRef.current?.focus();
        } else {
          frontTextareaRef.current?.focus();
        }
      } else {
        onClose();
      }
    } catch (e: any) {
      console.error('Erro ao salvar cartão:', e);
      setSaveError(e?.message || 'Não foi possível salvar o cartão. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-8">
        {/* HEADER DO EDITOR */}
        <div className="p-6 sm:p-7 pb-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black uppercase tracking-tight text-zinc-900 dark:text-white">
              {isEditMode ? 'Editar Flashcard' : 'Novo Flashcard'}
            </h3>
            <p className="text-xs text-zinc-400">Atalho: Ctrl+Enter para salvar rapidamente</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {saveError && (
          <div className="p-3 mx-6 sm:mx-8 mt-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl text-xs text-rose-600 dark:text-rose-300 font-medium">
            ⚠️ {saveError}
          </div>
        )}

        {/* CORPO DO FORMULÁRIO */}
        <div className="p-6 sm:p-8 space-y-5 max-h-[72vh] overflow-y-auto custom-scrollbar">
          {/* SELEÇÃO DE TIPO DE CARTÃO */}
          <div>
            <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 mb-2 block">
              Tipo de Cartão
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setCardType('basic')}
                className={`py-2.5 px-3 rounded-2xl text-xs font-bold uppercase transition-all border cursor-pointer ${
                  cardType === 'basic'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent shadow-sm'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                Básico
              </button>

              <button
                type="button"
                onClick={() => setCardType('reversed')}
                className={`py-2.5 px-3 rounded-2xl text-xs font-bold uppercase transition-all border cursor-pointer ${
                  cardType === 'reversed'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent shadow-sm'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                Invertido (A ⇄ B)
              </button>

              <button
                type="button"
                onClick={() => setCardType('cloze')}
                className={`py-2.5 px-3 rounded-2xl text-xs font-bold uppercase transition-all border cursor-pointer ${
                  cardType === 'cloze'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent shadow-sm'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                Cloze (Lacuna)
              </button>

              <button
                type="button"
                onClick={() => setCardType('true_false')}
                className={`py-2.5 px-3 rounded-2xl text-xs font-bold uppercase transition-all border cursor-pointer ${
                  cardType === 'true_false'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent shadow-sm'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
              >
                Certo / Errado
              </button>
            </div>
          </div>

          <fieldset disabled={isSaving} className="space-y-2">
            <legend className="mb-1 text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Baralho ou sub-baralho
            </legend>
            {decks.length === 0 ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">O primeiro cartão será salvo no baralho Geral.</p>
            ) : (
              <>
                <select
                  aria-label="Baralho principal do cartão"
                  value={selectedDeckIds[0] ?? ''}
                  onChange={e => {
                    const id = e.target.value;
                    setSelectedDeckIds([id, ...selectedDeckIds.slice(1).filter(other => other !== id)]);
                  }}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                >
                  {decks.map(deck => <option key={deck.id} value={deck.id}>{deckPaths.get(deck.id)}</option>)}
                </select>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">O cartão herda a disciplina e os assuntos vinculados ao baralho.</p>
                {selectedDeckIds.length > 1 && (
                  <ul className="flex flex-wrap gap-2">
                    {selectedDeckIds.slice(1).map(id => (
                      <li key={id} className="flex items-center gap-2 rounded-lg bg-zinc-100 px-2 py-1 text-xs dark:bg-zinc-800">
                        {deckPaths.get(id)}
                        <button type="button" aria-label={`Remover vínculo com ${deckPaths.get(id)}`}
                          onClick={() => setSelectedDeckIds(ids => ids.filter(other => other !== id))}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
                {availableDecks.length > 0 && (showOtherLink ? (
                  <select
                    aria-label="Baralho ou sub-baralho adicional"
                    value=""
                    onChange={e => {
                      const id = e.target.value;
                      if (!id) return;
                      setSelectedDeckIds(ids => [...ids, id]);
                      setShowOtherLink(false);
                    }}
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  >
                    <option value="">Selecione outro baralho ou sub-baralho</option>
                    {availableDecks.map(deck => <option key={deck.id} value={deck.id}>{deckPaths.get(deck.id)}</option>)}
                  </select>
                ) : (
                  <button type="button" onClick={() => setShowOtherLink(true)}
                    className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    Adicionar outro vínculo
                  </button>
                ))}
              </>
            )}
          </fieldset>

          {/* CAMPOS DE CONTEÚDO COM EDITOR RICO */}
          {cardType === 'cloze' ? (
            <div className="space-y-2">
              <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                Texto com Lacuna (Cloze)
              </label>

              {/* TOOLBAR RICA PARA CLOZE */}
              <RichTextToolbar
                textareaRef={clozeTextareaRef}
                value={clozeText}
                onChange={setClozeText}
                showClozeButton={true}
                onInsertCloze={handleInsertCloze}
              />

              <textarea
                ref={clozeTextareaRef}
                rows={5}
                placeholder="Exemplo: O {{c1::erro de tipo essencial}} exclui o {{c1::dolo}}."
                value={clozeText}
                onChange={e => setClozeText(e.target.value)}
                className="w-full p-4 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl text-sm font-medium text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed font-sans"
              />
              <p className="text-xs text-zinc-400">
                Selecione as palavras que deseja ocultar e use o botão <strong>"[ ... ] Ocultar Palavra"</strong> ou o atalho <kbd className="px-1 py-0.5 bg-zinc-200 dark:bg-zinc-800 rounded font-mono">Ctrl+Shift+C</kbd>. Todas as palavras ocultadas serão mascaradas na revisão.
              </p>
            </div>
          ) : cardType === 'true_false' ? (
            <div className="space-y-4">
              {/* AFIRMATIVA COM TOOLBAR */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Afirmativa (Certo ou Errado)
                </label>
                <RichTextToolbar
                  textareaRef={frontTextareaRef}
                  value={front}
                  onChange={setFront}
                />
                <textarea
                  ref={frontTextareaRef}
                  rows={3}
                  placeholder="Ex: A competência da Justiça Federal para julgar crimes contra o sistema financeiro nacional depende de previsão em lei ordinária."
                  value={front}
                  onChange={e => setFront(e.target.value)}
                  className="w-full p-4 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl text-sm font-medium text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                />
              </div>

              {/* GABARITO CERTO / ERRADO */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Gabarito
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setTfAnswer('CERTO')}
                    className={`py-3 px-4 rounded-2xl text-xs font-black uppercase tracking-wider border transition-all cursor-pointer ${
                      tfAnswer === 'CERTO'
                        ? 'bg-emerald-600 text-white border-transparent shadow-md shadow-emerald-600/20'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                    }`}
                  >
                    Certo
                  </button>
                  <button
                    type="button"
                    onClick={() => setTfAnswer('ERRADO')}
                    className={`py-3 px-4 rounded-2xl text-xs font-black uppercase tracking-wider border transition-all cursor-pointer ${
                      tfAnswer === 'ERRADO'
                        ? 'bg-rose-600 text-white border-transparent shadow-md shadow-rose-600/20'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                    }`}
                  >
                    Errado
                  </button>
                </div>
              </div>

              {/* JUSTIFICATIVA OPCIONAL COM TOOLBAR */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Justificativa / Comentário (Opcional)
                </label>
                <RichTextToolbar
                  textareaRef={backTextareaRef}
                  value={back}
                  onChange={setBack}
                />
                <textarea
                  ref={backTextareaRef}
                  rows={3}
                  placeholder="Ex: Errado — A competência está prevista diretamente na CF/88, art. 109, VI..."
                  value={back}
                  onChange={e => setBack(e.target.value)}
                  className="w-full p-4 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl text-sm font-medium text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* FRENTE COM TOOLBAR */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Frente (Pergunta ou Conceito)
                </label>
                <RichTextToolbar
                  textareaRef={frontTextareaRef}
                  value={front}
                  onChange={setFront}
                />
                <textarea
                  ref={frontTextareaRef}
                  rows={3}
                  placeholder="Ex: Qual é o prazo prescricional da ação de cobrança de dívidas líquidas?"
                  value={front}
                  onChange={e => setFront(e.target.value)}
                  className="w-full p-4 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl text-sm font-medium text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                />
              </div>

              {/* VERSO COM TOOLBAR */}
              <div className="space-y-1.5">
                <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 block">
                  Verso (Resposta)
                </label>
                <RichTextToolbar
                  textareaRef={backTextareaRef}
                  value={back}
                  onChange={setBack}
                />
                <textarea
                  ref={backTextareaRef}
                  rows={3}
                  placeholder="Ex: 5 anos (art. 206, § 5º, I do Código Civil)."
                  value={back}
                  onChange={e => setBack(e.target.value)}
                  className="w-full p-4 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl text-sm font-medium text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* TAGS */}
          <div>
            <label className="text-2xs font-black uppercase tracking-wider text-zinc-400 mb-1.5 block">
              Tags (Opcional)
            </label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                placeholder="Ex: fgv, pegadinha, jurisprudencia..."
                value={tagInput}
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                className="flex-1 p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-xl text-xs font-bold uppercase transition-all cursor-pointer"
              >
                Adicionar
              </button>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map(t => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 rounded-lg"
                  >
                    #{t}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(t)}
                      className="hover:text-rose-500 ml-0.5 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* FOOTER COM BOTÕES DE SALVAMENTO */}
        <div className="p-6 sm:p-7 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 bg-zinc-50/50 dark:bg-zinc-900/50">
          <div className="flex items-center gap-2">
            {successToast && (
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 animate-in fade-in">
                Cartão salvo com sucesso!
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {!isEditMode && (
              <button
                type="button"
                onClick={() => handleSubmit(true)}
                disabled={isSaving}
                className="px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold uppercase text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                Salvar e Criar Outro
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSubmit(false)}
              disabled={isSaving}
              className="px-5 py-2.5 bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 font-bold uppercase text-xs rounded-xl shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isEditMode ? 'Atualizar Cartão' : 'Salvar Cartão'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
