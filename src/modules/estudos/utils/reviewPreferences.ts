export const COURSE_REVIEW_PREFS_KEY = 'estudos_review_prefs_by_course';
const DEFAULT_REVIEW_DAYS = [7, 30, 90, 15, 45];

interface ReviewPreferences {
  days: number[];
  locked: boolean;
}

export function readCourseReviewPreferencesMap(value: unknown): Record<string, Partial<ReviewPreferences>> {
  try {
    const map = typeof value === 'string' ? JSON.parse(value) : value;
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

export function mergeCourseReviewPreferencesMaps(base: unknown, updates: unknown) {
  const merged = { ...readCourseReviewPreferencesMap(base) };
  for (const [courseId, prefs] of Object.entries(readCourseReviewPreferencesMap(updates))) {
    merged[courseId] = { ...merged[courseId], ...prefs };
  }
  return merged;
}

export function getCourseReviewPreferences(storage: Pick<Storage, 'getItem'>, courseId: string): ReviewPreferences {
  const prefs = readCourseReviewPreferencesMap(storage.getItem(COURSE_REVIEW_PREFS_KEY))[courseId];
  let days = prefs?.days;
  if (!Array.isArray(days)) {
    try {
      days = JSON.parse(storage.getItem('estudos_custom_review_days') || 'null');
    } catch {
      days = undefined;
    }
  }
  return {
    days: Array.isArray(days) && days.length ? days : DEFAULT_REVIEW_DAYS,
    locked: prefs?.locked ?? storage.getItem('estudos_review_days_locked') === 'true'
  };
}
