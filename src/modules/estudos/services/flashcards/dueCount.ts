import { supabase } from '../../../../services/supabase';
import { getEndOfDay, getStartOfDay } from '../../../../utils/dateUtils';
import { State } from '../../types/flashcards';
import type { CardSchedulingState, CardWithState, Flashcard } from '../../types/flashcards';

async function getReviewUserId() {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  return session?.user.id;
}

function queryPendingReviews(userId: string, now: Date, countOnly: boolean) {
  return supabase.from('flashcard_scheduling_state')
    .select(countOnly ? 'card_id, flashcard_cards!inner(id)' : '*, flashcard_cards!inner(*)',
      countOnly ? { count: 'exact', head: true } : undefined)
    .eq('user_id', userId)
    .eq('flashcard_cards.is_deleted', false)
    .eq('flashcard_cards.is_suspended', false)
    .in('state', [State.Learning, State.Review, State.Relearning])
    .lte('due_at', getEndOfDay(now).toISOString());
}

export async function countFlashcardsDueToday(now: Date) {
  const userId = await getReviewUserId();
  if (!userId) return 0;

  const { count, error } = await queryPendingReviews(userId, now, true);
  if (error) throw error;
  return count ?? 0;
}

export async function listFlashcardsScheduledToday(now: Date, limit: number): Promise<CardWithState[]> {
  const userId = await getReviewUserId();
  if (!userId || limit < 1) return [];

  const startOfDay = getStartOfDay(now).toISOString();
  const cards: CardWithState[] = [];
  while (cards.length < limit) {
    const pageSize = Math.min(250, limit - cards.length);
    const { data, error } = await queryPendingReviews(userId, now, false)
      .gte('due_at', startOfDay)
      .order('due_at')
      .order('card_id')
      .range(cards.length, cards.length + pageSize - 1)
      .returns<(CardSchedulingState & { flashcard_cards: Flashcard })[]>();

    if (error) throw error;
    if (!data?.length) break;
    for (const { flashcard_cards: card, ...scheduling } of data) cards.push({ card, scheduling });
    if (data.length < pageSize) break;
  }
  return cards;
}
