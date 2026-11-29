import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MODULES } from '../constants';
import { Module } from '../types';
import type { LogEntry, ScheduledStudy } from '../modules/estudos/types';
import { createScheduledStudyCourseResolver, getPendingAgendaStudies, isCourseScheduleEnabled, isCurrentScheduleGeneration } from '../modules/estudos/utils/persistence';
import { parseNotesGroup } from '../modules/estudos/utils/studyNotes';
import { getLocalDateString } from '../utils/dateUtils';
import { openAgendaTarget } from '../hooks/useAgendaTarget';
import { useFlashcardsDueToday } from '../modules/estudos/hooks/useFlashcardsDueToday';
import { Layers } from 'lucide-react';
import { LogOut, Sun, ArrowUpRight, Lock, BookOpen, Wallet, ListTodo, Brain, ChevronRight, ChevronLeft, Sliders, Activity, TrendingUp, Settings, User, HeartPulse, Bell, Trash2, Check, Calendar, CheckCircle2, StickyNote, Flame, Clock, DollarSign, Database, Cloud, AlertTriangle, FileText, CalendarDays, Menu, Trophy, AlertCircle, Eye, EyeOff, Target } from 'lucide-react';
import { api } from '../modules/estudos/services/api';
import { supabase } from '../modules/estudos/services/supabase';
import FaviconIcon from '../components/FaviconIcon';
import { backupService } from '../services/backupService';

interface AppNotification {
  id: string;
  title: string;
  description: string;
  date: string;
  read: boolean;
  type: 'tarefa' | 'estudo' | 'saude' | 'financas' | 'sistema';
  timestamp: number;
}


interface HubHomeProps {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  onLogout: () => void;
  bgType: 'default' | 'color' | 'image';
  isHomeEditMode: boolean;
  setIsHomeEditMode: (val: boolean) => void;
}

function readWidgetVisibility(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('cn_home_widgets_visibility') || '{}') ?? {};
  } catch {
    return {};
  }
}

const colorMap: Record<string, {
  gradient: string;
  glow: string;
  badge: string;
  icon: string;
  border: string;
  ring: string;
}> = {
  indigo: {
    gradient: 'from-indigo-500 to-violet-600',
    glow: 'hover:shadow-indigo-500/25 dark:hover:shadow-indigo-500/20',
    badge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
    icon: 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400',
    border: 'hover:border-indigo-400/50 dark:hover:border-indigo-500/40',
    ring: 'group-hover:ring-indigo-400/30 dark:group-hover:ring-indigo-500/20',
  },
  emerald: {
    gradient: 'from-emerald-500 to-teal-600',
    glow: 'hover:shadow-emerald-500/25 dark:hover:shadow-emerald-500/20',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    icon: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400',
    border: 'hover:border-emerald-400/50 dark:hover:border-emerald-500/40',
    ring: 'group-hover:ring-emerald-400/30 dark:group-hover:ring-emerald-500/20',
  },
  cyan: {
    gradient: 'from-cyan-500 to-sky-600',
    glow: 'hover:shadow-cyan-500/25 dark:hover:shadow-cyan-500/20',
    badge: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300',
    icon: 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400',
    border: 'hover:border-cyan-400/50 dark:hover:border-cyan-500/40',
    ring: 'group-hover:ring-cyan-400/30 dark:group-hover:ring-cyan-500/20',
  },
  rose: {
    gradient: 'from-rose-500 to-pink-600',
    glow: 'hover:shadow-rose-500/25 dark:hover:shadow-rose-500/20',
    badge: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
    icon: 'bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400',
    border: 'hover:border-rose-400/50 dark:hover:border-rose-500/40',
    ring: 'group-hover:ring-rose-400/30 dark:group-hover:ring-rose-500/20',
  },
  amber: {
    gradient: 'from-amber-500 to-orange-600',
    glow: 'hover:shadow-amber-500/25 dark:hover:shadow-amber-500/20',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    icon: 'bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400',
    border: 'hover:border-amber-400/50 dark:hover:border-amber-500/40',
    ring: 'group-hover:ring-amber-400/30 dark:group-hover:ring-amber-500/20',
  },
  violet: {
    gradient: 'from-violet-500 to-fuchsia-600',
    glow: 'hover:shadow-violet-500/25 dark:hover:shadow-violet-500/20',
    badge: 'bg-violet-100 text-violet-750 dark:bg-violet-500/15 dark:text-violet-300',
    icon: 'bg-violet-100 dark:bg-violet-500/20 text-violet-650 dark:text-violet-400',
    border: 'hover:border-violet-400/50 dark:hover:border-violet-500/40',
    ring: 'group-hover:ring-violet-400/30 dark:group-hover:ring-violet-500/20',
  },
  spacegray: {
    gradient: 'from-slate-500 to-zinc-700',
    glow: 'hover:shadow-slate-500/25 dark:hover:shadow-slate-500/20',
    badge: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300',
    icon: 'bg-slate-100 dark:bg-slate-500/20 text-slate-600 dark:text-slate-400',
    border: 'hover:border-slate-400/50 dark:hover:border-slate-500/40',
    ring: 'group-hover:ring-slate-400/30 dark:group-hover:ring-slate-500/20',
  },
};


const iconMap: Record<string, React.ReactNode> = {
  estudos: <BookOpen size={20} strokeWidth={2} />,
  financas: <Wallet size={20} strokeWidth={2} />,
  saude: <Activity size={20} strokeWidth={2} />,
  tarefas: <ListTodo size={20} strokeWidth={2} />,
  anotacoes: <StickyNote size={20} strokeWidth={2} />,
  habitos: <Flame size={20} strokeWidth={2} />,
};

interface ModuleCardProps {
  module: Module;
  index: number;
  size?: 'normal' | 'wide' | 'full';
  isEditMode: boolean;
  onCycleSize?: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  isDragged: boolean;
}

const ModuleCard: React.FC<ModuleCardProps> = ({ 
  module, index, isEditMode, onDragStart, onDragOver, onDragEnd, isDragged 
}) => {
  const colors = colorMap[module.color] ?? colorMap.indigo;

  const handleClick = () => {
    if (isEditMode) return;
    if (!module.available) return;
    window.location.hash = module.route;
  };

  return (
    <div
      onClick={handleClick}
      draggable={isEditMode}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      title={module.description}
      style={{ animationDelay: `${index * 50}ms` }}
      className={[
        'group relative w-full flex flex-col items-center justify-center p-2 rounded-2xl transition-all duration-200 select-none',
        module.available && !isEditMode
          ? 'cursor-pointer hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:scale-95'
          : '',
        isEditMode ? 'cursor-move ring-2 ring-emerald-500/30' : '',
        isDragged ? 'opacity-40 scale-90' : 'opacity-100',
        !module.available ? 'opacity-40 cursor-not-allowed' : '',
        'animate-in fade-in duration-300',
      ].join(' ')}
    >
      {/* Ícone com a cor definida para o módulo */}
      <div className={`relative flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-2xl ${colors.icon} transition-all duration-300 group-hover:scale-110 shadow-xs ${colors.glow}`}>
        {iconMap[module.id] && React.cloneElement(iconMap[module.id] as any, { size: 20, strokeWidth: 2 })}

        {!module.available && (
          <span className="absolute -top-1 -right-1 flex items-center justify-center w-4 h-4 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-500 shadow-xs">
            <Lock size={9} />
          </span>
        )}
      </div>

      {/* Legenda minimalista */}
      <span className="mt-1.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-white transition-colors tracking-tight text-center truncate max-w-full leading-tight">
        {module.label}
      </span>
    </div>
  );
};


const HubHome: React.FC<HubHomeProps> = ({ 
  theme, toggleTheme, onLogout, bgType,
  isHomeEditMode, setIsHomeEditMode 
}) => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [pendingTarefas, setPendingTarefas] = useState(0);
  const [pendingEstudos, setPendingEstudos] = useState(0);
  const [pendingSaude, setPendingSaude] = useState(0);
  const [financeBalance, setFinanceBalance] = useState<number | null>(null);
  const [pendingFinanceCount, setPendingFinanceCount] = useState(0);
  const [tomorrowTasks, setTomorrowTasks] = useState<{ id: string; text: string; dueTime?: string; category?: string }[]>([]);
  const [pushEnabled, setPushEnabled] = useState(() => {
    return localStorage.getItem('cn_push_notifications_enabled') === 'true';
  });
  const [soundEnabled, setSoundEnabled] = useState(() => {
    return localStorage.getItem('cn_sound_enabled') !== 'false';
  });
  const [notifiedTaskIds, setNotifiedTaskIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('cn_notified_task_ids');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [mounted, setMounted] = useState(false);

  const [alignment, setAlignment] = useState<'left' | 'center' | 'right'>(() => {
    return (localStorage.getItem('cn_global_alignment') as any) || 'center';
  });

  const [isCalendarVisible, setIsCalendarVisible] = useState(() => readWidgetVisibility().calendar !== false);

  const toggleCalendarVisibility = () => {
    const next = !isCalendarVisible;
    setIsCalendarVisible(next);
    localStorage.setItem('cn_home_widgets_visibility', JSON.stringify({ ...readWidgetVisibility(), calendar: next }));
    window.dispatchEvent(new Event('local-layout-changed'));
  };

  const handleSetAlignment = (align: 'left' | 'center' | 'right') => {
    setAlignment(align);
    localStorage.setItem('cn_global_alignment', align);
    // Usa 'local-layout-changed' (não 'local-settings-changed') para não disparar
    // refetch de dados do calendário — mudança de alinhamento não requer queries ao Supabase.
    window.dispatchEvent(new Event('local-layout-changed'));
  };

  useEffect(() => {
    const handleSettingsChange = () => {
      const val = (localStorage.getItem('cn_global_alignment') as any) || 'center';
      setAlignment(val);
      setIsCalendarVisible(readWidgetVisibility().calendar !== false);
    };
    // Escuta ambos os eventos: 'local-layout-changed' (layout/alinhamento) e
    // 'local-storage-sync' (sync remoto). 'local-settings-changed' foi intencionalmente
    // removido aqui para evitar re-renders em cascata desnecessários.
    window.addEventListener('local-storage-sync', handleSettingsChange);
    window.addEventListener('local-layout-changed', handleSettingsChange);
    window.addEventListener('storage', handleSettingsChange);
    return () => {
      window.removeEventListener('local-storage-sync', handleSettingsChange);
      window.removeEventListener('local-layout-changed', handleSettingsChange);
      window.removeEventListener('storage', handleSettingsChange);
    };
  }, []);



  // Estados do Calendário Unificado
  const [calendarCollapsed, setCalendarCollapsed] = useState(() => {
    return localStorage.getItem('cn_calendar_collapsed') === 'true';
  });
  const flashcardsDue = useFlashcardsDueToday(isCalendarVisible && !calendarCollapsed);
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [calendarEvents, setCalendarEvents] = useState<{
    tasks: any[];
    studies: any[];
    workouts: any[];
    finances: any[];
    notes: { id: string; title: string; date: string; category: string }[];
  }>({ tasks: [], studies: [], workouts: [], finances: [], notes: [] });
  const [calendarUnavailableSources, setCalendarUnavailableSources] = useState<string[]>([]);
  const [concursoExamDates, setConcursoExamDates] = useState<{ id: string; date: string; name: string }[]>([]);
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const selectedFlashcardsDue = flashcardsDue?.date === selectedCalendarDate ? flashcardsDue.count : 0;
  const [hasPastPendingEvents, setHasPastPendingEvents] = useState(false);
  const changeAgendaMonth = (offset: number) => {
    const date = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + offset, 1);
    setCalendarMonth(date);
    setSelectedCalendarDate(getLocalDateString(date));
  };

  // Opacity states for widgets
  const [calendarOpacity, setCalendarOpacity] = useState<number>(() => {
    const saved = localStorage.getItem('cn_calendar_opacity');
    return saved ? parseFloat(saved) : 0.95;
  });
  const [isCalendarHovered, setIsCalendarHovered] = useState(false);

  const toggleCalendar = () => {
    setCalendarCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('cn_calendar_collapsed', String(next));
      return next;
    });
  };

  const fetchCalendarData = useCallback(async (date: Date, isCurrent: () => boolean) => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;

    const year = date.getFullYear();
    const month = date.getMonth();
    const startOfMonth = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const endOfMonth = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    try {
      const windowStartStr = getLocalDateString(new Date(year, month - 2, 1));
      const studyRange = { from: windowStartStr, before: getLocalDateString(new Date(year, month + 1, 1)) };
      const failedSources = new Set<string>();
      const readSource = async <T,>(label: string, request: PromiseLike<{ data: T; error: unknown }>) => {
        try {
          const { data, error } = await request;
          if (error) throw error;
          return data;
        } catch (error) {
          console.error(`Erro ao consultar ${label} na Agenda Unificada:`, error);
          failedSources.add(label);
          return null;
        }
      };

      const [
        dbTasks, dbWorkouts, dbFinances, dbConcursos, dbScheduled, dbSessions,
        dbNotes, pastTasksCount
      ] = await Promise.all([
        readSource('Tarefas', supabase.from('tarefas')
          .select('id, text, due_date, completed, due_time, category')
          .eq('user_id', user.id).lte('due_date', endOfMonth)
          .or(`due_date.gte.${startOfMonth},and(due_time.like.range:*,due_time.gte.range:${startOfMonth})`)
          .order('due_date', { ascending: true }).order('id', { ascending: true })),
        readSource('Saúde', supabase.from('saude_treinos')
          .select('id, type, date, muscles')
          .eq('status', 'planejado')
          .eq('user_id', user.id).gte('date', startOfMonth).lte('date', endOfMonth)),
        readSource('Finanças', supabase.from('financas_transacoes')
          .select('id, name, amount, date')
          .eq('type', 'saida').eq('pending', true)
          .eq('user_id', user.id).gte('date', startOfMonth).lte('date', endOfMonth)),
        readSource('Estudos', supabase.from('concursos')
          .select('id, name, target_date, subjects').eq('user_id', user.id)),
        readSource('Estudos', api.schedule.list(studyRange).then(data => ({ data, error: null }))),
        readSource('Estudos', api.sessions.list(studyRange).then(data => ({ data, error: null }))),
        readSource('Anotações', supabase.from('anotacoes')
          .select('id, title, date, category')
          .eq('user_id', user.id).gte('date', startOfMonth).lte('date', endOfMonth)),
        readSource('Tarefas', supabase.from('tarefas').select('id', { count: 'exact', head: true })
          .eq('user_id', user.id).eq('completed', false).lt('due_date', startOfMonth)
          .then(({ count, error }) => ({ data: count, error })))
      ]);

      if (!isCurrent()) return;

      const subjectMap = new Map<string, any>();
      const subjectToConcursoObjMap = new Map<string, { id: string; name: string }>();
      const concursoById = new Map((dbConcursos || []).map(concurso => [concurso.id, concurso]));
      for (const concurso of dbConcursos || []) {
        for (const subject of concurso.subjects || []) {
          subjectMap.set(subject.id, subject);
          subjectToConcursoObjMap.set(subject.id, concurso);
        }
      }


      const readList = <T,>(key: string): T[] => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || '[]');
          return Array.isArray(value) ? value : [];
        } catch {
          return [];
        }
      };

      const deletedIds = new Set([
        ...readList<string>('cp_deleted_scheduled_ids'),
        ...readList<string>('estudos_deleted_review_ids')
      ]);
      const visibleScheduledStudies = getPendingAgendaStudies(dbScheduled || [], {
        localStudies: readList<ScheduledStudy>('cp_scheduled_studies'),
        sessionIds: new Set((dbSessions || []).map(session => session.id)),
        deletedIds,
        resolveConcursoId: createScheduledStudyCourseResolver(dbConcursos || []),
        getExamDate: concursoId => concursoById.get(concursoId)?.target_date,
        areReviewsEnabled: concursoId => {
          if (localStorage.getItem(`estudos_disabled_reviews_${concursoId}`) === 'true') return false;
          try {
            return !JSON.parse(localStorage.getItem('estudos_disabled_reviews_map') || '{}')[concursoId];
          } catch {
            return true;
          }
        },
        isScheduleEnabled: concursoId => isCourseScheduleEnabled(concursoId, localStorage),
        isCurrentGeneration: (study, concursoId) => isCurrentScheduleGeneration(study, concursoId, localStorage)
      });

      const groupedMap = new Map<string, ScheduledStudy[]>();
      const nonGroupedStudies: ScheduledStudy[] = [];

      visibleScheduledStudies.forEach(s => {
        if (s.notes) {
          const { groupId } = parseNotesGroup(s.notes);
          if (groupId) {
            const key = JSON.stringify([s.date, s.concursoId, groupId]);
            if (!groupedMap.has(key)) {
              groupedMap.set(key, []);
            }
            groupedMap.get(key)!.push(s);
            return;
          }
        }
        nonGroupedStudies.push(s);
      });

      const groupedStudies = Array.from(groupedMap.values()).map((list): ScheduledStudy => {
        const first = list[0];
        const totalDuration = list.reduce((acc, item) => acc + (item.durationInMinutes || 0), 0);
        return {
          id: first.id,
          activityType: first.activityType,
          durationInMinutes: totalDuration,
          date: first.date,
          status: 'planejado',
          notes: first.notes,
          subjectId: first.subjectId,
          concursoId: first.concursoId
        };
      });

      const consolidatedStudies = [...nonGroupedStudies, ...groupedStudies];

      const studiesList = consolidatedStudies
        .filter(s => s.date >= startOfMonth && s.date <= endOfMonth)
        .map(s => {
          const sub = subjectMap.get(s.subjectId);
          const conc = concursoById.get(s.concursoId || '') || subjectToConcursoObjMap.get(s.subjectId);
          const prefix = conc ? `[${conc.name}] ` : '';
          const subjectName = sub ? sub.name : 'Disciplina';
          return {
            id: s.id,
            text: `${prefix}${subjectName} - ${s.activityType || 'Estudo'} (${s.durationInMinutes || 0} min)`,
            isSimulado: s.activityType === 'Simulado',
            date: s.date,
            concursoId: conc?.id || s.concursoId
          };
        });

      const parsedTasks = (dbTasks || []).map(t => {
        let endDate: string | undefined = undefined;
        let dueTime = t.due_time || '';
        if (dueTime.startsWith('range:')) {
          endDate = dueTime.substring(6);
          dueTime = '';
        }
        let category = t.category || 'Tarefa';
        if (!t.category || t.category === 'Tarefa') {
          const txt = (t.text || '').toLowerCase();
          if (txt.includes('urgente') || txt.includes('[urgente]') || txt.includes('🔴')) {
            category = 'Urgente';
          } else if (txt.includes('importante') || txt.includes('[importante]') || txt.includes('⭐') || txt.includes('⚠️')) {
            category = 'Importante';
          }
        }
        return {
          ...t,
          due_time: dueTime,
          endDate,
          category
        };
      });

      const deletedNoteIds = new Set(readList<string>('cn_deleted_note_ids'));
      const notesById = new Map([
        ...(dbNotes || []),
        ...readList<(typeof calendarEvents.notes)[number]>('cn_anotacoes')
      ].map(note => [note.id, note]));
      setCalendarEvents({
        tasks: parsedTasks,
        studies: studiesList,
        workouts: dbWorkouts || [],
        finances: dbFinances || [],
        notes: [...notesById.values()].filter(note => !deletedNoteIds.has(note.id) &&
          note.date >= startOfMonth && note.date <= endOfMonth)
      });
      setCalendarUnavailableSources([...failedSources]);

      const examDatesList: typeof concursoExamDates = [];
      if (dbConcursos) {
        dbConcursos.forEach((c: any) => {
          if (c.target_date) {
            examDatesList.push({
              id: c.id,
              date: c.target_date.split('T')[0],
              name: c.name
            });
          }
        });
      }
      setConcursoExamDates(examDatesList);

      const hasPastTasks = (pastTasksCount || 0) > 0;
      
      const hasPastStudies = visibleScheduledStudies.some(study =>
        study.date && study.date < startOfMonth
      );

      setHasPastPendingEvents(hasPastTasks || hasPastStudies);
    } catch (e) {
      console.error('Error fetching calendar data:', e);
      if (isCurrent()) setCalendarUnavailableSources(['Agenda Unificada']);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const refresh = () => {
      const requested = ++revision;
      fetchCalendarData(calendarMonth, () => active && requested === revision).catch(console.error);
    };
    refresh();

    let lastFocusSyncAt = Date.now();
    const FOCUS_THROTTLE_MS = 180 * 1000; // 3 minutos

    const handleFocusSync = () => {
      const now = Date.now();
      if (now - lastFocusSyncAt < FOCUS_THROTTLE_MS) return;
      lastFocusSyncAt = now;
      refresh();
    };

    let syncTimer: ReturnType<typeof setTimeout>;
    const handleStorageSync = () => {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(refresh, 300);
    };
    const readAgendaSettings = () => JSON.stringify([
      'cp_scheduled_studies', 'cp_deleted_scheduled_ids', 'estudos_deleted_review_ids',
      'cp_cronograma_prefs_map', 'estudos_disabled_reviews_map', 'cn_anotacoes', 'cn_deleted_note_ids'
    ].map(key => localStorage.getItem(key)));
    let agendaSettings = readAgendaSettings();
    const handleAgendaSettingsChange = () => {
      const nextSettings = readAgendaSettings();
      if (nextSettings === agendaSettings) return;
      agendaSettings = nextSettings;
      handleStorageSync();
    };

    window.addEventListener('focus', handleFocusSync);
    window.addEventListener('local-storage-sync', handleStorageSync);
    window.addEventListener('local-settings-changed', handleAgendaSettingsChange);
    return () => {
      window.removeEventListener('focus', handleFocusSync);
      window.removeEventListener('local-storage-sync', handleStorageSync);
      window.removeEventListener('local-settings-changed', handleAgendaSettingsChange);
      clearTimeout(syncTimer);
      active = false;
    };
  }, [calendarMonth, fetchCalendarData]);

  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    return localStorage.getItem('cn_sidebar_expanded') !== 'false';
  });
  const [modulesCollapsed, setModulesCollapsed] = useState(() => {
    return localStorage.getItem('cn_modules_collapsed') === 'true';
  });
  const [widgetsCollapsed, setWidgetsCollapsed] = useState(() => {
    return localStorage.getItem('cn_widgets_collapsed') === 'true';
  });

  const [homeCards, setHomeCards] = useState<{ id: string; size: 'normal' | 'wide' | 'full' }[]>(() => {
    const saved = localStorage.getItem('cn_home_cards_layout');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const ids = parsed.map(c => c.id);
          const missing = MODULES.filter(m => !ids.includes(m.id)).map(m => ({ id: m.id, size: 'normal' as const }));
          const filtered = parsed.filter(c => MODULES.some(m => m.id === c.id));
          return [...filtered, ...missing];
        }
      } catch (e) {
        console.error(e);
      }
    }
    return MODULES.map(m => ({ id: m.id, size: 'normal' as const }));
  });

  useEffect(() => {
    localStorage.setItem('cn_home_cards_layout', JSON.stringify(homeCards));
  }, [homeCards]);

  const [draggedCardIndex, setDraggedCardIndex] = useState<number | null>(null);

  const handleCardDragStart = (index: number) => {
    setDraggedCardIndex(index);
  };

  const handleCardDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedCardIndex === null || draggedCardIndex === index) return;

    const newCards = [...homeCards];
    const draggedItem = newCards[draggedCardIndex];
    newCards.splice(draggedCardIndex, 1);
    newCards.splice(index, 0, draggedItem);

    setHomeCards(newCards);
    setDraggedCardIndex(index);
  };

  const handleCardDragEnd = () => {
    setDraggedCardIndex(null);
  };

  const cycleCardSize = (id: string) => {
    setHomeCards(prev => prev.map(c => {
      if (c.id === id) {
        const sizes: ('normal' | 'wide' | 'full')[] = ['normal', 'wide', 'full'];
        const nextIdx = (sizes.indexOf(c.size) + 1) % sizes.length;
        return { ...c, size: sizes[nextIdx] };
      }
      return c;
    }));
  };

  const toggleSidebar = () => {
    setSidebarExpanded(prev => {
      const next = !prev;
      localStorage.setItem('cn_sidebar_expanded', String(next));
      return next;
    });
  };

  const toggleModules = () => {
    setModulesCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('cn_modules_collapsed', String(next));
      return next;
    });
  };

  const toggleWidgets = () => {
    setWidgetsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('cn_widgets_collapsed', String(next));
      return next;
    });
  };


  // Notifications state
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem('cn_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [clearedNotifications, setClearedNotifications] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('cn_cleared_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showNotificationsPopover, setShowNotificationsPopover] = useState(false);

  // Quick Notes state
  const [quickNoteTab, setQuickNoteTab] = useState<'Anotações' | 'Diário de Leitura'>('Anotações');
  const [quickNoteTitle, setQuickNoteTitle] = useState('');
  const [quickNoteContent, setQuickNoteContent] = useState('');
  const [noteSavedFeedback, setNoteSavedFeedback] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);


  const todayStr = new Date(currentTime.getTime() - currentTime.getTimezoneOffset() * 60000).toISOString().split('T')[0];
  const selectedNotes = calendarEvents.notes.filter(note => note.date === selectedCalendarDate);

  const requestNotificationPermission = async () => {
    if (!('Notification' in window)) return false;
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  };

  const triggerLocalNotification = (title: string, body: string) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then(registration => {
        registration.showNotification(title, {
          body,
          icon: '/favicon.ico',
          badge: '/favicon.ico',
          tag: 'conscientemente-alert'
        });
      }).catch(() => {
        new Notification(title, { body });
      });
    } else {
      new Notification(title, { body });
    }
  };

  const generateNotifications = (data: {
    todayStr: string;
    tarefas: { id: string; text: string }[];
    pendingEstudos: number;
    saude: { id: string; type: string }[];
    balance: number;
    pendingFinance?: { id: string; name: string; amount: number; type: string }[];
  }) => {
    setNotifications(prev => {
      let updated = [...prev];
      let changed = false;

      const addNotify = (id: string, title: string, description: string, type: AppNotification['type']) => {
        if (updated.some(n => n.id === id)) return;
        
        let clearedList: string[] = [];
        try {
          const savedCleared = localStorage.getItem('cn_cleared_notifications');
          if (savedCleared) clearedList = JSON.parse(savedCleared);
        } catch (e) {}
        
        if (clearedList.includes(id)) return;

        const newNotif: AppNotification = {
          id,
          title,
          description,
          date: data.todayStr,
          read: false,
          type,
          timestamp: Date.now()
        };
        updated = [newNotif, ...updated];
        changed = true;
        triggerLocalNotification(title, description);
      };

      // 1. Check Tasks
      data.tarefas.forEach(task => {
        addNotify(
          `task_${task.id}`,
          'Tarefa Pendente',
          `A tarefa "${task.text}" está agendada para hoje.`,
          'tarefa'
        );
      });

      // 2. Check Studies
      if (data.pendingEstudos > 0) {
        addNotify(
          `estudos_${data.todayStr}`,
          'Estudos Pendentes',
          `Você tem ${data.pendingEstudos} ${data.pendingEstudos === 1 ? 'atividade de estudo' : 'atividades de estudo'} para realizar hoje.`,
          'estudo'
        );
      }

      // 3. Check Workouts
      data.saude.forEach(workout => {
        addNotify(
          `workout_${workout.id}`,
          'Treino Planejado',
          `Você tem um treino de "${workout.type}" agendado para hoje.`,
          'saude'
        );
      });

      // 4. Check Balance
      if (data.balance < 0) {
        const formatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(data.balance);
        addNotify(
          `finance_neg_${data.todayStr}`,
          'Saldo Negativo',
          `Atenção: seu saldo atual no mês é ${formatted}.`,
          'financas'
        );
      }

      // 5. Check Pending Transactions Today
      if (data.pendingFinance) {
        data.pendingFinance.forEach(tx => {
          const formatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(tx.amount);
          addNotify(
            `finance_pending_${tx.id}`,
            'Lançamento Pendente',
            `O lançamento "${tx.name}" (${formatted}) está pendente para hoje.`,
            'financas'
          );
        });
      }

      if (changed) {
        localStorage.setItem('cn_notifications', JSON.stringify(updated));
        return updated;
      }
      return prev;
    });
  };

  const handleMarkAsRead = (id: string) => {
    setNotifications(prev => {
      const updated = prev.map(n => n.id === id ? { ...n, read: true } : n);
      localStorage.setItem('cn_notifications', JSON.stringify(updated));
      return updated;
    });
  };

  const handleMarkAllAsRead = () => {
    setNotifications(prev => {
      const updated = prev.map(n => ({ ...n, read: true }));
      localStorage.setItem('cn_notifications', JSON.stringify(updated));
      return updated;
    });
  };

  const handleClearAllNotifications = () => {
    const idsToClear = notifications.map(n => n.id);
    try {
      const savedCleared = localStorage.getItem('cn_cleared_notifications');
      const clearedList: string[] = savedCleared ? JSON.parse(savedCleared) : [];
      const updatedCleared = Array.from(new Set([...clearedList, ...idsToClear]));
      localStorage.setItem('cn_cleared_notifications', JSON.stringify(updatedCleared));
      setClearedNotifications(updatedCleared);
    } catch (e) {
      console.error(e);
    }
    setNotifications([]);
    localStorage.removeItem('cn_notifications');
  };

  const handleSaveQuickNote = () => {
    if (!quickNoteContent.trim()) return;
    
    try {
      const saved = localStorage.getItem('cn_anotacoes');
      const notesList = saved ? JSON.parse(saved) : [];
      
      const today = new Date();
      const dateStr = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      
      const newNote = {
        id: `note_${Date.now()}`,
        title: quickNoteTitle.trim() || 'Nota Rápida',
        content: quickNoteContent.trim(),
        date: dateStr,
        category: quickNoteTab,
        timestamp: Date.now()
      };
      
      const updatedNotes = [newNote, ...notesList];
      localStorage.setItem('cn_anotacoes', JSON.stringify(updatedNotes));
      
      window.dispatchEvent(new Event('storage'));
      
      setQuickNoteTitle('');
      setQuickNoteContent('');
      setNoteSavedFeedback(true);
      setTimeout(() => setNoteSavedFeedback(false), 3000);
    } catch (e) {
      console.error('Failed to save quick note:', e);
    }
  };

  const handleGoToAnotacoes = () => {
    sessionStorage.setItem('anotacoesActiveTab', quickNoteTab);
    window.location.hash = 'anotacoes';
  };


  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setShowNotificationsPopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Settings states
  const fileRef = useRef<HTMLInputElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  // Profile states
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
    const handleExport = async () => {
    setIsExporting(true);
    try {
      await backupService.exportBackup();
      alert('Dados exportados com sucesso!');
    } catch (error) {
      console.error(error);
      alert('Erro ao exportar dados.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm('Importar backup completo? Isso sincronizará seus dados de todos os módulos e configurações.')) {
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setIsImporting(true);
    try {
      const result = await backupService.importBackup(file);
      alert(`Dados importados com sucesso (${result.itemCount} registros sincronizados)! A página será recarregada.`);
      window.location.reload();
    } catch (error: any) {
      console.error(error);
      alert('Erro ao importar dados: ' + (error?.message || 'Arquivo inválido.'));
    } finally {
      setIsImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleResetAllData = async () => {
    if (confirm('TEM CERTEZA? Isso apagará TODOS os seus dados permanentemente.') &&
        confirm('Último aviso: Essa ação não pode ser desfeita. Confirmar reset total?')) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (user) {
          await Promise.all([
            supabase.from('concursos').delete().eq('user_id', user.id),
            supabase.from('study_sessions').delete().eq('user_id', user.id),
            supabase.from('simulados').delete().eq('user_id', user.id),
            supabase.from('scheduled_studies').delete().eq('user_id', user.id),
            supabase.from('daily_goals').delete().eq('user_id', user.id),
            supabase.from('logs').delete().eq('user_id', user.id),
            supabase.from('saude_treinos').delete().eq('user_id', user.id),
            supabase.from('financas_transacoes').delete().eq('user_id', user.id),
            supabase.from('tarefas').delete().eq('user_id', user.id),
            supabase.from('user_preferences').delete().eq('user_id', user.id)
          ]);
        }
        Object.keys(localStorage).forEach(key => {
          if (key.startsWith('cn_') || key.startsWith('cp_') || key.startsWith('isSidebarCollapsed_')) {
            localStorage.removeItem(key);
          }
        });
        alert('Todos os dados foram apagados. O sistema foi resetado.');
        window.location.reload();
      } catch (e) {
        console.error(e);
        alert('Erro ao resetar dados.');
      }
    }
  };

  const handlePasswordChange = async () => {
    setPasswordMessage('');
    if (!newPassword || !confirmPassword) { setPasswordMessage('Preencha todos os campos'); return; }
    if (newPassword !== confirmPassword) { setPasswordMessage('As senhas não coincidem'); return; }
    if (newPassword.length < 6) { setPasswordMessage('A senha deve ter pelo menos 6 caracteres'); return; }
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setPasswordMessage('Senha alterada com sucesso!');
      setNewPassword(''); setConfirmPassword('');
    } catch (error: any) { setPasswordMessage(`Erro: ${error.message}`); }
  };

  const handleEmailChange = async () => {
    setEmailMessage('');
    if (!newEmail) { setEmailMessage('Digite o novo e-mail'); return; }
    try {
      const { error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) throw error;
      setEmailMessage('E-mail de confirmação enviado! Verifique sua caixa de entrada.');
      setNewEmail('');
    } catch (error: any) { setEmailMessage(`Erro: ${error.message}`); }
  };

  const handleTogglePushNotifications = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const checked = e.target.checked;
    if (checked) {
      const granted = await requestNotificationPermission();
      if (granted) {
        setPushEnabled(true);
        localStorage.setItem('cn_push_notifications_enabled', 'true');
        triggerLocalNotification('Notificações Ativas', 'Você receberá alertas das tarefas limite.');
      } else {
        alert('Por favor, autorize a permissão de notificações no seu navegador/dispositivo.');
        setPushEnabled(false);
        localStorage.setItem('cn_push_notifications_enabled', 'false');
      }
    } else {
      setPushEnabled(false);
      localStorage.setItem('cn_push_notifications_enabled', 'false');
    }
  };

  const handleToggleSound = (e: React.ChangeEvent<HTMLInputElement>) => {
    const checked = e.target.checked;
    setSoundEnabled(checked);
    localStorage.setItem('cn_sound_enabled', String(checked));
  };

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(now);
      timer = setTimeout(updateClock, 60_000 - now.getTime() % 60_000);
    };
    updateClock();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleSync = () => {
      try {
        const savedCards = localStorage.getItem('cn_home_cards_layout');
        if (savedCards) {
          setHomeCards(JSON.parse(savedCards));
        }
        const savedPush = localStorage.getItem('cn_push_notifications_enabled') === 'true';
        setPushEnabled(savedPush);
      } catch (e) {
        console.error('Error reloading local storage states on sync event:', e);
      }
    };
    // 'local-storage-sync' → disparado pelo GlobalSidebar e outros módulos
    // 'local-settings-changed' → disparado pelo módulo de estudos ao mudar status
    // Nota: 'local-layout-changed' é intencionalmente
    // excluído deste handler — mudanças de layout não requerem refetch de dados do Supabase.
    window.addEventListener('local-storage-sync', handleSync);
    window.addEventListener('local-settings-changed', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('local-storage-sync', handleSync);
      window.removeEventListener('local-settings-changed', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const fetchCloudData = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;

    const now = new Date();
    const localTodayStr = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split('T')[0];

    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    // Executa as queries do Supabase em paralelo com Promise.all para acelerar o carregamento da Home
    const [
      { data: tarefas },
      { data: tTasks },
      { data: saude },
      { data: financas },
      { data: pendingFinanceTx }
    ] = await Promise.all([
      // 1. Pending Tarefas
      supabase
        .from('tarefas')
        .select('id, text')
        .eq('user_id', user.id)
        .eq('completed', false)
        .lte('due_date', localTodayStr),
      // 2. Tomorrow's tasks
      supabase
        .from('tarefas')
        .select('id, text, due_time, category')
        .eq('user_id', user.id)
        .eq('completed', false)
        .eq('due_date', tomorrowStr),
      // 3. Pending Saude
      supabase
        .from('saude_treinos')
        .select('id, type')
        .eq('user_id', user.id)
        .lte('date', localTodayStr)
        .eq('status', 'planejado'),
      // 4. Finance Balance
      supabase
        .from('financas_transacoes')
        .select('type, amount')
        .eq('user_id', user.id)
        .like('date', `${currentMonthStr}%`),
      // 5. Finance Pending SAÍDAS
      supabase
        .from('financas_transacoes')
        .select('id, name, amount, type')
        .eq('user_id', user.id)
        .eq('pending', true)
        .eq('type', 'saida')
        .lte('date', localTodayStr)
    ]);

    setPendingTarefas(tarefas?.length || 0);
    setTomorrowTasks((tTasks || []).map(t => ({ id: t.id, text: t.text, dueTime: t.due_time, category: t.category })));
    setPendingSaude(saude?.length || 0);

    let calculatedBalance = 0;
    if (financas) {
      const entradas = financas.filter(t => t.type === 'entrada').reduce((acc, t) => acc + Number(t.amount), 0);
      const saidas = financas.filter(t => t.type === 'saida').reduce((acc, t) => acc + Number(t.amount), 0);
      calculatedBalance = entradas - saidas;
      setFinanceBalance(calculatedBalance);
    } else {
      setFinanceBalance(0);
    }

    // 2. Pending Estudos (cálculo local otimizado)
    let deletedStudyTaskIds = new Set<string>();
    let estudos: any[] = [];
    try {
      deletedStudyTaskIds = new Set<string>(JSON.parse(localStorage.getItem('cp_deleted_study_task_ids') || '[]'));
      const estudosRaw = JSON.parse(localStorage.getItem('cp_study_tasks') || '[]');
      estudos = Array.isArray(estudosRaw) ? estudosRaw : [];
    } catch {}
    const pendingStudyTasks = estudos.filter((t: any) => !deletedStudyTaskIds.has(t.id) && t.date <= localTodayStr && !t.done).length;

    let deletedScheduledIds = new Set<string>();
    let scheduled: any[] = [];
    try {
      deletedScheduledIds = new Set<string>(JSON.parse(localStorage.getItem('cp_deleted_scheduled_ids') || '[]'));
      const scheduledRaw = JSON.parse(localStorage.getItem('cp_scheduled_studies') || '[]');
      scheduled = Array.isArray(scheduledRaw) ? scheduledRaw : [];
    } catch {}
    const pendingScheduled = scheduled.filter((s: any) => {
      if (deletedScheduledIds.has(s.id)) return false;
      const sDate = s.date?.split('T')[0];
      if (sDate <= localTodayStr && s.status !== 'realizado') {
        const concId = s.concursoId || s.subjectId;
        if (concId) {
          try {
            const saved = localStorage.getItem(`cp_cronograma_prefs_${concId}`);
            if (saved) {
              const parsed = JSON.parse(saved);
              if (parsed.isCronogramaEnabled === false) return false;
            }
          } catch (e) {}
        }
        return true;
      }
      return false;
    }).length;
    setPendingEstudos(pendingStudyTasks + pendingScheduled);

    const countPending = pendingFinanceTx?.length || 0;
    setPendingFinanceCount(countPending);

    generateNotifications({
      todayStr: localTodayStr,
      tarefas: (tarefas || []) as { id: string; text: string }[],
      pendingEstudos: pendingStudyTasks + pendingScheduled,
      saude: (saude || []) as { id: string; type: string }[],
      balance: calculatedBalance,
      pendingFinance: (pendingFinanceTx || []) as { id: string; name: string; amount: number; type: string }[]
    });
    // Nota: fetchCalendarData é gerenciado pelo próprio useEffect que observa calendarMonth.
    // Não é necessário chamá-lo aqui para evitar queries duplicadas.
    // IMPORTANTE: calendarMonth e fetchCalendarData foram removidos das dependências.
    // fetchCloudData busca dados do dashboard (pendências, notificações) e não deve
    // recriar sua referência a cada navegação de mês do calendário — isso causava
    // re-disparo desnecessário do useEffect abaixo (linha ~1573) com 5 queries extras.
  }, []);

  // Fetch initial data and sync when day changes
  useEffect(() => {
    fetchCloudData().catch(err => console.error('Error fetching hub data:', err));
  }, [todayStr, fetchCloudData]);

  // Periodic poll of cloud data (every 5 minutes — reduzido de 30s para economizar egress do Supabase)
  useEffect(() => {
    const interval = setInterval(() => {
      fetchCloudData().catch(err => console.error('Error polling hub data:', err));
    }, 300000); // 5 minutos = 300.000 ms
    return () => clearInterval(interval);
  }, [fetchCloudData]);

  // Immediately refresh pending estudos count and calendar when the estudos module
  // updates its local data (e.g. toggling a study activity as realizado/planejado).
  useEffect(() => {
    const handleEstudosChange = () => {
      try {
        const now = new Date();
        const localTodayStr = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];

        const deletedStudyTaskIds = new Set<string>(JSON.parse(localStorage.getItem('cp_deleted_study_task_ids') || '[]'));
        const estudosRaw = JSON.parse(localStorage.getItem('cp_study_tasks') || '[]');
        const estudos = Array.isArray(estudosRaw) ? estudosRaw : [];
        const pendingStudyTasks = estudos.filter((t: any) => !deletedStudyTaskIds.has(t.id) && t.date <= localTodayStr && !t.done).length;

        const deletedScheduledIds = new Set<string>(JSON.parse(localStorage.getItem('cp_deleted_scheduled_ids') || '[]'));
        const scheduledRaw = JSON.parse(localStorage.getItem('cp_scheduled_studies') || '[]');
        const scheduled = Array.isArray(scheduledRaw) ? scheduledRaw : [];
        const pendingScheduled = scheduled.filter((s: any) => {
          if (deletedScheduledIds.has(s.id)) return false;
          const sDate = s.date?.split('T')[0];
          if (sDate && sDate <= localTodayStr && s.status !== 'realizado') {
            const concId = s.concursoId || s.subjectId;
            if (concId) {
              try {
                const saved = localStorage.getItem(`cp_cronograma_prefs_${concId}`);
                if (saved) {
                  const parsed = JSON.parse(saved);
                  if (parsed.isCronogramaEnabled === false) return false;
                }
              } catch (e) {}
            }
            return true;
          }
          return false;
        }).length;

        setPendingEstudos(pendingStudyTasks + pendingScheduled);
      } catch (e) {
        console.error('Error updating pending estudos count:', e);
      }
    };
    window.addEventListener('local-settings-changed', handleEstudosChange);
    return () => window.removeEventListener('local-settings-changed', handleEstudosChange);
  }, []);

  // Task limit checker running periodically — carrega tarefas 1x por dia, verifica em memória a cada 30s
  useEffect(() => {
    if (!pushEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;

    // Cache das tarefas de hoje com horário — carregado apenas 1x por dia
    let cachedTodayTasks: { id: string; text: string; due_time: string }[] = [];
    let cachedDayStr = '';

    const loadTodayTasksIfNeeded = async () => {
      const now = new Date();
      const localTodayStr = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];

      // Só faz query ao Supabase se o dia mudou ou se ainda não carregou
      if (cachedDayStr === localTodayStr) return;

      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return;

      const { data } = await supabase
        .from('tarefas')
        .select('id, text, due_time')
        .eq('user_id', user.id)
        .eq('completed', false)
        .eq('due_date', localTodayStr)
        .neq('due_time', '');

      // Filtra apenas as que têm horário definido (não vazias)
      cachedTodayTasks = (data || []).filter((t: any) => t.due_time && !t.due_time.startsWith('range:'));
      cachedDayStr = localTodayStr;
    };

    const checkLimitTasks = async () => {
      // Carrega do Supabase só se necessário (mudança de dia ou primeiro acesso)
      await loadTodayTasksIfNeeded();
      if (cachedTodayTasks.length === 0) return;

      const now = new Date();
      const currentHourMin = now.toTimeString().slice(0, 5); // HH:MM

      let notifiedIdsList: string[] = [];
      try {
        const saved = localStorage.getItem('cn_notified_task_ids');
        notifiedIdsList = saved ? JSON.parse(saved) : [];
      } catch {}

      let updated = false;
      cachedTodayTasks.forEach(task => {
        // Verifica em memória — sem nova query ao Supabase
        if (task.due_time <= currentHourMin && !notifiedIdsList.includes(task.id)) {
          triggerLocalNotification(
            'Tarefa no Limite! ⏰',
            `A tarefa "${task.text}" chegou ao horário limite (${task.due_time}).`
          );
          notifiedIdsList.push(task.id);
          updated = true;
        }
      });

      if (updated) {
        localStorage.setItem('cn_notified_task_ids', JSON.stringify(notifiedIdsList));
        setNotifiedTaskIds(notifiedIdsList);
      }
    };

    // Executa imediatamente e depois a cada 30 segundos (verificação em memória — sem query)
    const initialTimeout = setTimeout(checkLimitTasks, 3000);
    const interval = setInterval(checkLimitTasks, 30000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [pushEnabled]);


  const timeStr = currentTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dateStr = currentTime.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  const displayedNotifications = notifications.filter(n => n.date === todayStr || !n.read);
  const unreadCount = displayedNotifications.filter(n => !n.read).length;


  return (
    <div className={`flex-1 h-screen overflow-y-auto flex flex-col transition-all duration-300 ${
      alignment === 'left' ? 'items-start px-4 sm:px-6 md:px-12' :
      alignment === 'right' ? 'items-end px-4 sm:px-6 md:px-12' :
      'items-center'
    }`}>
        {/* Mobile Header */}
        <div className="w-full md:hidden flex items-center justify-between px-4 py-3 border-b border-zinc-200/50 dark:border-zinc-800/50 bg-white/50 dark:bg-zinc-900/50 backdrop-blur-xl sticky top-0 z-30 select-none">
          <button
            onClick={() => window.dispatchEvent(new Event('open-main-sidebar'))}
            className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 p-2 hover:bg-zinc-100/50 dark:hover:bg-zinc-800/50 rounded-xl transition-all cursor-pointer"
          >
            <Menu size={20} />
          </button>
          
          <div className="flex items-center gap-2">
            <FaviconIcon size={18} className="text-zinc-800 dark:text-white" />
            <span className="text-xs font-black uppercase tracking-widest text-zinc-800 dark:text-white leading-none">Conscientemente</span>
          </div>

          <div className="w-9" /> {/* Spacer */}
        </div>

        {/* Main content */}
        <main className="relative z-10 w-full max-w-[1720px] px-4 sm:px-6 lg:px-8 py-8 flex flex-col transition-all duration-300">
        {isHomeEditMode && (
          <div className="w-full mb-6 p-4 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md rounded-2xl border border-emerald-500/30 dark:border-emerald-500/20 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in slide-in-from-top-2 duration-300 select-none">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse" />
              <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200">Modo de Edição Ativo: Ajuste o Layout da sua Tela Inicial</span>
            </div>
            {/* Alignment buttons */}
            <div className="flex items-center gap-2 bg-zinc-100/80 dark:bg-zinc-800/80 p-1 rounded-xl border border-zinc-200/50 dark:border-zinc-700">
              <span className="text-[10px] font-black text-zinc-450 dark:text-zinc-500 uppercase tracking-widest px-2">Alinhamento</span>
              <button
                onClick={() => handleSetAlignment('left')}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  alignment === 'left'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-800 dark:text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                }`}
              >
                Esquerda
              </button>
              <button
                onClick={() => handleSetAlignment('center')}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  alignment === 'center'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-800 dark:text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                }`}
              >
                Centro
              </button>
              <button
                onClick={() => handleSetAlignment('right')}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  alignment === 'right'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-800 dark:text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                }`}
              >
                Direita
              </button>
            </div>
          </div>
        )}

            <div className="grid grid-cols-1 lg:grid-cols-[7rem_minmax(0,1fr)] xl:grid-cols-[8rem_minmax(0,1fr)] items-start gap-6 w-full lg:[&>div]:col-start-2 animate-in fade-in slide-in-from-top-2 duration-300">
              <aside
                aria-label="Módulos"
                className="w-full min-w-0 lg:col-start-1"
              >
                {/* Lista de Módulos */}
                <div className="bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md rounded-2xl lg:rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-2 lg:p-2.5 shadow-sm flex flex-row lg:flex-col items-center justify-between lg:justify-start gap-1 lg:gap-2">
                  <div className="hidden lg:flex items-center justify-center py-1 w-full border-b border-zinc-100 dark:border-zinc-800/80 mb-0.5">
                    <span className="text-[9px] font-black uppercase tracking-widest text-zinc-400 dark:text-zinc-500">Módulos</span>
                  </div>
                  {homeCards.map((card, i) => {
                    const mod = MODULES.find(m => m.id === card.id);
                    if (!mod) return null;
                    return (
                      <ModuleCard 
                        key={mod.id} 
                        module={mod} 
                        index={i} 
                        size={card.size}
                        isEditMode={isHomeEditMode}
                        onCycleSize={() => cycleCardSize(mod.id)}
                        onDragStart={() => handleCardDragStart(i)}
                        onDragOver={(e) => handleCardDragOver(e, i)}
                        onDragEnd={handleCardDragEnd}
                        isDragged={draggedCardIndex === i}
                      />
                    );
                  })}
                </div>
              </aside>
              
          {(isCalendarVisible || isHomeEditMode) && (
                <div
                  onMouseEnter={() => setIsCalendarHovered(true)}
                  onMouseLeave={() => setIsCalendarHovered(false)}
                  style={{ opacity: !isCalendarVisible ? 0.4 : (isCalendarHovered ? 1 : calendarOpacity) }}
                  className={`w-full bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md rounded-[2.5rem] border border-zinc-200 dark:border-zinc-800 p-6 md:p-8 shadow-xl transition-all duration-300 ${!isCalendarVisible ? 'ring-2 ring-dashed ring-rose-500/30' : ''}`}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    
                    {/* Calendário Mensal (Grade Principal) */}
                    <div className="lg:col-span-8 flex flex-col gap-4">
                      {/* Header do calendário com botões de navegação e atalho Hoje */}
                      <div className="flex justify-between items-center px-1">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-800 dark:text-white shadow-xs">
                            <CalendarDays size={18} />
                          </div>
                          <div>
                            <span className="text-[9px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-widest block">Agenda Unificada</span>
                            <h3 className="text-base md:text-lg font-black text-zinc-900 dark:text-white uppercase tracking-tight">
                              {calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Botão Atalho "Hoje" */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCalendarMonth(new Date());
                              setSelectedCalendarDate(todayStr);
                            }}
                            className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-xs"
                          >
                            Hoje
                          </button>

                          {/* Opacity & Visibility control for Calendar — only visible in edit mode */}
                          {isHomeEditMode && (
                            <div className="flex items-center gap-1.5 bg-zinc-100/60 dark:bg-zinc-800/50 px-2.5 py-1 rounded-xl border border-zinc-300/30 dark:border-zinc-700/50 animate-in fade-in duration-200">
                              <button
                                onClick={(e) => { e.stopPropagation(); toggleCalendarVisibility(); }}
                                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer p-0.5"
                                title={isCalendarVisible ? 'Ocultar widget de calendário' : 'Exibir widget de calendário'}
                              >
                                {isCalendarVisible ? <Eye size={12} strokeWidth={2.5} /> : <EyeOff size={12} strokeWidth={2.5} className="text-rose-500" />}
                              </button>
                              <div className="w-[1px] h-3.5 bg-zinc-350 dark:bg-zinc-700 mx-0.5" />
                              <Sliders size={11} className="text-zinc-400 dark:text-zinc-500" />
                              <input 
                                type="range" 
                                min="0.2" 
                                max="1" 
                                step="0.05" 
                                value={calendarOpacity} 
                                onChange={(e) => {
                                  e.stopPropagation();
                                  const val = parseFloat(e.target.value);
                                  setCalendarOpacity(val);
                                  localStorage.setItem('cn_calendar_opacity', val.toString());
                                }}
                                className="w-14 h-1 bg-zinc-250 dark:bg-zinc-750 rounded-lg appearance-none cursor-pointer accent-zinc-500 dark:accent-zinc-400"
                                title="Opacidade do calendário"
                              />
                              <span className="text-[8px] font-bold text-zinc-450 dark:text-zinc-500 w-6 text-right mr-1">
                                {Math.round(calendarOpacity * 100)}%
                              </span>

                            </div>
                          )}

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              changeAgendaMonth(-1);
                            }}
                            type="button"
                            className={`p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer ${
                              hasPastPendingEvents ? 'animate-pulse text-amber-500 dark:text-amber-400 font-black' : ''
                            }`}
                          >
                            <ChevronLeft size={16} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              changeAgendaMonth(1);
                            }}
                            type="button"
                            className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                          >
                            <ChevronRight size={16} />
                          </button>
                        </div>
                      </div>

                      {calendarUnavailableSources.length > 0 && (
                        <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                          Dados indisponíveis no momento em {calendarUnavailableSources.join(', ')}.
                        </p>
                      )}
                      {/* Grade Ampliada do Calendário */}
                      <div className="grid grid-cols-7 gap-2">
                        {/* Dias da semana */}
                        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, idx) => (
                          <div key={idx} className="text-center text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase py-2 tracking-wider">{day}</div>
                        ))}

                        {/* Células dos dias do mês */}
                        {(() => {
                          const year = calendarMonth.getFullYear();
                          const month = calendarMonth.getMonth();
                          const firstDayIndex = new Date(year, month, 1).getDay();
                          const totalDays = new Date(year, month + 1, 0).getDate();

                          const cells = [];
                          // Células vazias do mês anterior
                          for (let i = 0; i < firstDayIndex; i++) {
                            cells.push(<div key={`empty-${i}`} className="py-3" />);
                          }

                          // Dias do mês atual
                          for (let day = 1; day <= totalDays; day++) {
                            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                            const isToday = dateStr === todayStr;
                            const isSelected = dateStr === selectedCalendarDate;

                            const dayExams = concursoExamDates.filter(ed => ed.date === dateStr);
                            const isExamDay = dayExams.length > 0;

                            // Filtrar eventos do dia
                            const dayTasks = calendarEvents.tasks.filter(t => {
                              if (t.endDate) {
                                return t.due_date <= dateStr && dateStr <= t.endDate;
                              }
                              return t.due_date === dateStr;
                            });
                            const dayStudies = calendarEvents.studies.filter(s => s.date === dateStr);
                            const dayWorkouts = calendarEvents.workouts.filter(w => w.date === dateStr);
                            const dayFinances = calendarEvents.finances.filter(f => f.date === dateStr);

                            const hasRangeTask = dayTasks.some(t => !!t.endDate);
                            const isHealthProvaDay = dayWorkouts.some(w => {
                              const type = String(w.type || '').trim().toLowerCase();
                              return type.startsWith('prova') || type === 'prova';
                            });
                            const hasImportantTask = dayTasks.some(t => {
                              const isComp = t.completed === true || String(t.completed).toLowerCase() === 'true';
                              const cat = String(t.category || '').trim().toLowerCase();
                              return !isComp && (cat === 'importante' || cat === 'urgente');
                            });

                            const todayBorderClass = isExamDay
                              ? 'border-2 border-purple-500 dark:border-purple-400'
                              : isHealthProvaDay
                                ? 'border-2 border-blue-500 dark:border-blue-400'
                                : hasImportantTask
                                  ? 'border-2 border-red-500 dark:border-red-400'
                                  : 'border-zinc-300 dark:border-zinc-700';

                            cells.push(
                              <div
                                key={`day-${day}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCalendarDate(dateStr);
                                }}
                                className={`py-2.5 md:py-3.5 px-1 rounded-2xl border flex flex-col items-center justify-between min-h-[52px] md:min-h-[62px] relative cursor-pointer transition-all hover:scale-105 active:scale-95 shadow-xs ${
                                  isSelected
                                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-zinc-900 dark:border-white shadow-md font-black scale-105 z-10'
                                    : isToday
                                      ? `bg-zinc-100 dark:bg-zinc-800/80 ${todayBorderClass} text-zinc-900 dark:text-white font-extrabold`
                                      : isExamDay
                                        ? 'bg-purple-500/10 dark:bg-purple-500/15 border-2 border-purple-500 dark:border-purple-400 text-purple-900 dark:text-purple-300 font-extrabold shadow-sm'
                                        : isHealthProvaDay
                                          ? 'bg-blue-500/10 dark:bg-blue-500/15 border-2 border-blue-500 dark:border-blue-400 text-blue-900 dark:text-blue-300 font-extrabold shadow-sm'
                                          : hasImportantTask
                                            ? 'bg-red-500/10 dark:bg-red-500/15 border-2 border-red-500 dark:border-red-400 text-red-900 dark:text-red-300 font-bold'
                                            : hasRangeTask
                                              ? 'bg-rose-500/10 dark:bg-rose-500/20 border-rose-500/30 dark:border-rose-900/50 text-rose-800 dark:text-rose-200'
                                              : 'bg-zinc-50/80 dark:bg-zinc-900/60 border-zinc-200/80 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-zinc-400 dark:hover:border-zinc-600'
                                }`}
                              >
                                <span className="text-xs md:text-sm font-black leading-none">{day}</span>
                                
                                {/* Bolas elegantes indicadoras sob o dia */}
                                <div className="flex gap-1 mt-1 shrink-0 flex-wrap justify-center max-w-full">
                                  {flashcardsDue?.date === dateStr && flashcardsDue.count > 0 && (
                                    <span className="size-2 shrink-0 rounded-full bg-indigo-500" title="Flashcards para revisar" />
                                  )}
                                  {dayStudies.map((s, idx) => {
                                    const isAtrasado = dateStr < todayStr;
                                    return (
                                      <div 
                                        key={`study-${s.id || idx}`}
                                        className={`w-1.5 h-1.5 md:w-2 md:h-2 rounded-full shrink-0 transition-all ${
                                          isAtrasado 
                                            ? 'bg-purple-600 dark:bg-purple-400 shadow-[0_0_6px_rgba(168,85,247,0.85)] scale-110 animate-pulse' 
                                            : 'bg-purple-500/80 dark:bg-purple-400/80'
                                        }`} 
                                      />
                                    );
                                  })}
                                  {dayTasks.filter(t => !t.endDate).map((t, idx) => {
                                    const cat = String(t.category || '').trim().toLowerCase();
                                    const isImportant = cat === 'importante' || cat === 'urgente';
                                    const isAtrasado = dateStr < todayStr && !t.completed;
                                    return (
                                      <div 
                                        key={`task-${t.id || idx}`}
                                        className={`rounded-full shrink-0 transition-all ${
                                          isImportant
                                            ? 'w-2 h-2 md:w-2.5 md:h-2.5 bg-red-600 dark:bg-red-400 ring-2 ring-red-400/50'
                                            : `w-1.5 h-1.5 md:w-2 md:h-2 ${
                                                isAtrasado 
                                                  ? 'bg-red-600 dark:bg-red-400 shadow-[0_0_6px_rgba(239,68,68,0.85)] scale-110 animate-pulse' 
                                                  : 'bg-red-500/80 dark:bg-red-400/80'
                                              }`
                                        }`} 
                                      />
                                    );
                                  })}
                                  {dayFinances.map((f, idx) => {
                                    const isAtrasado = dateStr < todayStr;
                                    return (
                                      <div 
                                        key={`finance-${f.id || idx}`}
                                        className={`w-1.5 h-1.5 md:w-2 md:h-2 rounded-full shrink-0 transition-all ${
                                          isAtrasado 
                                            ? 'bg-emerald-600 dark:bg-emerald-400 shadow-[0_0_6px_rgba(10,185,129,0.85)] scale-110 animate-pulse' 
                                            : 'bg-emerald-500/80 dark:bg-emerald-400/80'
                                        }`} 
                                      />
                                    );
                                  })}
                                  {dayWorkouts.map((w, idx) => {
                                    const isAtrasado = dateStr < todayStr;
                                    return (
                                      <div 
                                        key={`workout-${w.id || idx}`}
                                        className={`w-1.5 h-1.5 md:w-2 md:h-2 rounded-full shrink-0 transition-all ${
                                          isAtrasado 
                                            ? 'bg-cyan-600 dark:bg-cyan-400 shadow-[0_0_6px_rgba(59,130,246,0.85)] scale-110 animate-pulse' 
                                            : 'bg-cyan-500/80 dark:bg-cyan-400/80'
                                        }`} 
                                      />
                                    );
                                  })}
                                  {calendarEvents.notes.some(note => note.date === dateStr) && (
                                    <span className="size-2 rounded-full bg-amber-500" title="Anotações" />
                                  )}
                                </div>
                              </div>
                            );
                          }

                          return cells;
                        })()}
                      </div>
                    </div>

                    {/* Lista de Compromissos do Dia (Direita - Painel Destacado) */}
                    <div className="lg:col-span-4 flex flex-col gap-4 min-w-0 bg-zinc-50/80 dark:bg-zinc-800/40 p-5 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 shadow-inner">
                      <div className="flex justify-between items-center pb-2 border-b border-zinc-200/60 dark:border-zinc-700/50">
                        <div>
                          <h4 className="text-xs font-black text-zinc-900 dark:text-white uppercase tracking-wider">
                            Compromissos
                          </h4>
                          <p className="text-[10px] font-bold text-zinc-400 mt-0.5">
                            {(() => {
                              const parts = selectedCalendarDate.split('-');
                              if (parts.length === 3) {
                                return `${parts[2]}/${parts[1]}/${parts[0]}`;
                              }
                              return selectedCalendarDate;
                            })()}
                          </p>
                        </div>
                        <span className="text-[9px] font-black text-zinc-500 dark:text-zinc-300 uppercase tracking-widest bg-zinc-200/60 dark:bg-zinc-700/60 px-2.5 py-1 rounded-xl">
                          {(() => {
                            const dayExams = concursoExamDates.filter(ed => ed.date === selectedCalendarDate);
                            const dayTasks = calendarEvents.tasks.filter(t => t.endDate ? (t.due_date <= selectedCalendarDate && selectedCalendarDate <= t.endDate) : t.due_date === selectedCalendarDate);
                            const dayStudies = calendarEvents.studies.filter(s => s.date === selectedCalendarDate);
                            const dayWorkouts = calendarEvents.workouts.filter(w => w.date === selectedCalendarDate);
                            const dayFinances = calendarEvents.finances.filter(f => f.date === selectedCalendarDate);
                            return dayExams.length + dayTasks.length + dayStudies.length + dayWorkouts.length + dayFinances.length +
                              selectedNotes.length + Number(selectedFlashcardsDue > 0);
                          })()} itens
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto pr-1 space-y-2 flex flex-col max-h-[360px] custom-scrollbar">
                        {(() => {
                          const dayExams = concursoExamDates.filter(ed => ed.date === selectedCalendarDate);
                          const dayTasks = [...calendarEvents.tasks.filter(t => {
                            if (t.endDate) {
                              return t.due_date <= selectedCalendarDate && selectedCalendarDate <= t.endDate;
                            }
                            return t.due_date === selectedCalendarDate;
                          })].sort((a, b) => {
                            const isCompA = a.completed === true || String(a.completed).toLowerCase() === 'true';
                            const isCompB = b.completed === true || String(b.completed).toLowerCase() === 'true';
                            if (isCompA !== isCompB) return isCompA ? 1 : -1;
                            if (a.due_time && b.due_time) return a.due_time.localeCompare(b.due_time);
                            if (a.due_time) return -1;
                            if (b.due_time) return 1;
                            const priorityMap: Record<string, number> = { 'Urgente': 1, 'Importante': 2, 'Tarefa': 3 };
                            const pA = priorityMap[a.category] || 4;
                            const pB = priorityMap[b.category] || 4;
                            if (pA !== pB) return pA - pB;
                            return a.text.localeCompare(b.text);
                          });
                          const dayStudies = [...calendarEvents.studies.filter(s => s.date === selectedCalendarDate)].sort((a, b) => {
                            return (a.text || '').localeCompare(b.text || '');
                          });
                          const dayWorkouts = calendarEvents.workouts.filter(w => w.date === selectedCalendarDate);
                          const dayFinances = calendarEvents.finances.filter(f => f.date === selectedCalendarDate);

                          const totalCount = dayExams.length + dayTasks.length + dayStudies.length + dayWorkouts.length + dayFinances.length +
                            selectedNotes.length + Number(selectedFlashcardsDue > 0);

                          if (totalCount === 0) {
                            return (
                              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 opacity-60">
                                <CheckCircle2 size={24} className="text-emerald-500 mb-2" />
                                <p className="text-xs font-black text-zinc-700 dark:text-zinc-300 uppercase tracking-wider">Dia Livre</p>
                                <p className="text-[10px] text-zinc-400 mt-1">Nenhum compromisso pendente neste dia</p>
                              </div>
                            );
                          }

                          return (
                            <>
                               {selectedFlashcardsDue > 0 && (
                                 <button type="button"
                                   onClick={() => openAgendaTarget('estudos', { date: selectedCalendarDate, studyTab: 'flashcards' })}
                                   className="flex w-full items-center gap-2.5 rounded-xl border-2 border-indigo-500/50 bg-indigo-500/15 p-2.5 text-left text-indigo-950 transition-colors hover:bg-indigo-500/25 dark:border-indigo-400/60 dark:text-white">
                                   <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
                                     <Layers size={16} aria-hidden="true" />
                                   </span>
                                   <span className="flex-1 text-xs font-bold">Flashcards para revisar hoje</span>
                                   <span className="rounded-lg bg-white/80 px-2.5 py-1 text-xs font-black tabular-nums dark:bg-zinc-900/70">
                                     {selectedFlashcardsDue.toLocaleString('pt-BR')}
                                   </span>
                                 </button>
                               )}
                               {/* Prova de Concurso (Destaque em Roxo) */}
                               {dayExams.map(exam => (
                                 <button type="button"
                                   key={`exam-${exam.id}`}
                                   onClick={() => {
                                     openAgendaTarget('estudos', { date: exam.date, id: exam.id, studyTab: 'concursos' });
                                   }}
                                   title="Abrir no Módulo de Estudos"
                                   className="flex w-full items-center gap-2.5 text-left p-2.5 rounded-xl transition-all duration-200 cursor-pointer hover:scale-[1.01] bg-purple-500/15 dark:bg-purple-500/20 border-2 border-purple-500/50 dark:border-purple-400/60 shadow-sm"
                                 >
                                   <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-purple-500 text-white shadow-xs">
                                     <Target size={16} strokeWidth={2.5} />
                                   </div>
                                   <div className="min-w-0 flex-1">
                                     <p className="text-[9px] font-black uppercase tracking-wider leading-none text-purple-700 dark:text-purple-300 flex items-center gap-1">
                                       🎯 Prova do Concurso
                                     </p>
                                     <p className="text-xs font-black text-purple-950 dark:text-white truncate mt-0.5 leading-none">
                                       {exam.name}
                                     </p>
                                   </div>
                                 </button>
                               ))}
                               {/* Estudos */}
                               {dayStudies.map(s => {
                                 const isRevisao = s.text && (s.text.toLowerCase().includes('revisão') || s.text.toLowerCase().includes('revisao'));
                                 return (
                                   <button type="button"
                                     key={s.id} 
                                     onClick={() => {
                                       openAgendaTarget('estudos', {
                                         date: s.date,
                                         id: s.id,
                                         concursoId: s.concursoId,
                                         studyTab: 'calendar'
                                       });
                                     }}
                                     title="Abrir no módulo de Estudos"
                                     className={`flex w-full items-center gap-2.5 text-left p-2 rounded-xl transition-all duration-200 cursor-pointer hover:scale-[1.01] ${
                                       isRevisao
                                         ? 'bg-amber-500/10 dark:bg-amber-500/10 border-2 border-amber-500/40 dark:border-amber-400/50 shadow-xs'
                                         : 'bg-purple-500/10 dark:bg-purple-500/10 border-2 border-purple-500/40 dark:border-purple-400/50 shadow-xs'
                                     }`}
                                   >
                                     <div className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                                       isRevisao
                                         ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400'
                                         : 'bg-purple-100 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400'
                                     }`}>
                                       <BookOpen size={13} strokeWidth={2.2} />
                                     </div>
                                     <div className="min-w-0 flex-1">
                                       <p className={`text-[9px] font-black uppercase tracking-wider leading-none ${
                                         isRevisao ? 'text-amber-600 dark:text-amber-400' : 'text-purple-600 dark:text-purple-400'
                                       }`}>
                                         {s.isSimulado ? 'Simulado' : isRevisao ? 'Revisão' : 'Estudo'} • Pendente
                                       </p>
                                       <p className="text-[10px] font-bold text-zinc-750 dark:text-zinc-200 truncate mt-0.5 leading-none">{s.text}</p>
                                     </div>
                                   </button>
                                 );
                               })}

                               {/* Tarefas */}
                               {dayTasks.map(t => {
                                 const isCompleted = t.completed === true || String(t.completed).toLowerCase() === 'true';
                                 const cat = String(t.category || '').trim().toLowerCase();
                                 const isImportant = cat === 'importante' || cat === 'urgente';
                                 return (
                                   <button type="button"
                                     key={t.id} 
                                     onClick={() => openAgendaTarget('tarefas', { date: selectedCalendarDate, id: t.id })}
                                     title="Abrir no módulo de Tarefas"
                                     className={`flex w-full items-center gap-2.5 text-left p-2 rounded-xl transition-all duration-200 cursor-pointer hover:scale-[1.01] ${
                                       isCompleted
                                         ? 'bg-zinc-100/40 dark:bg-zinc-800/20 border border-zinc-200/25 dark:border-zinc-800/30 opacity-40'
                                         : isImportant
                                           ? 'bg-red-500/15 dark:bg-red-500/20 border-l-4 border-l-red-500 border-t border-r border-b border-red-500/35 dark:border-red-400/40 shadow-sm font-black'
                                           : 'bg-red-500/10 dark:bg-red-500/10 border border-red-500/20 dark:border-red-400/30 shadow-xs'
                                     }`}
                                   >
                                     <div className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                                       isCompleted
                                         ? 'bg-zinc-200/60 dark:bg-zinc-800/60 text-zinc-400 dark:text-zinc-500'
                                         : 'bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400'
                                     }`}>
                                       {isImportant ? (
                                         <AlertCircle size={13} strokeWidth={2.2} />
                                       ) : (
                                         <ListTodo size={13} strokeWidth={2.2} />
                                       )}
                                     </div>
                                     <div className="min-w-0 flex-1">
                                       <p className={`text-[9px] font-black uppercase tracking-wider leading-none ${
                                         isCompleted ? 'text-zinc-400 dark:text-zinc-550' : 'text-red-600 dark:text-red-400'
                                       }`}>
                                         {isImportant ? '⚠️ Tarefa Importante' : 'Tarefa'} {!isCompleted && '• Pendente'}
                                       </p>
                                       <p className={`text-[10px] font-bold text-zinc-750 dark:text-zinc-200 truncate mt-0.5 leading-none ${
                                         isCompleted ? 'line-through opacity-50' : ''
                                       }`}>{t.text}</p>
                                     </div>
                                   </button>
                                 );
                               })}

                               {/* Treinos */}
                               {dayWorkouts.map(w => (
                                   <button type="button"
                                     key={w.id} 
                                     onClick={() => {
                                       sessionStorage.setItem('saude_active_tab', 'planner');
                                       openAgendaTarget('saude', { date: w.date, id: w.id });
                                     }}
                                     title="Abrir no módulo de Saúde"
                                     className="flex w-full items-center gap-2.5 text-left p-2 rounded-xl transition-all duration-200 cursor-pointer hover:scale-[1.01] bg-blue-500/10 border-2 border-blue-500/40 dark:border-blue-400/50 shadow-xs"
                                   >
                                     <div className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 bg-cyan-100 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400">
                                       <Activity size={13} strokeWidth={2.2} />
                                     </div>
                                     <div className="min-w-0 flex-1">
                                       <p className="text-[9px] font-black uppercase tracking-wider leading-none text-blue-600 dark:text-blue-400">
                                         Treino • Pendente
                                       </p>
                                       <p className="text-[10px] font-bold text-zinc-750 dark:text-zinc-200 truncate mt-0.5 leading-none">{w.type}{w.muscles && w.muscles.length > 0 ? ` (${w.muscles.join(', ')})` : ''}</p>
                                     </div>
                                   </button>
                               ))}

                               {/* Finanças */}
                               {dayFinances.map(f => (
                                 <button type="button"
                                   key={f.id} 
                                   onClick={() => openAgendaTarget('financas', { date: f.date, id: f.id })}
                                   title="Abrir no módulo de Finanças"
                                   className="flex w-full items-center gap-2.5 text-left p-2 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/10 border border-emerald-500/30 dark:border-emerald-400/45 shadow-xs cursor-pointer hover:scale-[1.01] transition-all duration-200"
                                 >
                                   <div className="w-7 h-7 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                     <Wallet size={13} strokeWidth={2.2} />
                                   </div>
                                   <div className="min-w-0 flex-1">
                                     <p className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider leading-none">
                                       Despesa • Pendente
                                     </p>
                                     <p className="text-[10px] font-bold text-zinc-750 dark:text-zinc-200 truncate mt-0.5 leading-none">
                                       {f.name}
                                     </p>
                                   </div>
                                   <span className="text-[9px] font-bold text-emerald-650 dark:text-emerald-400 shrink-0">
                                     {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(f.amount)}
                                   </span>
                                 </button>
                               ))}
                               {selectedNotes.map(note => (
                                 <button key={`note-${note.id}`} type="button"
                                   onClick={() => openAgendaTarget('anotacoes', { date: note.date, id: note.id })}
                                   className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2 text-left">
                                   <StickyNote size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
                                   <span className="min-w-0">
                                     <span className="block text-[9px] font-black uppercase text-amber-700 dark:text-amber-400">{note.category || 'Anotação'}</span>
                                     <span className="block truncate text-[10px] font-bold">{note.title || 'Sem título'}</span>
                                   </span>
                                 </button>
                               ))}
                            </>
                          );
                        })()}
                      </div>
                    </div>

                  </div>
                </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default HubHome;
