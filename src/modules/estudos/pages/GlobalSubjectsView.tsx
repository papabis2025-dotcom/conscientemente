import { useMemo } from 'react';
import { ChevronRight, FileSpreadsheet } from 'lucide-react';
import type { Concurso, StudySession, Subject } from '../types';
import { getColorHex } from '../utils/colors';
import { exportToXlsx } from '../utils/exportUtils';
import { groupSubjectsByName, groupTopicsByName } from '../utils/subjectGroups';

interface GlobalSubjectsViewProps {
  subjects: Subject[];
  sessions: StudySession[];
  concursos: Concurso[];
  onSelectCourse?: (id: string) => void;
}

const formatNumber = new Intl.NumberFormat('pt-BR');

function formatStudyDuration(minutes: number) {
  const totalMinutes = Math.round(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  if (hours === 0) return `${remainingMinutes} min`;
  return remainingMinutes ? `${formatNumber.format(hours)} h ${remainingMinutes} min` : `${formatNumber.format(hours)} h`;
}

export default function GlobalSubjectsView({ subjects, sessions, concursos, onSelectCourse }: GlobalSubjectsViewProps) {
  const groups = useMemo(() => groupSubjectsByName(subjects).map(group => ({
    ...group,
    topics: groupTopicsByName(group.subjects)
      .map(({ key, name, topics }) => ({
        key,
        name,
        order: topics.reduce((order, topic) => Math.min(order, topic.order ?? Infinity), Infinity),
      }))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
  })), [subjects]);
  const coursesBySubject = useMemo(() => {
    const courses = new Map<string, Concurso[]>();
    for (const course of concursos) {
      for (const subject of course.subjects || []) {
        const list = courses.get(subject.id) || [];
        list.push(course);
        courses.set(subject.id, list);
      }
    }
    return courses;
  }, [concursos]);
  const stats = useMemo(() => {
    const totals = new Map<string, { minutes: number; questions: number; correct: number }>();
    for (const session of sessions) {
      if (session.isSimulado || session.activityType === 'Simulado') continue;
      const total = totals.get(session.subjectId) || { minutes: 0, questions: 0, correct: 0 };
      total.minutes += session.durationInMinutes || 0;
      total.questions += session.questionsDone || 0;
      total.correct += session.questionsCorrect || 0;
      totals.set(session.subjectId, total);
    }
    return totals;
  }, [sessions]);

  const exportSubjects = () => {
    const rows = groups.flatMap(group => group.subjects.flatMap(subject => {
      const courses = coursesBySubject.get(subject.id) || [];
      const names = courses.map(course => course.name).join(', ');
      const topics = subject.topics || [];
      return topics.length ? topics.map(topic => [group.name, names, topic.title]) : [[group.name, names, '']];
    }));
    void exportToXlsx('Disciplinas_Visao_Global', 'Disciplinas', ['Disciplina', 'Edital', 'Assunto'], rows)
      .catch(() => alert('Não foi possível exportar a planilha.'));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Disciplinas agrupadas por nome em todos os editais</p>
        <button type="button" onClick={exportSubjects}
          className="flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700">
          <FileSpreadsheet size={14} /> Exportar Planilha
        </button>
      </div>
      {groups.length === 0 && <p className="rounded-2xl border border-zinc-200 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">Nenhuma disciplina encontrada.</p>}
      <div className="space-y-2">
        {groups.map(group => {
          const courses = new Map(group.subjects.flatMap(subject =>
            (coursesBySubject.get(subject.id) ?? []).map(course => [course.id, course] as const)));
          const courseCount = courses.size;
          const total = group.subjects.reduce((acc, subject) => {
            const value = stats.get(subject.id);
            return {
              minutes: acc.minutes + (value?.minutes || 0),
              questions: acc.questions + (value?.questions || 0),
              correct: acc.correct + (value?.correct || 0)
            };
          }, { minutes: 0, questions: 0, correct: 0 });
          const accuracy = total.questions > 0 ? Math.min(100, Math.round(total.correct / total.questions * 100)) : null;
          return (
            <details key={group.key} className="group rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-[2_1_12rem] items-center gap-2">
                  <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-zinc-500 transition-transform group-open:rotate-90" />
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: getColorHex(group.subjects[0].color) }} />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="break-words text-sm font-bold text-zinc-800 dark:text-zinc-100">{group.name}</span>
                    <span className="text-xs text-zinc-600 dark:text-zinc-400">{courseCount} {courseCount === 1 ? 'edital' : 'editais'}</span>
                  </span>
                </span>
                <span className="grid min-w-0 flex-[1_1_19rem] grid-cols-3 divide-x divide-zinc-200 rounded-xl bg-zinc-100/80 py-1.5 dark:divide-zinc-700 dark:bg-zinc-800/75">
                  <span className="grid content-start gap-0.5 px-2.5">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">Questões</span>
                    <span className="text-sm font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{formatNumber.format(total.questions)}</span>
                  </span>
                  <span className="grid content-start gap-0.5 px-2.5">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">Acertos</span>
                    <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
                      <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{formatNumber.format(total.correct)}</span>
                      {accuracy !== null && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{accuracy}%</span>}
                    </span>
                  </span>
                  <span className="grid content-start gap-0.5 px-2.5">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">Tempo</span>
                    <span className="text-sm font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{formatStudyDuration(total.minutes)}</span>
                  </span>
                </span>
              </summary>
              <div className="border-t border-zinc-100 dark:border-zinc-800">
                {group.topics.length > 0 ? (
                  <ol aria-label={`Assuntos de ${group.name}`}
                    className="list-none divide-y divide-zinc-100 dark:divide-zinc-800/60">
                    {group.topics.map((topic, index) => (
                      <li key={topic.key}
                        className="flex items-center gap-2.5 px-4 py-1.5 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                        <span aria-hidden="true"
                          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-black text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          {index + 1}
                        </span>
                        <span className="min-w-0 break-words font-semibold text-zinc-700 dark:text-zinc-300">{topic.name}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="px-4 py-4 text-center text-xs italic text-zinc-400">
                    Nenhum assunto cadastrado para esta disciplina.
                  </p>
                )}
                {onSelectCourse && courseCount > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-4 py-2 dark:border-zinc-800">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">Abrir edital</span>
                    {[...courses.values()].map(course => (
                      <button key={course.id} type="button" onClick={() => onSelectCourse(course.id)}
                        className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                        {course.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
