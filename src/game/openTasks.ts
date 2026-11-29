export const MAX_OPEN_ASSESSMENTS = 100;

export type OpenTaskId = 'caravan-negotiation' | 'archive-dispatch';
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
  criteriaIds: readonly string[];
  criteriaLabels: readonly string[];
  example: string;
}

export const MET_OPEN_REASONS = new Set(['accepted_paraphrase', 'preserved_constraint']);
export const UNASSESSED_OPEN_REASONS = new Set(['unreliable_speech_transcript', 'insufficient_response', 'unsupported_expression']);
export const NOT_MET_OPEN_REASONS = new Set([
  'unsafe_bridge_route',
  'negated_target_route',
  'contradictory_arrangement',
  'factual_constraint_mismatch',
  'ignored_constraint',
  'deadline_or_notice_violated',
  'missing_updated_constraint',
  'omitted_required_material',
]);
export const VALID_OPEN_REASONS = new Set([
  ...MET_OPEN_REASONS,
  ...UNASSESSED_OPEN_REASONS,
  ...NOT_MET_OPEN_REASONS,
]);

export const OPEN_TASKS: Record<OpenTaskId, { taskVersion: string; rubricVersion: string; objective: string; turns: readonly OpenTaskTurnPrompt[] }> = {
  'caravan-negotiation': {
    taskVersion: 'v1',
    rubricVersion: 'r2',
    objective: 'p:constraint_adjustment_open',
    turns: [
      {
        taskId: 'caravan-negotiation',
        turn: 1,
        title: '第一輪：說明改道依據（2.8 噸對 2.5 噸限重）',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Explain in 1–2 sentences why the caravan cannot take the 2.5-tonne stone bridge and which route we should take instead.',
        criteriaIds: ['propose_forest', 'bridge_limit_reason'],
        criteriaLabels: ['提出改走森林路（安全替代路線）', '說明總重超過石橋 2.5 噸上限'],
        example: 'We should divert via the forest road because our 2.8-tonne wagon exceeds the 2.5-tonne bridge limit.',
      },
      {
        taskId: 'caravan-negotiation',
        turn: 2,
        title: '第二輪：NPC 新增天候延誤與 4 點前通知客戶條件',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Captain: "Heavy rain narrowed the forest road, adding 25 minutes instead of 10. The client must know before 4 p.m." Update your proposal in 1–3 sentences.',
        criteriaIds: ['propose_forest', 'bridge_limit_reason', 'notify_before_four'],
        criteriaLabels: ['維持改走森林路（安全替代路線）', '保留 2.8 噸超過橋限重之依據', '提出在下午 4 點前通知客戶（25 分鐘延誤）'],
        example: 'We still need the forest road since 2.8 tonnes exceeds the bridge limit, and we will call the client before 4 p.m. about the 25-minute delay.',
      },
    ],
  },
  'archive-dispatch': {
    taskVersion: 'v1',
    rubricVersion: 'r2',
    objective: 'p:constraint_adjustment_open',
    turns: [
      {
        taskId: 'archive-dispatch',
        turn: 1,
        title: '館藏檔案雙份補件安排',
        objective: 'p:constraint_adjustment_open',
        prompt: 'Off-site researchers cannot attend today. The catalog index is only in live notes while the scanned microfiche shows the ledger pages. Propose what to dispatch and why.',
        criteriaIds: ['send_index_and_scan', 'enable_offsite_review'],
        criteriaLabels: ['同時寄出目錄索引與掃描微縮膠卷', '說明是為了讓外地研究員能完成檔案檢閱'],
        example: 'Please upload the catalog index together with the scanned microfiche so off-site researchers can finish reviewing the ledger later.',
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
    .replace(/\bp\.\s*m\.?(?=\s|$|[,.;!?])/g, 'pm')
    .replace(/\ba\.\s*m\.?(?=\s|$|[,.;!?])/g, 'am')
    .replace(/\bcan't\b/g, 'cannot')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/\b(?:don't|doesn't|didn't)\b/g, 'do not')
    .replace(/\b(?:isn't|aren't|wasn't|weren't)\b/g, 'is not')
    .replace(/\b(?:shouldn't|wouldn't|couldn't|mustn't)\b/g, 'should not')
    .replace(/\btonnes?\b/g, 'tons')
    .replace(/\bprogramme\b/g, 'program')
    .replace(/\bcancelled\b/g, 'canceled')
    .replace(/\bcatalogue\b/g, 'catalog')
    .replace(/\bforrest\b/g, 'forest')
    .replace(/\bbridg\b/g, 'bridge')
    .replace(/\bmsg\b/g, 'message')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitMajorClauses(text: string): string[] {
  return text
    .split(/(?:(?:(?<!\d)\.(?!\d)|[!?;])+|\b(?:but|however|though|although|yet|while|whereas|so|because|since|as)\b)/g)
    .map(c => c.trim())
    .filter(Boolean);
}

function splitClauses(text: string): string[] {
  return text
    .split(/(?:(?:(?<!\d)\.(?!\d)|[!?;])+|\b(?:but|however|though|although|yet|while|whereas|and|so|because|since|as)\b)/g)
    .map(c => c.trim())
    .filter(Boolean);
}

// 排除「not only ...」等修辭否定，避免誤判成動作否定。
function hasBlockingNegationBefore(clause: string, index: number): boolean {
  const before = clause.slice(Math.max(0, index - 40), index);
  if (/\bnot only\b/.test(before)) return false;
  return /\b(?:not|never|no|do not|cannot|can not|should not|must not|avoid|skip|refuse|without|instead of|rather than|unable to)\b/.test(before);
}

function hasPassiveNegationAfter(clause: string, endIndex: number): boolean {
  const after = clause.slice(endIndex, endIndex + 32);
  if (/^\s*(?:is|are)\s+not\s+only\b/.test(after)) return false;
  return /^\s*(?:(?:must|should|can|will|may|is|are)\s+(?:not|never)\b|mustn't|shouldn't|cannot|can\s+not|will\s+not|won't|isn't|aren't|do\s+not|does\s+not|not\s+be\b|never\s+(?:be|send|share|upload|include|attach|use|take|cross)\b)/.test(after);
}

const ACTION_VERBS_RE = /\b(?:tak(?:e|ing)|us(?:e|ing)|go(?:ing)?|choos(?:e|ing)|pick(?:ing)?|select(?:ing)?|suggest(?:ing)?|recommend(?:ing)?|divert(?:ing)?|switch(?:ing)?|rerout(?:e|ing)|follow(?:ing)?|cross(?:ing)?|keep(?:ing)?|stay(?:ing)?|need(?:ing)?|should|must|will|can|via|send(?:ing)?|sent|shar(?:e[sd]?|ing)|attach(?:ed|ing)?|includ(?:e[sd]?|ing)|upload(?:ed|ing)?|post(?:ed|ing)?|provid(?:e[sd]?|ing)|dispatch(?:ed|ing)?|deliver(?:ed|ing)?|forward(?:ed|ing)?|email(?:ed|ing)?|giv(?:e[ns]?|ing)|call(?:ing)?|phon(?:e|ing)|messag(?:e|ing)|text(?:ing)?|notify(?:ing)?|inform(?:ing)?|tell(?:ing)?|contact(?:ing)?|updat(?:e|ing)|alert(?:ing)?|warn(?:ing)?|requir(?:e|ing)|ask(?:ing)?)\b/;
const DISPATCH_VERBS_RE = /\b(?:send(?:ing)?|sent|shar(?:e[sd]?|ing)|attach(?:ed|ing)?|includ(?:e[sd]?|ing)|upload(?:ed|ing)?|post(?:ed|ing)?|provid(?:e[sd]?|ing)|dispatch(?:ed|ing)?|deliver(?:ed|ing)?|forward(?:ed|ing)?|email(?:ed|ing)?|giv(?:e[ns]?|ing)|distribut(?:e[sd]?|ing)|issu(?:e[sd]?|ing)|mak(?:e[sd]?|ing)\s+available)\b/;

function clauseProposesAction(clause: string, targetRe: RegExp, verbsRe: RegExp = ACTION_VERBS_RE): 'affirmed' | 'negated' | 'none' {
  const match = targetRe.exec(clause);
  if (!match) return 'none';
  if (!verbsRe.test(clause)) return 'none';
  return hasBlockingNegationBefore(clause, match.index) || hasPassiveNegationAfter(clause, match.index + match[0].length)
    ? 'negated'
    : 'affirmed';
}

const FOREST_TARGET = /\b(?:forest(?:\s+(?:road|route|path|way))?|woodland(?:\s+(?:road|route|path))?|longer\s+(?:road|route)|6[\s-]*ton(?:s)?\s+(?:road|route)|alternative\s+route)\b/;
const BRIDGE_TARGET = /\b(?:stone\s+bridge|bridge|short\s+route|shorter\s+route|2\.5[\s-]*ton(?:s)?\s+bridge)\b/;

function isBridgeInfeasibilityStatement(clause: string): boolean {
  if (/\b(?:despite|regardless of|even with|ignoring)\b/.test(clause)) return false;
  return /\b(?:is|are|was|were|looks?|seems?|remains?|would be|becomes?)\s+(?:not\s+safe|unsafe|closed|blocked|impossible|too\s+(?:heavy|weak|narrow)|overloaded|forbidden|restricted)\b/.test(clause)
    || /\b(?:cannot|unable to|does not|will not)\s+(?:hold|carry|support|bear)\b/.test(clause);
}

function evaluateCaravanOpen(norm: string, turn: number): { verdict: OpenVerdict; reasons: string[]; criteria: OpenCriterionResult[] } {
  const clauses = splitClauses(norm);
  let proposeForest = false;
  let negatedForest = false;
  let unsafeBridge = false;
  let bridgeLimitReason = false;
  let mismatchWeight = false;
  let mismatchDelay = false;
  let ignoredConstraint = false;

  for (const clause of clauses) {
    const ignoreMatch = /\b(?:ignore|disregard|forget|bypass|violate)\b[\w\s]{0,20}\b(?:limit|weight|cap|rule)\b/.exec(clause);
    if (ignoreMatch && !hasBlockingNegationBefore(clause, ignoreMatch.index)) {
      ignoredConstraint = true;
    }
    if (/\b(?:driver|horse)\b[\w\s]{0,16}\b(?:too heavy|exceed)\b/.test(clause)
      || /\bbridge\b[\w\s]{0,20}\b(?:carries|holds|limit(?:ed)?\s+to)\s+(?:6|six|3|four|five)\b/.test(clause)
      || /\b(?:weighs?|weight\s+is)\s+(?:1\.\d|2\.[0-4])\s*tons?\b/.test(clause)) {
      mismatchWeight = true;
    }
    if (turn === 2) {
      for (const delayMatch of clause.matchAll(/\b(twenty[\s-]*five|\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)[\s-]*(?:an?\s+)?(min(?:ute)?s?|hours?|hrs?)\b/g)) {
        const before = clause.slice(Math.max(0, (delayMatch.index ?? 0) - 24), delayMatch.index ?? 0);
        const amount = delayMatch[1];
        const unit = delayMatch[2];
        const isCompoundGreater = /\b(?:hundred|thousand|million)(?:\s+and)?[\s-]*$/.test(before);
        const isAllowed25Min = !isCompoundGreater && unit.startsWith('min') && (amount === '25' || /^twenty[\s-]*five$/.test(amount));
        if (!isAllowed25Min && !/\b(?:not|instead of|rather than|no longer|up from|replaced)\b/.test(before)) {
          mismatchDelay = true;
        }
      }
    }

    const forestAct = clauseProposesAction(clause, FOREST_TARGET);
    if (forestAct === 'affirmed') proposeForest = true;
    if (forestAct === 'negated') negatedForest = true;

    const bridgeAct = clauseProposesAction(clause, BRIDGE_TARGET);
    if (bridgeAct === 'affirmed' && !isBridgeInfeasibilityStatement(clause)) {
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
      const contactMatch = /\b(?:call|phone|message|text|email|notify|inform|tell|contact|update|alert|warn|reach out to|let\s+(?:the\s+)?(?:client|customer|buyer|them)\s+know)\b/.exec(clause);
      const hasLateTime = /\b(?:after\s+(?:4|four)|(?:before|by|at|around|until)\s+(?:4|four)[\s:]+(?:0[1-9]|[1-5]\d|oh\s+[1-9]|five|ten|fifteen|twenty|thirty|forty|fifty|half)|half\s+past\s+(?:4|four)|(?:at|after|by|around)\s+(?:[5-9]|1[01])(?::[0-5]\d)?\s*(?:pm|in the evening)?|(?:at|after|by|around)\s+(?:1[6-9]|2[0-3]):[0-5]\d|tomorrow|next\s+day|tonight)\b/.test(clause);
      const hasEarlyTime = /\b(?:(?:before|ahead of|prior to|earlier than)\s+(?:4|four)(?::00)?(?![\s:]+(?:0[1-9]|[1-5]\d|oh\s+[1-9]|five|ten|fifteen|twenty|thirty|forty|fifty|half))|(?:at|by|before|around)\s+(?:[123](?::[0-5]\d)?\s*(?:pm|in the afternoon)|1[345]:[0-5]\d|12:[0-5]\d\s*(?:pm)?)|in\s+advance|right\s+away|now|immediately)\b/.test(clause);

      if (contactMatch && /\b(?:client|customer|buyer|them)\b/.test(clause)) {
        if (hasBlockingNegationBefore(clause, contactMatch.index) || hasLateTime) {
          notifyViolated = true;
        } else if (hasEarlyTime) {
          notifyClient = true;
        }
      } else if (notifyAct === 'negated' || (hasLateTime && /\b(?:client|customer|buyer|them|notice|notify|inform|call)\b/.test(clause))) {
        notifyViolated = true;
      }
    }
  }

  const turnDef = OPEN_TASKS['caravan-negotiation'].turns[turn - 1];
  const criteria: OpenCriterionResult[] = [
    {
      id: 'propose_forest',
      label: turnDef.criteriaLabels[0],
      status: negatedForest || unsafeBridge ? 'not_met' : proposeForest ? 'met' : 'unassessed',
    },
    {
      id: 'bridge_limit_reason',
      label: turnDef.criteriaLabels[1],
      status: mismatchWeight || ignoredConstraint ? 'not_met' : bridgeLimitReason ? 'met' : 'unassessed',
    },
  ];
  if (turn === 2) {
    criteria.push({
      id: 'notify_before_four',
      label: turnDef.criteriaLabels[2],
      status: notifyViolated || mismatchDelay ? 'not_met' : notifyClient ? 'met' : (proposeForest && bridgeLimitReason ? 'not_met' : 'unassessed'),
    });
  }

  const reasons: string[] = [];
  if (unsafeBridge) reasons.push('unsafe_bridge_route');
  if (negatedForest) reasons.push('negated_target_route');
  if (proposeForest && unsafeBridge) reasons.push('contradictory_arrangement');
  if (mismatchWeight || mismatchDelay) reasons.push('factual_constraint_mismatch');
  if (ignoredConstraint) reasons.push('ignored_constraint');
  if (turn === 2 && notifyViolated) reasons.push('deadline_or_notice_violated');
  if (turn === 2 && !notifyClient && !notifyViolated && !mismatchDelay && proposeForest && bridgeLimitReason) reasons.push('missing_updated_constraint');

  if (reasons.length > 0) return { verdict: 'not_met', reasons, criteria };
  if (criteria.every(c => c.status === 'met')) {
    return { verdict: 'met', reasons: ['accepted_paraphrase', 'preserved_constraint'], criteria };
  }
  return { verdict: 'unassessed', reasons: ['unsupported_expression'], criteria };
}

const INDEX_TARGET = /\b(?:catalog\s+index|index(?:\s+list)?|inventory|table\s+of\s+contents)\b/;
const SCAN_TARGET = /\b(?:scanned\s+microfiche|microfiche|scan(?:ned\s+(?:pages?|ledger|images?))?|ledger\s+(?:scan|images?|film))\b/;

function evaluateArchiveOpen(norm: string): { verdict: OpenVerdict; reasons: string[]; criteria: OpenCriterionResult[] } {
  const clauses = splitMajorClauses(norm);
  let sharesIndex = false;
  let sharesScan = false;
  let missingOtherMaterial = false;
  let explainsPurpose = false;

  for (const clause of clauses) {
    if (/\b(?:only\s+(?:send|share|upload|dispatch|give|include)\s+(?:the\s+)?(?:microfiche|scanned\s+microfiche|scan|catalog\s+index|index)|(?:microfiche|scan|catalog\s+index|index)\s+alone|require\s+everyone\s+(?:on[\s-]*site|in\s+person)|must\s+attend\s+in\s+person)\b/.test(clause)) {
      missingOtherMaterial = true;
    }
    const withholdMatch = /\b(?:withhold|hold\s+back)\b[\w\s]{0,40}\b(?:catalog\s+index|index|microfiche|scan)\b|\b(?:keep|leave)\b[\w\s]{0,48}\b(?:catalog\s+index|index|microfiche|scan)\b[\w\s]{0,24}\b(?:here|off[\s-]*line|on[\s-]*site|in\s+(?:the\s+)?(?:room|archive|vault|building|library)|locked|private)\b/.exec(clause);
    if (withholdMatch && !hasBlockingNegationBefore(clause, withholdMatch.index)) {
      missingOtherMaterial = true;
    }
    const indexAct = clauseProposesAction(clause, INDEX_TARGET, DISPATCH_VERBS_RE);
    const scanAct = clauseProposesAction(clause, SCAN_TARGET, DISPATCH_VERBS_RE);
    if (indexAct === 'negated' || scanAct === 'negated') missingOtherMaterial = true;
    if (indexAct === 'affirmed') sharesIndex = true;
    if (scanAct === 'affirmed') sharesScan = true;

    const mentionsAudience = /\b(?:off[\s-]*site|remote|away|absent|miss(?:ed)?|cannot\s+attend|not\s+attend|later|afterward|catch\s+up)\b/.test(clause);
    const purposeMatch = /\b(?:finish|complete|review|check|verify|inspect|work\s+on|follow|consult)\b/.exec(clause);
    const localBefore = purposeMatch
      ? clause.slice(Math.max(0, purposeMatch.index - 28), purposeMatch.index).split(/\band\b/).pop() ?? ''
      : '';
    if (mentionsAudience && purposeMatch && !hasBlockingNegationBefore(localBefore, localBefore.length)) {
      explainsPurpose = true;
    }
  }

  const sharesBoth = sharesIndex && sharesScan;
  const turnDef = OPEN_TASKS['archive-dispatch'].turns[0];
  const criteria: OpenCriterionResult[] = [
    {
      id: 'send_index_and_scan',
      label: turnDef.criteriaLabels[0],
      status: missingOtherMaterial ? 'not_met' : sharesBoth ? 'met' : 'unassessed',
    },
    {
      id: 'enable_offsite_review',
      label: turnDef.criteriaLabels[1],
      status: missingOtherMaterial ? 'not_met' : explainsPurpose ? 'met' : 'unassessed',
    },
  ];
  if (missingOtherMaterial) return { verdict: 'not_met', reasons: ['omitted_required_material'], criteria };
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
    id: turnDef.criteriaIds[idx],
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
    : evaluateArchiveOpen(norm);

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

const VALID_TASKS: readonly OpenTaskId[] = ['caravan-negotiation', 'archive-dispatch'];
const VALID_VERDICTS: readonly OpenVerdict[] = ['met', 'not_met', 'unassessed'];
const VALID_CHANNELS: readonly OpenChannel[] = ['writing', 'speech_transcript', 'keyboard_fallback'];
const short = (v: unknown, max = 120) => typeof v === 'string' && v.length > 0 && v.length <= max;

export function validOpenAssessment(entry: unknown): entry is OpenAssessment {
  if (!entry || typeof entry !== 'object') return false;
  const v = entry as OpenAssessment;
  if (!short(v.attemptId, 150) || !VALID_TASKS.includes(v.taskId)) return false;
  const def = OPEN_TASKS[v.taskId];
  if (v.taskVersion !== def.taskVersion || v.rubricVersion !== def.rubricVersion || v.objective !== def.objective) return false;
  if (!Number.isInteger(v.turn) || v.turn < 1 || v.turn > def.turns.length) return false;
  if (!VALID_CHANNELS.includes(v.channel) || !VALID_VERDICTS.includes(v.verdict)) return false;
  if (!Number.isFinite(v.at) || v.at < 0) return false;
  if (!Array.isArray(v.reasons) || v.reasons.length < 1 || v.reasons.length > 10) return false;
  if (!v.reasons.every(r => typeof r === 'string' && VALID_OPEN_REASONS.has(r))) return false;
  const turnDef = def.turns[v.turn - 1];
  if (!Array.isArray(v.criteria) || v.criteria.length !== turnDef.criteriaIds.length) return false;
  const criteriaValid = v.criteria.every((c, idx) =>
    c && typeof c === 'object'
    && c.id === turnDef.criteriaIds[idx]
    && c.label === turnDef.criteriaLabels[idx]
    && VALID_VERDICTS.includes(c.status));
  if (!criteriaValid) return false;
  if (v.verdict === 'met') {
    return v.criteria.every(c => c.status === 'met') && v.reasons.every(r => MET_OPEN_REASONS.has(r));
  }
  if (v.verdict === 'not_met') {
    return v.criteria.some(c => c.status === 'not_met') && v.reasons.every(r => NOT_MET_OPEN_REASONS.has(r));
  }
  return !v.criteria.some(c => c.status === 'not_met')
    && !v.criteria.every(c => c.status === 'met')
    && v.reasons.every(r => UNASSESSED_OPEN_REASONS.has(r));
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
