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

  it('同義改寫、英美拼寫差異與輕微錯字可判定達標（met）', () => {
    const r = eval1('We should divert via the woodland path because our 2.8 tons cargo exceeds the stone bridge limit.');
    expect(r.verdict).toBe('met');
    const typo = eval1("Let's take the forrest road since 2.8 tonnes is too heavy for the bridg.");
    expect(typo.verdict).toBe('met');
  });

  it('正確否定句與 not only 結構不被粗略否定規則誤殺', () => {
    const negBridge = eval1('Do not use the stone bridge because our cargo exceeds 2.5 tons; take the forest road instead.');
    expect(negBridge.verdict).toBe('met');
    const notOnly = eval1('Taking the forest road is not only safer because our 2.8 tonnes exceeds the bridge cap, it keeps the cargo intact.');
    expect(notOnly.verdict).toBe('met');
  });

  it('明確否定目標路線、矛盾安排、錯誤事實與關鍵字堆砌不誤過', () => {
    expect(eval1('Do not take the forest road; just use the stone bridge with our 2.8 tons cargo.').verdict).toBe('not_met');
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

  it('互動狀態機第二輪：沿用第一輪舊答案無法過關；更新 4 點前通知條件後可達標，錯時間判未達', () => {
    const turn1Answer = 'We should take the forest road because 2.8 tonnes exceeds the bridge limit.';
    const reusedOnTurn2 = eval2(turn1Answer);
    expect(reusedOnTurn2.verdict).toBe('not_met');
    expect(reusedOnTurn2.reasons).toContain('missing_updated_constraint');

    const lateReply = eval2(`${turn1Answer} We can notify the client after 4 p.m.`);
    expect(lateReply.verdict).toBe('not_met');
    expect(lateReply.reasons).toContain('deadline_or_notice_violated');

    const validTurn2 = eval2(`${turn1Answer} I will call the client before 4 p.m. about the 25-minute delay.`);
    expect(validTurn2.verdict).toBe('met');
  });

  it('工作坊補寄任務能辨識同義安排並攔下只寄錄影之錯誤方案', () => {
    const good = evaluateOpenTask('workshop-dispatch', 1, 'Please upload the handout together with the video so absent participants can finish the task later.', {
      channel: 'writing', attemptId: 'w1', now: 1,
    });
    expect(good.verdict).toBe('met');
    const bad = evaluateOpenTask('workshop-dispatch', 1, 'Share the recording alone and do not share the exercise sheet.', {
      channel: 'writing', attemptId: 'w2', now: 2,
    });
    expect(bad.verdict).toBe('not_met');
  });

  it('同一輸入可重現結果、存檔去重且上限 100 筆，不外洩自由輸入原文或逐字稿', () => {
    const first = eval1('We should take the forest road because 2.8 tonnes exceeds 2.5.');
    const second = eval1('We should take the forest road because 2.8 tonnes exceeds 2.5.');
    expect(first).toEqual(second);

    const dirty = { ...first, draft: 'secret draft', transcript: 'secret voice', text: 'raw input' };
    const cleaned = sanitizeOpenAssessments([dirty, dirty]);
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
