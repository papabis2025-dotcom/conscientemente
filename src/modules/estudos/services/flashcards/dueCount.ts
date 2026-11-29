import { supabase } from '../../../../services/supabase';
import { getEndOfDay } from '../../../../utils/dateUtils';
import { State } from '../../types/flashcards';

export async function countFlashcardsDueToday(now: Date) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return 0;

  const { count, error } = await supabase.from('flashcard_scheduling_state')
    .select('card_id, flashcard_cards!inner(id)', { count: 'exact', head: true })
    .eq('user_id', session.user.id)
    .eq('flashcard_cards.is_deleted', false)
    .eq('flashcard_cards.is_suspended', false)
    .in('state', [State.Learning, State.Review, State.Relearning])
    .lte('due_at', getEndOfDay(now).toISOString());

  if (error) throw error;
  return count ?? 0;
}
