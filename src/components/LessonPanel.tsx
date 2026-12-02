import { useEffect, useMemo, useState } from 'react';
import { useBattleStore } from '../store/battleStore';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { buildLesson, segmentRange } from '../game/lesson';
import type { LessonGrammar, LessonWord } from '../game/lesson';
import { useSpeak } from './useSpeak';
import { keepFocus } from './keepFocus';
import { PixelIcon } from './ui/PixelIcon';

// 戰前預習：以卡片一張一張看本區段（10 關）會出現的單字與文法，可隨時跳過

type Card = { kind: 'word'; word: LessonWord } | { kind: 'grammar'; grammar: LessonGrammar };

export default function LessonPanel() {
  const stages = useBattleStore(s => s.stages);
  const stageIdx = useBattleStore(s => s.stageIdx);
  const showLessons = useSaveStore(s => s.settings.showLessons);
  const updateSettings = useSaveStore(s => s.updateSettings);
  const say = useSpeak();
  const [index, setIndex] = useState(0);

  const cards = useMemo<Card[]>(() => {
    const lesson = buildLesson(stages, stageIdx);
    return [
      ...lesson.words.map(word => ({ kind: 'word' as const, word })),
      ...lesson.grammar.map(grammar => ({ kind: 'grammar' as const, grammar })),
    ];
  }, [stages, stageIdx]);

  const [from, to] = segmentRange(stageIdx, stages.length);
  const card = cards[index];
  const isLast = index >= cards.length - 1;
  const start = () => useBattleStore.getState().startBattle();
  const audioText = card?.kind === 'word' ? card.word.display : (card?.grammar.audio || card?.grammar.sentence);

  const modal = useUiStore(s => s.modal);

  // 翻到新卡片時自動唸出單字、聽力或口說句子（劇情播放中或任何視窗打開時絕不搶先發音）
  useEffect(() => {
    if (modal) return;
    const timer = setTimeout(() => {
      // 二次檢查：如果在此期間觸發了劇情對話或視窗，絕對不發聲
      if (useUiStore.getState().modal) return;
      if (card?.kind === 'word') {
        say(card.word.display);
      } else if (card?.kind === 'grammar' && (card.grammar.tag === '聽力' || card.grammar.tag === '口說') && card.grammar.audio) {
        say(card.grammar.audio);
      }
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, modal]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIndex(i => Math.min(i + 1, cards.length - 1));
      else if (e.key === 'ArrowLeft') setIndex(i => Math.max(i - 1, 0));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cards.length]);

  return (
    <div className="lesson">
      <div className="lesson-head">
        <p className="lesson-title"><PixelIcon name="codex" /> 戰前情報：第 {from + 1}–{to} 關</p>
        <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={start}>跳過 ⏭</button>
      </div>

      {card ? (
        <div className="lesson-card" key={index}>
          {card.kind === 'word' ? (
            <>
              <p className="lesson-word">{card.word.display} <span className="pos">{card.word.pos}</span></p>
              <p className="lesson-meaning">{card.word.meaning}</p>
              <p className="lesson-example">
                <span>{card.word.example}</span>
                <span className="lesson-example-btns">
                  <button className="btn btn-ghost btn-small inline-say" onMouseDown={keepFocus} onClick={() => say(card.word.example)} aria-label="唸出整個例句"><PixelIcon name="speaker" /> 例句</button>
                  <button className="btn btn-ghost btn-small inline-say" onMouseDown={keepFocus} onClick={() => say(card.word.example, true)} aria-label="慢速唸出例句"><PixelIcon name="turtle" /> 慢速</button>
                </span>
              </p>
              <p className="lesson-example-zh">{card.word.exampleZh}</p>
              <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={() => useUiStore.getState().openStudy(card.word.key)}><PixelIcon name="codex" /> 更多詞性與例句</button>
            </>
          ) : (
            <>
              <div className="lesson-badge-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <span className={`q-tag ${card.grammar.tag === '聽力' ? 'q-voice' : card.grammar.tag === '口說' ? 'q-voice' : 'q-choice'}`}>
                  {card.grammar.tag === '聽力' ? '🎧 聽力' :
                   card.grammar.tag === '口說' ? '🗣️ 口說' :
                   card.grammar.tag === '拼寫' ? '✍️ 拼寫' :
                   card.grammar.tag === '文法' ? '📘 文法' : '📖 理解'}
                </span>
                <span style={{ fontSize: '12px', color: '#ffd15c' }}>
                  {card.grammar.tag === '聽力' ? '戰前聽力原音預覽' :
                   card.grammar.tag === '口說' ? '戰前口說朗讀示範' :
                   card.grammar.tag === '拼寫' ? '戰前拼寫單字預備' :
                   card.grammar.tag === '文法' ? '核心文法句型解析' : '重點篇章閱讀解析'}
                </span>
              </div>
              <div className="lesson-sentence-box" style={{ background: 'rgba(0,0,0,0.25)', padding: '10px 14px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.08)', margin: '4px 0' }}>
                <p className="lesson-example" style={{ fontSize: '18px', fontWeight: 'bold', color: '#ffffff' }}>
                  {card.grammar.sentence || card.grammar.desc}
                </p>
              </div>
              <p className="lesson-explain" style={{ color: '#cbd5e1', fontSize: '14px', lineHeight: '1.6' }}>
                💡 {card.grammar.explain}
              </p>
            </>
          )}
          {audioText && (
            <div className="feedback-actions">
              <button className="btn btn-primary" onMouseDown={keepFocus} onClick={() => say(audioText)}>
                <PixelIcon name="speaker" />{' '}
                {card.kind === 'word' ? '單字發音' :
                    (card.grammar.tag === '聽力' ? '播放聽力原音' :
                     card.grammar.tag === '口說' ? '示範朗讀原音' :
                     card.grammar.tag === '拼寫' ? '拼寫單字發音' : '播放句子')}
              </button>
              <button className="btn" onMouseDown={keepFocus} onClick={() => say(audioText, true)}><PixelIcon name="turtle" /> 慢速</button>
            </div>
          )}
        </div>
      ) : (
        <p className="lesson-empty">這一段沒有新的預習內容，直接開戰吧！</p>
      )}

      <div className="lesson-nav">
        <button className="btn" onMouseDown={keepFocus} onClick={() => setIndex(i => i - 1)} disabled={index === 0} aria-label="上一張">◀</button>
        <span className="lesson-count">{cards.length ? `${index + 1} / ${cards.length}` : ''}</span>
        {isLast ? (
          <button className="btn btn-primary" onMouseDown={keepFocus} onClick={start}>開始戰鬥 ⏎</button>
        ) : (
          <button className="btn btn-primary" onMouseDown={keepFocus} onClick={() => setIndex(i => i + 1)} aria-label="下一張">▶</button>
        )}
      </div>

      <label className="check">
        <input type="checkbox" checked={!showLessons} onChange={e => updateSettings({ showLessons: !e.target.checked })} />
        以後不要自動顯示（戰鬥中仍可按 📖 查看）
      </label>
    </div>
  );
}
