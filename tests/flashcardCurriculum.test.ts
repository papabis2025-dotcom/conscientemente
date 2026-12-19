import assert from 'node:assert/strict';
import test from 'node:test';
import type { Subject } from '../src/modules/estudos/types.ts';
import type { Flashcard, FlashcardDeck } from '../src/modules/estudos/types/flashcards.ts';
import { getCardCurriculum, getCardDeckPaths, getCurriculumGroups, getDeckLineage, indexCurriculumGroups } from '../src/modules/estudos/utils/flashcardCurriculum.ts';

function subject(id: string, name: string, topicId: string, title: string): Subject {
  return { id, name, color: '', topics: [{ id: topicId, title, priority: 'Média', isCompleted: false }] };
}

function deck(id: string, links: Partial<FlashcardDeck> = {}): FlashcardDeck {
  return { id, name: id, user_id: 'user', is_archived: false, created_at: '', updated_at: '', ...links };
}

function card(deckId: string, fields: Partial<Flashcard> = {}): Flashcard {
  return {
    id: 'card', deck_id: deckId, user_id: 'user', card_type: 'basic', front: 'Q', back: 'A',
    tags: [], source_type: 'manual', is_suspended: false, is_deleted: false,
    created_at: '', updated_at: '', ...fields,
  };
}

const groups = getCurriculumGroups([
  subject('penal-pcpr', 'Direito Penal', 'penal-pcpr-principios', 'Princípios gerais'),
  subject('penal-pcmg', ' DIREITO  PENAL ', 'penal-pcmg-principios', 'principios gerais'),
  subject('civ', 'Direito Civil', 'civ-principios', 'Princípios gerais'),
]);
const catalog = indexCurriculumGroups(groups);

test('agrupa disciplinas e assuntos equivalentes sem misturar títulos iguais de outras disciplinas', () => {
  const penal = groups.find(group => group.key === 'direito penal');
  assert.deepEqual(penal?.ids, ['penal-pcpr', 'penal-pcmg']);
  assert.deepEqual(penal?.topics.map(topic => topic.ids), [['penal-pcpr-principios', 'penal-pcmg-principios']]);
  assert.deepEqual(groups.find(group => group.key === 'direito civil')?.topics[0].ids, ['civ-principios']);
});

test('o cartão herda os vínculos dos baralhos onde está cadastrado, inclusive em sub-baralhos aninhados', () => {
  const decks = new Map([
    ['parent', deck('parent', { subject_ids: ['penal-pcpr'] })],
    ['section', deck('section', { parent_id: 'parent', topic_ids: [] })],
    ['child', deck('child', { parent_id: 'section', topic_ids: ['penal-pcpr-principios'] })],
    ['civil', deck('civil', { subject_ids: ['civ'], topic_ids: [] })],
  ]);
  assert.deepEqual(getDeckLineage('child', decks).map(ancestor => ancestor.id), ['child', 'section', 'parent']);
  const links = getCardCurriculum(card('child', { deck_ids: ['civil'], subject_id: 'stale' }), decks, catalog);
  assert.deepEqual(links.subjectIds, new Set(['penal-pcpr', 'penal-pcmg', 'civ']));
  assert.deepEqual(links.topicIds, new Set(['penal-pcpr-principios', 'penal-pcmg-principios']));
});

test('ao mudar as disciplinas do baralho principal, o assunto antigo perde o vínculo com aquele sub-baralho', () => {
  const decks = new Map([
    ['parent', deck('parent', { subject_ids: ['civ'] })],
    ['child', deck('child', { parent_id: 'parent', topic_ids: ['penal-pcpr-principios'] })],
    ['penal', deck('penal', { subject_ids: ['penal-pcpr'], topic_ids: [] })],
  ]);
  const links = getCardCurriculum(card('child', { deck_ids: ['penal'] }), decks, catalog);
  assert.deepEqual(links.topicIds, new Set());
});

test('vínculos vazios definidos no baralho prevalecem sobre metadados antigos do cartão', () => {
  const oldCard = card('deck', {
    subject_id: 'penal-pcpr', topic_id: 'penal-pcpr-principios', deck_ids: ['deleted-deck'],
  });
  const legacy = new Map([['deck', deck('deck')]]);
  const configured = new Map([['deck', deck('deck', { subject_ids: [], topic_ids: [] })]]);
  assert.deepEqual(getCardCurriculum(oldCard, legacy, catalog), {
    subjectIds: new Set(['penal-pcpr']),
    topicIds: new Set(['penal-pcpr-principios']),
  });
  assert.deepEqual(getCardCurriculum(oldCard, configured, catalog), { subjectIds: new Set(), topicIds: new Set() });
});

test('resolve baralho e subbaralho do flashcard na ordem correta e usa fallback quando necessário', () => {
  const decks = new Map([
    ['root', deck('root', { name: 'Direito Penal' })],
    ['sub', deck('sub', { name: 'Parte Geral', parent_id: 'root' })],
    ['leaf', deck('leaf', { name: 'Princípios', parent_id: 'sub' })],
  ]);

  assert.deepEqual(getCardDeckPaths(card('leaf'), decks), [
    {
      deckId: 'leaf',
      deckName: 'Direito Penal',
      subdeckPath: 'Parte Geral › Princípios',
      fullPath: 'Direito Penal › Parte Geral › Princípios',
    },
  ]);

  assert.deepEqual(getCardDeckPaths(card('root'), decks), [
    {
      deckId: 'root',
      deckName: 'Direito Penal',
      subdeckPath: null,
      fullPath: 'Direito Penal',
    },
  ]);

  assert.deepEqual(
    getCardDeckPaths(card('missing'), new Map(), deck('sub', { name: 'Parte Geral', parent_id: 'root' })),
    [
      {
        deckId: 'sub',
        deckName: 'Parte Geral',
        subdeckPath: null,
        fullPath: 'Parte Geral',
      },
    ],
  );
});
