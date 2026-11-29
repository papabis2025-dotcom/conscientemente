import type { Simulado, StudySession } from '../types.ts';

export function isScheduleStudySession(session: StudySession) {
  return !session.isSimulado && session.activityType !== 'Simulado';
}

export function summarizeScheduleSimulados(simulados: readonly Simulado[]) {
  const totals = new Map<string, { done: number; correct: number; minutes: number }>();
  for (const simulado of simulados) {
    const results = simulado.results || [];
    const done = results.reduce((sum, result) => sum + (result.done || 0), 0);
    for (const result of results) {
      const subject = totals.get(result.subjectId) || { done: 0, correct: 0, minutes: 0 };
      subject.done += result.done || 0;
      subject.correct += result.correct || 0;
      const proportion = done > 0 ? (result.done || 0) / done : 1 / results.length;
      subject.minutes += Math.round((simulado.durationInMinutes || 0) * proportion);
      totals.set(result.subjectId, subject);
    }
  }
  return totals;
}

export function getSchedulePerformanceSignature(sessions: readonly StudySession[], simulados: readonly Simulado[]) {
  const rows = sessions.filter(isScheduleStudySession).map(session => JSON.stringify([
    session.id, session.subjectId, session.topicId || '', session.date?.split('T')[0] || '',
    session.durationInMinutes || 0, session.questionsDone || 0, session.questionsCorrect || 0
  ]));
  for (const simulado of simulados) {
    for (const result of simulado.results || []) {
      rows.push(JSON.stringify(['simulado', simulado.id, simulado.date?.split('T')[0] || '', simulado.durationInMinutes || 0, result.subjectId, result.done, result.correct]));
    }
  }

  let hash = 2166136261;
  for (const char of rows.sort().join('\n')) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return `${rows.length}:${(hash >>> 0).toString(16)}`;
}

export function getScheduleRefreshWindow(pendingDates: readonly string[], today: string) {
  const firstPending = pendingDates.reduce((earliest, date) => !earliest || date < earliest ? date : earliest, '');
  const lastPending = pendingDates.reduce((latest, date) => date > latest ? date : latest, '');
  if (!lastPending || lastPending < today) return null;
  return { from: firstPending > today ? firstPending : today, through: lastPending };
}
