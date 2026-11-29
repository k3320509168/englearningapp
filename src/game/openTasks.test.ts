import { describe, expect, it } from 'vitest';
import {
  MAX_OPEN_ASSESSMENTS, appendOpenAssessmentList, evaluateOpenTask, sanitizeOpenAssessments,
} from './openTasks';
import { SAVE_VERSION, initialSave, migrateSave } from '../store/saveStore';

describe('LE-06 高階自由說寫三態評估規準', () => {
  const eval1 = (text: string, opts: Partial<Parameters<typeof evaluateOpenTask>[3]> = {}) =>
    evaluateOpenTask('caravan-negotiation', 1, text, { channel: 'writing', attemptId: 'a1', now: 1000, ...opts });
  const eval2 = (text: string, opts: Partial<Parameters<typeof evaluateOpenTask>[3]> = {}) =>
    evaluateOpenTask('caravan-negotiation', 2, text, { channel: 'writing', attemptId: 'a2', now: 2000, ...opts });
  const evalArchive = (text: string, attemptId = 'ar1') =>
    evaluateOpenTask('archive-dispatch', 1, text, { channel: 'writing', attemptId, now: 3000 });

  it('同義改寫、英美拼寫差異、正確否定與安全合規表述可判定達標（met）', () => {
    const r = eval1('We should divert via the woodland path because our 2.8 tons cargo exceeds the stone bridge limit.');
    expect(r.verdict).toBe('met');
    const typo = eval1("Let's take the forrest road since 2.8 tonnes is too heavy for the bridg.");
    expect(typo.verdict).toBe('met');
    const negIgnore = eval1('We must not ignore the weight limit; take the forest road because 2.8 tons exceeds the 2.5-ton bridge limit.');
    expect(negIgnore.verdict).toBe('met');
  });

  it('正確否定句與 not only 結構不被粗略否定規則誤殺', () => {
    const negBridge = eval1('Do not use the stone bridge because our cargo exceeds 2.5 tons; take the forest road instead.');
    expect(negBridge.verdict).toBe('met');
    const notOnly = eval1('Taking the forest road is not only safer because our 2.8 tonnes exceeds the bridge cap, it keeps the cargo intact.');
    expect(notOnly.verdict).toBe('met');
  });

  it('明確否定目標路線、無視限重強過石橋、矛盾安排、錯誤事實與關鍵字堆砌不誤過', () => {
    expect(eval1('Do not take the forest road; just use the stone bridge with our 2.8 tons cargo.').verdict).toBe('not_met');
    expect(eval1('We can cross the bridge despite the weight limit.').verdict).toBe('not_met');
    expect(eval1('We can cross the bridge despite the weight limit.').reasons).toContain('unsafe_bridge_route');
    expect(eval1('We should take the forest road because 2.8 tonnes exceeds 2.5, and also cross the stone bridge now.').verdict).toBe('not_met');
    expect(eval1('The bridge carries 6 tons, so we can just take the stone bridge safely.').verdict).toBe('not_met');
    // 關鍵字堆砌（無動詞／句法關聯）：不得判為 met
    expect(eval1('forest road stone bridge 2.8 tonnes 2.5 tonnes limit safe').verdict).not.toBe('met');
  });

  it('尚未納入規準之合理表達與低可信語音維持 unassessed（保守不亂判）', () => {
    expect(eval1('Given the structural threshold of the masonry span, a lateral detour makes far better logistical sense.').verdict).toBe('unassessed');
    const badAsr = eval1('We should take the forest road because our load exceeds the bridge limit.', {
      channel: 'speech_transcript',
      asrReliable: false,
    });
    expect(badAsr.verdict).toBe('unassessed');
    expect(badAsr.reasons).toContain('unreliable_speech_transcript');
  });

  it('互動狀態機第二輪：處理 4 點前精確時間、拒絕 4:30／後延與錯誤 10 分鐘延誤', () => {
    const turn1Answer = 'We should take the forest road because 2.8 tonnes exceeds the bridge limit.';
    const reusedOnTurn2 = eval2(turn1Answer);
    expect(reusedOnTurn2.verdict).toBe('not_met');
    expect(reusedOnTurn2.reasons).toContain('missing_updated_constraint');

    const lateReply = eval2(`${turn1Answer} We can notify the client after 4 p.m.`);
    expect(lateReply.verdict).toBe('not_met');
    expect(lateReply.reasons).toContain('deadline_or_notice_violated');

    const halfPastFour = eval2(`${turn1Answer} We will notify the client before 4:30 p.m.`);
    expect(halfPastFour.verdict).toBe('not_met');
    expect(halfPastFour.reasons).toContain('deadline_or_notice_violated');

    const fourThirtyWords = eval2(`${turn1Answer} I will call the client before four thirty p.m. about the 25-minute delay.`);
    expect(fourThirtyWords.verdict).toBe('not_met');
    expect(fourThirtyWords.reasons).toContain('deadline_or_notice_violated');

    const wrongDelay = eval2(`${turn1Answer} I will call the client before 4 p.m. about the 10-minute delay.`);
    expect(wrongDelay.verdict).toBe('not_met');
    expect(wrongDelay.reasons).toContain('factual_constraint_mismatch');

    for (const badMin of ['20-minute', '30-minute', 'seventy-minute', '0.25-minute', 'half-hour', 'one hundred twenty-five-minute']) {
      const wrongOtherDelay = eval2(`${turn1Answer} I will call the client before 4 p.m. about the ${badMin} delay.`);
      expect(wrongOtherDelay.verdict).toBe('not_met');
      expect(wrongOtherDelay.reasons).toContain('factual_constraint_mismatch');
    }

    const ambiguousByFour = eval2(`${turn1Answer} I will call the client by 4 p.m. about the 25-minute delay.`);
    expect(ambiguousByFour.verdict).not.toBe('met');

    const atThree = eval2(`${turn1Answer} I will call the client at 3 p.m. about the 25-minute delay.`);
    expect(atThree.verdict).toBe('met');

    const validTurn2 = eval2(`${turn1Answer} I will call the client before 4 p.m. about the 25-minute delay.`);
    expect(validTurn2.verdict).toBe('met');
  });

  it('館藏補件任務（獨立於 LE-03）：需同時含目錄與掃描膠卷，支援並列句且攔下漏件／否定目的', () => {
    const good = evalArchive('Please upload the catalog index together with the scanned microfiche so off-site researchers can finish reviewing the ledger later.', 'ar-good');
    expect(good.verdict).toBe('met');

    const goodAnd = evalArchive('Please upload the catalog index and the scanned microfiche so off-site researchers can finish reviewing the ledger.', 'ar-and');
    expect(goodAnd.verdict).toBe('met');

    const goodRemoteCannotAttend = evalArchive('Please upload the catalog index and the scanned microfiche so remote researchers cannot attend today and can finish reviewing the ledger.', 'ar-neg-isolated');
    expect(goodRemoteCannotAttend.verdict).toBe('met');

    const passiveNeg = evalArchive('Please upload the catalog index and the scanned microfiche must not be sent so off-site researchers can finish reviewing the ledger.', 'ar-passive-neg');
    expect(passiveNeg.verdict).toBe('not_met');

    const passiveNever = evalArchive('The catalog index and the scanned microfiche should never be sent so off-site researchers can finish reviewing the ledger.', 'ar-passive-never');
    expect(passiveNever.verdict).toBe('not_met');

    const withheld = evalArchive('Keep the catalog index and the scanned microfiche here so off-site researchers can finish reviewing the ledger.', 'ar-keep-here');
    expect(withheld.verdict).toBe('not_met');

    const uploadAndKeepOnline = evalArchive('Please upload the catalog index and the scanned microfiche and keep the index available online so off-site researchers can finish reviewing the ledger.', 'ar-keep-online');
    expect(uploadAndKeepOnline.verdict).toBe('met');

    const missingScan = evalArchive('Please upload the catalog index so off-site researchers can finish reviewing the ledger later.', 'ar-miss');
    expect(missingScan.verdict).not.toBe('met');

    const negatedFinish = evalArchive('Please upload the catalog index and the scanned microfiche because off-site researchers cannot finish reviewing it.', 'ar-neg');
    expect(negatedFinish.verdict).not.toBe('met');

    const bad = evalArchive('Share the scanned microfiche alone and do not share the catalog index.', 'ar-bad');
    expect(bad.verdict).toBe('not_met');
  });

  it('同一輸入可重現結果、嚴格結構白名單驗證、上限 100 筆且不外洩自由輸入原文', () => {
    const first = eval1('We should take the forest road because 2.8 tonnes exceeds 2.5.');
    const second = eval1('We should take the forest road because 2.8 tonnes exceeds 2.5.');
    expect(first).toEqual(second);

    const dirty = { ...first, draft: 'secret draft', transcript: 'secret voice', text: 'raw input' };
    const invalidTurn = { ...first, attemptId: 'bad-turn', turn: 5 };
    const invalidVersion = { ...first, attemptId: 'bad-ver', taskVersion: 'v999' };
    const invalidReasons = { ...first, attemptId: 'bad-reason', reasons: ['arbitrary text'] };
    const invalidEmptyCriteria = { ...first, attemptId: 'bad-crit', criteria: [] };
    const invalidAllMetUnassessed = { ...first, attemptId: 'bad-un', verdict: 'unassessed', reasons: ['unsupported_expression'] };
    const invalidMetWrongReason = { ...first, attemptId: 'bad-mr', verdict: 'met', reasons: ['unsafe_bridge_route'] };
    const cleaned = sanitizeOpenAssessments([dirty, dirty, invalidTurn, invalidVersion, invalidReasons, invalidEmptyCriteria, invalidAllMetUnassessed, invalidMetWrongReason]);
    expect(cleaned).toEqual([first]);
    expect(JSON.stringify(cleaned)).not.toContain('secret');

    let list = [] as ReturnType<typeof sanitizeOpenAssessments>;
    for (let i = 0; i < 105; i++) list = appendOpenAssessmentList(list, { ...first, attemptId: `id-${i}`, at: i });
    expect(list).toHaveLength(MAX_OPEN_ASSESSMENTS);
    expect(list[0].attemptId).toBe('id-5');

    // v28 舊存檔不會從舊紀錄補造 LE-06 自由說寫評估
    const legacy = migrateSave({ ...initialSave }, SAVE_VERSION - 1);
    expect(legacy.openAssessments).toEqual([]);
  });
});
