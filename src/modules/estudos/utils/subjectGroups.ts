import type { Subject } from '../types.ts';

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
