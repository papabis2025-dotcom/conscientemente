import { isReviewTask, type Concurso, type ScheduledStudy } from '../types.ts';

export function isMissingOptionalScheduleColumn(error: any) {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || error.details || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' ||
    (message.includes('column') && (
      message.includes('questions_link') || message.includes('status') || message.includes('schema cache')
    ));
}

export function isPendingGeneratedStudy(study: ScheduledStudy, concursoId: string, subjectIds: ReadonlySet<string>) {
  return study.generatedByCronograma === true && study.status !== 'realizado' && !isReviewTask(study) &&
    (study.concursoId ? study.concursoId === concursoId : subjectIds.has(study.subjectId));
}

export function isScheduledStudyVisible(
  study: ScheduledStudy,
  deletedIds: ReadonlySet<string>,
  isScheduleEnabled: (concursoId: string) => boolean
) {
  if (study.status === 'realizado' || isReviewTask(study)) return true;
  if (deletedIds.has(study.id)) return false;
  return !study.generatedByCronograma || !study.concursoId || isScheduleEnabled(study.concursoId);
}

export function isAutomaticReview(study: ScheduledStudy) {
  const type = study.activityType?.toLowerCase() || '';
  return !type.includes('aulão de revisão') && /revis[ãa]o/.test(type) &&
    Boolean(study.id.split('-')[3]?.startsWith('400') || study.notes?.includes('[groupId:rev_'));
}

export function createScheduledStudyCourseResolver(courses: readonly Pick<Concurso, 'id' | 'subjects'>[]) {
  const subjects = new Map<string, { courseId: string; topicIds: Set<string> }[]>();
  for (const course of courses) {
    for (const subject of course.subjects || []) {
      const matches = subjects.get(subject.id) || [];
      matches.push({ courseId: course.id, topicIds: new Set((subject.topics || []).map(topic => topic.id)) });
      subjects.set(subject.id, matches);
    }
  }
  return (study: Pick<ScheduledStudy, 'subjectId' | 'topicId' | 'concursoId'>, cachedConcursoId?: string) => {
    const matches = subjects.get(study.subjectId)?.filter(({ topicIds }) =>
      !study.topicId || study.topicId === 'geral' || topicIds.has(study.topicId)
    ) || [];
    if (study.concursoId) return matches.find(match => match.courseId === study.concursoId)?.courseId;
    return matches.find(match => match.courseId === cachedConcursoId)?.courseId ||
      (matches.length === 1 ? matches[0].courseId : undefined);
  };
}

export async function readSchedulePages<T, E>(
  readPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
  pageSize = 500
): Promise<{ data: T[]; error: E | null }> {
  const data: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await readPage(from, from + pageSize - 1);
    if (page.error) return { data: [], error: page.error };
    if (!page.data?.length) return { data, error: null };
    for (const row of page.data) data.push(row);
    if (page.data.length < pageSize) return { data, error: null };
  }
}

interface AgendaStudyOptions {
  localStudies: readonly ScheduledStudy[];
  sessionIds: ReadonlySet<string>;
  deletedIds: ReadonlySet<string>;
  resolveConcursoId: ReturnType<typeof createScheduledStudyCourseResolver>;
  isScheduleEnabled: (concursoId: string) => boolean;
  areReviewsEnabled: (concursoId: string) => boolean;
}

export function getPendingAgendaStudies(scheduled: readonly ScheduledStudy[], options: AgendaStudyOptions) {
  const localById = new Map(options.localStudies.map(study => [study.id, study]));
  const visibleStudies: ScheduledStudy[] = [];
  for (const study of scheduled) {
    if (options.deletedIds.has(study.id)) continue;
    const local = localById.get(study.id);
    if (study.status === 'realizado' || local?.status === 'realizado' || options.sessionIds.has(study.id)) continue;
    const concursoId = options.resolveConcursoId(study, local?.concursoId);
    if (!concursoId || (isAutomaticReview(study) && !options.areReviewsEnabled(concursoId))) continue;
    const resolved: ScheduledStudy = {
      ...study,
      status: 'planejado',
      concursoId,
      generatedByCronograma: study.generatedByCronograma ?? local?.generatedByCronograma
    };
    if (isScheduledStudyVisible(resolved, options.deletedIds, options.isScheduleEnabled)) visibleStudies.push(resolved);
  }
  return visibleStudies;
}

export function createSaveQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(save: () => Promise<T>): Promise<T> => {
    const result = tail.then(save);
    tail = result.catch(() => undefined);
    return result;
  };
}

export async function confirmConcursoDeletion(
  deletedRows: readonly { id: string }[] | null,
  findRemaining: () => Promise<{ id: string } | null>
) {
  if (deletedRows?.length) return;
  if (await findRemaining()) throw new Error('O Supabase não permitiu excluir este edital.');
}
