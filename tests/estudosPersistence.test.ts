import assert from 'node:assert/strict';
import test from 'node:test';
import { commitScheduleGeneration, confirmConcursoDeletion, createSaveQueue, createScheduledStudyCourseResolver, getPendingAgendaStudies, isCourseScheduleEnabled, isCurrentScheduleGeneration, isMissingOptionalScheduleColumn, isPendingGeneratedStudy, isScheduledStudyVisible, isScheduledStudyWithinExamDate, mergeCourseSchedulePreferences, readSchedulePages, readStoredArray } from '../src/modules/estudos/utils/persistence.ts';
import type { ScheduledStudy } from '../src/modules/estudos/types.ts';
import { parseNotesGroup } from '../src/modules/estudos/utils/studyNotes.ts';
import { getSchedulePerformanceSignature, getScheduleRefreshWindow, summarizeScheduleSimulados } from '../src/modules/estudos/utils/schedulePerformance.ts';
import { groupSubjectsByName } from '../src/modules/estudos/utils/subjectGroups.ts';
import { COURSE_REVIEW_PREFS_KEY, getCourseReviewPreferences, mergeCourseReviewPreferencesMaps } from '../src/modules/estudos/utils/reviewPreferences.ts';

test('gravações rápidas chegam à nuvem na mesma ordem das alterações', async () => {
  const queue = createSaveQueue();
  const events: string[] = [];
  let releaseFirst!: () => void;
  const slowNetwork = new Promise<void>(resolve => { releaseFirst = resolve; });
  const first = queue(async () => {
    events.push('primeira iniciada');
    await slowNetwork;
    events.push('primeira gravada');
  });
  const second = queue(async () => { events.push('segunda gravada'); });

  await Promise.resolve();
  assert.deepEqual(events, ['primeira iniciada']);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['primeira iniciada', 'primeira gravada', 'segunda gravada']);
});

test('uma falha chega ao chamador e libera a próxima gravação da fila', async () => {
  const queue = createSaveQueue();
  const first = queue(async () => { throw new Error('Rede indisponível'); });
  const second = queue(async () => 'salvo');
  await assert.rejects(first, /Rede indisponível/);
  assert.equal(await second, 'salvo');
});

test('regenerar remove apenas atividades pendentes geradas para o edital selecionado', () => {
  const generated: ScheduledStudy = {
    id: 'generated', date: '2026-11-27', subjectId: 'disciplina', concursoId: 'edital',
    generatedByCronograma: true, status: 'planejado'
  };
  const isReplaced = (updates: Partial<ScheduledStudy>) => isPendingGeneratedStudy({ ...generated, ...updates }, 'edital', new Set(['disciplina']));
  assert.equal(isReplaced({}), true);
  assert.equal(isReplaced({ concursoId: undefined }), true);
  assert.equal(isReplaced({ concursoId: 'outro edital' }), false);
  assert.equal(isReplaced({ generatedByCronograma: undefined }), false);
  assert.equal(isReplaced({ generatedByCronograma: false }), false);
  assert.equal(isReplaced({ status: 'realizado' }), false);
  assert.equal(isReplaced({ activityType: 'Revisão' }), false);
});

test('exclusão confirmada pelo banco dispensa consulta adicional', async () => {
  await confirmConcursoDeletion([{ id: 'edital' }], async () => {
    assert.fail('a exclusão já retornou o registro removido');
  });
});

test('delete sem efeito falha se o edital ainda estiver no banco', async () => {
  await assert.rejects(confirmConcursoDeletion([], async () => ({ id: 'edital' })), /não permitiu excluir/);
});

test('repetir a exclusão depois que o edital já saiu do banco é seguro', async () => {
  await confirmConcursoDeletion([], async () => null);
});

test('reconhece respostas do Postgres e do PostgREST para colunas opcionais ausentes', () => {
  assert.equal(isMissingOptionalScheduleColumn({ code: '42703' }), true);
  assert.equal(isMissingOptionalScheduleColumn({ code: 'PGRST204' }), true);
  assert.equal(isMissingOptionalScheduleColumn({ message: 'column scheduled_studies.status does not exist' }), true);
  assert.equal(isMissingOptionalScheduleColumn({ message: "Could not find the 'questions_link' column in the schema cache" }), true);
  assert.equal(isMissingOptionalScheduleColumn({ code: '42501', message: 'permission denied' }), false);
});

test('a agenda e o cronograma aplicam a mesma visibilidade às atividades por edital', () => {
  const study: ScheduledStudy = {
    id: 'atividade', date: '2026-11-28', subjectId: 'disciplina', concursoId: 'edital',
    generatedByCronograma: true, status: 'planejado'
  };
  const deleted = new Set([study.id]);
  assert.equal(isScheduledStudyVisible(study, new Set(), () => true), true);
  assert.equal(isScheduledStudyVisible(study, new Set(), () => false), false);
  assert.equal(isScheduledStudyVisible(study, deleted, () => true), false);
  assert.equal(isScheduledStudyVisible({ ...study, status: 'realizado' }, deleted, () => false), true);
  assert.equal(isScheduledStudyVisible({ ...study, activityType: 'Revisão' }, deleted, () => false), true);
  assert.equal(isScheduledStudyVisible({ ...study, generatedByCronograma: false }, new Set(), () => false), true);
});

test('o agrupamento de atividades sobrevive aos metadados gravados no Supabase', () => {
  assert.deepEqual(parseNotesGroup('[gen:crono] [cid:edital] [schedule:atual] [groupId:lote] #ESTUDO - Atividade'), {
    groupId: 'lote', tag: '#ESTUDO', cleanNotes: 'Atividade'
  });
  assert.deepEqual(parseNotesGroup('[groupId:antigo] Atividade'), {
    groupId: 'antigo', tag: null, cleanNotes: 'Atividade'
  });
});

test('a agenda não cria compromissos a partir de sessões avulsas nem do cache do Planner', () => {
  const saved: ScheduledStudy = { id: 'no-planner', date: '2026-11-28', subjectId: 'disciplina', status: 'planejado' };
  const options = {
    localStudies: [{ ...saved, id: 'somente-cache' }],
    sessionIds: new Set(['somente-historico']),
    deletedIds: new Set<string>(),
    resolveConcursoId: () => 'edital',
    isScheduleEnabled: () => true,
    areReviewsEnabled: () => true
  };
  assert.deepEqual(getPendingAgendaStudies([], options), []);
  assert.deepEqual(getPendingAgendaStudies([saved], options).map(study => study.id), [saved.id]);
});

test('a agenda exibe apenas estudos pendentes, inclusive simulados planejados', () => {
  const simulado: ScheduledStudy = { id: 'simulado', date: '2026-11-28', subjectId: 'disciplina', activityType: 'Simulado', status: 'planejado' };
  const studies = getPendingAgendaStudies([
    simulado,
    { ...simulado, id: 'simulado-realizado', status: 'realizado' },
    { ...simulado, id: 'realizado-no-banco', activityType: 'Leitura', status: 'realizado' },
    { ...simulado, id: 'realizado-no-cache', activityType: 'Leitura' },
    { ...simulado, id: 'realizado-na-sessao', activityType: 'Leitura' }
  ], {
    localStudies: [{ ...simulado, id: 'realizado-no-cache', status: 'realizado' }],
    sessionIds: new Set(['realizado-na-sessao']),
    deletedIds: new Set(),
    resolveConcursoId: () => 'edital',
    isScheduleEnabled: () => true,
    areReviewsEnabled: () => true
  });
  assert.deepEqual(studies.map(study => study.id), [simulado.id]);
});

test('atividades excluídas e revisões automáticas desativadas não voltam para a agenda', () => {
  const base: ScheduledStudy = { id: 'manual', date: '2026-11-28', subjectId: 'disciplina', status: 'planejado' };
  const studies = getPendingAgendaStudies([
    base,
    { ...base, id: 'removida', status: 'realizado' },
    { ...base, id: 'revisao-excluida', activityType: 'Revisão' },
    { ...base, id: 'revisao-automatica', activityType: 'Revisão', notes: '[groupId:rev_1]' },
    { ...base, id: 'revisao-manual', activityType: 'Revisão' }
  ], {
    localStudies: [],
    sessionIds: new Set(),
    deletedIds: new Set(['removida', 'revisao-excluida']),
    resolveConcursoId: () => 'edital',
    isScheduleEnabled: () => true,
    areReviewsEnabled: () => false
  });
  assert.deepEqual(studies.map(study => study.id), ['manual', 'revisao-manual']);
});

test('a agenda descarta vínculos de cursos, disciplinas e assuntos removidos', () => {
  const resolveConcursoId = createScheduledStudyCourseResolver([
    { id: 'pcpr', subjects: [{ id: 'pcpr-atual', name: 'Disciplina', color: '', topics: [] }] },
    { id: 'pcmg', subjects: [{ id: 'pcmg-atual', name: 'Disciplina', color: '', topics: [] }] }
  ]);
  const valid: ScheduledStudy = {
    id: 'válida', date: '2026-11-28', subjectId: 'pcpr-atual', status: 'planejado'
  };
  const studies = getPendingAgendaStudies([
    valid,
    { ...valid, id: 'curso removido', concursoId: 'curso-antigo' },
    { ...valid, id: 'disciplina removida', subjectId: 'pcpr-antiga', concursoId: 'pcpr' },
    { ...valid, id: 'assunto removido', topicId: 'pcmg-antigo', subjectId: 'pcmg-atual', concursoId: 'pcmg' },
    { ...valid, id: 'curso incompatível', concursoId: 'pcmg' },
    { ...valid, id: 'assunto geral', topicId: 'geral' }
  ], {
    localStudies: [{ ...valid, concursoId: 'pcmg' }],
    sessionIds: new Set(),
    deletedIds: new Set(),
    resolveConcursoId,
    isScheduleEnabled: () => true,
    areReviewsEnabled: () => true
  });
  assert.deepEqual(studies.map(({ id, concursoId }) => [id, concursoId]), [
    ['válida', 'pcpr'], ['assunto geral', 'pcpr']
  ]);
});

test('a leitura do cronograma inclui atividades além das primeiras mil linhas', async () => {
  const rows = Array.from({ length: 1051 }, (_, index) => index);
  const ranges: number[][] = [];
  const result = await readSchedulePages(async (from, to) => {
    ranges.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  });
  assert.deepEqual(result.data, rows);
  assert.deepEqual(ranges, [[0, 499], [500, 999], [1000, 1499]]);
});

test('a agenda respeita cronogramas desativados e revisões excluídas em registros antigos', () => {
  const inheritedPrefs = JSON.stringify({
    pcpr: JSON.stringify({ isCronogramaEnabled: false }),
    pcmg: { isCronogramaEnabled: false }
  });
  const storage = { getItem: (key: string) => key === 'cp_cronograma_prefs_map' ? inheritedPrefs : null };
  const reading: ScheduledStudy = {
    id: 'pcpr-leitura', concursoId: 'pcpr', subjectId: 'administrativo',
    date: '2026-11-27', status: 'planejado', activityType: 'Leitura, Questões',
    notes: '[cid:pcpr] #PCPRADM271126 - Leitura e Questões: Direito Administrativo'
  };
  const pcmgReadings = Array.from({ length: 4 }, (_, index): ScheduledStudy => ({
    ...reading, id: `pcmg-leitura-${index}`, concursoId: 'pcmg', subjectId: 'penal', date: '2026-11-28',
    notes: '[cid:pcmg] #PCMGPEN281126 - Leitura e Questões: Legislação Penal e Processual Penal Especial'
  }));
  const review: ScheduledStudy = {
    ...reading, id: 'pcpr-revisao', subjectId: 'direitos-humanos',
    activityType: 'Revisão', notes: '[groupId:rev_direitos-humanos] Revisão automática'
  };
  const manual = { ...reading, id: 'manual', notes: 'Leitura agendada manualmente' };
  const options = {
    localStudies: [{ ...reading, generatedByCronograma: false }],
    sessionIds: new Set<string>(),
    deletedIds: new Set([review.id]),
    resolveConcursoId: (study: Pick<ScheduledStudy, 'concursoId'>) => study.concursoId,
    isScheduleEnabled: (courseId: string) => isCourseScheduleEnabled(courseId, storage),
    areReviewsEnabled: () => true
  };
  assert.deepEqual(getPendingAgendaStudies([reading, ...pcmgReadings, review, manual], options).map(study => study.id), ['manual']);
  assert.equal(isPendingGeneratedStudy(reading, 'pcpr', new Set(['administrativo'])), true);
});

test('só o lote confirmado fica visível e um lote invisível não desativa o plano anterior', () => {
  const base: ScheduledStudy = {
    id: 'atividade', date: '2026-11-28', concursoId: 'pcmg', subjectId: 'penal',
    generatedByCronograma: true, status: 'planejado'
  };
  const storageFor = (prefs?: object) => ({
    getItem: (key: string) => prefs && key === 'cp_cronograma_prefs_pcmg' ? JSON.stringify(prefs) : null
  });
  const current = { ...base, notes: '[schedule:atual] Leitura' };
  const abandoned = { ...base, notes: '[schedule:incompleto] Leitura' };
  const storage = storageFor({ isCronogramaEnabled: true, activeGenerationId: 'atual' });
  const visible = (study: ScheduledStudy) => isScheduledStudyVisible(study, new Set(),
    id => isCourseScheduleEnabled(id, storage),
    (candidate, id) => isCurrentScheduleGeneration(candidate, id, storage));
  assert.equal(visible(current), true);
  assert.equal(visible(abandoned), false);
  const readingAboutReview = { ...abandoned, activityType: 'Leitura, Questões', notes: '[schedule:incompleto] Leitura: revisão de sentença' };
  assert.equal(visible(readingAboutReview), false);
  assert.equal(isPendingGeneratedStudy(readingAboutReview, 'pcmg', new Set(['penal'])), true);
  assert.equal(visible(base), false);
  assert.equal(visible({ ...base, status: 'realizado' }), true);
  assert.equal(isCurrentScheduleGeneration(base, 'pcmg', storageFor()), false);
  const oldPrefs = storageFor({ isCronogramaEnabled: true, startDateStr: '2026-11-28' });
  assert.equal(isCurrentScheduleGeneration(base, 'pcmg', oldPrefs), true);
  assert.equal(isCurrentScheduleGeneration({ ...base, date: '2026-11-27' }, 'pcmg', oldPrefs), false);
});

test('a recarga mantém a ativação mais recente de cada curso', () => {
  const merged = mergeCourseSchedulePreferences(
    { pcpr: { activeGenerationId: 'novo', generationUpdatedAt: 2, isCronogramaEnabled: true } },
    { pcpr: { activeGenerationId: 'antigo', generationUpdatedAt: 1, isCronogramaEnabled: false, dailyHours: 2 }, pcmg: { dailyHours: 4 } },
    true
  );
  assert.equal(merged.pcpr.activeGenerationId, 'novo');
  assert.equal(merged.pcpr.isCronogramaEnabled, true);
  assert.equal(merged.pcpr.dailyHours, 2);
  assert.equal(merged.pcmg.dailyHours, 4);
});

test('o cronograma detecta novos resultados e ignora reordenação, notas e espelhos de simulado', () => {
  const session = { id: 'sessao', subjectId: 'disciplina', date: '2026-11-28', durationInMinutes: 45, questionsDone: 20, questionsCorrect: 10 };
  const second = { ...session, id: 'outra-sessao' };
  const sim = { id: 'simulado', name: 'Simulado', date: '2026-11-28', totalQuestions: 10, results: [{ subjectId: 'disciplina', done: 10, correct: 6 }] };
  const original = getSchedulePerformanceSignature([session, second], [sim]);
  assert.equal(getSchedulePerformanceSignature([
    { ...second, notes: 'Editada' }, session, { ...session, id: 'espelho', isSimulado: true }
  ], [sim]), original);
  assert.notEqual(getSchedulePerformanceSignature([{ ...session, questionsCorrect: 15 }, second], [sim]), original);
  assert.notEqual(getSchedulePerformanceSignature([session, second], [
    { ...sim, results: [{ ...sim.results[0], correct: 8 }] }
  ]), original);
});

test('a atualização automática conserva a data final e ignora planos encerrados', () => {
  assert.deepEqual(getScheduleRefreshWindow(['2026-12-04', '2026-11-20'], '2026-11-28'), {
    from: '2026-11-28', through: '2026-12-04'
  });
  assert.deepEqual(getScheduleRefreshWindow(['2026-12-02', '2026-12-04'], '2026-11-28'), {
    from: '2026-12-02', through: '2026-12-04'
  });
  assert.equal(getScheduleRefreshWindow(['2026-11-27'], '2026-11-28'), null);
});

test('uma falha de ativação mantém o lote anterior e permite uma nova tentativa', async () => {
  const events: string[] = [];
  const save = async () => { events.push('atividades gravadas'); };
  const publish = () => { events.push('plano exibido'); };
  await assert.rejects(commitScheduleGeneration(save, async () => { throw new Error('ativação indisponível'); }, publish), /ativação indisponível/);
  assert.deepEqual(events, ['atividades gravadas']);
  await commitScheduleGeneration(save, async () => { events.push('ativação confirmada'); }, publish);
  assert.deepEqual(events, ['atividades gravadas', 'atividades gravadas', 'ativação confirmada', 'plano exibido']);
  assert.deepEqual(readStoredArray({ getItem: () => '{cache inválido' }, 'plan', ['anterior']), ['anterior']);
});

test('as questões e o tempo de um simulado são distribuídos por disciplina', () => {
  const summary = summarizeScheduleSimulados([{
    id: 'prova', name: 'Simulado', date: '2026-11-28', totalQuestions: 20, durationInMinutes: 100,
    results: [{ subjectId: 'direito', done: 15, correct: 9 }, { subjectId: 'portugues', done: 5, correct: 4 }]
  }]);
  assert.deepEqual(summary.get('direito'), { done: 15, correct: 9, minutes: 75 });
  assert.deepEqual(summary.get('portugues'), { done: 5, correct: 4, minutes: 25 });
});

test('a Agenda respeita a data da prova de cada edital mesmo com o cronograma desativado', () => {
  const review: ScheduledStudy = {
    id: 'no-dia', date: '2026-11-27', concursoId: 'pcpr', subjectId: 'direitos-humanos',
    activityType: 'Revisão', status: 'planejado', notes: '[groupId:rev_direitos-humanos]'
  };
  const postponedReview = { ...review, id: 'apos-prova', date: '2026-11-28' };
  const manualAfterExam = { ...postponedReview, id: 'manual-apos-prova', activityType: 'Leitura', notes: '' };
  const otherCourse = { ...postponedReview, id: 'outro-edital', concursoId: 'pcmg' };
  const examDates = new Map([['pcpr', '2026-11-27T15:00:00.000Z'], ['pcmg', '2026-11-29']]);
  const options = {
    localStudies: [],
    sessionIds: new Set<string>(),
    deletedIds: new Set<string>(),
    resolveConcursoId: (study: Pick<ScheduledStudy, 'concursoId'>) => study.concursoId,
    getExamDate: (courseId: string) => examDates.get(courseId),
    isScheduleEnabled: () => false,
    areReviewsEnabled: () => true
  };
  const activities = [review, postponedReview, manualAfterExam, otherCourse];
  assert.deepEqual(getPendingAgendaStudies(activities, options).map(study => study.id), ['no-dia', 'outro-edital']);
  assert.equal(isScheduledStudyWithinExamDate(postponedReview, examDates.get('pcpr')), false);
  assert.equal(isScheduledStudyWithinExamDate({ ...postponedReview, status: 'realizado' }, examDates.get('pcpr')), true);
  examDates.set('pcpr', '2026-11-28');
  assert.deepEqual(getPendingAgendaStudies(activities, options).map(study => study.id),
    ['no-dia', 'apos-prova', 'manual-apos-prova', 'outro-edital']);
});

test('a visão global agrupa nomes equivalentes e mantém os assuntos de cada disciplina original', () => {
  const first = { id: 'curso-a', name: '  Direito Constitucional ', color: '', topics: [] };
  const second = { id: 'curso-b', name: 'DIREITO   CONSTITUCIONÁL', color: '', topics: [] };
  const distinct = { id: 'curso-c', name: 'Direito Administrativo', color: '', topics: [] };
  const groups = groupSubjectsByName([first, second, distinct]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.find(group => group.key === 'direito constitucional')?.subjects, [first, second]);
});

test('os intervalos e o bloqueio de revisão são isolados por edital com fallback legado', () => {
  const prefs = mergeCourseReviewPreferencesMaps({
    pcpr: { days: [10, 20], locked: true }, pcmg: { days: [7, 35] }
  }, { pcpr: { days: [11, 22] } });
  const value = {
    [COURSE_REVIEW_PREFS_KEY]: JSON.stringify(prefs),
    estudos_custom_review_days: JSON.stringify([4, 8]),
    estudos_review_days_locked: 'false'
  };
  const storage = { getItem: (key: string) => value[key as keyof typeof value] || null };
  assert.deepEqual(getCourseReviewPreferences(storage, 'pcpr'), { days: [11, 22], locked: true });
  assert.deepEqual(getCourseReviewPreferences(storage, 'pcmg'), { days: [7, 35], locked: false });
  assert.deepEqual(getCourseReviewPreferences(storage, 'legado'), { days: [4, 8], locked: false });
});
