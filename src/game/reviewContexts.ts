import { questionKey } from './battle';
import type { Question } from './types';

export interface ReviewContext {
  key: string;
  objective: string;
  family: string;
  context: string;
  expectedAnswer: string;
}

// 同一子考點：肯定陳述句的單數第三人稱 be。題目來源為正式 A1 題庫。
export const REVIEW_CONTEXTS: readonly ReviewContext[] = [
  { key: 'choice:【職場文法】David ___ an engineer at a tech company in Taipei.', objective: 'g:be_verb', family: 'occupation', context: 'work', expectedAnswer: 'is' },
  { key: 'choice:【學校文法】Our teacher ___ in the classroom before 8:00 every morning.', objective: 'g:be_verb', family: 'location', context: 'school', expectedAnswer: 'is' },
  { key: 'choice:【家庭文法】My grandmother ___ seventy years old.', objective: 'g:be_verb', family: 'age', context: 'home', expectedAnswer: 'is' },
  { key: 'choice:【倒裝】Only after the audit ___ the scale of the discrepancy.', objective: 'g:restricted_inversion', family: 'audit-revelation', context: 'corporate-audit', expectedAnswer: 'did the board recognise' },
  { key: 'choice:【倒裝】Only when the allocation became public ___ the conflict of interest.', objective: 'g:restricted_inversion', family: 'public-disclosure', context: 'public-allocations', expectedAnswer: 'did the members acknowledge' },
  { key: 'choice:【文法】Only after the discrepancy was pointed out ___ the two bookings had been treated differently.', objective: 'g:restricted_inversion', family: 'customer-explanation', context: 'booking-service', expectedAnswer: 'did the agent explain why' },
  { key: "choice:【時態】The trial is still under way. Researchers ___ the new coating for six months now.", objective: "g:ongoing_present_perfect_progressive", family: "materials-testing", context: "research", expectedAnswer: "have been testing" },
  { key: "choice:【時態語意】She began lessons last spring and still attends them. Which form links that start to an activity continuing now? She ___ the language for almost a year.", objective: "g:ongoing_present_perfect_progressive", family: "ongoing-lessons", context: "education", expectedAnswer: "has been studying" },
  { key: "choice:【時態】Our competitors ___ aggressively in artificial intelligence for the past few years to gain market share.", objective: "g:ongoing_present_perfect_progressive", family: "business-investment", context: "industry", expectedAnswer: "have been investing" },
  { key: "choice:【文法】The phrase is one to ___ the recipient can assent without agreeing to the proposed action.", objective: "g:preposition_relative_which", family: "assent-wording", context: "interpretation", expectedAnswer: "which" },
  { key: "choice:【文法】The assurance is one on ___ the buyer cannot rely without knowing its limits.", objective: "g:preposition_relative_which", family: "reliance-guarantee", context: "commerce", expectedAnswer: "which" },
  { key: "choice:【文法】The inference depends on a premise, the truth of ___ has not been established.", objective: "g:preposition_relative_which", family: "evaluating-premise", context: "argumentation", expectedAnswer: "which" },
  { key: 'choice:【比較級】My new smartphone is ___ than the old one, and it takes better photos.', objective: 'g:a2_comparatives_context', family: 'device-comparison', context: 'electronics', expectedAnswer: 'more modern' },
  { key: "choice:【比較級】I think taking the train is ___ than driving because there's no traffic.", objective: 'g:a2_comparatives_context', family: 'commute-speed', context: 'transit', expectedAnswer: 'faster' },
  { key: 'choice:【比較級】My coffee is ___ than yours. Yours is too sweet.', objective: 'g:a2_comparatives_context', family: 'taste-comparison', context: 'cafe', expectedAnswer: 'more bitter' },
  { key: 'choice:【情態動詞】Customers ___ keep the original box for any item EXCHANGE.', objective: 'g:a2p_modals_obligation_context', family: 'return-policy', context: 'retail', expectedAnswer: 'must' },
  { key: 'choice:【情態動詞】Passengers ___ show their tickets before getting on the bus.', objective: 'g:a2p_modals_obligation_context', family: 'boarding-rule', context: 'public-transit', expectedAnswer: 'have to' },
  { key: 'choice:【情態動詞】You ___ speak loudly in the library. People are studying.', objective: 'g:a2p_modals_obligation_context', family: 'quiet-etiquette', context: 'library', expectedAnswer: 'must not' },
  { key: 'choice:【條件句】If you ___ the red button, the machine will shut down immediately.', objective: 'g:b1_first_conditional_context', family: 'safety-trigger', context: 'factory-operation', expectedAnswer: 'press' },
  { key: 'choice:【條件句】We will give you a 10% discount if you ___ the premium plan today.', objective: 'g:b1_first_conditional_context', family: 'subscription-offer', context: 'commerce', expectedAnswer: 'purchase' },
  { key: 'choice:【條件句】If she ___ hard for the test, she will definitely get a high score.', objective: 'g:b1_first_conditional_context', family: 'exam-preparation', context: 'education', expectedAnswer: 'studies' },
  { key: 'choice:【文法】We need a software developer ___ has experience in creating mobile applications.', objective: 'g:b1p_relative_who_context', family: 'tech-recruitment', context: 'hiring', expectedAnswer: 'who' },
  { key: 'choice:【文法】The museum guide ___ explained the history of the painting was very knowledgeable.', objective: 'g:b1p_relative_who_context', family: 'exhibition-tour', context: 'museum', expectedAnswer: 'who' },
  { key: 'choice:【文法】The activist ___ spoke at the climate summit urged leaders to take immediate action.', objective: 'g:b1p_relative_who_context', family: 'climate-summit', context: 'environment-policy', expectedAnswer: 'who' },
  { key: 'choice:【假設語氣】If they had implemented the new security protocols, the data breach ___.', objective: 'g:b2_third_conditional_context', family: 'incident-prevention', context: 'cybersecurity', expectedAnswer: "wouldn't have happened" },
  { key: 'choice:【假設語氣】If the engineers had detected the fuel leak earlier, the rocket ___ during the launch sequence.', objective: 'g:b2_third_conditional_context', family: 'launch-safety', context: 'aerospace', expectedAnswer: 'would not have exploded' },
  { key: 'choice:【假設語氣】If the researchers had asked for patient consent, the genetic study ___ so much public outrage.', objective: 'g:b2_third_conditional_context', family: 'research-ethics', context: 'bioethics', expectedAnswer: 'would not have caused' },
];

const byObjective = new Map<string, ReviewContext[]>();
for (const context of REVIEW_CONTEXTS) {
  const group = byObjective.get(context.objective) ?? [];
  group.push(context);
  byObjective.set(context.objective, group);
}

export function preferReviewContext(
  objective: string,
  candidates: readonly Question[],
  history: Readonly<Record<string, { correct: number; wrong: number }>>,
): readonly Question[] {
  const group = byObjective.get(objective);
  if (!group) return candidates;

  const seen = group.filter(entry => (history[entry.key]?.correct ?? 0) + (history[entry.key]?.wrong ?? 0) > 0);
  if (!seen.some(entry => (history[entry.key]?.correct ?? 0) > 0)) return candidates;

  const byKey = new Map(group.map(entry => [entry.key, entry]));
  const fresh = candidates.filter(question => {
    const key = questionKey(question);
    const entry = byKey.get(key);
    return entry && !history[key] && seen.every(previous => previous.family !== entry.family && previous.context !== entry.context);
  });
  return fresh.length ? fresh : candidates;
}

export function crossContextStats(history: Readonly<Record<string, { correct: number; wrong: number }>>): {
  trackedObjectives: number;
  shiftedObjectives: number;
} {
  let trackedObjectives = 0;
  let shiftedObjectives = 0;
  for (const entries of byObjective.values()) {
    const solved = entries.filter(entry => (history[entry.key]?.correct ?? 0) > 0);
    if (solved.length === 0) continue;
    trackedObjectives++;
    // 須存在至少兩道在 family 與 context 兩維度皆相異的已答對題目
    const hasBothDistinct = solved.some((a, i) => solved.slice(i + 1).some(b => a.family !== b.family && a.context !== b.context));
    if (hasBothDistinct) shiftedObjectives++;
  }
  return { trackedObjectives, shiftedObjectives };
}
