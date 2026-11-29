import type { Subject, Topic } from '../types.ts';

export function normalizeSubjectName(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function groupSubjectsByName(subjects: readonly Subject[]) {
  const groups = new Map<string, { key: string; name: string; subjects: Subject[] }>();
  for (const subject of subjects) {
    const key = normalizeSubjectName(subject.name) || subject.id;
    const existing = groups.get(key);
    if (existing) existing.subjects.push(subject);
    else groups.set(key, { key, name: subject.name.trim(), subjects: [subject] });
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function groupTopicsByName(subjects: readonly Subject[]) {
  const groups = new Map<string, { key: string; name: string; topics: Topic[] }>();
  for (const subject of subjects) {
    for (const topic of subject.topics ?? []) {
      const key = normalizeSubjectName(topic.title) || topic.id;
      const existing = groups.get(key);
      if (existing) existing.topics.push(topic);
      else groups.set(key, { key, name: topic.title.trim(), topics: [topic] });
    }
  }
  return [...groups.values()];
}
