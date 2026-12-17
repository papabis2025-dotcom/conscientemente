export type TrueFalseAnswer = 'CERTO' | 'ERRADO';

export interface ParsedTrueFalseBack {
  answer: TrueFalseAnswer;
  explanation: string;
}

/**
 * Formats the answer ('CERTO' | 'ERRADO') and optional explanation into the
 * persisted `back` string of a `true_false` flashcard.
 */
export function formatTrueFalseBack(answer: TrueFalseAnswer, explanation?: string): string {
  const cleanExplanation = (explanation || '').trim();
  return cleanExplanation ? `${answer}\n${cleanExplanation}` : answer;
}

/**
 * Parses the persisted `back` string of a `true_false` flashcard into its
 * answer ('CERTO' | 'ERRADO') and optional explanation.
 */
export function parseTrueFalseBack(back: string): ParsedTrueFalseBack {
  const raw = (back || '').trim();
  const match = raw.match(/^(CERTO|ERRADO)(?:\s*\r?\n([\s\S]*))?$/i);
  if (match) {
    return {
      answer: match[1].toUpperCase() as TrueFalseAnswer,
      explanation: (match[2] || '').trim(),
    };
  }
  const upper = raw.toUpperCase();
  if (upper.startsWith('ERRADO')) {
    return { answer: 'ERRADO', explanation: raw.slice(6).replace(/^[\s\-—:]+/, '').trim() };
  }
  if (upper.startsWith('CERTO')) {
    return { answer: 'CERTO', explanation: raw.slice(5).replace(/^[\s\-—:]+/, '').trim() };
  }
  return { answer: 'CERTO', explanation: raw };
}
