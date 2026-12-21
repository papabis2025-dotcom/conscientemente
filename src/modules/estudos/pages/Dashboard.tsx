
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  LabelList
} from 'recharts';
import { Eye, EyeOff, X, Trophy, Maximize2, Clock, Target, BookOpen, Check, AlertTriangle, AlertCircle, Calendar, FileText, Compass, Award, GraduationCap, ChevronDown, Layers } from 'lucide-react';

import { Subject, StudySession, Concurso, Simulado, ScheduledStudy } from '../types';
import { getColorHex } from '../utils/colors';
import { flashcardsApi } from '../services/flashcards/api';
import { Flashcard, FlashcardDeck } from '../types/flashcards';
import { computeFlashcardDashboardAnalytics, FlashcardReviewLogLite } from '../utils/flashcardDashboardAnalytics';

const EDUCATION_LEVEL_OPTIONS = [
  { value: 'all', label: 'Todos os Níveis' },
  { value: 'Ensino Fundamental', label: 'Ensino Fundamental' },
  { value: 'Ensino Médio', label: 'Ensino Médio' },
  { value: 'Ensino Técnico', label: 'Ensino Técnico' },
  { value: 'Ensino Superior', label: 'Ensino Superior' },
  { value: 'Pós-Graduação', label: 'Pós-Graduação' },
  { value: 'Mestrado / Doutorado', label: 'Mestrado / Doutorado' }
];

interface DashboardProps {
  subjects: Subject[];
  sessions: StudySession[];
  simulados: Simulado[];
  activeConcurso?: Concurso;
  selectedConcursoId: string | 'all';
  concursos: Concurso[];
  theme?: 'light' | 'dark';

  onAddSession?: (session: StudySession) => void;
  globalDailyGoal?: number;
  // Timer Props
  timeLeft?: number;
  isActive?: boolean;
  isAlarmPlaying?: boolean;
  onStartTimer?: (minutes: number) => void;
  onPauseTimer?: () => void;
  onResumeTimer?: () => void;
  onResetTimer?: () => void;
  onStopAlarm?: () => void;
  studyTasks?: { id: string, subjectId: string, subjectName: string, done: boolean, date: string }[];
  onUpdateTasks?: (tasks: { id: string, subjectId: string, subjectName: string, topicId?: string, topicName?: string, done: boolean, date: string }[]) => void;
  scheduledStudies?: ScheduledStudy[];
  onToggleReorderMode?: (isReorder: boolean) => void;
  onNavigateTab?: (tab: string) => void;
}

const parseNotesGroup = (notes?: string) => {
  let currentNotes = notes || '';
  let groupId: string | null = null;

  const groupMatch = currentNotes.match(/^\[groupId:([^\]]+)\](.*)/s);
  if (groupMatch) {
    groupId = groupMatch[1];
    currentNotes = groupMatch[2].trim();
  }

  const tagMatch = currentNotes.match(/^(#[A-Za-z0-9_]+)(?:\s*-\s*|\s+)(.*)/s) || currentNotes.match(/^(#[A-Za-z0-9_]+)$/s);
  let cleanNotes = currentNotes;
  if (tagMatch) {
    cleanNotes = (tagMatch[2] || '').trim();
  }

  return { groupId, cleanNotes };
};

interface WidgetState {
  id: string;
  title: string;
  isVisible: boolean;
  size: 'normal' | 'wide' | 'full';
}

const DEFAULT_WIDGETS: WidgetState[] = [
  { id: 'general_stats', title: 'Desempenho Geral', isVisible: true, size: 'wide' },
  { id: 'study_frequency', title: 'Disciplina e Assunto', isVisible: true, size: 'normal' },
  { id: 'flashcards_overview', title: 'Flashcards', isVisible: true, size: 'normal' },
  { id: 'weekly_chart', title: 'Volume de Estudo', isVisible: true, size: 'wide' },
  { id: 'general_summary', title: 'Resumo geral', isVisible: true, size: 'normal' },
  { id: 'unified_subject_analysis', title: 'Análise por Disciplina', isVisible: true, size: 'normal' },
];

const getAcronym = (name: string) => {
  if (!name) return '??';
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) {
    return words.filter(w => w.length > 2).map(w => w[0]).join('').toUpperCase();
  }
  return name.substring(0, 4).toUpperCase();
};
const getPerformanceColor = (percentage: number) => {
  if (percentage < 50) return 'text-red-500';
  if (percentage < 75) return 'text-amber-500';
  return 'text-emerald-500';
};

const getPerformanceColorHex = (percentage: number) => {
  if (percentage < 50) return '#ef4444';
  if (percentage < 75) return '#f59e0b';
  return '#10b981';
};

const MonochromaticGradientProgress: React.FC<{
  percentage: number;
  gradientClass?: string;
}> = ({
  percentage,
  gradientClass = 'bg-gradient-to-r from-indigo-300 via-indigo-500 to-indigo-700 dark:from-indigo-600 dark:via-indigo-400 dark:to-indigo-300',
}) => {
  const clampedPercent = Math.min(100, Math.max(0, percentage));

  return (
    <div
      className="flex-1 h-2.5 mx-1.5 min-w-0 rounded-full bg-zinc-200/85 dark:bg-zinc-800 overflow-hidden shadow-inner"
      title={`${percentage}% concluído`}
      role="progressbar"
      aria-valuenow={percentage}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full transition-all duration-700 ease-out ${gradientClass}`}
        style={{ width: `${clampedPercent}%` }}
      />
    </div>
  );
};

const Dashboard: React.FC<DashboardProps> = ({
  subjects,
  sessions,
  simulados,
  activeConcurso,
  selectedConcursoId,
  concursos,
  theme = 'light',
  onToggleReorderMode,
  onAddSession,
  globalDailyGoal,
  // Timer Props
  timeLeft, isActive, isAlarmPlaying,
  onStartTimer, onPauseTimer, onResumeTimer, onResetTimer, onStopAlarm,
  studyTasks = [],
  onUpdateTasks,
  scheduledStudies = [],
  onNavigateTab
}) => {
  const [flashcardStats, setFlashcardStats] = useState<{
    due: number;
    learning: number;
    newCards: number;
    total: number;
    reviewedToday: number;
  } | null>(null);

  const [flashcardAnalyticsRaw, setFlashcardAnalyticsRaw] = useState<{
    logs: FlashcardReviewLogLite[];
    cards: Flashcard[];
    decks: FlashcardDeck[];
  }>({ logs: [], cards: [], decks: [] });

  useEffect(() => {
    let isMounted = true;
    Promise.allSettled([
      flashcardsApi.queue.getStudyQueue(),
      flashcardsApi.stats.getSummary(),
      flashcardsApi.stats.getDashboardReviewAnalytics()
    ]).then(([queueRes, summaryRes, analyticsRes]) => {
      if (!isMounted) return;
      if (queueRes.status === 'fulfilled' && summaryRes.status === 'fulfilled') {
        const queue = queueRes.value;
        const summary = summaryRes.value;
        setFlashcardStats({
          due: queue.counts.review + queue.counts.overdue,
          learning: queue.counts.learning,
          newCards: queue.counts.newCards,
          total: queue.counts.total,
          reviewedToday: summary.reviewedToday
        });
      }
      if (analyticsRes.status === 'fulfilled') {
        setFlashcardAnalyticsRaw(analyticsRes.value);
      }
    });
    return () => { isMounted = false; };
  }, []);

  const [widgets, setWidgets] = useState<WidgetState[]>(() => {
    const saved = localStorage.getItem('cp_dashboard_layout_v20');
    if (!saved) return DEFAULT_WIDGETS;
    try {
      const parsed: WidgetState[] = JSON.parse(saved);
      // Migração: substituir study_tasks por flashcards_overview no mesmo lugar
      const migrated = parsed.map(w => {
        if (w.id === 'study_tasks') {
          return { id: 'flashcards_overview', title: 'Flashcards', isVisible: true, size: 'normal' as const };
        }
        if (w.id === 'activity_calendar') {
          return { ...w, id: 'general_summary', title: 'Resumo geral', size: 'normal' as const };
        }
        if (w.id === 'general_summary') {
          return { ...w, size: 'normal' as const };
        }
        if (w.id === 'flashcards_overview') {
          return { ...w, title: 'Flashcards' };
        }
        return w;
      });

      // Deduplicar widgets por id, preservando a primeira ocorrência
      const seen = new Set<string>();
      const filtered = migrated.filter(w => {
        if (w.id === 'study_tasks') return false;
        if (seen.has(w.id)) return false;
        seen.add(w.id);
        return true;
      });

      if (!seen.has('flashcards_overview')) {
        // Inserir flashcards_overview logo após study_frequency (índice 2)
        const freqIndex = filtered.findIndex(w => w.id === 'study_frequency');
        const insertIndex = freqIndex !== -1 ? freqIndex + 1 : 2;
        filtered.splice(insertIndex, 0, { id: 'flashcards_overview', title: 'Flashcards', isVisible: true, size: 'normal' });
      }

      return filtered;
    } catch {
      return DEFAULT_WIDGETS;
    }
  });
  const [draggedWidgetIndex, setDraggedWidgetIndex] = useState<number | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [showWidgetManager, setShowWidgetManager] = useState(false);
  const [fullscreenWidgetId, setFullscreenWidgetId] = useState<string | null>(null);
  const [dashboardPeriod, setDashboardPeriod] = useState<'semana' | 'mes' | 'ano' | 'sempre'>(() => {
    return (localStorage.getItem('cp_studies_dashboard_period') as any) || 'mes';
  });

  const [selectedEducationLevel, setSelectedEducationLevel] = useState<string>(() => {
    return localStorage.getItem('cp_dashboard_education_level') || 'all';
  });

  const [showEducationDropdown, setShowEducationDropdown] = useState(false);
  const educationDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (educationDropdownRef.current && !educationDropdownRef.current.contains(e.target as Node)) {
        setShowEducationDropdown(false);
      }
    };
    if (showEducationDropdown) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [showEducationDropdown]);

  const handleEducationLevelChange = (level: string) => {
    setSelectedEducationLevel(level);
    localStorage.setItem('cp_dashboard_education_level', level);
  };

  useEffect(() => {
    localStorage.setItem('cp_studies_dashboard_period', dashboardPeriod);
  }, [dashboardPeriod]);
  const [activeWeeklyTab, setActiveWeeklyTab] = useState<'hours' | 'questions' | 'desempenho' | 'flashcards'>('hours');
  const [activeAnalysisTab, setActiveAnalysisTab] = useState<'questions' | 'time' | 'performance' | 'flashcards'>('questions');

  const isDarkMode = theme === 'dark';
  const chartTextColor = isDarkMode ? '#94a3b8' : '#64748b';

  useEffect(() => { localStorage.setItem('cp_dashboard_layout_v20', JSON.stringify(widgets)); }, [widgets]);

  const handleDragStart = (index: number) => {
    setDraggedWidgetIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedWidgetIndex === null || draggedWidgetIndex === index) return;

    const newWidgets = [...widgets];
    const draggedItem = newWidgets[draggedWidgetIndex];
    newWidgets.splice(draggedWidgetIndex, 1);
    newWidgets.splice(index, 0, draggedItem);

    setWidgets(newWidgets);
    setDraggedWidgetIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedWidgetIndex(null);
  };

  const cycleSize = (id: string) => {
    if (id === 'general_summary') return;
    setWidgets(prev => prev.map(w => {
      if (w.id === id) {
        const sizes: WidgetState['size'][] = ['normal', 'wide', 'full'];
        const nextIdx = (sizes.indexOf(w.size) + 1) % sizes.length;
        return { ...w, size: sizes[nextIdx] };
      }
      return w;
    }));
  };

  // A session is a simulado session only if it explicitly says so via its own flags.
  // Do NOT cross-reference scheduledStudies by ID — both session and scheduledStudy
  // share the same ID in this app, so st.id === session.id would wrongly filter
  // out normal study sessions.
  const isSimuladoSession = (session: any): boolean =>
    !!(session.isSimulado || session.activityType === 'Simulado');

  // Convert UTC timestamp to local YYYY-MM-DD string to avoid timezone bugs
  // where a session done at 22:00 local time becomes "tomorrow" in UTC.
  const getLocalSessionDate = (dateStr?: string): string => {
    if (!dateStr) return '';
    return dateStr.split('T')[0];
  };

  const getLocalDateStr = (d: Date): string => {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Lista de concursos filtrados pela escolaridade quando na Visão Global
  const globalConcursos = useMemo(() => {
    if (selectedEducationLevel === 'all') return concursos;
    return concursos.filter(c => c.educationLevel === selectedEducationLevel);
  }, [concursos, selectedEducationLevel]);

  // Build a set of subject IDs for the selected concurso/edital.
  const allSubjectIds = useMemo(() => {
    const ids = new Set<string>();
    if (selectedConcursoId === 'all') {
      globalConcursos.forEach(c => (c.subjects || []).forEach(s => ids.add(s.id)));
    } else {
      const activeC = concursos.find(c => c.id === selectedConcursoId);
      if (activeC) {
        (activeC.subjects || []).forEach(s => ids.add(s.id));
      }
    }
    // Also include the currently filtered subjects
    subjects.forEach(s => ids.add(s.id));
    return ids;
  }, [globalConcursos, concursos, subjects, selectedConcursoId]);

  // Filter sessions relevant to the weekly chart (all subjects, including simulados)
  const relevantSessions = useMemo(() => {
    return sessions.filter(s => allSubjectIds.has(s.subjectId));
  }, [sessions, allSubjectIds]);

  const targetStartDate = useMemo(() => {
    if (selectedConcursoId === 'all') {
      const validDates = globalConcursos
        .map(c => c.startDate ? new Date(c.startDate).getTime() : 0)
        .filter(t => t > 0);
      if (validDates.length > 0) {
        return new Date(Math.min(...validDates));
      }
    } else {
      const activeC = concursos.find(c => c.id === selectedConcursoId);
      if (activeC && activeC.startDate) {
        const t = new Date(activeC.startDate).getTime();
        if (!isNaN(t)) {
          return new Date(t);
        }
      }
    }
    // Fallback: 30 days before today
    const fallback = new Date();
    fallback.setDate(fallback.getDate() - 30);
    return fallback;
  }, [concursos, selectedConcursoId]);

  const chartStartDate = useMemo(() => {
    const d = new Date(targetStartDate);
    d.setDate(d.getDate() - 30);
    d.setHours(0, 0, 0, 0);
    return d;
  }, [targetStartDate]);

  const filteredSessions = useMemo(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    return relevantSessions.filter(s => {
      const sDateStr = getLocalSessionDate(s.date);
      if (!sDateStr) return false;

      if (dashboardPeriod === 'semana') {
        const start = new Date(today);
        start.setDate(today.getDate() - 6);
        start.setHours(0, 0, 0, 0);
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate >= start && sDateStr <= todayStr;
      } else if (dashboardPeriod === 'mes') {
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate.getFullYear() === today.getFullYear() && sessionDate.getMonth() === today.getMonth();
      } else if (dashboardPeriod === 'ano') {
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate.getFullYear() === today.getFullYear();
      } else {
        // sempre
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate >= chartStartDate;
      }
    });
  }, [relevantSessions, dashboardPeriod, chartStartDate]);

  const filteredSimulados = useMemo(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    return simulados.filter(s => {
      if (selectedConcursoId !== 'all') {
        const activeC = concursos.find(c => c.id === selectedConcursoId);
        if (activeC) {
          const subjectIds = (activeC.subjects || []).map(sub => sub.id);
          const hasRelevantSubject = s.results.some(r => subjectIds.includes(r.subjectId));
          if (!hasRelevantSubject && s.results.length > 0) return false;
        }
      } else if (selectedEducationLevel !== 'all') {
        const activeSubjectIds = new Set(globalConcursos.flatMap(c => (c.subjects || []).map(sub => sub.id)));
        const hasRelevantSubject = s.results.some(r => activeSubjectIds.has(r.subjectId));
        if (!hasRelevantSubject && s.results.length > 0) return false;
      }

      const sDateStr = getLocalSessionDate(s.date);
      if (!sDateStr) return false;

      if (dashboardPeriod === 'semana') {
        const start = new Date(today);
        start.setDate(today.getDate() - 6);
        start.setHours(0, 0, 0, 0);
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate >= start && sDateStr <= todayStr;
      } else if (dashboardPeriod === 'mes') {
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate.getFullYear() === today.getFullYear() && sessionDate.getMonth() === today.getMonth();
      } else if (dashboardPeriod === 'ano') {
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate.getFullYear() === today.getFullYear();
      } else {
        // sempre
        const sessionDate = new Date(sDateStr + 'T12:00:00');
        return sessionDate >= chartStartDate;
      }
    });
  }, [simulados, dashboardPeriod, selectedConcursoId, concursos, globalConcursos, selectedEducationLevel, chartStartDate]);

  const subjectStats = useMemo(() => {
    const stats: Record<string, { done: number, correct: number, minutes: number, name: string, colorClass: string }> = {};

    subjects.forEach(s => {
      if (!stats[s.name]) {
        stats[s.name] = { done: 0, correct: 0, minutes: 0, name: s.name, colorClass: s.color };
      }
    });

    filteredSessions.forEach(session => {
      const sub = subjects.find(s => s.id === session.subjectId);
      if (sub && stats[sub.name]) {
        stats[sub.name].done += (session.questionsDone || 0);
        stats[sub.name].correct += (session.questionsCorrect || 0);
        stats[sub.name].minutes += (session.durationInMinutes || 0);
      }
    });

    filteredSimulados.forEach(sim => {
      (sim.results || []).forEach(res => {
        const sub = subjects.find(s => s.id === res.subjectId);
        if (sub && stats[sub.name]) {
          stats[sub.name].done += (res.done || 0);
          stats[sub.name].correct += (res.correct || 0);
        }
      });
      // Não computa o tempo de simulados no widget de análise estatística / disciplina, conforme regra
    });

    const list = Object.values(stats)
      .map(s => ({
        ...s,
        accuracy: s.done > 0 ? Math.min(100, Math.round((s.correct / s.done) * 100)) : 0,
        hours: parseFloat((s.minutes / 60).toFixed(2)),
        hexColor: getColorHex(s.colorClass),
        acronym: getAcronym(s.name),
        wrong: s.done - s.correct
      }));

    return {
      all: list,
      questionsData: list.filter(s => s.done > 0).sort((a, b) => b.done - a.done),
      timeData: list.filter(s => s.minutes > 0).sort((a, b) => b.minutes - a.minutes),
      performanceData: list.filter(s => s.done > 0).sort((a, b) => b.accuracy - a.accuracy),
      best: [...list].filter(s => s.done > 0).sort((a, b) => b.accuracy - a.accuracy)[0] || null,
      worst: list.filter(s => s.done > 0).length > 0 ? [...list].filter(s => s.done > 0).sort((a, b) => a.accuracy - b.accuracy)[0] : null
    };
  }, [filteredSessions, filteredSimulados, subjects]);

  const CustomXAxisTick = useCallback((props: any) => {
    const { x, y, payload } = props;
    const subject = subjectStats.all.find(s => s.acronym === payload.value);
    const fullName = subject ? subject.name : payload.value;
    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={0}
          dy={10}
          textAnchor="middle"
          fontSize={10}
          fontWeight={'var(--font-weight-semibold)'}
          fill={chartTextColor}
          style={{ cursor: 'help' }}
        >
          {payload.value}
          <title>{fullName}</title>
        </text>
      </g>
    );
  }, [subjectStats.all, chartTextColor]);

  const topicStats = useMemo(() => {
    const stats: Record<string, { done: number, correct: number, title: string, subjectName: string }> = {};

    filteredSessions.forEach(session => {
      if (!session.topicId) return;

      const sub = subjects.find(s => s.id === session.subjectId);
      if (!sub) return;

      const topic = sub.topics?.find(t => t.id === session.topicId);
      if (!topic) return;

      const key = `${session.subjectId}_${session.topicId}`;
      if (!stats[key]) {
        stats[key] = {
          done: 0,
          correct: 0,
          title: topic.title,
          subjectName: sub.name
        };
      }
      stats[key].done += (session.questionsDone || 0);
      stats[key].correct += (session.questionsCorrect || 0);
    });

    const list = Object.values(stats)
      .filter(t => t.done > 0)
      .map(t => ({
        ...t,
        accuracy: Math.min(100, Math.round((t.correct / t.done) * 100))
      }));

    const sorted = [...list].sort((a, b) => b.accuracy - a.accuracy);
    const best = sorted[0] || null;
    const worst = sorted.length > 0 ? sorted[sorted.length - 1] : null;

    return { best, worst };
  }, [filteredSessions, subjects]);

  const progress = useMemo(() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const sessionsDone = sessions
      .filter(s => getLocalSessionDate(s.date) === todayStr && s.questionsDone !== undefined)
      .reduce((acc, s) => acc + (Number(s.questionsDone) || 0), 0);
    const simuladosDone = simulados
      .filter(s => getLocalSessionDate(s.date) === todayStr)
      .reduce((acc, s) => acc + (s.results || []).reduce((a, r) => a + (r.done || 0), 0), 0);
    const done = sessionsDone + simuladosDone;
    return { total: done, goal: globalDailyGoal || 20 };
  }, [sessions, simulados, globalDailyGoal]);

  const progressEdital = useMemo(() => {
    if (!activeConcurso) return 0;
    const completedCount = activeConcurso.subjects.reduce((acc, s) => {
      return acc + s.topics.filter(t => {
        const hasBeenStudied = (sessions || []).some(session => session.subjectId === s.id && session.topicId === t.id);
        if (hasBeenStudied) return true;

        const reviews = (scheduledStudies || []).filter(sched =>
          sched.subjectId === s.id &&
          sched.topicId === t.id &&
          sched.activityType && (
            sched.activityType.toLowerCase().includes('revisão') ||
            sched.activityType.toLowerCase().includes('revisao')
          )
        );
        if (reviews.length === 0) {
          return t.isCompleted;
        }
        return reviews.every(r => r.status === 'realizado');
      }).length;
    }, 0);
    const totalCount = activeConcurso.subjects.reduce((acc, s) => acc + s.topics.length, 0);
    return totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  }, [activeConcurso, sessions, scheduledStudies]);

  const progressGlobal = useMemo(() => {
    const list = selectedEducationLevel === 'all'
      ? concursos
      : concursos.filter(c => c.educationLevel === selectedEducationLevel);

    let completed = 0;
    let total = 0;
    list.forEach(c => {
      (c.subjects || []).forEach(s => {
        total += (s.topics || []).length;
        completed += (s.topics || []).filter(t => {
          const hasBeenStudied = (sessions || []).some(session => session.subjectId === s.id && session.topicId === t.id);
          if (hasBeenStudied) return true;

          const reviews = (scheduledStudies || []).filter(sched =>
            sched.subjectId === s.id &&
            sched.topicId === t.id &&
            sched.activityType && (
              sched.activityType.toLowerCase().includes('revisão') ||
              sched.activityType.toLowerCase().includes('revisao')
            )
          );
          if (reviews.length === 0) {
            return t.isCompleted;
          }
          return reviews.every(r => r.status === 'realizado');
        }).length;
      });
    });
    return total > 0 ? Math.round((completed / total) * 100) : 0;
  }, [concursos, selectedEducationLevel, sessions, scheduledStudies]);

  const { weeklyData, weeklyQuestionsData, weeklyAccuracyData } = useMemo(() => {
    const today = new Date();

    if (dashboardPeriod === 'semana') {
      // Weekly view: Rolling last 7 days
      const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

      const dataMap: { n: string; h: number; q: number; correct: number; done: number; dateStr: string }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        dataMap.push({
          n: days[d.getDay()],
          h: 0,
          q: 0,
          correct: 0,
          done: 0,
          dateStr: dStr
        });
      }

      relevantSessions.forEach(s => {
        if (isSimuladoSession(s)) return;
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const match = dataMap.find(d => d.dateStr === sDateStr);
        if (match) {
          match.h += (Number(s.durationInMinutes) || 0) / 60;
          match.q += (Number(s.questionsDone) || 0);
          match.correct += (Number(s.questionsCorrect) || 0);
          match.done += (Number(s.questionsDone) || 0);
        }
      });

      filteredSimulados.forEach(s => {
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const match = dataMap.find(d => d.dateStr === sDateStr);
        if (match) {
          const simDone = (s.results || []).reduce((a, r) => a + r.done, 0);
          const simCorrect = (s.results || []).reduce((a, r) => a + r.correct, 0);
          match.h += (Number(s.durationInMinutes) || 0) / 60;
          match.q += simDone;
          match.correct += simCorrect;
          match.done += simDone;
        }
      });

      const finalData = dataMap.map(d => ({
        ...d,
        h: parseFloat(d.h.toFixed(2)),
        acc: d.done > 0 ? Math.min(100, Math.round((d.correct / d.done) * 100)) : 0
      }));
      return { weeklyData: finalData, weeklyQuestionsData: finalData, weeklyAccuracyData: finalData };
    }

    else if (dashboardPeriod === 'mes') {
      // Monthly view: Weeks of current month
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);

      // Calculate number of weeks in month
      const firstDayOfWeek = startOfMonth.getDay();
      const daysInMonth = endOfMonth.getDate();
      const weeksInMonth = Math.ceil((daysInMonth + firstDayOfWeek) / 7);

      const dataMap = Array.from({ length: weeksInMonth }, (_, i) => ({
        n: `Sem ${i + 1}`,
        h: 0,
        q: 0,
        correct: 0,
        done: 0
      }));

      relevantSessions.forEach(s => {
        if (isSimuladoSession(s)) return;
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth, sDay] = sDateStr.split('-').map(Number);

        if (sYear === today.getFullYear() && sMonth - 1 === today.getMonth()) {
          const weekIndex = Math.floor((sDay - 1 + firstDayOfWeek) / 7);
          if (weekIndex < weeksInMonth) {
            dataMap[weekIndex].h += (Number(s.durationInMinutes) || 0) / 60;
            dataMap[weekIndex].q += (Number(s.questionsDone) || 0);
            dataMap[weekIndex].correct += (Number(s.questionsCorrect) || 0);
            dataMap[weekIndex].done += (Number(s.questionsDone) || 0);
          }
        }
      });

      filteredSimulados.forEach(s => {
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth, sDay] = sDateStr.split('-').map(Number);

        if (sYear === today.getFullYear() && sMonth - 1 === today.getMonth()) {
          const weekIndex = Math.floor((sDay - 1 + firstDayOfWeek) / 7);
          if (weekIndex < weeksInMonth) {
            const simDone = (s.results || []).reduce((a, r) => a + r.done, 0);
            const simCorrect = (s.results || []).reduce((a, r) => a + r.correct, 0);
            dataMap[weekIndex].h += (Number(s.durationInMinutes) || 0) / 60;
            dataMap[weekIndex].q += simDone;
            dataMap[weekIndex].correct += simCorrect;
            dataMap[weekIndex].done += simDone;
          }
        }
      });

      const finalData = dataMap.map(d => ({
        ...d,
        h: parseFloat(d.h.toFixed(2)),
        acc: d.done > 0 ? Math.min(100, Math.round((d.correct / d.done) * 100)) : 0
      }));
      return { weeklyData: finalData, weeklyQuestionsData: finalData, weeklyAccuracyData: finalData };
    }

    else if (dashboardPeriod === 'ano') {
      // Annual view: Months of current year
      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const dataMap = months.map(month => ({ n: month, h: 0, q: 0, correct: 0, done: 0 }));
      const currentYear = today.getFullYear();

      relevantSessions.forEach(s => {
        if (isSimuladoSession(s)) return;
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth] = sDateStr.split('-').map(Number);

        if (sYear === currentYear) {
          const monthIdx = sMonth - 1;
          dataMap[monthIdx].h += (Number(s.durationInMinutes) || 0) / 60;
          dataMap[monthIdx].q += (Number(s.questionsDone) || 0);
          dataMap[monthIdx].correct += (Number(s.questionsCorrect) || 0);
          dataMap[monthIdx].done += (Number(s.questionsDone) || 0);
        }
      });

      filteredSimulados.forEach(s => {
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth] = sDateStr.split('-').map(Number);

        if (sYear === currentYear) {
          const monthIdx = sMonth - 1;
          const simDone = (s.results || []).reduce((a, r) => a + r.done, 0);
          const simCorrect = (s.results || []).reduce((a, r) => a + r.correct, 0);
          dataMap[monthIdx].h += (Number(s.durationInMinutes) || 0) / 60;
          dataMap[monthIdx].q += simDone;
          dataMap[monthIdx].correct += simCorrect;
          dataMap[monthIdx].done += simDone;
        }
      });

      const finalData = dataMap.map(d => ({
        ...d,
        h: parseFloat(d.h.toFixed(2)),
        acc: d.done > 0 ? Math.min(100, Math.round((d.correct / d.done) * 100)) : 0
      }));
      return { weeklyData: finalData, weeklyQuestionsData: finalData, weeklyAccuracyData: finalData };
    }

    else {
      // Sempre view: month-by-month from chartStartDate to today
      const dataMap: { n: string; h: number; q: number; correct: number; done: number; year: number; month: number }[] = [];
      const today = new Date();

      let current = new Date(chartStartDate.getFullYear(), chartStartDate.getMonth(), 1);
      let loopLimit = 0;
      while (current <= today && loopLimit < 120) {
        loopLimit++;
        const mIdx = current.getMonth();
        const yVal = current.getFullYear();
        const label = `${String(mIdx + 1).padStart(2, '0')}/${String(yVal).slice(-2)}`;

        dataMap.push({
          n: label,
          h: 0,
          q: 0,
          correct: 0,
          done: 0,
          year: yVal,
          month: mIdx
        });

        current.setMonth(current.getMonth() + 1);
      }

      relevantSessions.forEach(s => {
        if (isSimuladoSession(s)) return;
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth] = sDateStr.split('-').map(Number);
        const sMonthIdx = sMonth - 1;

        const match = dataMap.find(d => d.year === sYear && d.month === sMonthIdx);
        if (match) {
          match.h += (Number(s.durationInMinutes) || 0) / 60;
          match.q += (Number(s.questionsDone) || 0);
          match.correct += (Number(s.questionsCorrect) || 0);
          match.done += (Number(s.questionsDone) || 0);
        }
      });

      filteredSimulados.forEach(s => {
        const sDateStr = getLocalSessionDate(s.date);
        if (!sDateStr) return;
        const [sYear, sMonth] = sDateStr.split('-').map(Number);
        const sMonthIdx = sMonth - 1;

        const match = dataMap.find(d => d.year === sYear && d.month === sMonthIdx);
        if (match) {
          const simDone = (s.results || []).reduce((a, r) => a + r.done, 0);
          const simCorrect = (s.results || []).reduce((a, r) => a + r.correct, 0);
          match.h += (Number(s.durationInMinutes) || 0) / 60;
          match.q += simDone;
          match.correct += simCorrect;
          match.done += simDone;
        }
      });

      const finalData = dataMap.map(d => ({
        ...d,
        h: parseFloat(d.h.toFixed(2)),
        acc: d.done > 0 ? Math.min(100, Math.round((d.correct / d.done) * 100)) : 0
      }));
      return { weeklyData: finalData, weeklyQuestionsData: finalData, weeklyAccuracyData: finalData };
    }
  }, [relevantSessions, filteredSimulados, dashboardPeriod, chartStartDate]);

  const flashcardAnalytics = useMemo(() => {
    const knownMap = new Map<string, Subject>();
    concursos.forEach(c => (c.subjects || []).forEach(s => knownMap.set(s.id, s)));
    subjects.forEach(s => knownMap.set(s.id, s));

    return computeFlashcardDashboardAnalytics({
      logs: flashcardAnalyticsRaw.logs,
      cards: flashcardAnalyticsRaw.cards,
      decks: flashcardAnalyticsRaw.decks,
      allKnownSubjects: Array.from(knownMap.values()),
      allowedSubjectIds: allSubjectIds,
      filterByConcurso: selectedConcursoId !== 'all' || selectedEducationLevel !== 'all',
      selectedConcursoId,
      period: dashboardPeriod,
      chartStartDate,
    });
  }, [
    flashcardAnalyticsRaw,
    concursos,
    subjects,
    allSubjectIds,
    selectedConcursoId,
    selectedEducationLevel,
    dashboardPeriod,
    chartStartDate,
  ]);

  const frequencyData = useMemo(() => {
    // Determine current streak
    const uniqueDays = new Set(relevantSessions.map(s => getLocalSessionDate(s.date)).filter(Boolean));
    const sortedDates = Array.from(uniqueDays).sort() as string[];

    let streak = 0;
    let currentStreak = 0;

    // Calculate streak
    for (let i = 0; i < sortedDates.length; i++) {
      const d = new Date(sortedDates[i]);
      // Normalize time to noon to avoid DST issues
      d.setHours(12, 0, 0, 0);

      const prev = i > 0 ? new Date(sortedDates[i - 1]) : null;
      if (prev) prev.setHours(12, 0, 0, 0);

      if (prev) {
        const diffDays = Math.round((d.getTime() - prev.getTime()) / (1000 * 3600 * 24));
        if (diffDays === 1) {
          currentStreak++;
        } else if (diffDays > 1) {
          currentStreak = 1;
        }
      } else {
        currentStreak = 1;
      }
    }

    const today = new Date();
    const todayStr = getLocalDateStr(today);
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yestStr = getLocalDateStr(yest);

    // If analyzed up to today/yesterday, that's the active streak
    if (uniqueDays.has(todayStr) || uniqueDays.has(yestStr)) {
      streak = currentStreak;
    } else {
      // Streak broken
      streak = 0;
    }

    // Calculate days studied in last 7 days
    let last7DaysCount = 0;
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      if (uniqueDays.has(getLocalDateStr(d))) last7DaysCount++;
    }

    return { streak, last7DaysCount };
  }, [relevantSessions]);

  const renderWidgetContent = (id: string, widgetSize: WidgetState['size'] = 'normal') => {
    switch (id) {
      case 'general_stats':
        const sessionsDone = filteredSessions.filter(s => !isSimuladoSession(s)).reduce((acc, s) => acc + (s.questionsDone || 0), 0);
        const sessionsCorrect = filteredSessions.filter(s => !isSimuladoSession(s)).reduce((acc, s) => acc + (s.questionsCorrect || 0), 0);
        const sessionAccuracy = sessionsDone > 0 ? Math.min(100, Math.round((sessionsCorrect / sessionsDone) * 100)) : 0;

        const simDone = filteredSimulados.reduce((acc, s) => acc + (s.results || []).reduce((a, r) => a + r.done, 0), 0);
        const simCorrect = filteredSimulados.reduce((acc, s) => acc + (s.results || []).reduce((a, r) => a + r.correct, 0), 0);
        const simAccuracy = simDone > 0 ? Math.min(100, Math.round((simCorrect / simDone) * 100)) : 0;

        const fcDone = flashcardAnalytics.summary.total;
        const fcCorrect = flashcardAnalytics.summary.correct;
        const fcAccuracy = flashcardAnalytics.summary.accuracy;
        const fcColorHex = getPerformanceColorHex(fcAccuracy);

        const generalDone = sessionsDone + simDone + fcDone;
        const generalCorrect = sessionsCorrect + simCorrect + fcCorrect;
        const globalAccuracy = generalDone > 0 ? Math.min(100, Math.round((generalCorrect / generalDone) * 100)) : 0;

        const sessionColorHex = getPerformanceColorHex(sessionAccuracy);
        const globalColorHex = getPerformanceColorHex(globalAccuracy);
        const simColorHex = getPerformanceColorHex(simAccuracy);

        return (
          <div className="w-full h-full grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 py-0.5 items-stretch min-h-0">
            {/* Geral (Destaque - primeira posição, inclui Questões + Simulados + Flashcards) */}
            <div
              className="flex flex-col items-center justify-between py-2 px-2 rounded-xl bg-gradient-to-b from-indigo-50/90 via-indigo-50/40 to-white dark:from-indigo-950/50 dark:via-indigo-950/25 dark:to-zinc-900/60 border border-indigo-300/90 dark:border-indigo-600/60 ring-1 ring-indigo-500/20 shadow-md shadow-indigo-500/10 transition-all hover:border-indigo-400 dark:hover:border-indigo-500"
              title="Desempenho geral consolidado: Questões + Simulados + Flashcards"
            >
              <div className="flex items-center gap-1.5 shrink-0 px-2.5 py-0.5 rounded-full bg-indigo-600 dark:bg-indigo-500 shadow-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                <span className="text-2xs font-black uppercase tracking-wider text-white">
                  Geral
                </span>
              </div>

              <div className="relative w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] shrink-0 my-auto flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="8"
                    fill="transparent"
                    className="text-indigo-200/70 dark:text-indigo-900/50"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="8"
                    fill="transparent"
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * globalAccuracy) / 100}
                    className="transition-all duration-1000 ease-out"
                    strokeLinecap="round"
                    style={{ color: globalColorHex }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-base sm:text-lg font-black leading-none text-zinc-900 dark:text-white tracking-tight" style={{ color: globalColorHex }}>
                    {globalAccuracy}%
                  </span>
                  <span className="text-2xs font-bold text-indigo-600/70 dark:text-indigo-300/80 mt-0.5">
                    {generalCorrect}/{generalDone}
                  </span>
                </div>
              </div>

              <span className="text-2xs font-extrabold uppercase tracking-wide text-indigo-600/80 dark:text-indigo-400/90 truncate shrink-0">
                {generalDone > 0 ? `${generalDone} no total` : 'Sem dados'}
              </span>
            </div>

            {/* Questões */}
            <div className="flex flex-col items-center justify-between py-2 px-2 rounded-xl bg-zinc-50/70 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800/60 transition-all hover:border-zinc-300 dark:hover:border-zinc-700/80">
              <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-white/80 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-700/60 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: sessionColorHex }} />
                <span className="text-2xs sm:text-2xs font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                  Questões
                </span>
              </div>

              <div className="relative w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] shrink-0 my-auto flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    className="text-zinc-200/70 dark:text-zinc-700/50"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * sessionAccuracy) / 100}
                    className="transition-all duration-1000 ease-out"
                    strokeLinecap="round"
                    style={{ color: sessionColorHex }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-base sm:text-lg font-black leading-none text-zinc-900 dark:text-white tracking-tight" style={{ color: sessionColorHex }}>
                    {sessionAccuracy}%
                  </span>
                  <span className="text-2xs sm:text-2xs font-bold text-zinc-400 dark:text-zinc-500 mt-0.5">
                    {sessionsCorrect}/{sessionsDone}
                  </span>
                </div>
              </div>

              <span className="text-2xs font-extrabold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 truncate shrink-0">
                {sessionsDone > 0 ? `${sessionsDone} resolvidas` : 'Sem dados'}
              </span>
            </div>

            {/* Simulados */}
            <div className="flex flex-col items-center justify-between py-2 px-2 rounded-xl bg-zinc-50/70 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800/60 transition-all hover:border-zinc-300 dark:hover:border-zinc-700/80">
              <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-white/80 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-700/60 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: simColorHex }} />
                <span className="text-2xs sm:text-2xs font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                  Simulados
                </span>
              </div>

              <div className="relative w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] shrink-0 my-auto flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    className="text-zinc-200/70 dark:text-zinc-700/50"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * simAccuracy) / 100}
                    className="transition-all duration-1000 ease-out"
                    strokeLinecap="round"
                    style={{ color: simColorHex }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-base sm:text-lg font-black leading-none text-zinc-900 dark:text-white tracking-tight" style={{ color: simColorHex }}>
                    {simAccuracy}%
                  </span>
                  <span className="text-2xs sm:text-2xs font-bold text-zinc-400 dark:text-zinc-500 mt-0.5">
                    {simCorrect}/{simDone}
                  </span>
                </div>
              </div>

              <span className="text-2xs font-extrabold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 truncate shrink-0">
                {simDone > 0 ? `${simDone} questões` : 'Sem dados'}
              </span>
            </div>

            {/* Flashcards */}
            <div
              className="flex flex-col items-center justify-between py-2 px-2 rounded-xl bg-zinc-50/70 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800/60 transition-all hover:border-zinc-300 dark:hover:border-zinc-700/80"
              title="Desempenho em Flashcards: Bom e Fácil contam como acertos; Difícil e Novamente como erros"
            >
              <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-white/80 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-700/60 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: fcColorHex }} />
                <span className="text-2xs sm:text-2xs font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                  Flashcards
                </span>
              </div>

              <div className="relative w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] shrink-0 my-auto flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    className="text-zinc-200/70 dark:text-zinc-700/50"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="40"
                    stroke="currentColor"
                    strokeWidth="7"
                    fill="transparent"
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * fcAccuracy) / 100}
                    className="transition-all duration-1000 ease-out"
                    strokeLinecap="round"
                    style={{ color: fcColorHex }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-base sm:text-lg font-black leading-none text-zinc-900 dark:text-white tracking-tight" style={{ color: fcColorHex }}>
                    {fcAccuracy}%
                  </span>
                  <span className="text-2xs sm:text-2xs font-bold text-zinc-400 dark:text-zinc-500 mt-0.5">
                    {fcCorrect}/{fcDone}
                  </span>
                </div>
              </div>

              <span className="text-2xs font-extrabold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 truncate shrink-0">
                {fcDone > 0 ? `${fcDone} revisões` : 'Sem dados'}
              </span>
            </div>
          </div>
        );
      case 'study_frequency':
        const bestSub = subjectStats.best;
        const worstSub = subjectStats.worst;
        const bestTop = topicStats.best;
        const worstTop = topicStats.worst;

        if (!bestSub && !bestTop) {
          return (
            <div className="flex flex-col items-center justify-center h-full opacity-60 space-y-2 py-4">
              <div className="text-zinc-500 animate-pulse"><BookOpen className="w-6 h-6" /></div>
              <p className="text-2xs font-bold text-zinc-400 dark:text-zinc-500 text-center uppercase tracking-wide">
                Nenhuma disciplina ou assunto estudado ainda.
              </p>
            </div>
          );
        }

        return (
          <div className="grid grid-cols-2 gap-2.5 h-full py-0.5 min-h-0">
            {/* Melhor Desempenho */}
            <div className="flex flex-col gap-1.5 min-h-0">
              <div className="flex items-center justify-center gap-1.5 py-1 px-2.5 rounded-full bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/25 shrink-0 mx-auto w-full text-center">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="text-2xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 text-center">
                  Melhor Desempenho
                </span>
              </div>

              <div className="flex flex-col gap-1.5 flex-1 min-h-0 justify-between">
                {bestSub ? (
                  <div className="bg-emerald-50/30 dark:bg-emerald-950/15 border border-emerald-150/70 dark:border-emerald-900/30 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px] transition-all hover:bg-emerald-50/50 dark:hover:bg-emerald-950/25">
                    <span className="text-2xs font-black uppercase tracking-widest text-emerald-600/80 dark:text-emerald-400/80 leading-none text-center">
                      Disciplina
                    </span>
                    <h5 className="text-2xs font-black text-zinc-800 dark:text-zinc-100 truncate w-full mt-1 leading-tight text-center px-1" title={bestSub.name}>
                      {bestSub.name}
                    </h5>
                    <span className="text-2xs font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 dark:bg-emerald-500/20 px-2 py-0.5 rounded-full mt-1 text-center">
                      {bestSub.accuracy}% acerto
                    </span>
                  </div>
                ) : (
                  <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px]">
                    <span className="text-2xs font-bold uppercase tracking-wider text-zinc-400 text-center">Disciplina</span>
                    <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold mt-0.5 text-center">Sem dados</span>
                  </div>
                )}

                {bestTop ? (
                  <div className="bg-emerald-50/30 dark:bg-emerald-950/15 border border-emerald-150/70 dark:border-emerald-900/30 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px] transition-all hover:bg-emerald-50/50 dark:hover:bg-emerald-950/25">
                    <span className="text-2xs font-black uppercase tracking-widest text-emerald-600/80 dark:text-emerald-400/80 leading-none text-center">
                      Assunto
                    </span>
                    <h5 className="text-2xs font-black text-zinc-800 dark:text-zinc-100 truncate w-full mt-1 leading-tight text-center px-1" title={bestTop.title}>
                      {bestTop.title}
                    </h5>
                    <p className="text-2xs text-zinc-400 dark:text-zinc-500 truncate w-full leading-none mt-0.5 text-center px-1">
                      {bestTop.subjectName}
                    </p>
                    <span className="text-2xs font-black text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 dark:bg-emerald-500/20 px-2 py-0.5 rounded-full mt-1 text-center">
                      {bestTop.accuracy}% acerto
                    </span>
                  </div>
                ) : (
                  <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px]">
                    <span className="text-2xs font-bold uppercase tracking-wider text-zinc-400 text-center">Assunto</span>
                    <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold mt-0.5 text-center">Sem dados</span>
                  </div>
                )}
              </div>
            </div>

            {/* Pior Desempenho / Atenção */}
            <div className="flex flex-col gap-1.5 min-h-0">
              <div className="flex items-center justify-center gap-1.5 py-1 px-2.5 rounded-full bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/25 shrink-0 mx-auto w-full text-center">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                <span className="text-2xs font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 text-center">
                  Requer Atenção (Pior)
                </span>
              </div>

              <div className="flex flex-col gap-1.5 flex-1 min-h-0 justify-between">
                {worstSub ? (
                  <div className="bg-rose-50/30 dark:bg-rose-950/15 border border-rose-150/70 dark:border-rose-900/30 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px] transition-all hover:bg-rose-50/50 dark:hover:bg-rose-950/25">
                    <span className="text-2xs font-black uppercase tracking-widest text-rose-600/80 dark:text-rose-400/80 leading-none text-center">
                      Disciplina
                    </span>
                    <h5 className="text-2xs font-black text-zinc-800 dark:text-zinc-100 truncate w-full mt-1 leading-tight text-center px-1" title={worstSub.name}>
                      {worstSub.name}
                    </h5>
                    <span className="text-2xs font-black text-rose-600 dark:text-rose-400 bg-rose-500/15 dark:bg-rose-500/20 px-2 py-0.5 rounded-full mt-1 text-center">
                      {worstSub.accuracy}% acerto
                    </span>
                  </div>
                ) : (
                  <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px]">
                    <span className="text-2xs font-bold uppercase tracking-wider text-zinc-400 text-center">Disciplina</span>
                    <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold mt-0.5 text-center">Sem dados</span>
                  </div>
                )}

                {worstTop ? (
                  <div className="bg-rose-50/30 dark:bg-rose-950/15 border border-rose-150/70 dark:border-rose-900/30 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px] transition-all hover:bg-rose-50/50 dark:hover:bg-rose-950/25">
                    <span className="text-2xs font-black uppercase tracking-widest text-rose-600/80 dark:text-rose-400/80 leading-none text-center">
                      Assunto
                    </span>
                    <h5 className="text-2xs font-black text-zinc-800 dark:text-zinc-100 truncate w-full mt-1 leading-tight text-center px-1" title={worstTop.title}>
                      {worstTop.title}
                    </h5>
                    <p className="text-2xs text-zinc-400 dark:text-zinc-500 truncate w-full leading-none mt-0.5 text-center px-1">
                      {worstTop.subjectName}
                    </p>
                    <span className="text-2xs font-black text-rose-600 dark:text-rose-400 bg-rose-500/15 dark:bg-rose-500/20 px-2 py-0.5 rounded-full mt-1 text-center">
                      {worstTop.accuracy}% acerto
                    </span>
                  </div>
                ) : (
                  <div className="border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl p-2 flex flex-col items-center justify-center text-center flex-1 min-h-[46px]">
                    <span className="text-2xs font-bold uppercase tracking-wider text-zinc-400 text-center">Assunto</span>
                    <span className="text-2xs text-zinc-400 dark:text-zinc-500 font-semibold mt-0.5 text-center">Sem dados</span>
                  </div>
                )}
              </div>
            </div>
          </div>
              );
      case 'weekly_chart':
        return (
          <div className="flex flex-col h-full">
            {/* Controls Row - mesmo layout de abas da guia Finanças */}
            <div className="flex items-center justify-between mb-2.5 shrink-0 flex-wrap gap-1.5">
              <div className="flex bg-zinc-100 dark:bg-zinc-900 rounded-lg p-0.5">
                <button
                  onClick={() => setActiveWeeklyTab('hours')}
                  className={`px-2 py-1 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${activeWeeklyTab === 'hours' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
                >
                  Tempo
                </button>
                <button
                  onClick={() => setActiveWeeklyTab('questions')}
                  className={`px-2 py-1 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${activeWeeklyTab === 'questions' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
                >
                  Questões
                </button>
                <button
                  onClick={() => setActiveWeeklyTab('desempenho')}
                  className={`px-2 py-1 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${activeWeeklyTab === 'desempenho' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
                >
                  Desempenho
                </button>
                <button
                  onClick={() => setActiveWeeklyTab('flashcards')}
                  className={`px-2 py-1 text-2xs font-black uppercase tracking-wider rounded-md transition-colors ${activeWeeklyTab === 'flashcards' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
                >
                  Flashcards
                </button>
              </div>
              {/* Indicador de fonte de dados */}
              {activeWeeklyTab === 'hours' && (
                <span className="text-2xs font-bold text-zinc-400 dark:text-zinc-500 bg-zinc-100 dark:bg-zinc-800/60 px-1.5 py-0.5 rounded-md" title="Tempo de simulados não é computado nesta visão — apenas sessões de estudo">
                  apenas estudo
                </span>
              )}
              {(activeWeeklyTab === 'questions' || activeWeeklyTab === 'desempenho') && (
                <span className="text-2xs font-bold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/20 px-1.5 py-0.5 rounded-md border border-purple-200/50 dark:border-purple-800/50" title="Questões e acertos de simulados são incluídos nesta visão">
                  incl. simulados
                </span>
              )}
              {activeWeeklyTab === 'flashcards' && (
                <span className="text-2xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/20 px-1.5 py-0.5 rounded-md border border-indigo-200/50 dark:border-indigo-800/50" title="Quantidade de flashcards revisados no período">
                  revisões
                </span>
              )}
            </div>

            <div className="flex-1 w-full min-h-0">
              {activeWeeklyTab === 'hours' ? (
                weeklyData.some(d => d.h > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weeklyData} margin={{ top: 20, right: 10, bottom: 10, left: 0 }}>
                      <defs>
                        <linearGradient id="colorH" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="n" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'var(--font-weight-semibold)', fill: chartTextColor }} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} />
                      <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }} formatter={(val: any) => `${val}h`} />
                      <Area type="monotone" dataKey="h" stroke="#3b82f6" fill="url(#colorH)" strokeWidth={3}>
                        <LabelList
                          dataKey="h"
                          position="top"
                          offset={8}
                          formatter={(val: any) => (Number(val) > 0 ? `${val}h` : '')}
                          fill={isDarkMode ? '#93c5fd' : '#2563eb'}
                          style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Area>
                    </AreaChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem dados de tempo</div>
              ) : activeWeeklyTab === 'questions' ? (
                weeklyQuestionsData.some(d => d.q > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weeklyQuestionsData} margin={{ top: 20, right: 10, bottom: 10, left: 0 }}>
                      <defs>
                        <linearGradient id="colorQ" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="n" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'var(--font-weight-semibold)', fill: chartTextColor }} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} />
                      <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }} formatter={(val: any) => `${val} q`} />
                      <Area type="monotone" dataKey="q" stroke="#a855f7" fill="url(#colorQ)" strokeWidth={3}>
                        <LabelList
                          dataKey="q"
                          position="top"
                          offset={8}
                          formatter={(val: any) => (Number(val) > 0 ? `${val}` : '')}
                          fill={isDarkMode ? '#c084fc' : '#7e22ce'}
                          style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Area>
                    </AreaChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem questões feitas</div>
              ) : activeWeeklyTab === 'flashcards' ? (
                flashcardAnalytics.volumeData.some(d => d.count > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={flashcardAnalytics.volumeData} margin={{ top: 20, right: 10, bottom: 10, left: 0 }}>
                      <defs>
                        <linearGradient id="colorFc" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366f1" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="n" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'var(--font-weight-semibold)', fill: chartTextColor }} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                        formatter={(val: any, _name: any, item: any) => {
                          const p = item?.payload;
                          if (p) return [`${val} (${p.correct} acertos • ${p.wrong} erros)`, 'Flashcards'];
                          return [`${val}`, 'Flashcards'];
                        }}
                      />
                      <Area type="monotone" dataKey="count" stroke="#6366f1" fill="url(#colorFc)" strokeWidth={3}>
                        <LabelList
                          dataKey="count"
                          position="top"
                          offset={8}
                          formatter={(val: any) => (Number(val) > 0 ? `${val}` : '')}
                          fill={isDarkMode ? '#a5b4fc' : '#4f46e5'}
                          style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Area>
                    </AreaChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Nenhum flashcard revisado neste período</div>
              ) : (
                weeklyAccuracyData.some(d => d.acc > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weeklyAccuracyData} margin={{ top: 20, right: 10, bottom: 10, left: 0 }}>
                      <defs>
                        <linearGradient id="colorAcc" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="n" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'var(--font-weight-semibold)', fill: chartTextColor }} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} domain={[0, 100]} />
                      <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }} formatter={(val: any) => `${val}%`} />
                      <Area type="monotone" dataKey="acc" stroke="#10b981" fill="url(#colorAcc)" strokeWidth={3}>
                        <LabelList
                          dataKey="acc"
                          position="top"
                          offset={8}
                          formatter={(val: any, entry: any) => {
                            const payload = entry?.payload || {};
                            if (payload.done > 0) return `${val}%`;
                            return Number(val) > 0 ? `${val}%` : '';
                          }}
                          fill={isDarkMode ? '#6ee7b7' : '#059669'}
                          style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Area>
                    </AreaChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem dados de desempenho</div>
              )}
            </div>
          </div>
        );
      case 'general_summary': {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        // a) Dias que faltam para a prova
        let daysUntilExam: number | null = null;
        let isExamPast = false;
        if (activeConcurso?.targetDate) {
          const examDate = new Date(activeConcurso.targetDate);
          examDate.setHours(0, 0, 0, 0);
          const diffMs = examDate.getTime() - today.getTime();
          const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
          if (diffDays >= 0) {
            daysUntilExam = diffDays;
          } else {
            daysUntilExam = Math.abs(diffDays);
            isExamPast = true;
          }
        }

        // b) Dias que já passaram desde o início do curso
        let daysSinceStart: number | null = null;
        if (activeConcurso?.startDate) {
          const startDate = new Date(activeConcurso.startDate);
          startDate.setHours(0, 0, 0, 0);
          const diffMs = today.getTime() - startDate.getTime();
          daysSinceStart = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
        }

        // c) Quantidade de disciplinas
        const subjectsCount = activeConcurso?.subjects?.length ?? subjects?.length ?? 0;

        // d) Quantidade de assuntos
        const topicsCount = (activeConcurso?.subjects || subjects || []).reduce((acc, sub) => {
          return acc + (sub.topics?.length || 0);
        }, 0);

        // e) Tempo total de estudo (filtrando para o concurso ativo se selecionado)
        const relevantSessions = sessions.filter(s => {
          if (!activeConcurso) return true;
          return (activeConcurso.subjects || []).some(sub => sub.id === s.subjectId);
        });
        const totalMinutesStudied = relevantSessions.reduce((acc, s) => acc + (s.durationInMinutes || 0), 0);
        const hoursStudied = Math.floor(totalMinutesStudied / 60);
        const minsStudied = totalMinutesStudied % 60;
        const formattedTotalTime = hoursStudied > 0 ? `${hoursStudied}h ${minsStudied}min` : `${minsStudied}min`;

        return (
          <div className="flex flex-col h-full justify-between gap-1.5 py-0.5">
            {/* Item 1: Prova */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <Target size={13} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-none">
                    {isExamPast ? 'Prova Realizada' : 'Dias p/ Prova'}
                  </p>
                  <p className="text-2xs font-medium text-zinc-400 dark:text-zinc-500 truncate mt-0.5 leading-none">
                    {activeConcurso?.targetDate ? new Date(activeConcurso.targetDate).toLocaleDateString('pt-BR') : 'Data não definida'}
                  </p>
                </div>
              </div>
              <span className="text-sm font-black text-zinc-800 dark:text-zinc-100 shrink-0 ml-2">
                {daysUntilExam !== null ? `${daysUntilExam}d` : '—'}
              </span>
            </div>

            {/* Item 2: Dias de Curso */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <Calendar size={13} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-none">
                    Dias de Curso
                  </p>
                  <p className="text-2xs font-medium text-zinc-400 dark:text-zinc-500 truncate mt-0.5 leading-none">
                    {activeConcurso?.startDate ? `Desde ${new Date(activeConcurso.startDate).toLocaleDateString('pt-BR')}` : 'Início'}
                  </p>
                </div>
              </div>
              <span className="text-sm font-black text-zinc-800 dark:text-zinc-100 shrink-0 ml-2">
                {daysSinceStart !== null ? `${daysSinceStart}d` : '—'}
              </span>
            </div>

            {/* Item 3 e 4: Disciplinas e Assuntos Lado a Lado */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex items-center gap-2 p-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <BookOpen size={12} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-none">Disciplinas</p>
                  <p className="text-xs font-black text-zinc-800 dark:text-zinc-100 mt-0.5 leading-none">{subjectsCount}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 p-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <FileText size={12} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-none">Assuntos</p>
                  <p className="text-xs font-black text-zinc-800 dark:text-zinc-100 mt-0.5 leading-none">{topicsCount}</p>
                </div>
              </div>
            </div>

            {/* Item 5: Tempo Total de Estudo */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/60 dark:border-zinc-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                  <Clock size={13} strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 leading-none">
                    Tempo de Estudo
                  </p>
                  <p className="text-2xs font-medium text-zinc-400 dark:text-zinc-500 truncate mt-0.5 leading-none">
                    {relevantSessions.length} sessões realizadas
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-zinc-800 dark:text-zinc-100 shrink-0 ml-2">
                {formattedTotalTime}
              </span>
            </div>
          </div>
        );
      }

      case 'unified_subject_analysis':
        return (
          <div className="flex flex-col h-full">
            {/* Header / Tabs - mesmo layout de abas da guia Finanças */}
            <div className="flex items-center gap-0.5 mb-2.5 bg-zinc-100 dark:bg-zinc-900 p-0.5 rounded-lg shrink-0">
              <button
                onClick={() => setActiveAnalysisTab('questions')}
                className={`flex-1 py-1 px-2 rounded-md text-2xs font-black uppercase tracking-wider transition-colors ${activeAnalysisTab === 'questions' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                Questões
              </button>
              <button
                onClick={() => setActiveAnalysisTab('time')}
                className={`flex-1 py-1 px-2 rounded-md text-2xs font-black uppercase tracking-wider transition-colors ${activeAnalysisTab === 'time' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                Tempo
              </button>
              <button
                onClick={() => setActiveAnalysisTab('performance')}
                className={`flex-1 py-1 px-2 rounded-md text-2xs font-black uppercase tracking-wider transition-colors ${activeAnalysisTab === 'performance' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                Desempenho
              </button>
              <button
                onClick={() => setActiveAnalysisTab('flashcards')}
                className={`flex-1 py-1 px-2 rounded-md text-2xs font-black uppercase tracking-wider transition-colors ${activeAnalysisTab === 'flashcards' ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                Flashcards
              </button>
            </div>

            {/* Content Area */}
            <div className="flex-1 min-h-0 w-full">
              {activeAnalysisTab === 'questions' && (
                subjectStats.questionsData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectStats.questionsData} margin={{ top: 5, right: 0, bottom: 10, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="acronym" axisLine={false} tickLine={false} tick={CustomXAxisTick} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} domain={[0, 'auto']} allowDataOverflow={false} padding={{ top: 20 }} />
                      <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff' }} />
                      <Bar dataKey="correct" stackId="a" name="Acertos" radius={[0, 0, 0, 0]} barSize={35} animationDuration={500}>
                        {subjectStats.questionsData.map((entry, index) => <Cell key={index} fill={entry.hexColor} />)}
                      </Bar>
                      <Bar dataKey="wrong" stackId="a" name="Erros" radius={[6, 6, 0, 0]} barSize={35} animationDuration={500}>
                        {subjectStats.questionsData.map((entry, index) => <Cell key={index} fill={entry.hexColor} fillOpacity={0.22} />)}
                        <LabelList
                          dataKey="done"
                          position="top"
                          offset={5}
                          content={(props: any) => {
                            const { x, y, width, index } = props;
                            const entry = subjectStats.questionsData[index];
                            if (!entry) return null;
                            return (
                              <text
                                x={x + width / 2}
                                y={y - 6}
                                fill={isDarkMode ? '#94a3b8' : '#64748b'}
                                textAnchor="middle"
                                style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                              >
                                {`${entry.correct}/${entry.done}`}
                              </text>
                            );
                          }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem questões resolvidas</div>
              )}

              {activeAnalysisTab === 'time' && (
                subjectStats.timeData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectStats.timeData} margin={{ top: 5, right: 0, bottom: 10, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="acronym" axisLine={false} tickLine={false} tick={CustomXAxisTick} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} domain={[0, 'auto']} allowDataOverflow={false} padding={{ top: 20 }} />
                      <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff' }} />
                      <Bar dataKey="hours" radius={[6, 6, 0, 0]} barSize={35} animationDuration={500}>
                        {subjectStats.timeData.map((entry, index) => <Cell key={index} fill={entry.hexColor} />)}
                        <LabelList
                          dataKey="hours"
                          position="top"
                          offset={5}
                          formatter={(val: number) => `${val}h`}
                          fill={isDarkMode ? '#94a3b8' : '#64748b'}
                          style={{ fontSize: '11px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem dados de tempo</div>
              )}

              {activeAnalysisTab === 'performance' && (
                subjectStats.performanceData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectStats.performanceData} margin={{ top: 5, right: 0, bottom: 10, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="acronym" axisLine={false} tickLine={false} tick={CustomXAxisTick} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} domain={[0, 100]} padding={{ top: 20 }} />
                      <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff' }} />
                      <Bar dataKey="accuracy" radius={[6, 6, 0, 0]} barSize={35} animationDuration={500}>
                        {subjectStats.performanceData.map((entry, index) => (
                          <Cell key={index} fill={entry.hexColor} />
                        ))}
                        <LabelList
                          dataKey="accuracy"
                          position="top"
                          offset={5}
                          formatter={(val: number) => `${val}%`}
                          fill={isDarkMode ? '#94a3b8' : '#64748b'}
                          style={{ fontSize: '11px', fontWeight: 'var(--font-weight-bold)' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : <div className="h-full flex items-center justify-center text-xs text-zinc-400">Sem dados de desempenho</div>
              )}

              {activeAnalysisTab === 'flashcards' && (() => {
                const fcChartData = [...flashcardAnalytics.subjectAccuracyData]
                  .sort((a, b) => b.total - a.total || b.accuracy - a.accuracy)
                  .map(item => ({
                    ...item,
                    hexColor: getColorHex(item.colorClass),
                    acronym: getAcronym(item.name),
                  }));

                return fcChartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fcChartData} margin={{ top: 5, right: 0, bottom: 10, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} strokeOpacity={0.1} />
                      <XAxis dataKey="acronym" axisLine={false} tickLine={false} tick={CustomXAxisTick} />
                      <YAxis width={30} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: chartTextColor }} domain={[0, 'auto']} allowDataOverflow={false} padding={{ top: 20 }} allowDecimals={false} />
                      <Tooltip
                        cursor={{ fill: 'transparent' }}
                        contentStyle={{ fontSize: '11px', borderRadius: '12px', border: 'none', backgroundColor: isDarkMode ? '#0f172a' : '#fff' }}
                        labelFormatter={(_label, payload) => {
                          const entry = payload?.[0]?.payload;
                          return entry ? `${entry.name} (${entry.accuracy}% acerto)` : _label;
                        }}
                      />
                      <Bar dataKey="correct" stackId="a" name="Acertos (Bom/Fácil)" radius={[0, 0, 0, 0]} barSize={35} animationDuration={500}>
                        {fcChartData.map((entry, index) => <Cell key={index} fill={entry.hexColor} />)}
                      </Bar>
                      <Bar dataKey="wrong" stackId="a" name="Erros (Difícil/Novamente)" radius={[6, 6, 0, 0]} barSize={35} animationDuration={500}>
                        {fcChartData.map((entry, index) => <Cell key={index} fill={entry.hexColor} fillOpacity={0.22} />)}
                        <LabelList
                          dataKey="total"
                          position="top"
                          offset={5}
                          content={(props: any) => {
                            const { x, y, width, index } = props;
                            const entry = fcChartData[index];
                            if (!entry) return null;
                            return (
                              <text
                                x={x + width / 2}
                                y={y - 6}
                                fill={isDarkMode ? '#94a3b8' : '#64748b'}
                                textAnchor="middle"
                                style={{ fontSize: '10px', fontWeight: 'var(--font-weight-bold)' }}
                              >
                                {`${entry.correct}/${entry.total}`}
                              </text>
                            );
                          }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-center px-4 text-xs text-zinc-400">
                    Nenhuma revisão de flashcard vinculada a disciplinas neste período
                  </div>
                );
              })()}
            </div>
          </div>
        );
      case 'flashcards_overview': {
        const dueCount = flashcardStats?.due ?? 0;
        const learningCount = flashcardStats?.learning ?? 0;
        const newCount = flashcardStats?.newCards ?? 0;
        const totalCount = flashcardStats?.total ?? 0;
        const reviewedToday = flashcardStats?.reviewedToday ?? 0;
        const totalDue = dueCount + learningCount;

        return (
          <div className="flex flex-col h-full justify-between gap-2.5 p-1">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-black uppercase tracking-tight text-zinc-900 dark:text-white flex items-center gap-1.5">
                  Flashcards
                  <span className="text-2xs font-mono font-bold text-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-200/50">
                    FSRS 4.5
                  </span>
                </h4>
                <p className="text-2xs text-zinc-400">Repetição Espaçada</p>
              </div>
              <span className={`text-2xs font-black uppercase px-2 py-0.5 rounded-full ${
                totalDue > 0 ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400' : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
              }`}>
                {totalDue > 0 ? `${totalDue} pendentes` : 'Em dia'}
              </span>
            </div>

            {/* 3 COLUNAS DO ANKI: NOVO, APRENDER, REVISAR */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/60 dark:border-blue-900/40 text-center">
                <span className="text-2xs font-bold uppercase text-blue-600 dark:text-blue-400 block mb-0.5">Novo</span>
                <span className="text-base font-black text-blue-600 dark:text-blue-400 font-mono">{newCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-900/40 text-center">
                <span className="text-2xs font-bold uppercase text-rose-600 dark:text-rose-400 block mb-0.5">Aprender</span>
                <span className="text-base font-black text-rose-600 dark:text-rose-400 font-mono">{learningCount}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/40 text-center">
                <span className="text-2xs font-bold uppercase text-emerald-600 dark:text-emerald-400 block mb-0.5">Revisar</span>
                <span className="text-base font-black text-emerald-600 dark:text-emerald-400 font-mono">{dueCount}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-2xs text-zinc-500 dark:text-zinc-400 px-1 font-medium">
              <span>Coleção: <strong className="text-zinc-700 dark:text-zinc-200 font-mono">{totalCount}</strong></span>
              <span>Revisados hoje: <strong className="text-zinc-700 dark:text-zinc-200 font-mono">{reviewedToday}</strong></span>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab?.('flashcards')}
              className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
            >
              <span>Praticar Flashcards</span>
            </button>
          </div>
        );
      }
      default: return null;
    }
  };


    return (
    <div className="space-y-4 lg:space-y-3 animate-in fade-in duration-500 lg:pb-0 pb-6">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 px-1">
        <div className="flex-1 w-full md:w-auto bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-3.5 py-2 shadow-sm flex items-center gap-2.5 h-[38px] md:h-[40px] animate-in fade-in slide-in-from-left-2 duration-300 min-w-0">
          {selectedConcursoId === 'all' ? (
            <>
              <Trophy size={14} className="text-amber-500 shrink-0" />
              <span className="text-2xs font-black uppercase text-zinc-500 dark:text-zinc-400 tracking-wider truncate shrink-0 max-w-[100px] md:max-w-[140px]" title="Visão Global">
                Visão Global
              </span>
              <MonochromaticGradientProgress
                percentage={progressGlobal}
                gradientClass="bg-gradient-to-r from-amber-300 via-amber-500 to-amber-600 dark:from-amber-600 dark:via-amber-400 dark:to-amber-300"
              />
              <span className="text-2xs text-zinc-800 dark:text-zinc-100 font-bold shrink-0">
                {progressGlobal}%
              </span>
            </>
          ) : (
            <>
              <BookOpen size={14} className="text-zinc-400 shrink-0" />
              <span className="text-2xs font-black uppercase text-zinc-500 dark:text-zinc-400 tracking-wider truncate shrink-0 max-w-[100px] md:max-w-[140px]" title={activeConcurso?.name || ''}>
                {activeConcurso?.name || 'Curso'}
              </span>
              <MonochromaticGradientProgress
                percentage={progressEdital}
                gradientClass="bg-gradient-to-r from-indigo-300 via-indigo-500 to-indigo-700 dark:from-indigo-600 dark:via-indigo-400 dark:to-indigo-300"
              />
              <span className="text-2xs text-zinc-800 dark:text-zinc-100 font-bold shrink-0">
                {progressEdital}%
              </span>
            </>
          )}

          {/* Divisor vertical */}
          <div className="h-5 w-px bg-zinc-200 dark:bg-zinc-800 shrink-0 mx-1" />

          {/* Filtro de seleção de nível de escolaridade ocupando parte da barra de progresso */}
          <div className="relative shrink-0" ref={educationDropdownRef}>
            <button
              type="button"
              disabled={selectedConcursoId !== 'all'}
              onClick={() => setShowEducationDropdown(prev => !prev)}
              className={`flex items-center gap-2 px-2.5 py-1 rounded-xl transition-all select-none ${
                selectedConcursoId === 'all'
                  ? 'bg-zinc-100/90 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700/80 text-zinc-800 dark:text-zinc-100 cursor-pointer border border-zinc-200/80 dark:border-zinc-700/80 shadow-xs'
                  : 'opacity-40 cursor-not-allowed bg-zinc-100/40 dark:bg-zinc-800/40 text-zinc-400 dark:text-zinc-500 border border-transparent'
              }`}
              title={
                selectedConcursoId === 'all'
                  ? 'Filtrar por nível de escolaridade'
                  : 'O filtro de escolaridade só funciona na Visão Global'
              }
            >
              <GraduationCap
                size={14}
                className={
                  selectedConcursoId === 'all'
                    ? 'text-indigo-600 dark:text-indigo-400 shrink-0'
                    : 'text-zinc-400 dark:text-zinc-500 shrink-0'
                }
              />
              <span className="text-xs font-black uppercase tracking-wide truncate max-w-[100px] sm:max-w-[140px]">
                {EDUCATION_LEVEL_OPTIONS.find(o => o.value === selectedEducationLevel)?.label || 'Escolaridade'}
              </span>
              <ChevronDown
                size={12}
                className={`text-zinc-400 transition-transform duration-200 shrink-0 ${showEducationDropdown ? 'rotate-180 text-indigo-500' : ''}`}
              />
            </button>

            {/* Menu Dropdown de Escolaridade com alta legibilidade e contraste impecável */}
            {showEducationDropdown && selectedConcursoId === 'all' && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl z-50 py-1.5 animate-in fade-in zoom-in-95 duration-150">
                <div className="px-3.5 py-2 text-2xs font-black uppercase tracking-widest text-zinc-400 border-b border-zinc-100 dark:border-zinc-800 mb-1 flex items-center justify-between">
                  <span>Nível de Escolaridade</span>
                  <GraduationCap size={13} className="text-indigo-500" />
                </div>
                <div className="max-h-64 overflow-y-auto custom-scrollbar p-1 space-y-0.5">
                  {EDUCATION_LEVEL_OPTIONS.map((opt) => {
                    const isSelected = selectedEducationLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          handleEducationLevelChange(opt.value);
                          setShowEducationDropdown(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-between ${
                          isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 font-black'
                            : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected && <Check size={14} className="shrink-0 text-indigo-600 dark:text-indigo-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          {/* Period selector */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-2 flex items-center gap-2 shadow-sm">
            <span className="text-2xs font-black text-zinc-450 dark:text-zinc-500 uppercase tracking-widest">Período:</span>
            <select
              value={dashboardPeriod}
              onChange={(e) => setDashboardPeriod(e.target.value as any)}
              className="bg-transparent border-none outline-none text-xs font-black text-zinc-800 dark:text-zinc-100 cursor-pointer uppercase tracking-wide focus:ring-0 p-0"
            >
              <option value="semana" className="bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100">Semanal</option>
              <option value="mes" className="bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100">Mensal</option>
              <option value="ano" className="bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100">Anual</option>
              <option value="sempre" className="bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100">Sempre</option>
            </select>
          </div>


          <button onClick={() => setShowWidgetManager(true)} className="px-4 py-2.5 rounded-2xl text-2xs font-black uppercase tracking-widest bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 flex items-center gap-1.5 shadow-sm">
            <Eye size={12} /> Gerenciar Widgets
          </button>
          <button onClick={() => {
            setIsEditMode(!isEditMode);
            onToggleReorderMode?.(!isEditMode);
          }} className={`px-5 py-2.5 rounded-2xl text-2xs font-black uppercase tracking-widest transition-all ${isEditMode ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50'}`}>
            {isEditMode ? 'Salvar Painel' : 'Ajustar Layout'}
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 auto-rows-min min-h-0 overflow-y-auto pr-1 pb-8 custom-scrollbar">
        {widgets.map((widget, index) => {
          if (!widget.isVisible && !isEditMode) return null;
          const sizeClass = widget.size === 'full' ? 'md:col-span-3' : widget.size === 'wide' ? 'md:col-span-2' : 'md:col-span-1';

          // Alturas responsivas flexíveis para cada widget
          const heightClass = (() => {
            if (widget.id === 'general_stats') return 'min-h-[170px]';
            if (widget.id === 'study_frequency') return 'min-h-[190px]';
            if (widget.id === 'flashcards_overview') return 'min-h-[260px]';
            if (widget.id === 'weekly_chart') return 'min-h-[260px]';
            if (widget.id === 'general_summary') return 'min-h-[260px]';
            if (widget.id === 'unified_subject_analysis') return 'min-h-[260px]';
            return 'min-h-[200px]';
          })();

          return (
            <div
              key={widget.id}
              draggable={isEditMode}
              onDragStart={() => handleDragStart(index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              className={`${sizeClass} ${heightClass} ${widget.isVisible ? 'opacity-100' : 'opacity-40'} bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm relative group hover:shadow-md transition-all duration-300 flex flex-col ${isEditMode ? 'cursor-move ring-2 ring-emerald-500/20' : ''} ${draggedWidgetIndex === index ? 'opacity-50 scale-95' : ''}`}
            >
              <div className="flex justify-between items-center mb-3 shrink-0">
                <h4 className="text-2xs font-black text-zinc-800 dark:text-zinc-200 uppercase tracking-widest bg-zinc-50 dark:bg-zinc-800/50 px-2.5 py-1 rounded-full">{widget.id === 'flashcards_overview' ? 'Flashcards' : widget.id === 'study_frequency' ? 'Disciplina e Assunto' : widget.title}</h4>
                <div className="flex gap-2 items-center">
                  {!isEditMode && ['weekly_chart', 'unified_subject_analysis'].includes(widget.id) && (
                    <button
                      onClick={() => setFullscreenWidgetId(widget.id)}
                      className="text-zinc-400 hover:text-zinc-900 dark:text-zinc-300 transition-colors p-1"
                      title="Expandir Gráfico"
                    >
                      <Maximize2 size={13} />
                    </button>
                  )}
                  {!isEditMode && (
                    <button
                      onClick={() => setWidgets(prev => prev.map(w => w.id === widget.id ? { ...w, isVisible: false } : w))}
                      className="text-zinc-400 hover:text-rose-500 dark:text-zinc-500 transition-colors p-1"
                      title="Ocultar Widget"
                    >
                      <EyeOff size={13} />
                    </button>
                  )}
                  {isEditMode && (
                    <div className="flex gap-2">
                      {widget.id !== 'general_summary' && (
                        <button onClick={() => cycleSize(widget.id)} className="bg-zinc-100 dark:bg-zinc-800 px-2 py-1 rounded-lg text-2xs font-bold uppercase tracking-tight text-zinc-500">Tam: {widget.size}</button>
                      )}
                      <button onClick={() => setWidgets(prev => prev.map(w => w.id === widget.id ? { ...w, isVisible: !w.isVisible } : w))} className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-300">{widget.isVisible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                {renderWidgetContent(widget.id, widget.size)}
              </div>
            </div>
          );
        })}
      </div>

      {showWidgetManager && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex justify-between items-center pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-sm font-black uppercase tracking-widest text-zinc-800 dark:text-white flex items-center gap-2">
                <Eye size={16} className="text-emerald-500" /> Gerenciar Widgets
              </h3>
              <button onClick={() => setShowWidgetManager(false)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 text-sm font-bold">✕</button>
            </div>

            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1 custom-scrollbar">
              {widgets.map(w => (
                <div key={w.id} className="flex items-center justify-between p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/50 dark:border-zinc-700/50">
                  <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">{w.title}</span>
                  <button
                    onClick={() => setWidgets(prev => prev.map(item => item.id === w.id ? { ...item, isVisible: !item.isVisible } : item))}
                    className={`px-3 py-1 rounded-xl text-2xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                      w.isVisible
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                        : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-400'
                    }`}
                  >
                    {w.isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                    {w.isVisible ? 'Visível' : 'Oculto'}
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                onClick={() => setWidgets(prev => prev.map(item => ({ ...item, isVisible: true })))}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Exibir Todos
              </button>
              <button
                onClick={() => setShowWidgetManager(false)}
                className="px-4 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-700 font-bold text-xs"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {fullscreenWidgetId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/90 backdrop-blur-md p-6 animate-in fade-in duration-300">
          <div className="bg-white dark:bg-zinc-900 w-full h-full max-w-6xl max-h-[90vh] rounded-[2.5rem] shadow-2xl p-8 relative flex flex-col">
            <div className="flex justify-between items-center mb-6 shrink-0">
              <h3 className="text-2xl font-black text-zinc-800 dark:text-white uppercase tracking-tight">
                {widgets.find(w => w.id === fullscreenWidgetId)?.title}
              </h3>
              <button
                onClick={() => setFullscreenWidgetId(null)}
                className="w-10 h-10 flex items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-all"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 min-h-0 w-full">
              <div className="w-full h-full [&>div]:!h-full [&>div]:!min-h-0">
                {renderWidgetContent(fullscreenWidgetId)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
