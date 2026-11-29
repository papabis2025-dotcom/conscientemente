import type { Subject } from '../types.ts';
import type { Flashcard, FlashcardDeck } from '../types/flashcards.ts';
import { groupSubjectsByName, normalizeSubjectName } from './subjectGroups.ts';

export function getDeckLineage(deckId: string, decks: ReadonlyMap<string, FlashcardDeck>) {
  const lineage: FlashcardDeck[] = [];
  const visited = new Set<string>();
  let deck = decks.get(deckId);
  while (deck && !visited.has(deck.id)) {
    visited.add(deck.id);
    lineage.push(deck);
    deck = deck.parent_id ? decks.get(deck.parent_id) : undefined;
  }
  return lineage;
}

const legacyIds = (id?: string | null) => id ? [id] : [];

export function getDeckSubjectIds(lineage: readonly FlashcardDeck[]) {
  const root = lineage.at(-1);
  if (!root) return undefined;
  if (root.subject_ids != null) return root.subject_ids;
  const legacyDeck = [...lineage].reverse().find(deck => deck.subject_id);
  return legacyDeck ? legacyIds(legacyDeck.subject_id) : undefined;
}

export function getCardCurriculum(
  card: Flashcard,
  decks: ReadonlyMap<string, FlashcardDeck>,
  catalog: ReturnType<typeof indexCurriculumGroups>,
) {
  const deckIds = [...new Set([card.deck_id, ...(card.deck_ids ?? [])])].filter(id => decks.has(id));
  if (deckIds.length === 0) deckIds.push(card.deck_id);
  const subjectIds = new Set<string>();
  const topicIds = new Set<string>();
  for (const deckId of deckIds) {
    const lineage = getDeckLineage(deckId, decks);
    const deck = lineage[0];
    const linkedSubjects = getDeckSubjectIds(lineage);
    const linkedTopics = deck?.topic_ids ?? (deck?.topic_id ? [deck.topic_id] : undefined);
    const deckSubjectIds = linkedSubjects ?? [...legacyIds(card.subject_id), ...(card.subject_ids ?? [])];
    for (const id of deckSubjectIds) {
      const ids = linkedSubjects ? catalog.subjects.get(id)?.ids ?? [id] : [id];
      for (const linkedId of ids) subjectIds.add(linkedId);
    }
    for (const id of linkedTopics ?? [...legacyIds(card.topic_id), ...(card.topic_ids ?? [])]) {
      const topic = catalog.topics.get(id);
      if ((linkedSubjects === undefined && deckSubjectIds.length === 0) ||
        (topic && deckSubjectIds.some(subjectId => catalog.subjects.get(subjectId)?.key === topic.subjectKey))) {
        const ids = linkedTopics ? topic?.ids ?? [id] : [id];
        for (const linkedId of ids) topicIds.add(linkedId);
      }
    }
  }
  return { subjectIds, topicIds };
}

export function indexCurriculumGroups(groups: ReturnType<typeof getCurriculumGroups>) {
  const subjects = new Map<string, { key: string; ids: string[] }>();
  const topics = new Map<string, { subjectKey: string; ids: string[] }>();
  for (const group of groups) {
    for (const id of group.ids) subjects.set(id, group);
    for (const topic of group.topics) {
      const indexedTopic = { subjectKey: group.key, ids: topic.ids };
      for (const id of topic.ids) topics.set(id, indexedTopic);
    }
  }
  return { subjects, topics };
}

export function getCurriculumGroups(subjects: readonly Subject[]) {
  return groupSubjectsByName(subjects).map(group => {
    const topics = new Map<string, { key: string; name: string; ids: string[] }>();
    for (const subject of group.subjects) {
      for (const topic of subject.topics ?? []) {
        const key = normalizeSubjectName(topic.title) || topic.id;
        const existing = topics.get(key);
        if (existing) existing.ids.push(topic.id);
        else topics.set(key, { key, name: topic.title.trim(), ids: [topic.id] });
      }
    }
    return {
      key: group.key,
      name: group.name,
      ids: group.subjects.map(subject => subject.id),
      topics: [...topics.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    };
  });
}
