/**
 * Feedback routing of a first-round interview (D1 P3 §7).
 * expected: reviewers who still count (not excused) · submitted: how many of them have given feedback · likes: how many liked.
 * Returns 'BLOCKED' (nobody left to ask), null (still waiting) or the outcome.
 */
export function route({ expected, submitted, likes }) {
  if (expected === 0) return 'BLOCKED';
  if (submitted < expected) return null;
  if (likes === expected) return 'ALL_LIKE';
  if (likes === 0) return 'NONE_LIKE';
  return 'SOME_LIKE';
}
