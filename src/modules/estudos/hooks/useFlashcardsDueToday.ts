import { useEffect, useState } from 'react';
import { getLocalDateString } from '../../../utils/dateUtils';
import { countFlashcardsDueToday } from '../services/flashcards/dueCount';

export function useFlashcardsDueToday(enabled = true) {
  const [due, setDue] = useState<{ date: string; count: number } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let revision = 0;
    let timer: number;
    const refresh = async () => {
      const current = ++revision;
      const now = new Date();
      const date = getLocalDateString(now);
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, nextDay.getTime() - now.getTime());
      try {
        const count = await countFlashcardsDueToday(now);
        if (current === revision) setDue({ date, count });
      } catch (error) {
        if (current === revision) setDue(null);
        console.error('Erro ao carregar revisões de flashcards:', error);
      }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      revision++;
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [enabled]);

  return enabled && due?.date === getLocalDateString() ? due : null;
}
