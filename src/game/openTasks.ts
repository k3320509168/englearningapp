export const MAX_OPEN_ASSESSMENTS = 100;

export type OpenTaskId = 'caravan-negotiation' | 'workshop-dispatch';
export type OpenVerdict = 'met' | 'not_met' | 'unassessed';
export type OpenChannel = 'writing' | 'speech_transcript' | 'keyboard_fallback';

export interface OpenCriterionResult {
  id: string;
  label: string;
  status: OpenVerdict;
}

export interface OpenAssessment {
  attemptId: string;
  taskId: OpenTaskId;
  taskVersion: string;
  rubricVersion: string;
  objective: string;
  turn: number;
  channel: OpenChannel;
  verdict: OpenVerdict;
  reasons: string[];
  criteria: OpenCriterionResult[];
  at: number;
}

export interface OpenTaskTurnPrompt {
  taskId: OpenTaskId;
  turn: number;
  title: string;
  objective: string;
  prompt: string;
  criteriaLabels: readonly string[];
  example: string;
}

export const OPEN_TASKS: Record<OpenTaskId, { taskVersion: string; rubricVersion: string; objective: string; turns: readonly OpenTaskTurnPrompt[] }> = {
  'caravan-negotiation': {
    taskVersion: 'v1',
    rubricVersion: 'r1',
    objective: 'p:constraint_adjustment_open',
    turns: [
      {
        taskId: 'caravan-negotiation',
        turn: 1,
        title: '第一輪：說明改道依據（2.8 噸對 2.5 噸限重）',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Explain in 1–2 sentences why the caravan cannot take the 2.5-tonne stone bridge and which route we should take instead.',
        criteriaLabels: ['提出改走森林路（安全替代路線）', '說明總重超過石橋 2.5 噸上限'],
        example: 'We should divert via the forest road because our 2.8-tonne wagon exceeds the 2.5-tonne bridge limit.',
      },
      {
        taskId: 'caravan-negotiation',
        turn: 2,
        title: '第二輪：NPC 新增天候延誤與 4 點前通知客戶條件',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Captain: "Heavy rain narrowed the forest road, adding 25 minutes instead of 10. The client must know before 4 p.m." Update your proposal in 1–3 sentences.',
        criteriaLabels: ['維持改走森林路並保留重量理由', '提出在下午 4 點前通知客戶的新安排'],
        example: 'We still need the forest road since 2.8 tonnes exceeds the bridge limit, and we will call the client before 4 p.m. about the 25-minute delay.',
      },
    ],
  },
  'workshop-dispatch': {
    taskVersion: 'v1',
    rubricVersion: 'r1',
    objective: 'p:constraint_adjustment_open',
    turns: [
      {
        taskId: 'workshop-dispatch',
        turn: 1,
        title: '補寄工作坊教材安排',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Absent participants may complete the task later, but the exercise sheet was only posted in live chat while the video shows the demo. Propose what to send and why.',
        criteriaLabels: ['提供錄影並附上練習單／教材', '說明是為了讓缺席者事後能完成同一份練習'],
        example: 'Please upload the exercise sheet together with the recording so absent attendees can finish the same task later.',
      },
    ],
  },
};

// 只做保守正規化（英美拼寫與常見縮寫還原），不猜測未知詞彙。
function normalizeOpenText(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, "'")
    .replace(/\bcan't\b/g, 'cannot')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/\b(?:don't|doesn't|didn't)\b/g, 'do not')
    .replace(/\b(?:isn't|aren't|wasn't|weren't)\b/g, 'is not')
    .replace(/\b(?:shouldn't|wouldn't|couldn't)\b/g, 'should not')
    .replace(/\btonnes?\b/g, 'tons')
    .replace(/\bprogramme\b/g, 'program')
    .replace(/\bcancelled\b/g, 'canceled')
    .replace(/\bforrest\b/g, 'forest')
    .replace(/\bbridg\b/g, 'bridge')
    .replace(/\bmsg\b/g, 'message')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitClauses(text: string): string[] {
  return text
    .split(/(?:[.!?;]+|\b(?:but|however|though|although|yet|while|whereas|and|so|because|since|as)\b)/g)
    .map(c => c.trim())
    .filter(Boolean);
}

// 排除「not only ...」等修辭否定，避免誤判成動作否定。
function hasBlockingNegationBefore(clause: string, index: number): boolean {
  const before = clause.slice(Math.max(0, index - 36), index);
  if (/\bnot only\b/.test(before)) return false;
  return /\b(?:not|never|do not|cannot|should not|avoid|skip|refuse|without|instead of|rather than|unable to)\b/.test(before);
}

function clauseProposesAction(clause: string, targetRe: RegExp): 'affirmed' | 'negated' | 'none' {
  const match = targetRe.exec(clause);
  if (!match) return 'none';
  const hasAction = /\b(?:tak(?:e|ing)|us(?:e|ing)|go(?:ing)?|choos(?:e|ing)|pick(?:ing)?|select(?:ing)?|suggest(?:ing)?|recommend(?:ing)?|divert(?:ing)?|switch(?:ing)?|rerout(?:e|ing)|follow(?:ing)?|cross(?:ing)?|keep(?:ing)?|stay(?:ing)?|need(?:ing)?|should|must|will|can|via|send(?:ing)?|shar(?:e|ing)|attach(?:ing)?|includ(?:e|ing)|upload(?:ing)?|post(?:ing)?|provid(?:e|ing)|email(?:ing)?|giv(?:e|ing)|call(?:ing)?|phon(?:e|ing)|messag(?:e|ing)|text(?:ing)?|notify(?:ing)?|inform(?:ing)?|tell(?:ing)?|contact(?:ing)?|updat(?:e|ing)|alert(?:ing)?|warn(?:ing)?|requir(?:e|ing)|ask(?:ing)?)\b/.test(clause);
  if (!hasAction) return 'none';
  return hasBlockingNegationBefore(clause, match.index) ? 'negated' : 'affirmed';
}

const FOREST_TARGET = /\b(?:forest(?:\s+(?:road|route|path|way))?|woodland(?:\s+(?:road|route|path))?|longer\s+(?:road|route)|6[\s-]*ton(?:s)?\s+(?:road|route)|alternative\s+route)\b/;
const BRIDGE_TARGET = /\b(?:stone\s+bridge|bridge|short\s+route|shorter\s+route|2\.5[\s-]*ton(?:s)?\s+bridge)\b/;

function evaluateCaravanOpen(norm: string, turn: number): { verdict: OpenVerdict; reasons: string[]; criteria: OpenCriterionResult[] } {
  const clauses = splitClauses(norm);
  let proposeForest = false;
  let negatedForest = false;
  let unsafeBridge = false;
  let bridgeLimitReason = false;
  let mismatchWeight = false;
  let ignoredConstraint = false;

  for (const clause of clauses) {
    if (/\b(?:ignore|disregard|forget)\b[\w\s]{0,20}\b(?:limit|weight|cap|rule)\b/.test(clause)) {
      ignoredConstraint = true;
    }
    if (/\b(?:driver|horse)\b[\w\s]{0,16}\b(?:too heavy|exceed)\b/.test(clause)
      || /\bbridge\b[\w\s]{0,20}\b(?:carries|holds|limit(?:ed)?\s+to)\s+(?:6|six|3|four|five)\b/.test(clause)
      || /\b(?:weighs?|weight\s+is)\s+(?:1\.\d|2\.[0-4])\s*tons?\b/.test(clause)) {
      mismatchWeight = true;
    }
    const forestAct = clauseProposesAction(clause, FOREST_TARGET);
    if (forestAct === 'affirmed') proposeForest = true;
    if (forestAct === 'negated') negatedForest = true;

    const bridgeAct = clauseProposesAction(clause, BRIDGE_TARGET);
    if (bridgeAct === 'affirmed' && !/\b(?:cannot|unsafe|not safe|exceeds?|over(?:weight)?|too heavy|avoid|skip|instead of|rather than|limit)\b/.test(clause)) {
      unsafeBridge = true;
    }

    const mentionsWeight = /\b(?:exceeds?|over(?:weight)?|above|more than|heavier than|too heavy|2\.8|2\.5|limit|cap|capacity|unsafe|not safe|cannot carry|cannot hold)\b/.test(clause);
    const mentionsBridgeOrCargo = /\b(?:bridge|2\.5|2\.8|wagon|caravan|cargo|load|weight|tons?)\b/.test(clause);
    if (mentionsWeight && mentionsBridgeOrCargo && !/\b(?:safe to cross|within the limit)\b/.test(clause)) {
      bridgeLimitReason = true;
    }
  }

  let notifyClient = false;
  let notifyViolated = false;
  if (turn === 2) {
    for (const clause of clauses) {
      const notifyAct = clauseProposesAction(clause, /\b(?:client|customer|buyer|them)\b/);
      const mentionsContact = /\b(?:call|phone|message|text|email|notify|inform|tell|contact|update|alert|warn|let\s+(?:the\s+)?(?:client|customer|them)\s+know)\b/.test(clause);
      if (mentionsContact && /\b(?:client|customer|buyer|them)\b/.test(clause)) {
        if (hasBlockingNegationBefore(clause, clause.search(/\b(?:call|phone|message|text|email|notify|inform|tell|contact|update|alert|warn|let)\b/))) {
          notifyViolated = true;
        } else if (/\b(?:after\s+(?:4|four)|at\s+(?:5|6|7|8|9)|tomorrow|next\s+day)\b/.test(clause)) {
          notifyViolated = true;
        } else if (/\b(?:before\s+(?:4|four)|by\s+(?:4|four)|ahead\s+of\s+(?:4|four)|prior\s+to\s+(?:4|four)|earlier\s+than\s+(?:4|four)|in\s+advance|right\s+away|now|immediately)\b/.test(clause)) {
          notifyClient = true;
        }
      } else if (notifyAct === 'negated') {
        notifyViolated = true;
      }
    }
  }

  const criteria: OpenCriterionResult[] = [
    {
      id: 'propose_forest',
      label: OPEN_TASKS['caravan-negotiation'].turns[turn - 1].criteriaLabels[0],
      status: negatedForest || unsafeBridge ? 'not_met' : proposeForest ? 'met' : 'unassessed',
    },
    {
      id: 'bridge_limit_reason',
      label: turn === 2 ? '保留 2.8 噸超過橋限重之依據' : OPEN_TASKS['caravan-negotiation'].turns[0].criteriaLabels[1],
      status: mismatchWeight || ignoredConstraint ? 'not_met' : bridgeLimitReason ? 'met' : 'unassessed',
    },
  ];
  if (turn === 2) {
    criteria.push({
      id: 'notify_before_four',
      label: OPEN_TASKS['caravan-negotiation'].turns[1].criteriaLabels[1],
      status: notifyViolated ? 'not_met' : notifyClient ? 'met' : (proposeForest && bridgeLimitReason ? 'not_met' : 'unassessed'),
    });
  }

  const reasons: string[] = [];
  if (unsafeBridge) reasons.push('unsafe_bridge_route');
  if (negatedForest) reasons.push('negated_target_route');
  if (proposeForest && unsafeBridge) reasons.push('contradictory_arrangement');
  if (mismatchWeight) reasons.push('factual_constraint_mismatch');
  if (ignoredConstraint) reasons.push('ignored_constraint');
  if (turn === 2 && notifyViolated) reasons.push('deadline_or_notice_violated');
  if (turn === 2 && !notifyClient && !notifyViolated && proposeForest && bridgeLimitReason) reasons.push('missing_updated_constraint');

  if (reasons.length > 0) return { verdict: 'not_met', reasons, criteria };
  if (criteria.every(c => c.status === 'met')) {
    return { verdict: 'met', reasons: ['accepted_paraphrase', 'preserved_constraint'], criteria };
  }
  return { verdict: 'unassessed', reasons: ['unsupported_expression'], criteria };
}

function evaluateWorkshopOpen(norm: string): { verdict: OpenVerdict; reasons: string[]; criteria: OpenCriterionResult[] } {
  const clauses = splitClauses(norm);
  let sharesBoth = false;
  let recordingOnlyOrBlocked = false;
  let explainsPurpose = false;

  for (const clause of clauses) {
    if (/\b(?:only\s+(?:send|share|upload|give)\s+(?:the\s+)?recording|(?:recording|video)\s+alone|do not\s+(?:send|share|include|upload)\s+(?:the\s+)?(?:exercise|sheet|handout|worksheet)|must\s+attend\s+live|require\s+everyone\s+to\s+join\s+live)\b/.test(clause)) {
      recordingOnlyOrBlocked = true;
    }
    const actionSheet = clauseProposesAction(clause, /\b(?:exercise\s+sheet|worksheet|handout|exercise|task\s+sheet|materials?)\b/);
    if (actionSheet === 'negated') recordingOnlyOrBlocked = true;
    const mentionsRecording = /\b(?:recording|video|demo|demonstration)\b/.test(clause);
    if (actionSheet === 'affirmed' && (mentionsRecording || /\b(?:together|alongside|with|also|both)\b/.test(clause) || /\b(?:share|send|attach|upload|include|provide|post)\b/.test(clause))) {
      sharesBoth = true;
    }
    if (/\b(?:absent|miss(?:ed)?|cannot\s+attend|not\s+attend|later|afterward|catch\s+up)\b/.test(clause)
      && /\b(?:complete|finish|do|follow|practice|exercise|task)\b/.test(clause)) {
      explainsPurpose = true;
    }
  }

  const criteria: OpenCriterionResult[] = [
    {
      id: 'share_sheet_with_recording',
      label: OPEN_TASKS['workshop-dispatch'].turns[0].criteriaLabels[0],
      status: recordingOnlyOrBlocked ? 'not_met' : sharesBoth ? 'met' : 'unassessed',
    },
    {
      id: 'enable_absent_completion',
      label: OPEN_TASKS['workshop-dispatch'].turns[0].criteriaLabels[1],
      status: recordingOnlyOrBlocked ? 'not_met' : explainsPurpose ? 'met' : 'unassessed',
    },
  ];
  if (recordingOnlyOrBlocked) return { verdict: 'not_met', reasons: ['omitted_required_material'], criteria };
  if (sharesBoth && explainsPurpose) return { verdict: 'met', reasons: ['accepted_paraphrase', 'preserved_constraint'], criteria };
  return { verdict: 'unassessed', reasons: ['unsupported_expression'], criteria };
}

export function evaluateOpenTask(
  taskId: OpenTaskId,
  turn: number,
  rawText: string,
  opts: { channel: OpenChannel; asrReliable?: boolean; attemptId: string; now?: number },
): OpenAssessment {
  const def = OPEN_TASKS[taskId];
  const turnDef = def.turns[Math.max(0, Math.min(def.turns.length - 1, turn - 1))];
  const now = opts.now ?? Date.now();
  const baseCriteria: OpenCriterionResult[] = turnDef.criteriaLabels.map((label, idx) => ({
    id: `c${idx + 1}`,
    label,
    status: 'unassessed',
  }));

  if (opts.channel === 'speech_transcript' && opts.asrReliable === false) {
    return {
      attemptId: opts.attemptId, taskId, taskVersion: def.taskVersion, rubricVersion: def.rubricVersion,
      objective: def.objective, turn: turnDef.turn, channel: opts.channel, verdict: 'unassessed',
      reasons: ['unreliable_speech_transcript'], criteria: baseCriteria, at: now,
    };
  }
  const norm = normalizeOpenText(rawText);
  const tokens = norm ? norm.split(/\s+/).filter(Boolean) : [];
  if (tokens.length < 4) {
    return {
      attemptId: opts.attemptId, taskId, taskVersion: def.taskVersion, rubricVersion: def.rubricVersion,
      objective: def.objective, turn: turnDef.turn, channel: opts.channel, verdict: 'unassessed',
      reasons: ['insufficient_response'], criteria: baseCriteria, at: now,
    };
  }

  const out = taskId === 'caravan-negotiation'
    ? evaluateCaravanOpen(norm, turnDef.turn)
    : evaluateWorkshopOpen(norm);

  return {
    attemptId: opts.attemptId,
    taskId,
    taskVersion: def.taskVersion,
    rubricVersion: def.rubricVersion,
    objective: def.objective,
    turn: turnDef.turn,
    channel: opts.channel,
    verdict: out.verdict,
    reasons: out.reasons,
    criteria: out.criteria,
    at: now,
  };
}

const VALID_TASKS: readonly OpenTaskId[] = ['caravan-negotiation', 'workshop-dispatch'];
const VALID_VERDICTS: readonly OpenVerdict[] = ['met', 'not_met', 'unassessed'];
const VALID_CHANNELS: readonly OpenChannel[] = ['writing', 'speech_transcript', 'keyboard_fallback'];
const short = (v: unknown, max = 120) => typeof v === 'string' && v.length > 0 && v.length <= max;

export function validOpenAssessment(entry: unknown): entry is OpenAssessment {
  if (!entry || typeof entry !== 'object') return false;
  const v = entry as OpenAssessment;
  return short(v.attemptId, 150)
    && VALID_TASKS.includes(v.taskId)
    && short(v.taskVersion, 32)
    && short(v.rubricVersion, 32)
    && short(v.objective, 100)
    && Number.isInteger(v.turn) && v.turn >= 1 && v.turn <= 5
    && VALID_CHANNELS.includes(v.channel)
    && VALID_VERDICTS.includes(v.verdict)
    && Number.isFinite(v.at) && v.at >= 0
    && Array.isArray(v.reasons) && v.reasons.length <= 10 && v.reasons.every(r => short(r, 80))
    && Array.isArray(v.criteria) && v.criteria.length <= 10 && v.criteria.every(c =>
      c && typeof c === 'object' && short(c.id, 64) && short(c.label, 120) && VALID_VERDICTS.includes(c.status));
}

export function canonicalOpenAssessment(v: OpenAssessment): OpenAssessment {
  // 嚴格只保留結構化判定欄位；絕不把任何自由輸入原文或語音轉錄文字寫進存檔
  return {
    attemptId: v.attemptId,
    taskId: v.taskId,
    taskVersion: v.taskVersion,
    rubricVersion: v.rubricVersion,
    objective: v.objective,
    turn: v.turn,
    channel: v.channel,
    verdict: v.verdict,
    reasons: [...v.reasons],
    criteria: v.criteria.map(c => ({ id: c.id, label: c.label, status: c.status })),
    at: v.at,
  };
}

export function sanitizeOpenAssessments(entries: unknown): OpenAssessment[] {
  if (!Array.isArray(entries)) return [];
  const out: OpenAssessment[] = [];
  const seen = new Set<string>();
  for (const item of entries) {
    if (!validOpenAssessment(item) || seen.has(item.attemptId)) continue;
    seen.add(item.attemptId);
    out.push(canonicalOpenAssessment(item));
  }
  return out.slice(-MAX_OPEN_ASSESSMENTS);
}

export function appendOpenAssessmentList(list: readonly OpenAssessment[], entry: OpenAssessment): OpenAssessment[] {
  if (!validOpenAssessment(entry) || list.some(e => e.attemptId === entry.attemptId)) return list as OpenAssessment[];
  return [...list, canonicalOpenAssessment(entry)].slice(-MAX_OPEN_ASSESSMENTS);
}
