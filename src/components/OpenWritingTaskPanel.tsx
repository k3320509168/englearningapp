import { useEffect, useRef, useState } from 'react';
import { OPEN_TASKS, evaluateOpenTask } from '../game/openTasks';
import type { OpenAssessment, OpenChannel, OpenTaskId, OpenVerdict } from '../game/openTasks';
import { createRecognizer, isSpeechRecognitionSupported, recognitionErrorText } from '../game/speech';
import type { Recognizer } from '../game/speech';
import { useSaveStore } from '../store/saveStore';

const VERDICT_LABEL: Record<OpenVerdict, string> = {
  met: '達標（保守規準）',
  not_met: '未達條件（偵測到矛盾／遺漏或違反限制）',
  unassessed: '未評量（目前規準未能可靠判定或語音未確信）',
};

export default function OpenWritingTaskPanel() {
  const [taskId, setTaskId] = useState<OpenTaskId>('caravan-negotiation');
  const [turn, setTurn] = useState(1);
  const [draft, setDraft] = useState('');
  const [asFallback, setAsFallback] = useState(false);
  const [result, setResult] = useState<OpenAssessment | null>(null);
  const [saveWarning, setSaveWarning] = useState('');
  const [speechNote, setSpeechNote] = useState('');
  const [listening, setListening] = useState(false);
  const [speechAvailable] = useState(isSpeechRecognitionSupported);
  const recognizerRef = useRef<Recognizer | null>(null);
  const [runId] = useState(() => `open:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`);
  const submitCountRef = useRef(0);

  const taskDef = OPEN_TASKS[taskId];
  const prompt = taskDef.turns[Math.max(0, Math.min(taskDef.turns.length - 1, turn - 1))];

  useEffect(() => () => {
    recognizerRef.current?.stop();
    recognizerRef.current = null;
  }, []);

  const submitAssessment = (text: string, channel: OpenChannel, asrReliable = true) => {
    submitCountRef.current += 1;
    const assessed = evaluateOpenTask(taskId, turn, text, {
      channel,
      asrReliable,
      attemptId: `${runId}:${taskId}:t${turn}:${submitCountRef.current}`,
    });
    setResult(assessed);
    try {
      useSaveStore.getState().recordOpenAssessment(assessed);
      setSaveWarning('');
    } catch {
      setSaveWarning('儲存空間受限，此次判定僅顯示於本畫面。');
    }
  };

  const startVoice = () => {
    recognizerRef.current?.stop();
    setSpeechNote('');
    const rec = createRecognizer({
      maxListenMs: 20_000,
      onStart: () => setListening(true),
      onResult: results => {
        const heard = (results[0] ?? '').slice(0, 1200);
        setDraft(heard);
        submitAssessment(heard, 'speech_transcript', Boolean(heard.trim()));
      },
      onError: error => {
        setListening(false);
        const msg = recognitionErrorText(error);
        setSpeechNote(msg);
        submitAssessment('', 'speech_transcript', false);
      },
      onEnd: () => setListening(false),
    });
    if (!rec) {
      setSpeechNote('此環境無法啟用語音辨識，自動列為未評並可改用文字輸入。');
      submitAssessment('', 'speech_transcript', false);
      return;
    }
    recognizerRef.current = rec;
    rec.start();
  };

  const switchTask = (nextId: OpenTaskId) => {
    setTaskId(nextId);
    setTurn(1);
    setDraft('');
    setResult(null);
    setSpeechNote('');
    setAsFallback(false);
  };

  return (
    <details className="caravan-reference">
      <summary>進階互動說寫評估（LE-06 三態試點）</summary>
      <div className="caravan-actions">
        <button type="button" className="btn btn-small" onClick={() => switchTask('caravan-negotiation')}>商隊改道協調</button>
        <button type="button" className="btn btn-small" onClick={() => switchTask('workshop-dispatch')}>工作坊教材補寄</button>
      </div>
      <h4>{prompt.title}</h4>
      <p lang="en">{prompt.prompt}</p>
      <p className="muted">支援可驗證同義改寫；不吃關鍵字堆砌，未能可靠判定時維持「未評量」。原文保留於目前視窗，不會寫進存檔。</p>
      <label className="caravan-draft">
        你的英文回應
        <textarea lang="en" value={draft} maxLength={1200} rows={3} onChange={e => setDraft(e.target.value)} />
      </label>
      <div className="caravan-actions">
        <button
          type="button"
          className="btn btn-primary btn-small"
          onClick={() => submitAssessment(draft, asFallback ? 'keyboard_fallback' : 'writing')}
        >
          送出{asFallback ? '（口說改鍵盤）' : '評估'}
        </button>
        {speechAvailable && !listening && (
          <button type="button" className="btn btn-small" onClick={startVoice}>🎙️ 語音作答</button>
        )}
        {listening && (
          <button type="button" className="btn btn-small" onClick={() => { recognizerRef.current?.stop(); setListening(false); }}>停止收音</button>
        )}
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setAsFallback(v => !v)}>
          {asFallback ? '目前：口說改鍵盤備援' : '改用鍵盤備援（記為文字）'}
        </button>
      </div>
      {speechNote && <p role="status" className="muted">{speechNote}</p>}
      {saveWarning && <p role="status" className="muted">{saveWarning}</p>}
      {result && (
        <section className="caravan-support" aria-label="三態評估結果">
          <p><strong>判定：{VERDICT_LABEL[result.verdict]}</strong>（通道：{result.channel === 'speech_transcript' ? '語音轉錄' : result.channel === 'keyboard_fallback' ? '鍵盤備援文字' : '自由書寫'}）</p>
          <ul>
            {result.criteria.map(c => (
              <li key={c.id}>{c.status === 'met' ? '✔' : c.status === 'not_met' ? '✘' : '？'} {c.label}</li>
            ))}
          </ul>
          <p className="muted">理由碼：{result.reasons.join('、')}</p>
          {taskId === 'caravan-negotiation' && turn === 1 && result.verdict === 'met' && (
            <button type="button" className="btn btn-small" onClick={() => { setTurn(2); setResult(null); setDraft(''); }}>
              進入第二輪：NPC 新增 4 點前通知條件
            </button>
          )}
          <blockquote lang="en">{prompt.example}</blockquote>
        </section>
      )}
    </details>
  );
}
