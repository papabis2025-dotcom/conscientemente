import React, { useState, useMemo, useCallback, useEffectEvent, useRef } from 'react';
import { Subject, Topic, StudySession, Concurso, ScheduledStudy, Simulado, ActivityType } from '../types';
import { isPendingGeneratedStudy, isWithinExamDate, readCourseSchedulePreferences } from '../utils/persistence';
import { api } from '../services/api';
import { getLocalDateString } from '../../../utils/dateUtils';
import { getSchedulePerformanceSignature, getScheduleRefreshWindow, isScheduleStudySession, summarizeScheduleSimulados } from '../utils/schedulePerformance';
import { calculatePhaseWeights, getRankedSubjectWeight, getSubjectWeight } from '../utils/phaseWeights';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Circle,
  Clock,
  BookOpen,
  HelpCircle,
  Plus,
  Trash2,
  Calendar as CalendarIcon,
  Check,
  TrendingUp,
  Award,
  Activity,
  Zap,
  Settings,
  ChevronDown,
  Info,
  X,
  ExternalLink,
  BookMarked,
  Printer,
  RotateCcw,
  Pin
} from 'lucide-react';
import { exportToPdf } from '../utils/exportUtils';
import { getColorHex, getBadgeStyle } from '../utils/colors';

interface CronogramaViewProps {
  canAutoUpdate: boolean;
  subjects: Subject[];
  sessions: StudySession[];
  simulados: Simulado[];
  concursos: Concurso[];
  selectedConcursoId: string;
  scheduledStudies: ScheduledStudy[];
  onAddScheduledStudiesBatch: (
    items: (Omit<ScheduledStudy, 'id' | 'status'> & { id?: string })[],
    concursoId: string,
    activateGeneration: (generationId: string) => Promise<void>
  ) => Promise<void>;
  onDeleteScheduledStudiesBatch: (ids: string[]) => Promise<void>;
  onToggleScheduledStudyStatus: (id: string) => Promise<void>;
  onUpdateScheduledStudy?: (id: string, updates: Partial<ScheduledStudy>) => Promise<void>;
}

const WEEKDAYS = [
  { id: 'Monday', label: 'Segunda-feira' },
  { id: 'Tuesday', label: 'Terça-feira' },
  { id: 'Wednesday', label: 'Quarta-feira' },
  { id: 'Thursday', label: 'Quinta-feira' },
  { id: 'Friday', label: 'Sexta-feira' },
  { id: 'Saturday', label: 'Sábado' },
  { id: 'Sunday', label: 'Domingo' }
];

const CronogramaView: React.FC<CronogramaViewProps> = ({
  canAutoUpdate,
  subjects,
  sessions,
  simulados,
  concursos,
  selectedConcursoId,
  scheduledStudies,
  onAddScheduledStudiesBatch,
  onDeleteScheduledStudiesBatch,
  onToggleScheduledStudyStatus,
  onUpdateScheduledStudy
}) => {
  // UI States
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [currentWeekOffset, setCurrentWeekOffset] = useState(0);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => getLocalDateString());
  const [isGenerating, setIsGenerating] = useState(false);
  const generating = useRef(false);
  const [showPrefsModal, setShowPrefsModal] = useState(false);
  const [isCronogramaEnabled, setIsCronogramaEnabled] = useState(true);
  const [autoUpdate, setAutoUpdate] = useState(true);
  const autoUpdateAttempt = useRef<string | null>(null);
  const performanceSignature = useMemo(() => getSchedulePerformanceSignature(sessions, simulados), [sessions, simulados]);

  // Configuration States for generation
  const [durWeeks, setDurWeeks] = useState(8);
  const [dailyHours, setDailyHours] = useState(3);
  const [activeDays, setActiveDays] = useState<string[]>(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  const [startDateStr, setStartDateStr] = useState(() => getLocalDateString());
  const [subjectsPerDay, setSubjectsPerDay] = useState(2);
  const [topicsPerSubjectPerDay, setTopicsPerSubjectPerDay] = useState(1);
  const [simuladoIntervalDays, setSimuladoIntervalDays] = useState(7);
  const [simuladoQuestionsLimit, setSimuladoQuestionsLimit] = useState(60);

  // Load preferences from localStorage based on selectedConcursoId
  React.useEffect(() => {
    if (!selectedConcursoId) return;
    setAutoUpdate(readCourseSchedulePreferences(selectedConcursoId, localStorage).autoUpdate !== false);
    try {
      const saved = localStorage.getItem(`cp_cronograma_prefs_${selectedConcursoId}`);
      if (saved) {
        const prefs = JSON.parse(saved);
        if (prefs.durWeeks !== undefined) setDurWeeks(prefs.durWeeks);
        if (prefs.dailyHours !== undefined) setDailyHours(prefs.dailyHours);
        if (prefs.subjectsPerDay !== undefined) setSubjectsPerDay(prefs.subjectsPerDay);
        if (prefs.topicsPerSubjectPerDay !== undefined) setTopicsPerSubjectPerDay(prefs.topicsPerSubjectPerDay);
        if (prefs.activeDays !== undefined) setActiveDays(prefs.activeDays);
        if (prefs.startDateStr !== undefined) setStartDateStr(prefs.startDateStr);
        if (prefs.isCronogramaEnabled !== undefined) setIsCronogramaEnabled(prefs.isCronogramaEnabled);
        if (prefs.simuladoIntervalDays !== undefined) setSimuladoIntervalDays(prefs.simuladoIntervalDays);
        if (prefs.simuladoQuestionsLimit !== undefined) setSimuladoQuestionsLimit(prefs.simuladoQuestionsLimit);
      } else {
        // defaults
        setDurWeeks(8);
        setDailyHours(3);
        setSubjectsPerDay(2);
        setTopicsPerSubjectPerDay(1);
        setActiveDays(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
        setStartDateStr(getLocalDateString());
        setIsCronogramaEnabled(true);
        setSimuladoIntervalDays(7);
        setSimuladoQuestionsLimit(60);
      }
    } catch (e) {
      console.error('Error loading cronograma preferences:', e);
    }
  }, [selectedConcursoId]);

  const handleSavePreferences = async (
    overrideStartDateStr?: string, silent?: boolean, enabled = isCronogramaEnabled,
    generation?: { id: string; through: string }
  ) => {
    const effectiveStart = overrideStartDateStr || startDateStr;
    const prefs = {
      durWeeks,
      dailyHours,
      subjectsPerDay,
      topicsPerSubjectPerDay,
      activeDays,
      startDateStr: effectiveStart,
      isCronogramaEnabled: enabled,
      autoUpdate,
      simuladoIntervalDays,
      simuladoQuestionsLimit
    };

    let map: Record<string, any> = {};
    try {
      const rawMap = localStorage.getItem('cp_cronograma_prefs_map');
      if (rawMap) map = JSON.parse(rawMap);
    } catch (e) {}

    if (selectedConcursoId && selectedConcursoId !== 'all') {
      const existing = readCourseSchedulePreferences(selectedConcursoId, localStorage);
      const updated = {
        ...existing,
        ...prefs,
        ...(generation ? {
          activeGenerationId: generation.id, generationUpdatedAt: Date.now(),
          performanceSignature, autoScheduleUntil: generation.through
        } : {})
      };
      map[selectedConcursoId] = updated;
      if (generation) await api.settings.update({ cp_cronograma_prefs_map: map }, true);
      localStorage.setItem(`cp_cronograma_prefs_${selectedConcursoId}`, JSON.stringify(updated));
    } else {
      localStorage.setItem('cp_cronograma_prefs_default', JSON.stringify(prefs));
      map['default'] = prefs;
      concursos.forEach(conc => {
        const existing = readCourseSchedulePreferences(conc.id, localStorage);
        const updated = {
          ...existing, ...prefs,
          isCronogramaEnabled: existing.isCronogramaEnabled,
          autoUpdate: existing.autoUpdate,
          startDateStr: existing.startDateStr
        };
        localStorage.setItem(`cp_cronograma_prefs_${conc.id}`, JSON.stringify(updated));
        map[conc.id] = updated;
      });
    }

    localStorage.setItem('cp_cronograma_prefs_map', JSON.stringify(map));
    window.dispatchEvent(new Event('local-settings-changed'));

    if (!silent) {
      alert('Preferências salvas neste dispositivo. A sincronização será feita em seguida.');
    }
  };

  const handleDisableCronograma = async () => {
    if (generating.current) return;
    if (!selectedConcursoId || selectedConcursoId === 'all') {
      alert('Por favor, selecione um concurso primeiro.');
      return;
    }
    if (!confirm('Deseja desativar o Cronograma Inteligente? Isso removerá todas as tarefas agendadas pendentes do curso e retornará para a tela inicial de preferências.')) {
      return;
    }

    setIsCronogramaEnabled(false);

    try {
      const prefs = readCourseSchedulePreferences(selectedConcursoId, localStorage);
      const updatedPrefs = {
        ...prefs,
        isCronogramaEnabled: false,
        generationUpdatedAt: Date.now()
      };
      localStorage.setItem(`cp_cronograma_prefs_${selectedConcursoId}`, JSON.stringify(updatedPrefs));

      let map: Record<string, any> = {};
      try {
        const rawMap = localStorage.getItem('cp_cronograma_prefs_map');
        if (rawMap) map = JSON.parse(rawMap);
      } catch (e) {}
      map[selectedConcursoId] = updatedPrefs;
      localStorage.setItem('cp_cronograma_prefs_map', JSON.stringify(map));
      window.dispatchEvent(new Event('local-settings-changed'));

      // Apagar todas as tarefas pendentes de estudo regular do concurso ativo (preserva revisões e estudos manuais)
      const uncompletedTasks = scheduledStudies.filter(s => isPendingGeneratedStudy(s, selectedConcursoId, activeConcursoSubjectIds));
      if (uncompletedTasks.length > 0) {
        const ids = uncompletedTasks.map(t => t.id);
        await onDeleteScheduledStudiesBatch(ids);
      }
    } catch (e) {
      console.error('Error disabling cronograma:', e);
    }
  };

  // Completion Dialog States
  const [completingTask, setCompletingTask] = useState<ScheduledStudy | null>(null);
  const [actualDuration, setActualDuration] = useState('');
  const [actualDone, setActualDone] = useState('');
  const [actualCorrect, setActualCorrect] = useState('');
  const [actualLinks, setActualLinks] = useState<string[]>(['']);

  // Tarefa expandida (exibe links do caderno de questões ao clicar)
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const toggleExpandTask = (id: string) => setExpandedTaskId(prev => prev === id ? null : id);

  // Indexação otimizada de links das sessões (PERF-1)
  const sessionLinksIndex = useMemo(() => {
    const map = new Map<string, string[]>();
    
    const parseLinks = (linkData: string | undefined): string[] => {
      if (!linkData) return [];
      try {
        const parsed = JSON.parse(linkData);
        if (Array.isArray(parsed)) {
          return parsed.map(l => typeof l === 'string' ? l.trim() : l?.url?.trim()).filter(Boolean);
        }
        if (typeof parsed === 'string') return [parsed.trim()];
        if (parsed?.url) return [parsed.url.trim()];
      } catch {
        if (typeof linkData === 'string' && linkData.trim()) return [linkData.trim()];
      }
      return [];
    };

    (sessions || []).forEach(s => {
      if (!s.questionsLink || !s.subjectId) return;
      const links = parseLinks(s.questionsLink);
      if (links.length === 0) return;

      const dateOnly = s.date ? s.date.split('T')[0] : '';
      if (s.topicId) {
        const key = `${s.subjectId}_t_${s.topicId}`;
        map.set(key, Array.from(new Set([...(map.get(key) || []), ...links])));
      }
      if (dateOnly) {
        const key = `${s.subjectId}_d_${dateOnly}`;
        map.set(key, Array.from(new Set([...(map.get(key) || []), ...links])));
      }
    });

    return map;
  }, [sessions]);

  // Helper universal de extração e resolução de links para qualquer tarefa no Planner.
  const getTaskAllLinks = useCallback((act: ScheduledStudy): string[] => {
    const linksSet = new Set<string>();

    if (act.questionsLink) {
      try {
        const parsed = JSON.parse(act.questionsLink);
        if (Array.isArray(parsed)) {
          parsed.filter(Boolean).forEach(l => linksSet.add(typeof l === 'string' ? l.trim() : l?.url?.trim()));
        } else if (typeof parsed === 'string') {
          linksSet.add(parsed.trim());
        }
      } catch {
        linksSet.add(act.questionsLink.trim());
      }
    }

    if (act.subjectId) {
      if (act.topicId) {
        (sessionLinksIndex.get(`${act.subjectId}_t_${act.topicId}`) || []).forEach(l => linksSet.add(l));
      }
      if (act.date) {
        (sessionLinksIndex.get(`${act.subjectId}_d_${act.date}`) || []).forEach(l => linksSet.add(l));
      }
    }

    return Array.from(linksSet).filter(Boolean);
  }, [sessionLinksIndex]);

  // Active Concurso
  const activeConcurso = useMemo(() => {
    return concursos.find(c => c.id === selectedConcursoId);
  }, [concursos, selectedConcursoId]);

  // Filter scheduled studies related to subjects of active concurso (includes cronograma & planned reviews)
  const activeConcursoSubjectIds = useMemo(() => {
    return new Set((subjects || []).map(s => s.id));
  }, [subjects]);

  const cronogramaStudies = useMemo(() => {
    if (selectedConcursoId === 'all') {
      return scheduledStudies || [];
    }
    return (scheduledStudies || []).filter(s => 
      activeConcursoSubjectIds.has(s.subjectId) ||
      s.concursoId === selectedConcursoId ||
      (s.generatedByCronograma && s.activityType === 'Simulado')
    );
  }, [scheduledStudies, activeConcursoSubjectIds, selectedConcursoId]);

  const hasGenerated = isCronogramaEnabled && cronogramaStudies.length > 0;

  // Find start and end dates of the generated schedule
  const scheduleBounds = useMemo(() => {
    if (cronogramaStudies.length === 0) return null;
    const dates = cronogramaStudies.map(s => new Date(s.date).getTime());
    const minTime = Math.min(...dates);
    const maxTime = Math.max(...dates);
    return {
      start: new Date(minTime),
      end: new Date(maxTime)
    };
  }, [cronogramaStudies]);

  // Current calendar month view state
  const [currentMonthDate, setCurrentMonthDate] = useState(() => new Date());

  // Sync mini calendar month date whenever selectedDateStr changes
  React.useEffect(() => {
    if (selectedDateStr) {
      const d = new Date(`${selectedDateStr}T12:00:00`);
      if (!isNaN(d.getTime())) {
        setCurrentMonthDate(prev => {
          if (prev.getFullYear() !== d.getFullYear() || prev.getMonth() !== d.getMonth()) {
            return new Date(d.getFullYear(), d.getMonth(), 1);
          }
          return prev;
        });
      }
    }
  }, [selectedDateStr]);

  // Week calculation based on selectedDateStr
  const currentWeekDays = useMemo(() => {
    const selectedDate = new Date(`${selectedDateStr}T12:00:00`);
    const dayOfWeek = selectedDate.getDay(); // 0 is Sunday, 1 is Monday...
    
    // We want Monday as the first day of the week
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(selectedDate);
    monday.setDate(selectedDate.getDate() + diffToMonday);

    const days: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      days.push(d);
    }
    return days;
  }, [selectedDateStr]);

  // Current week number relative to schedule start
  const currentWeekNumber = useMemo(() => {
    if (!scheduleBounds) return 1;
    const selectedDate = new Date(`${selectedDateStr}T12:00:00`);
    const diffMs = selectedDate.getTime() - scheduleBounds.start.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    return Math.max(1, Math.floor(diffDays / 7) + 1);
  }, [selectedDateStr, scheduleBounds]);

  // Overall completion progress
  const progressStats = useMemo(() => {
    if (cronogramaStudies.length === 0) return { total: 0, completed: 0, pct: 0 };
    const total = cronogramaStudies.length;
    const completed = cronogramaStudies.filter(s => s.status === 'realizado').length;
    return {
      total,
      completed,
      pct: Math.round((completed / total) * 100)
    };
  }, [cronogramaStudies]);

  // Handle generating new schedule
  const handleGenerate = async (overrideStartDateStr?: string, autoThrough?: string) => {
    if (generating.current || !activeConcurso || subjects.length === 0) return false;
    const effectiveStartDateStr = overrideStartDateStr || startDateStr || getLocalDateString();
    if (!isWithinExamDate(effectiveStartDateStr, activeConcurso.targetDate)) {
      if (!autoThrough) alert('A data de início do cronograma precisa ser anterior ou igual à data da prova.');
      return false;
    }
    const { weights, errors } = calculatePhaseWeights(activeConcurso.phaseWeighting, subjects);
    if (errors.length) {
      if (!autoThrough) alert(`Revise Fases e pesos em Editais. ${errors[0]}`);
      return false;
    }
    const planningSubjects = subjects.filter(subject => getSubjectWeight(subject, weights) > 0);
    generating.current = true;
    setIsGenerating(true);

    try {
      setIsCronogramaEnabled(true);

      // 1. Carrega os pesos customizados definidos na guia Análise Estatística para o concurso ativo (ou global)
      let weightAcc = 50, weightSubj = 25, weightQtd = 15, weightTime = 10;
      try {
        const mapSaved = localStorage.getItem('estudos_weights_by_course');
        let weightsMap = mapSaved ? JSON.parse(mapSaved) : {};
        if (typeof weightsMap === 'string') {
          try { weightsMap = JSON.parse(weightsMap); } catch {}
        }
        const courseKey = selectedConcursoId || 'global';
        const courseW = (weightsMap && typeof weightsMap === 'object')
          ? (weightsMap[courseKey] || weightsMap['global'])
          : null;
        if (courseW) {
          weightAcc = courseW.acc ?? 50;
          weightSubj = courseW.subj ?? 25;
          weightQtd = courseW.qtd ?? 15;
          weightTime = courseW.time ?? 10;
        } else {
          weightAcc = parseInt(localStorage.getItem('estudos_weight_acc') || '50');
          weightSubj = parseInt(localStorage.getItem('estudos_weight_subj') || '25');
          weightQtd  = parseInt(localStorage.getItem('estudos_weight_qtd')  || '15');
          weightTime = parseInt(localStorage.getItem('estudos_weight_time') || '10');
        }
      } catch {
        weightAcc = parseInt(localStorage.getItem('estudos_weight_acc') || '50');
        weightSubj = parseInt(localStorage.getItem('estudos_weight_subj') || '25');
        weightQtd  = parseInt(localStorage.getItem('estudos_weight_qtd')  || '15');
        weightTime = parseInt(localStorage.getItem('estudos_weight_time') || '10');
      }

      // Calcula os máximos para normalização (idêntico à Análise Estatística)
      const maxWeight = Math.max(1, ...planningSubjects.map(s => getRankedSubjectWeight(s, getSubjectWeight(s, weights), weights.has(s.id))));
      const studySessions = sessions.filter(isScheduleStudySession);
      const simuladoTotals = summarizeScheduleSimulados(simulados);

      const getSubjectPerformance = (subjectId: string) => {
        const subSessions = studySessions.filter(s => s.subjectId === subjectId);
        const simulado = simuladoTotals.get(subjectId);
        return {
          subSessions,
          done: subSessions.reduce((sum, s) => sum + (s.questionsDone || 0), simulado?.done || 0),
          correct: subSessions.reduce((sum, s) => sum + (s.questionsCorrect || 0), simulado?.correct || 0),
          minutes: subSessions.reduce((sum, s) => sum + (s.durationInMinutes || 0), simulado?.minutes || 0)
        };
      };

      const performanceBySubject = planningSubjects.map(subject => ({ subject, ...getSubjectPerformance(subject.id) }));
      const maxQuestions = Math.max(1, ...performanceBySubject.map(s => s.done));
      const maxMinutes = Math.max(1, ...performanceBySubject.map(s => s.minutes));

      const getStatisticalPriority = (weight: number, accuracy: number, questions: number, minutes: number): number => {
        const wNorm      = weight / maxWeight;
        const accPenalty = questions > 0 ? (100 - accuracy) / 100 : 0.5;
        const qPenalty   = Math.max(0, 1 - questions / Math.max(1, maxQuestions));
        const tPenalty   = Math.max(0, 1 - minutes   / Math.max(1, maxMinutes));
        const totalW = weightAcc + weightSubj + weightQtd + weightTime;
        if (totalW === 0) return 0;
        return (
          accPenalty * (weightAcc / totalW) +
          wNorm      * (weightSubj / totalW) +
          qPenalty   * (weightQtd  / totalW) +
          tPenalty   * (weightTime / totalW)
        );
      };

      // 2. Perfil estatístico por disciplina (acurácia ponderada idêntica à Análise Estatística)
      const subjectProfiles = performanceBySubject.map(({ subject: sub, subSessions, done, correct, minutes }) => {

        const subTopics = sub.topics || [];
        const baseSubjectWeight = getSubjectWeight(sub, weights);
        const weight = getRankedSubjectWeight(sub, baseSubjectWeight, weights.has(sub.id));

        // Acurácia ponderada por peso dos tópicos
        let accuracy = 0;
        if (done > 0) {
          const hasTopicWeights = subTopics.some(t => t.weight !== undefined && t.weight > 0);
          if (hasTopicWeights) {
            let weightedSum = 0, weightTotal = 0, unweightedQ = 0, unweightedC = 0;
            subTopics.forEach(topic => {
              const tSessions = subSessions.filter(s => s.topicId === topic.id);
              const tDone    = tSessions.reduce((a, s) => a + (s.questionsDone    || 0), 0);
              const tCorrect = tSessions.reduce((a, s) => a + (s.questionsCorrect || 0), 0);
              if (tDone > 0) {
                const tAcc = tCorrect / tDone;
                if (topic.weight !== undefined && topic.weight > 0) { weightedSum += tAcc * topic.weight; weightTotal += topic.weight; }
                else { unweightedQ += tDone; unweightedC += tCorrect; }
              }
            });
            const topicDoneTotal    = subTopics.reduce((a, t) => a + subSessions.filter(s => s.topicId === t.id).reduce((b, s) => b + (s.questionsDone    || 0), 0), 0);
            const topicCorrectTotal = subTopics.reduce((a, t) => a + subSessions.filter(s => s.topicId === t.id).reduce((b, s) => b + (s.questionsCorrect || 0), 0), 0);
            const genericDone = done - topicDoneTotal; const genericCorrect = correct - topicCorrectTotal;
            if (genericDone > 0) { unweightedQ += genericDone; unweightedC += genericCorrect; }
            if (weightTotal > 0) {
              if (unweightedQ > 0) { const rw = Math.max(0, 100 - weightTotal); weightedSum += (unweightedC / unweightedQ) * rw; weightTotal += rw; }
              accuracy = Math.min(100, Math.round((weightedSum / weightTotal) * 100));
            } else { accuracy = Math.round((correct / done) * 100); }
          } else { accuracy = Math.round((correct / done) * 100); }
        }

        const priorityScore = getStatisticalPriority(weight, accuracy, done, minutes);

        const isTopicDone = (topicId: string, isCompletedFlag?: boolean) => {
          if (isCompletedFlag) return true;
          return subSessions.some(s => s.topicId === topicId);
        };
        const uncompletedTopics = subTopics.filter(t => !isTopicDone(t.id, t.isCompleted));
        const topicPool = uncompletedTopics.length > 0 ? uncompletedTopics : subTopics;

        const getTopicStatisticalScore = (topic: Topic): number => {
          const tSessions = subSessions.filter(s => s.topicId === topic.id);
          const tDone    = tSessions.reduce((a, s) => a + (s.questionsDone    || 0), 0);
          const tCorrect = tSessions.reduce((a, s) => a + (s.questionsCorrect || 0), 0);
          const tMinutes = tSessions.reduce((a, s) => a + (s.durationInMinutes || 0), 0);
          const tAccuracy = tDone > 0 ? Math.round((tCorrect / tDone) * 100) : 0;

          const tEffectiveWeight = topic.weight !== undefined && topic.weight > 0
            ? baseSubjectWeight * (topic.weight / 100)
            : baseSubjectWeight / Math.max(1, subTopics.length);

          const statPriority = getStatisticalPriority(tEffectiveWeight, tAccuracy, tDone, tMinutes);
          const manualTier   = topic.priority === 'Alta' ? 300 : topic.priority === 'Média' ? 200 : 100;
          return manualTier + (statPriority * 100);
        };

        const sortedTopics = [...topicPool].sort((a, b) => getTopicStatisticalScore(b) - getTopicStatisticalScore(a));

        // Constrói fila intercalada proporcional:
        // - Tópicos com prioridade MUITO maior aparecem mais vezes no ciclo (proporcional ao score)
        // - São INTERCALADOS (nunca consecutivos): cobre todo o edital antes de repetir assuntos urgentes
        // - Todos os tópicos aparecem pelo menos 1x por ciclo (cobertura completa garantida)
        //
        // Exemplo: T1(score=390), T2(score=210), T3(score=105), T4(score=100)
        //   minScore=100 → T1:4x, T2:2x, T3:1x, T4:1x
        //   Resultado: [T1, T2, T1, T3, T1, T2, T4, T1] ← proporcional e sem consecutivos
        const topicQueue: Topic[] = [];
        if (sortedTopics.length > 0) {
          const scores = sortedTopics.map(t => getTopicStatisticalScore(t));
          const minScore = Math.max(1, scores[scores.length - 1]);

          // Slots proporcionais: mínimo 1, máximo 4
          const slots = sortedTopics.map((topic, i) => ({
            topic,
            remaining: Math.min(4, Math.max(1, Math.round(scores[i] / minScore)))
          }));

          const totalSlots = slots.reduce((sum, s) => sum + s.remaining, 0);
          let prevTopicId: string | null = null;

          for (let i = 0; i < totalSlots; i++) {
            // Greedy: escolhe o tópico com mais slots restantes que NÃO seja o mesmo que o anterior
            let bestIdx = -1;
            let bestRemaining = 0;
            for (let j = 0; j < slots.length; j++) {
              if (
                slots[j].remaining > 0 &&
                slots[j].topic.id !== prevTopicId &&
                slots[j].remaining > bestRemaining
              ) {
                bestIdx = j;
                bestRemaining = slots[j].remaining;
              }
            }
            // Fallback: se só restar o mesmo tópico (caso de 1 tópico único), aceita repetição
            if (bestIdx === -1) {
              bestIdx = slots.findIndex(s => s.remaining > 0);
            }
            if (bestIdx !== -1) {
              topicQueue.push(slots[bestIdx].topic);
              prevTopicId = slots[bestIdx].topic.id;
              slots[bestIdx].remaining--;
            }
          }
        }

        return {
          subject: sub,
          subjectWeight: weight,
          doneQuestions: done,
          accuracy,
          basePriority: priorityScore,
          daysSinceLastScheduled: 1,
          scheduledCount: 0,
          queue: topicQueue,
          queueIndex: 0
        };
      });

      // Gap mínimo entre estudos da mesma disciplina em dias consecutivos
      // Calculado dinamicamente: se subjectsPerDay >= num. disciplinas, gap = 1; senão garante pelo menos
      // que uma disciplina não apareça no dia imediatamente seguinte.
      const numSubjects = subjectProfiles.length;
      // Gap mínimo = max(1, floor(numSubjects / subjectsPerDay) - 1)
      // Ex: 6 disciplinas, 2/dia → gap mínimo = 2 dias entre reaparições
      const minDaysBetweenSameSubject = Math.max(1, Math.floor(numSubjects / Math.max(1, subjectsPerDay)) - 1);

      const start = new Date(`${effectiveStartDateStr}T12:00:00`);
      let end = activeConcurso?.targetDate ? new Date(`${activeConcurso.targetDate.split('T')[0]}T12:00:00`) : null;
      let totalDays = durWeeks * 7;
      if (autoThrough) {
        const diffTime = Date.parse(autoThrough) - Date.parse(effectiveStartDateStr);
        totalDays = Math.floor(diffTime / 86_400_000) + 1;
      } else if (end) {
        const diffTime = end.getTime() - start.getTime();
        totalDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
      }

      // 3. Gerar itens dia a dia
      const items: (Omit<ScheduledStudy, 'id' | 'status'> & { id?: string })[] = [];
      const accumStudiedSubjects: Set<string> = new Set();
      let daysSinceSimulado = 0;

      // Armazena os eventos de estudo para geração de revisões espaçadas
      const topicStudyEvents: {
        dateStr: string;
        dayOffset: number;
        subjectId: string;
        subjectName: string;
        topicId?: string;
        topicTitle?: string;
      }[] = [];

      const simuladoDateStrs = new Set<string>();

      for (let dayOffset = 0; dayOffset < totalDays; dayOffset++) {
        const currentDate = new Date(start);
        currentDate.setDate(start.getDate() + dayOffset);
        const dateStr = getLocalDateString(currentDate);
        if (!isWithinExamDate(dateStr, activeConcurso.targetDate)) break;

        // Incrementa o contador de simulado SEMPRE (independente de atividades realizadas)
        daysSinceSimulado++;

        // Incrementa recência para TODAS as disciplinas (elas ficam "mais necessitadas" a cada dia que passam)
        subjectProfiles.forEach(p => { p.daysSinceLastScheduled++; });

        // Verificar quantas atividades já foram REALIZADAS neste dia
        const realizedScheduledOnDate = scheduledStudies.filter(s => s.status === 'realizado' &&
          s.date === dateStr && (s.concursoId ? s.concursoId === activeConcurso.id : activeConcursoSubjectIds.has(s.subjectId)));
        const realizedSessionsOnDate = sessions.filter(s => s.date?.split('T')[0] === dateStr &&
          !realizedScheduledOnDate.some(r => r.id === s.id));
        const realizedCountOnDate = realizedScheduledOnDate.length + realizedSessionsOnDate.length;
        const totalPlannedTasksForDay = subjectsPerDay * topicsPerSubjectPerDay;

        // Se o dia já tem o número total (ou mais) de tarefas realizadas, pula o agendamento de novas
        if (realizedCountOnDate >= totalPlannedTasksForDay) {
          continue;
        }

        const weekdayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' });
        const isStudyDay = activeDays.includes(weekdayName);

        // Simulado tem prioridade sobre estudo normal
        if (daysSinceSimulado >= simuladoIntervalDays) {
          daysSinceSimulado = 0;
          simuladoDateStrs.add(dateStr);
          const fallbackSubject = planningSubjects[0] || { id: '' };
          items.push({
            date: dateStr,
            subjectId: fallbackSubject.id,
            activityType: 'Simulado',
            notes: `Simulado (${simuladoQuestionsLimit} questões): ${accumStudiedSubjects.size > 0 ? Array.from(accumStudiedSubjects).join(', ') : 'Matérias do edital'}`,
            durationInMinutes: Math.min(360, Math.max(60, simuladoQuestionsLimit * 3)),
            questionsDone: simuladoQuestionsLimit,
            questionsCorrect: Math.round(simuladoQuestionsLimit * 0.7),
            generatedByCronograma: true,
            concursoId: selectedConcursoId
          });
        } else if (isStudyDay) {
          // Seleciona as disciplinas do dia usando score dinâmico:
          // score = basePriority × (1 + 0.8 × daysSinceLastScheduled)
          // Restrição de gap mínimo: disciplina só é elegível se daysSinceLastScheduled >= minDaysBetweenSameSubject
          const numSubjectsToday = Math.min(subjectsPerDay, subjectProfiles.length);
          const todaysSubjects: typeof subjectProfiles[0][] = [];

          for (let s = 0; s < numSubjectsToday; s++) {
            const available = subjectProfiles
              .filter(p =>
                !todaysSubjects.find(ts => ts.subject.id === p.subject.id) &&
                p.daysSinceLastScheduled >= minDaysBetweenSameSubject
              )
              .map(p => ({
                profile: p,
                dynamicScore: p.basePriority * (1 + 0.8 * p.daysSinceLastScheduled)
              }))
              .sort((a, b) => b.dynamicScore - a.dynamicScore);

            // Fallback: se nenhuma disciplina respeitar o gap (ex: poucas disciplinas), relaxa a restrição
            const fallbackAvailable = available.length > 0 ? available :
              subjectProfiles
                .filter(p => !todaysSubjects.find(ts => ts.subject.id === p.subject.id))
                .map(p => ({ profile: p, dynamicScore: p.basePriority * (1 + 0.8 * p.daysSinceLastScheduled) }))
                .sort((a, b) => b.dynamicScore - a.dynamicScore);

            if (fallbackAvailable.length > 0) {
              todaysSubjects.push(fallbackAvailable[0].profile);
            }
          }

          // Atualiza contadores: disciplinas escolhidas voltam ao zero, as demais seguem acumulando
          const selectedSubjectIds = new Set(todaysSubjects.map(ts => ts.subject.id));
          subjectProfiles.forEach(p => {
            if (selectedSubjectIds.has(p.subject.id)) {
              p.daysSinceLastScheduled = 0; // reset: estudada hoje
              p.scheduledCount += 1;
            }
            // Os não escolhidos já foram incrementados acima (início do loop)
          });

          const totalTopicsCount = todaysSubjects.length * topicsPerSubjectPerDay;
          const totalMinutesPerTopic = Math.max(15, Math.round((dailyHours * 60) / Math.max(1, totalTopicsCount)));
          const tasksToGenerateThisDay = totalPlannedTasksForDay - realizedCountOnDate;
          let tasksGeneratedCountForDate = 0;

          for (const profile of todaysSubjects) {
            if (tasksGeneratedCountForDate >= tasksToGenerateThisDay) break;

            accumStudiedSubjects.add(profile.subject.name);
            const subTopics = profile.subject.topics || [];
            const hasSubTopics = subTopics.length > 0;

            for (let tIdx = 0; tIdx < topicsPerSubjectPerDay; tIdx++) {
              if (tasksGeneratedCountForDate >= tasksToGenerateThisDay) break;

              let topic: Topic | undefined = undefined;

              if (hasSubTopics && profile.queue.length > 0) {
                // Pega o próximo tópico da fila proporcional (round-robin sobre a fila expandida)
                topic = profile.queue[profile.queueIndex % profile.queue.length];
                profile.queueIndex++;
              }

              const topicTitle = topic?.title;
              const topicId    = topic?.id;

              items.push({
                date: dateStr,
                subjectId: profile.subject.id,
                topicId,
                activityType: 'Leitura, Questões',
                notes: `Leitura e Questões: ${topicTitle ? `${profile.subject.name} - ${topicTitle}` : profile.subject.name}`,
                durationInMinutes: totalMinutesPerTopic,
                questionsDone: undefined,
                questionsCorrect: undefined,
                generatedByCronograma: true,
                concursoId: selectedConcursoId
              });
              tasksGeneratedCountForDate++;

              // Registra o evento para agendamento de revisões espaçadas
              topicStudyEvents.push({
                dateStr,
                dayOffset,
                subjectId: profile.subject.id,
                subjectName: profile.subject.name,
                topicId,
                topicTitle
              });
            }
          }
        }
      }

      // Nota: As revisões automáticas são geradas exclusivamente quando o aluno conclui um estudo (via syncPlannedReviewsDb).
      // Não geramos mais revisões antecipadas/especulativas para matérias que ainda estão apenas planejadas.

      // Salva em lote
      if (!items.length && autoThrough) return false;
      await onAddScheduledStudiesBatch(items, activeConcurso.id,
        generationId => handleSavePreferences(effectiveStartDateStr, true, true, {
          id: generationId, through: autoThrough || items[items.length - 1].date
        }));
      setStartDateStr(effectiveStartDateStr);
      if (!autoThrough) setSelectedDateStr(effectiveStartDateStr);
      return true;
    } catch (e) {
      console.error('Error generating schedule:', e);
      setIsCronogramaEnabled(isCronogramaEnabled);
      return false;
    } finally {
      generating.current = false;
      setIsGenerating(false);
    }
  };

  const refreshWindow = useMemo(() => {
    if (selectedConcursoId === 'all') return null;
    const pendingDates = scheduledStudies
      .filter(study => isPendingGeneratedStudy(study, selectedConcursoId, activeConcursoSubjectIds))
      .map(study => study.date);
    return getScheduleRefreshWindow(pendingDates, getLocalDateString());
  }, [scheduledStudies, selectedConcursoId, activeConcursoSubjectIds]);

  const refreshAutomatically = useEffectEvent(() => {
    if (!refreshWindow || generating.current) return;
    const prefs = readCourseSchedulePreferences(selectedConcursoId, localStorage);
    if (prefs.isCronogramaEnabled !== true || prefs.autoUpdate === false) return;
    const baselineKey = `cp_cronograma_performance_${selectedConcursoId}`;
    const baseline = prefs.performanceSignature || localStorage.getItem(baselineKey);
    if (!baseline) {
      localStorage.setItem(baselineKey, performanceSignature);
      return;
    }
    const attempt = JSON.stringify([selectedConcursoId, baseline, performanceSignature]);
    if (baseline === performanceSignature || autoUpdateAttempt.current === attempt) return;
    autoUpdateAttempt.current = attempt;
    const targetLimit = activeConcurso?.targetDate?.split('T')[0];
    const lastAllowedDay = targetLimit ? getLocalDateString(new Date(`${targetLimit}T00:00:00`).getTime() - 1) : null;
    const originalEnd = prefs.autoScheduleUntil || refreshWindow.through;
    const through = lastAllowedDay && lastAllowedDay < originalEnd ? lastAllowedDay : originalEnd;
    if (through >= refreshWindow.from) void handleGenerate(refreshWindow.from, through);
  });

  React.useEffect(() => {
    if (!canAutoUpdate || !autoUpdate || !isCronogramaEnabled || !refreshWindow || showPrefsModal || completingTask || isGenerating) return;
    const timer = window.setTimeout(() => refreshAutomatically(), 1200);
    return () => window.clearTimeout(timer);
  }, [canAutoUpdate, autoUpdate, isCronogramaEnabled, refreshWindow, showPrefsModal, completingTask, isGenerating, performanceSignature, selectedConcursoId]);

  const autoUpdatePreference = (
    <label className="flex items-start gap-3 text-sm text-zinc-700 dark:text-zinc-200">
      <input
        type="checkbox"
        checked={autoUpdate}
        onChange={event => setAutoUpdate(event.target.checked)}
        className="mt-0.5 accent-emerald-600"
      />
      <span>
        <span className="block font-bold">Atualizar cronograma automaticamente</span>
        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
          Ao abrir o Cronograma, novos resultados reorganizam as pendências do curso sem ampliar o período do plano.
        </span>
      </span>
    </label>
  );

  // Reiniciar Cronograma: remove tarefas pendentes e regera aplicando os mesmos critérios a partir de hoje
  const handleRestartCronograma = async () => {
    if (!selectedConcursoId || selectedConcursoId === 'all') {
      alert('Por favor, selecione um concurso primeiro.');
      return;
    }
    if (!confirm('Deseja atualizar o cronograma? As tarefas pendentes serão reorganizadas para recomeçarem no dia atual, com base nos critérios da Análise Estatística e Disciplinas. Suas tarefas com status "Realizado" e revisões serão mantidas.')) {
      return;
    }

    await handleGenerate(getLocalDateString());
  };

  // Complete click handler
  const handleCompleteClick = (task: ScheduledStudy) => {
    setCompletingTask(task);
    setActualDuration(String(task.durationInMinutes || ''));
    setActualDone(String(task.questionsDone || ''));
    setActualCorrect(String(task.questionsCorrect || ''));
    
    let linkList: string[] = [''];
    if (task.questionsLink) {
      try {
        const parsed = JSON.parse(task.questionsLink);
        if (Array.isArray(parsed)) {
          linkList = parsed.length > 0 ? parsed : [''];
        } else if (typeof parsed === 'string') {
          linkList = [parsed];
        }
      } catch (e) {
        linkList = [task.questionsLink];
      }
    }
    setActualLinks(linkList);
  };

  // Sanitiza URLs de usuário bloqueando protocolos perigosos (ex: javascript:)
  const sanitizeUrl = (url: string): string | null => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      const ALLOWED_PROTOCOLS = ['https:', 'http:'];
      if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null;
    } catch {
      // URL relativa ou inválida — bloquear
      return null;
    }
    return trimmed;
  };

  const submitCompletion = async () => {
    if (!completingTask) return;
    try {
      const doneVal = Math.max(0, parseInt(actualDone) || 0);
      const correctVal = Math.max(0, parseInt(actualCorrect) || 0);
      const durVal = Math.max(0, parseInt(actualDuration) || completingTask.durationInMinutes || 0);

      // Valida que corretas não superam feitas
      const safeCorrect = Math.min(correctVal, doneVal);

      // Sanitiza URLs — bloqueia protocolos perigosos como javascript:
      const sanitizedLinks = actualLinks
        .map(sanitizeUrl)
        .filter((l): l is string => l !== null);

      const linkPayload = sanitizedLinks.length > 0 ? JSON.stringify(sanitizedLinks) : undefined;

      const updates: Partial<ScheduledStudy> = {
        durationInMinutes: durVal,
        questionsDone: doneVal,
        questionsCorrect: safeCorrect,
        questionsLink: linkPayload,
        status: 'realizado'
      };

      if (onUpdateScheduledStudy) {
        await onUpdateScheduledStudy(completingTask.id, updates);
      } else {
        // Fallback for safety: clone object immutably
        Object.assign(completingTask, updates);
        await onToggleScheduledStudyStatus(completingTask.id);
      }
    } catch (e) {
      console.error('Error submitting task completion:', e);
    } finally {
      setCompletingTask(null);
    }
  };

  // Mini calendar helpers
  const miniCalendarDays = useMemo(() => {
    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay(); // 0 = Sunday, 1 = Monday...
    
    // Adjusted starting offset to make Monday first
    const startingOffset = startingDayOfWeek === 0 ? 6 : startingDayOfWeek - 1;

    const cells: (Date | null)[] = [];
    for (let i = 0; i < startingOffset; i++) {
      cells.push(null);
    }

    for (let i = 1; i <= daysInMonth; i++) {
      cells.push(new Date(year, month, i));
    }

    // Pad end of array to multiple of 7
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    return cells;
  }, [currentMonthDate]);

  // Navigate month
  const handlePrevMonth = () => {
    setCurrentMonthDate(prev => {
      const d = new Date(prev);
      d.setMonth(prev.getMonth() - 1);
      return d;
    });
  };

  const handleNextMonth = () => {
    setCurrentMonthDate(prev => {
      const d = new Date(prev);
      d.setMonth(prev.getMonth() + 1);
      return d;
    });
  };

  // Navigate week
  const handlePrevWeek = () => {
    const current = new Date(`${selectedDateStr}T12:00:00`);
    current.setDate(current.getDate() - 7);
    setSelectedDateStr(current.toISOString().split('T')[0]);
  };

  const handleNextWeek = () => {
    const current = new Date(`${selectedDateStr}T12:00:00`);
    current.setDate(current.getDate() + 7);
    setSelectedDateStr(current.toISOString().split('T')[0]);
  };

  // Group current week activities by day of the week
  const groupedWeekActivities = useMemo(() => {
    const map: Record<string, ScheduledStudy[]> = {};
    currentWeekDays.forEach(day => {
      const dayStr = day.toISOString().split('T')[0];
      map[dayStr] = cronogramaStudies.filter(s => s.date === dayStr);
    });
    return map;
  }, [currentWeekDays, cronogramaStudies]);

  // Active day activities (for Day view)
  const activeDayActivities = useMemo(() => {
    return cronogramaStudies.filter(s => s.date === selectedDateStr);
  }, [cronogramaStudies, selectedDateStr]);

  // Month activities layout (for Month view)
  const monthActivitiesSummary = useMemo(() => {
    const map: Record<string, { done: number, total: number }> = {};
    cronogramaStudies.forEach(s => {
      if (!map[s.date]) {
        map[s.date] = { done: 0, total: 0 };
      }
      map[s.date].total++;
      if (s.status === 'realizado') map[s.date].done++;
    });
    return map;
  }, [cronogramaStudies]);

  // Render empty generator config page
  if (!hasGenerated) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 animate-in fade-in duration-500">
        <div className="bg-white dark:bg-zinc-900 rounded-[3rem] border border-zinc-200 dark:border-zinc-800 p-8 md:p-12 shadow-xl">
          <div className="text-center max-w-xl mx-auto mb-10">
            <div className="w-16 h-16 rounded-[1.5rem] bg-emerald-50 dark:bg-emerald-950/20 text-emerald-500 flex items-center justify-center mx-auto mb-6 shadow-sm">
              <CalendarDays size={32} />
            </div>
            <h2 className="text-3xl font-black text-zinc-800 dark:text-white leading-tight">Cronograma Inteligente</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-3 font-medium">
              Gere um cronograma estruturado e personalizado com base nos pesos das disciplinas do seu edital e na sua taxa de acertos atual.
            </p>
          </div>

          {!selectedConcursoId || selectedConcursoId === 'all' ? (
            <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 p-6 rounded-2xl flex gap-4 items-center">
              <Info className="text-amber-500 shrink-0" size={24} />
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                Selecione um curso na barra lateral para criar um cronograma.
              </p>
            </div>
          ) : (
            <div className="space-y-8">
              {activeConcurso?.targetDate ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-6 rounded-2xl flex gap-4 items-center">
                  <CalendarIcon className="text-emerald-500 shrink-0" size={24} />
                  <div>
                    <h5 className="font-bold text-emerald-800 dark:text-emerald-300 text-sm">Data Limite Definida Pela Prova</h5>
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
                      O cronograma terminará exatamente no dia anterior à prova do seu concurso ({new Date(`${activeConcurso.targetDate.split('T')[0]}T12:00:00`).toLocaleDateString('pt-BR')}).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 p-6 rounded-2xl flex gap-4 items-center">
                  <Info className="text-amber-500 shrink-0" size={24} />
                  <div>
                    <h5 className="font-bold text-amber-800 dark:text-amber-300 text-sm">Nenhuma Data de Prova Cadastrada</h5>
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium">
                      O cronograma usará a duração padrão abaixo. Você pode cadastrar uma data de prova editando este curso na aba Cursos.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Duration (Only show if targetDate is not set) */}
                {!activeConcurso?.targetDate && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Duração do Planejamento</label>
                    <select
                      value={durWeeks}
                      onChange={(e) => setDurWeeks(parseInt(e.target.value))}
                      className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value={4}>4 Semanas (1 Mês)</option>
                      <option value={8}>8 Semanas (2 Meses)</option>
                      <option value={12}>12 Semanas (3 Meses)</option>
                      <option value={16}>16 Semanas (4 Meses)</option>
                    </select>
                  </div>
                )}

                {/* Daily hours */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Meta de Horas Diárias</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={dailyHours}
                    onChange={(e) => setDailyHours(Math.max(1, parseInt(e.target.value) || 3))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Subjects Per Day */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Disciplinas por Dia</label>
                  <select
                    value={subjectsPerDay}
                    onChange={(e) => setSubjectsPerDay(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value={1}>1 Disciplina</option>
                    <option value={2}>2 Disciplinas</option>
                    <option value={3}>3 Disciplinas</option>
                    <option value={4}>4 Disciplinas</option>
                  </select>
                </div>

                {/* Topics Per Subject Per Day */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Assuntos por Disciplina por Dia</label>
                  <select
                    value={topicsPerSubjectPerDay}
                    onChange={(e) => setTopicsPerSubjectPerDay(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value={1}>1 Assunto</option>
                    <option value={2}>2 Assuntos</option>
                    <option value={3}>3 Assuntos</option>
                  </select>
                </div>

                {/* Start Date */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Data de Início</label>
                  <input
                    type="date"
                    value={startDateStr}
                    onChange={(e) => setStartDateStr(e.target.value)}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Frequência dos Simulados */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Frequência dos Simulados</label>
                  <select
                    value={simuladoIntervalDays}
                    onChange={(e) => setSimuladoIntervalDays(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value={7}>A cada 7 dias (Semanal)</option>
                    <option value={14}>A cada 14 dias (Quinzenal)</option>
                    <option value={21}>A cada 21 dias (Três semanas)</option>
                    <option value={30}>A cada 30 dias (Mensal)</option>
                  </select>
                </div>

                {/* Limite de Questões por Simulado */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Limite de Questões por Simulado</label>
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={simuladoQuestionsLimit}
                    onChange={(e) => setSimuladoQuestionsLimit(Math.max(10, parseInt(e.target.value) || 60))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* 2.3.2 Aviso de Priorização */}
                <div className="md:col-span-2 bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50 p-4 rounded-2xl flex items-start gap-3 text-indigo-900 dark:text-indigo-200 text-xs shadow-xs">
                  <Info size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-black uppercase tracking-wider block text-[10px] text-indigo-500 dark:text-indigo-400">Critérios de Priorização do Cronograma</span>
                    <p className="mt-0.5 leading-relaxed font-medium">
                      A priorização dos assuntos e disciplinas no cronograma segue os critérios definidos na guia <strong className="font-bold underline">Análise Estatística</strong> e as revisões definidas na guia <strong className="font-bold underline">Disciplinas</strong>.
                    </p>
                  </div>
                </div>

                {/* Weekdays */}
                <div className="md:col-span-2">
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-3">Dias Disponíveis para Estudo</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {WEEKDAYS.map(day => {
                      const isActive = activeDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() => {
                            if (isActive) {
                              setActiveDays(activeDays.filter(d => d !== day.id));
                            } else {
                              setActiveDays([...activeDays, day.id]);
                            }
                          }}
                          className={`px-4 py-3 rounded-xl text-xs font-black uppercase tracking-wider border transition-all text-center ${
                            isActive
                              ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm'
                              : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700 text-zinc-555 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-850'
                          }`}
                        >
                          {day.label.split('-')[0]}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-zinc-400 dark:text-zinc-500 font-bold mt-2 flex items-center gap-1.5">
                    <Info size={12} /> Os dias não selecionados serão dedicados a Simulados.
                  </p>
                </div>
              </div>

              <div className="pb-6">{autoUpdatePreference}</div>
              <div className="border-t border-zinc-150 dark:border-zinc-800 pt-8 flex justify-center flex-wrap gap-4">
                <button
                  type="button"
                  onClick={() => handleSavePreferences()}
                  className="bg-white hover:bg-zinc-50 border border-zinc-200 text-zinc-700 font-black uppercase tracking-widest text-xs px-8 py-4 rounded-[2rem] shadow-sm hover:shadow-md transition-all flex items-center gap-2 active:scale-95"
                >
                  <Settings size={14} />
                  Salvar Preferências
                </button>
                
                <button
                  type="button"
                  onClick={async () => {
                    await handleGenerate();
                  }}
                  disabled={isGenerating}
                  className="bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-black uppercase tracking-widest text-xs px-10 py-4 rounded-[2rem] shadow-lg shadow-emerald-500/10 hover:shadow-emerald-500/20 transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  {isGenerating ? 'Gerando Planejamento...' : 'Gerar Cronograma'}
                  <Zap size={14} className="fill-white" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render scheduler dashboard
  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 2.3.2 Aviso de Priorização */}
      <div className="bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-900/60 p-3.5 rounded-2xl flex items-center gap-3 text-indigo-900 dark:text-indigo-200 text-xs shadow-xs">
        <Info size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
        <p className="leading-relaxed font-medium text-[11px]">
          <strong className="font-black uppercase tracking-wider text-[10px] text-indigo-600 dark:text-indigo-400 mr-2">Aviso de Priorização:</strong>
          A priorização dos assuntos e disciplinas no cronograma segue os critérios da guia <strong className="font-bold underline">Análise Estatística</strong> e as revisões definidas na guia <strong className="font-bold underline">Disciplinas</strong>.
        </p>
      </div>

      {/* Top Header controls */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-[2rem] shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl">
            {(['day', 'week', 'month'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all ${
                  viewMode === mode
                    ? 'bg-white dark:bg-zinc-700 text-zinc-800 dark:text-white shadow-sm'
                    : 'text-zinc-450 hover:text-zinc-700 dark:hover:text-zinc-300'
                }`}
              >
                {mode === 'day' ? 'Dia' : mode === 'week' ? 'Semana' : 'Mês'}
              </button>
            ))}
          </div>

        </div>

        {/* Week navigation (or Month/Day navigation depending on mode) */}
        <div className="flex items-center gap-4 self-center sm:self-auto">
          <button
            type="button"
            onClick={handlePrevWeek}
            className="w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <ChevronLeft size={16} />
          </button>
          
          <div className="text-center">
            <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block">Semana {currentWeekNumber}</span>
            <span className="text-sm font-black text-zinc-800 dark:text-white">
              {currentWeekDays[0].toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a {currentWeekDays[6].toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
            </span>
          </div>

          <button
            type="button"
            onClick={handleNextWeek}
            className="w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          <button
            type="button"
            onClick={() => exportToPdf('Cronograma_Inteligente')}
            className="bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-black uppercase tracking-widest p-2 rounded-xl px-3 flex items-center gap-1.5 shadow-sm transition-all"
            title="Exportar tela do Cronograma para PDF"
          >
            <Printer size={14} /> Exportar PDF
          </button>
          <button
            type="button"
            onClick={() => setShowPrefsModal(true)}
            disabled={isGenerating}
            className="text-zinc-500 dark:text-zinc-450 hover:text-emerald-500 transition-colors p-2 text-xs font-black uppercase tracking-widest flex items-center gap-1.5"
            title="Ajustar Preferências de Estudo"
          >
            <Settings size={14} /> Preferências
          </button>
          <button
            type="button"
            onClick={handleRestartCronograma}
            disabled={isGenerating}
            className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-black uppercase tracking-widest text-xs p-2 rounded-xl px-3 flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
            title="Atualizar e recalcular as prioridades do cronograma com base nos critérios mais recentes da Análise Estatística e Disciplinas"
          >
            <RotateCcw size={14} className={isGenerating ? "animate-spin" : ""} /> Atualizar Cronograma
          </button>
          <button
            type="button"
            onClick={handleDisableCronograma}
            disabled={isGenerating}
            className="text-rose-500 hover:text-rose-600 transition-colors p-2 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 border border-rose-500/20 rounded-xl px-3 hover:bg-rose-500/5"
            title="Desativar Cronograma e voltar para a tela inicial de preferências"
          >
            <X size={14} /> Desativar Cronograma
          </button>
        </div>
      </header>

      {/* Main Grid: Left Column (mini calendar & stats), Right Column (schedule cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Left Side: Progress & Month Calendar */}
        <div className="space-y-6 lg:col-span-1">
          {/* Progress Card */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 rounded-[2.5rem] shadow-sm text-center">
            <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 leading-none">Progresso Geral</p>
            <div className="relative w-28 h-28 mx-auto my-5 flex items-center justify-center">
              {/* Circular progress SVG */}
              <svg className="w-full h-full transform -rotate-95" viewBox="0 0 36 36">
                <path
                  className="text-zinc-100 dark:text-zinc-800"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className="text-emerald-500 transition-all duration-500"
                  strokeWidth="3.5"
                  strokeDasharray={`${progressStats.pct}, 100`}
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
              <div className="absolute text-center">
                <span className="text-2xl font-black text-zinc-800 dark:text-white leading-none">{progressStats.pct}%</span>
                <span className="text-[8px] font-bold text-zinc-400 block uppercase tracking-wider mt-1">Concluído</span>
              </div>
            </div>
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              {progressStats.completed} de {progressStats.total} tarefas realizadas.
            </p>
          </div>

          {/* Mini Calendar Card */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 rounded-[2.5rem] shadow-sm">
            <div className="flex justify-between items-center mb-3">
              <span className="text-[10px] font-black uppercase text-zinc-400 tracking-widest">
                {currentMonthDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
              </span>
              <div className="flex gap-1">
                <button type="button" onClick={handlePrevMonth} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                  <ChevronLeft size={14} />
                </button>
                <button type="button" onClick={handleNextMonth} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-1">
              {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((day, i) => (
                <span key={i} className="text-[9px] font-black text-zinc-450 uppercase">{day}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {miniCalendarDays.map((day, i) => {
                if (!day) return <div key={i} className="aspect-square" />;
                const dateStr = day.toISOString().split('T')[0];
                const isSelected = selectedDateStr === dateStr;
                const isCurrentWeekDay = currentWeekDays.some(wDay => wDay.toISOString().split('T')[0] === dateStr);
                const hasActivities = cronogramaStudies.some(s => s.date === dateStr);
                const dayStatus = monthActivitiesSummary[dateStr];
                const isAllDone = dayStatus && dayStatus.done === dayStatus.total;

                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedDateStr(dateStr)}
                    className={`aspect-square rounded-lg text-xs font-bold transition-all relative flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-emerald-500 text-white font-black shadow-sm'
                        : isCurrentWeekDay
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold border border-emerald-500/40'
                          : isAllDone
                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 font-semibold'
                            : hasActivities
                              ? 'bg-zinc-50 dark:bg-zinc-800 text-zinc-800 dark:text-white border border-zinc-200/50 dark:border-zinc-700/50'
                              : 'text-zinc-350 dark:text-zinc-650 hover:bg-zinc-50 dark:hover:bg-zinc-850'
                    }`}
                  >
                    <span>{day.getDate()}</span>
                    {hasActivities && !isSelected && (
                      <span className={`w-1 h-1 rounded-full absolute bottom-1 ${isAllDone ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Side: Task lists depending on viewMode */}
        <div className="lg:col-span-3">
          {viewMode === 'week' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {currentWeekDays.map((day, idx) => {
                const dateStr = day.toISOString().split('T')[0];
                const activities = groupedWeekActivities[dateStr] || [];

                // Calculate stats for header
                const durationTotal = activities.reduce((acc, s) => acc + (s.durationInMinutes || 0), 0);
                const doneTotal = activities.filter(s => s.status === 'realizado').length;
                const totalCount = activities.length;

                const labelFormat = day.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).toUpperCase();
                const isSelected = selectedDateStr === dateStr;

                return (
                  <div
                    key={dateStr}
                    onClick={() => setSelectedDateStr(dateStr)}
                    className={`bg-white dark:bg-zinc-900 border rounded-[2rem] p-5 shadow-sm transition-all flex flex-col min-h-[300px] cursor-pointer ${
                      isSelected
                        ? 'border-emerald-500 ring-2 ring-emerald-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <header className="flex justify-between items-center pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-4 shrink-0">
                      <div>
                        <h4 className="text-xs font-black text-zinc-800 dark:text-white tracking-wide">{labelFormat}</h4>
                        <p className="text-[10px] text-zinc-400 mt-0.5 font-bold font-mono">
                          {durationTotal >= 60 
                            ? `${Math.floor(durationTotal / 60)}h ${durationTotal % 60}m` 
                            : `${durationTotal} min`}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-zinc-50 dark:bg-zinc-850 text-[9px] font-bold text-zinc-500 dark:text-zinc-400 border border-zinc-200/40 dark:border-zinc-700/40">
                        {doneTotal}/{totalCount} feito
                      </span>
                    </header>

                    {/* Scrollable list of activities */}
                    <div className="flex-1 overflow-y-auto space-y-3 max-h-[350px] pr-1 custom-scrollbar">
                      {activities.map(act => {
                        const isDone = act.status === 'realizado';
                        const sub = subjects.find(s => s.id === act.subjectId);
                        const topic = sub?.topics?.find(t => t.id === act.topicId);
                        
                        const taskLinks = getTaskAllLinks(act);
                        const isExpanded = expandedTaskId === act.id;

                        return (
                          <div key={act.id} className="space-y-0">
                            <div
                              style={{ borderLeftColor: getColorHex(sub?.color || 'bg-amber-500') }}
                              onClick={() => toggleExpandTask(act.id)}
                              className={`p-3.5 rounded-2xl border-l-4 bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/50 dark:border-zinc-700/50 flex justify-between items-center transition-all cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800/70 ${
                                isDone ? 'opacity-40 hover:opacity-60' : ''
                              } ${
                                isExpanded ? 'rounded-b-none border-b-0' : ''
                              }`}
                            >
                              <div className="min-w-0 flex-1 pr-3">
                                <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                                  <span className={`inline-block px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${
                                    act.activityType === 'Simulado'
                                      ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/20 dark:text-purple-400'
                                      : act.activityType === 'Leitura'
                                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/20 dark:text-blue-400'
                                        : act.activityType === 'Questões'
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400'
                                          : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-300'
                                  }`}>
                                    {act.activityType}
                                  </span>
                                  {sub && (
                                    <span className="text-[8px] font-black uppercase tracking-widest text-zinc-400 truncate max-w-[100px]">{sub.name}</span>
                                  )}
                                  {taskLinks.length > 0 && (
                                    <span className={`text-[7px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md flex items-center gap-0.5 border ${
                                      isExpanded 
                                        ? 'bg-amber-200 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border-amber-400 dark:border-amber-700'
                                        : 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-300/60 dark:border-amber-800/40'
                                    }`}>
                                      <BookMarked size={7} /> {taskLinks.length} {taskLinks.length === 1 ? 'link' : 'links'}
                                    </span>
                                  )}
                                </div>
                                <h5 className={`text-xs font-black text-zinc-755 dark:text-white leading-tight ${isDone ? 'line-through' : ''}`}>
                                  {topic ? topic.title : act.notes}
                                </h5>
                                <p className="text-[9px] text-zinc-400 font-bold mt-1.5 flex items-center gap-1 font-mono">
                                  <Clock size={9} /> {act.durationInMinutes} min
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isDone) {
                                    onToggleScheduledStudyStatus(act.id);
                                  } else {
                                    handleCompleteClick(act);
                                  }
                                }}
                                className={`shrink-0 transition-colors p-1.5 rounded-full ${
                                  isDone
                                    ? 'text-emerald-500 hover:text-zinc-400 dark:hover:text-zinc-500'
                                    : 'text-zinc-350 hover:text-emerald-500 dark:text-zinc-650'
                                }`}
                              >
                                {isDone ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                              </button>
                            </div>

                            {/* Painel colapsável de links do Caderno de Questões */}
                            {isExpanded && (
                              <div
                                style={{ borderLeftColor: getColorHex(sub?.color || 'bg-amber-500') }}
                                className="border-l-4 border border-t-0 border-amber-300/70 dark:border-amber-800/50 bg-amber-50/90 dark:bg-amber-950/30 rounded-b-2xl px-3 pb-3 pt-2.5 space-y-1.5 animate-in fade-in duration-150"
                              >
                                <p className="text-[8px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                  <BookMarked size={9} /> Caderno de Questões / Links ({taskLinks.length})
                                </p>
                                {taskLinks.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {taskLinks.map((link: string, idx: number) => (
                                      <a
                                        key={idx}
                                        href={link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="px-2.5 py-1 rounded-lg text-[9px] font-bold bg-white dark:bg-zinc-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-all flex items-center gap-1 cursor-pointer border border-amber-300/60 dark:border-amber-700/50 shadow-xs hover:shadow-sm"
                                        title={link}
                                      >
                                        <ExternalLink size={9} /> Link {idx + 1}
                                      </a>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[9px] font-medium text-amber-700/70 dark:text-amber-400/80 italic">
                                    Nenhum link cadastrado ainda no Caderno de Questões para esta disciplina.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {activities.length === 0 && (
                        <div className="flex flex-col items-center justify-center py-10 opacity-30 text-center">
                          <BookOpen size={24} className="text-zinc-400 mb-1" />
                          <p className="text-[10px] font-black uppercase tracking-widest">Sem estudos hoje</p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {viewMode === 'day' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[2.5rem] p-6 shadow-sm space-y-6">
              <header className="flex justify-between items-center pb-4 border-b border-zinc-150 dark:border-zinc-800">
                <div>
                  <h3 className="text-lg font-black text-zinc-800 dark:text-white">
                    {new Date(`${selectedDateStr}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
                  </h3>
                  <p className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 mt-0.5">Atividades de estudo do dia selecionado</p>
                </div>
              </header>

              <div className="space-y-4">
                {activeDayActivities.map(act => {
                  const isDone = act.status === 'realizado';
                  const sub = subjects.find(s => s.id === act.subjectId);
                  const topic = sub?.topics?.find(t => t.id === act.topicId);
                  const isSimulado = act.activityType === 'Simulado';
                  const isRevisao = act.activityType && (act.activityType.toLowerCase().includes('revisão') || act.activityType.toLowerCase().includes('revisao'));
                  const subHex = getColorHex(sub?.color || 'bg-amber-500');

                  const taskLinks = getTaskAllLinks(act);
                  const isExpanded = expandedTaskId === act.id;

                  return (
                    <div key={act.id} id={`task-card-${act.id}`} className="space-y-0">
                      <div
                        style={isRevisao ? { borderColor: subHex || '#f59e0b' } : !isSimulado ? { borderLeftColor: subHex || '#10B981' } : {}}
                        onClick={() => toggleExpandTask(act.id)}
                        className={`p-4 flex justify-between items-start gap-4 transition-all cursor-pointer hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50 ${
                          isSimulado
                            ? 'border-2 border-black dark:border-white animate-pulse bg-transparent shadow-[0_0_12px_rgba(0,0,0,0.25)] dark:shadow-[0_0_14px_rgba(255,255,255,0.45)] text-zinc-950 dark:text-white font-black'
                            : isRevisao
                              ? 'border-2 bg-transparent text-zinc-950 dark:text-white font-black'
                              : 'border-l-4 bg-zinc-50 dark:bg-zinc-800/20 border-zinc-200/50 dark:border-zinc-700/50 text-zinc-800 dark:text-white'
                        } ${
                          isDone ? 'opacity-40' : ''
                        } ${
                          isExpanded ? 'rounded-t-3xl border-b-0' : 'rounded-3xl'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                              act.activityType === 'Simulado'
                                ? 'border border-black dark:border-white text-zinc-950 dark:text-white font-black'
                                : isRevisao
                                  ? 'border border-current text-zinc-950 dark:text-white font-black'
                                  : act.activityType === 'Leitura'
                                    ? 'bg-blue-100 text-blue-755 dark:bg-blue-950/20 dark:text-blue-400'
                                    : act.activityType === 'Questões'
                                      ? 'bg-emerald-100 text-emerald-755 dark:bg-emerald-950/20 dark:text-emerald-400'
                                      : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-300'
                            }`}>
                              {act.activityType}
                            </span>
                            {sub && (
                              <span className="text-[9px] font-black uppercase tracking-wider text-zinc-400">{sub.name}</span>
                            )}
                            {taskLinks.length > 0 && (
                              <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg flex items-center gap-1 border transition-colors ${
                                isExpanded
                                  ? 'bg-amber-200 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border-amber-400 dark:border-amber-700'
                                  : 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200/60 dark:border-amber-800/40'
                              }`}>
                                <BookMarked size={9} />
                                {taskLinks.length} {taskLinks.length === 1 ? 'link' : 'links'}
                              </span>
                            )}
                          </div>
                          <h4 className="text-sm font-black text-zinc-800 dark:text-white leading-tight">{topic ? topic.title : act.notes}</h4>
                          {topic && act.notes && <p className="text-xs text-zinc-400 mt-1 font-semibold">{act.notes}</p>}
                          <p className="text-xs text-zinc-400 font-bold mt-2 flex items-center gap-1 font-mono">
                            <Clock size={11} /> {act.durationInMinutes} minutos
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isDone) {
                              onToggleScheduledStudyStatus(act.id);
                            } else {
                              handleCompleteClick(act);
                            }
                          }}
                          className={`shrink-0 px-4 py-2.5 rounded-2xl border transition-all text-xs font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 ${
                            isDone
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-600 dark:bg-emerald-950/20 dark:border-emerald-900/30'
                              : 'bg-white border-zinc-200 hover:border-emerald-500 hover:text-emerald-500 dark:bg-zinc-800 dark:border-zinc-700 text-zinc-555 dark:text-zinc-400'
                          }`}
                        >
                          {isDone ? (
                            <>
                              <Check size={12} strokeWidth={3} /> Concluído
                            </>
                          ) : (
                            'Marcar feito'
                          )}
                        </button>
                      </div>

                      {/* Painel colapsável de links do Caderno de Questões */}
                      {isExpanded && (
                        <div
                          style={{ borderLeftColor: getColorHex(sub?.color || 'bg-amber-500') }}
                          className="border-l-4 border border-t-0 border-amber-300/70 dark:border-amber-800/50 bg-amber-50/80 dark:bg-amber-950/20 rounded-b-3xl px-5 pb-4 pt-3 space-y-2 animate-in fade-in duration-150"
                        >
                          <p className="text-[9px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <BookMarked size={10} /> Caderno de Questões / Links ({taskLinks.length})
                          </p>
                          {taskLinks.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {taskLinks.map((link: string, idx: number) => (
                                <a
                                  key={idx}
                                  href={link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-zinc-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-all flex items-center gap-1.5 cursor-pointer border border-amber-300/60 dark:border-amber-700/50 shadow-xs hover:shadow-sm"
                                  title={link}
                                >
                                  <ExternalLink size={11} /> Link {idx + 1}
                                </a>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs font-medium text-amber-700/70 dark:text-amber-400/80 italic">
                              Nenhum link cadastrado ainda no Caderno de Questões para esta disciplina.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {activeDayActivities.length === 0 && (
                  <div className="py-20 text-center opacity-30 flex flex-col items-center justify-center gap-3">
                    <BookOpen size={36} className="text-zinc-400" />
                    <p className="font-black uppercase tracking-widest text-xs">Sem tarefas de estudo para este dia</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {viewMode === 'month' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[2.5rem] p-6 shadow-sm overflow-hidden">
              <header className="mb-4">
                <h3 className="text-base font-black text-zinc-800 dark:text-white uppercase tracking-wider">Cronograma do Mês</h3>
              </header>

              <div className="grid grid-cols-7 gap-2">
                {miniCalendarDays.map((day, idx) => {
                  if (!day) return <div key={idx} className="aspect-video bg-zinc-50/20 dark:bg-zinc-850/10 rounded-xl" />;
                  const dateStr = day.toISOString().split('T')[0];
                  const dayAct = cronogramaStudies.filter(s => s.date === dateStr);
                  const isSelected = selectedDateStr === dateStr;

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedDateStr(dateStr);
                        setViewMode('day');
                      }}
                      className={`p-2 rounded-2xl border text-left min-h-[70px] flex flex-col justify-between transition-all ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-50/10 dark:bg-emerald-950/10 ring-1 ring-emerald-500'
                          : 'border-zinc-150 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-zinc-50/30 dark:bg-zinc-800/10'
                      }`}
                    >
                      <span className="text-xs font-bold text-zinc-400">{day.getDate()}</span>
                      
                      <div className="space-y-0.5 w-full">
                        {dayAct.slice(0, 2).map(act => (
                          <div
                            key={act.id}
                            className={`text-[8px] font-black uppercase tracking-wider truncate px-1 rounded-md max-w-full ${
                              act.status === 'realizado'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 line-through opacity-60'
                                : act.activityType === 'Simulado'
                                  ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/20 dark:text-purple-400'
                                  : 'bg-zinc-150 text-zinc-700 dark:bg-zinc-850 dark:text-zinc-300'
                            }`}
                          >
                            {act.activityType}
                          </div>
                        ))}
                        {dayAct.length > 2 && (
                          <div className="text-[7px] font-bold text-zinc-400 text-right">+ {dayAct.length - 2}</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Completion Dialog / Popover Form Modal */}
      {completingTask && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-[2.5rem] p-6 max-w-md w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <h4 className="text-lg font-black text-zinc-800 dark:text-white leading-tight mb-2">Concluir Atividade</h4>
            <p className="text-xs text-zinc-400 font-semibold mb-6">
              Informe os dados reais da sessão para registrar na sua análise estatística.
            </p>

            <div className="space-y-4 mb-8">
              <div>
                <label className="text-[9px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Tempo Gasto (minutos)</label>
                <input
                  type="number"
                  placeholder={`${completingTask.durationInMinutes || 30}`}
                  value={actualDuration}
                  onChange={(e) => setActualDuration(e.target.value)}
                  className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-855 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {(completingTask.activityType === 'Questões' || completingTask.activityType === 'Simulado') && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[9px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Questões Resolvidas</label>
                    <input
                      type="number"
                      placeholder="10"
                      value={actualDone}
                      onChange={(e) => setActualDone(e.target.value)}
                      className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-855 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Respostas Corretas</label>
                    <input
                      type="number"
                      placeholder="7"
                      value={actualCorrect}
                      onChange={(e) => setActualCorrect(e.target.value)}
                      className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-3 rounded-2xl text-sm font-bold text-zinc-855 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}

              {completingTask.activityType && completingTask.activityType.includes('Questões') && (
                <div className="space-y-2 p-4 bg-zinc-50 dark:bg-zinc-800/30 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 mt-4">
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-[9px] font-black uppercase text-zinc-400 tracking-widest">Links do Caderno de Questões</label>
                    <button
                      type="button"
                      onClick={() => setActualLinks([...actualLinks, ''])}
                      className="text-[9px] font-bold text-indigo-500 hover:text-indigo-650 transition-colors flex items-center gap-1 uppercase cursor-pointer"
                    >
                      <Plus size={10} /> Adicionar
                    </button>
                  </div>
                  {actualLinks.map((lnk, idx) => (
                    <div key={idx} className="flex gap-2 items-center">
                      <input
                        type="url"
                        placeholder="https://..."
                        value={lnk}
                        onChange={(e) => {
                          const next = [...actualLinks];
                          next[idx] = e.target.value;
                          setActualLinks(next);
                        }}
                        className="flex-1 bg-white dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-750 px-3 py-2 rounded-xl text-xs font-bold text-zinc-800 dark:text-white focus:outline-none"
                      />
                      {lnk && (
                        <a
                          href={lnk}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition-colors cursor-pointer"
                          title="Testar Link"
                        >
                          <ExternalLink size={12} />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = actualLinks.filter((_, i) => i !== idx);
                          setActualLinks(next);
                        }}
                        className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                  {actualLinks.length === 0 && (
                    <p className="text-[10px] text-zinc-400 italic">Nenhum link adicionado.</p>
                  )}
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setCompletingTask(null)}
                className="flex-1 px-4 py-3 rounded-2xl border border-zinc-200 dark:border-zinc-700 text-xs font-black uppercase tracking-wider text-zinc-555 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={submitCompletion}
                className="flex-1 bg-emerald-500 hover:bg-emerald-600 text-white font-black uppercase tracking-wider text-xs px-4 py-3 rounded-2xl"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {showPrefsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 border border-zinc-200 dark:border-zinc-800 my-8">
            <div className="p-6 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center bg-zinc-50/50 dark:bg-zinc-900/50">
              <h3 className="text-lg font-black text-zinc-850 dark:text-white uppercase tracking-tight flex items-center gap-2">
                <Settings size={18} /> Preferências do Cronograma
              </h3>
              <button
                onClick={() => setShowPrefsModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-all"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto custom-scrollbar">
              {activeConcurso?.targetDate ? (
                <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-4 rounded-xl flex gap-3 items-center">
                  <CalendarIcon className="text-emerald-500 shrink-0" size={20} />
                  <div>
                    <h5 className="font-bold text-emerald-800 dark:text-emerald-300 text-xs">Data Limite Definida Pela Prova</h5>
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5 font-medium">
                      O cronograma terminará exatamente no dia anterior à prova do seu concurso ({new Date(`${activeConcurso.targetDate.split('T')[0]}T12:00:00`).toLocaleDateString('pt-BR')}).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 p-4 rounded-xl flex gap-3 items-center">
                  <Info className="text-amber-500 shrink-0" size={20} />
                  <div>
                    <h5 className="font-bold text-amber-800 dark:text-amber-300 text-xs">Nenhuma Data de Prova Cadastrada</h5>
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5 font-medium">
                      O cronograma usará a duração padrão abaixo. Você pode cadastrar uma data de prova editando este curso na aba Cursos.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!activeConcurso?.targetDate && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Duração do Planejamento</label>
                    <select
                      value={durWeeks}
                      onChange={(e) => setDurWeeks(parseInt(e.target.value))}
                      className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    >
                      <option value={4}>4 Semanas (1 Mês)</option>
                      <option value={8}>8 Semanas (2 Meses)</option>
                      <option value={12}>12 Semanas (3 Meses)</option>
                      <option value={16}>16 Semanas (4 Meses)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Meta de Horas Diárias</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={dailyHours}
                    onChange={(e) => setDailyHours(Math.max(1, parseInt(e.target.value) || 3))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Disciplinas por Dia</label>
                  <select
                    value={subjectsPerDay}
                    onChange={(e) => setSubjectsPerDay(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value={1}>1 Disciplina</option>
                    <option value={2}>2 Disciplinas</option>
                    <option value={3}>3 Disciplinas</option>
                    <option value={4}>4 Disciplinas</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Assuntos por Disciplina por Dia</label>
                  <select
                    value={topicsPerSubjectPerDay}
                    onChange={(e) => setTopicsPerSubjectPerDay(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value={1}>1 Assunto</option>
                    <option value={2}>2 Assuntos</option>
                    <option value={3}>3 Assuntos</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Data de Início</label>
                  <input
                    type="date"
                    value={startDateStr}
                    onChange={(e) => setStartDateStr(e.target.value)}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {/* Frequência dos Simulados */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Frequência dos Simulados</label>
                  <select
                    value={simuladoIntervalDays}
                    onChange={(e) => setSimuladoIntervalDays(parseInt(e.target.value))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value={7}>A cada 7 dias (Semanal)</option>
                    <option value={14}>A cada 14 dias (Quinzenal)</option>
                    <option value={21}>A cada 21 dias (Três semanas)</option>
                    <option value={30}>A cada 30 dias (Mensal)</option>
                  </select>
                </div>

                {/* Limite de Questões por Simulado */}
                <div>
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-1.5">Limite de Questões por Simulado</label>
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={simuladoQuestionsLimit}
                    onChange={(e) => setSimuladoQuestionsLimit(Math.max(10, parseInt(e.target.value) || 60))}
                    className="w-full bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 rounded-xl text-sm font-bold text-zinc-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {/* 2.3.2 Aviso de Priorização */}
                <div className="sm:col-span-2 bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50 p-3.5 rounded-xl flex items-start gap-2.5 text-indigo-900 dark:text-indigo-200 text-xs shadow-xs">
                  <Info size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-black uppercase tracking-wider block text-[9px] text-indigo-500 dark:text-indigo-400">Critérios de Priorização do Cronograma</span>
                    <p className="mt-0.5 leading-relaxed font-medium text-[11px]">
                      A priorização dos assuntos e disciplinas no cronograma segue os critérios definidos na guia <strong className="font-bold underline">Análise Estatística</strong> e as revisões definidas na guia <strong className="font-bold underline">Disciplinas</strong>.
                    </p>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[10px] font-black uppercase text-zinc-400 tracking-widest block mb-2">Dias Disponíveis para Estudo</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {WEEKDAYS.map(day => {
                      const isActive = activeDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() => {
                            if (isActive) {
                              setActiveDays(activeDays.filter(d => d !== day.id));
                            } else {
                              setActiveDays([...activeDays, day.id]);
                            }
                          }}
                          className={`px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all text-center ${
                            isActive
                              ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm'
                              : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-850'
                          }`}
                        >
                          {day.label.split('-')[0]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 pb-4">{autoUpdatePreference}</div>
            <div className="p-6 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row gap-3 bg-zinc-50/50 dark:bg-zinc-900/50">
              <button
                type="button"
                onClick={() => {
                  handleSavePreferences();
                  setShowPrefsModal(false);
                }}
                className="flex-1 py-3 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-black uppercase tracking-widest text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center justify-center gap-1.5"
              >
                Salvar Preferências
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (await handleGenerate()) setShowPrefsModal(false);
                }}
                disabled={isGenerating}
                className="flex-1 bg-emerald-500 hover:bg-emerald-600 active:scale-[0.98] text-white font-black uppercase tracking-widest text-xs py-3 rounded-xl shadow-lg shadow-emerald-500/10 hover:shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isGenerating ? 'Gerando...' : 'Salvar e Gerar'}
                <Zap size={12} className="fill-white" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CronogramaView;
