// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialSave, useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { useBattleStore } from '../store/battleStore';
import { DEFAULT_CHARACTER } from '../game/character';
import { LEVELS } from '../game/QuestionData';
import { loadBank } from '../game/questions/bank/loader';

vi.mock('../game/art/sprites', () => {
  const blank = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  return {
    avatarDataUrl: () => blank,
    heroDataUrl: () => blank,
    monsterDataUrl: () => blank,
    weaponDataUrl: () => blank,
    itemDataUrl: () => blank,
    monsterKindFor: () => 'slime',
  };
});

class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  onresult: ((ev: { resultIndex: number; results: unknown }) => void) | null = null;
  onerror: ((ev: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  startCalls = 0;
  stopCalls = 0;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
  start() {
    this.startCalls++;
  }
  stop() {
    this.stopCalls++;
  }
  emitStart() {
    this.onstart?.();
  }
  emitResult(results: string[][]) {
    const fakeResults = Object.assign(
      results.map(alts => Object.assign(alts.map(t => ({ transcript: t })), { length: alts.length })),
      { length: results.length },
    );
    this.onresult?.({ resultIndex: 0, results: fakeResults });
  }
  emitEnd() {
    this.onend?.();
  }
}

let root: Root;

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  MockSpeechRecognition.instances = [];
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  }
  Object.defineProperty(window, 'SpeechRecognition', {
    configurable: true,
    writable: true,
    value: MockSpeechRecognition,
  });
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    writable: true,
    value: {
      speaking: false,
      pending: false,
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      speak: vi.fn((u: { onstart?: () => void; onend?: () => void }) => {
        queueMicrotask(() => {
          u.onstart?.();
          u.onend?.();
        });
      }),
      getVoices: () => [],
    },
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    configurable: true,
    writable: true,
    value: class {
      text: string;
      lang = 'en-US';
      rate = 1;
      volume = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    },
  });
  localStorage.clear();
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  useSaveStore.setState({
    ...structuredClone(initialSave),
    micAsked: true,
    character: { ...DEFAULT_CHARACTER },
    settings: { ...initialSave.settings, voiceAsSpelling: false, autoSpeak: false, volume: 0, sfxVolume: 0, musicVolume: 0 },
  });
  useUiStore.setState({
    modal: null,
    studyWord: null,
    hintOpen: false,
    retreatAsk: false,
    celebrations: [],
    heroId: 'cat',
    regionIdx: 0,
  });
  await loadBank(0);
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useBattleStore.getState().exitToMap();
  vi.useRealTimers();
});

const pressKey = async (key: string) => {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
};

describe('口說按鍵與辨識整合測試（BattleHUD / QuizRunner / TrueNameModal / WorldBossModal）', () => {
  it('BattleHUD VoiceAnswer：Enter 可啟動錄音並受 studyWord／hintOpen／retreatAsk／blocking／非麥克風按鈕焦點防護', async () => {
    const BattleHUD = (await import('./BattleHUD')).default;
    useSaveStore.setState(s => ({
      hintsSeen: [...s.hintsSeen, 'choice', 'spell', 'voice', 'boss', 'skill', 'party'],
    }));
    await act(async () => {
      useBattleStore.getState().startLevel(LEVELS[0]);
      useUiStore.getState().closeModal();
      useBattleStore.setState({
        phase: 'answering',
        active: true,
        monsterHp: 1e9,
        monsterMaxHp: 1e9,
        question: { type: 'voice', desc: '請唸出：兩點整', ans: "IT IS TWO O'CLOCK", speak: "it is two o'clock" },
        original: { type: 'voice', desc: '請唸出：兩點整', ans: "IT IS TWO O'CLOCK", speak: "it is two o'clock" },
      });
    });

    await act(async () => root.render(<BattleHUD />));
    const mock = MockSpeechRecognition.instances.at(-1)!;
    expect(mock).toBeDefined();
    expect(document.querySelector('.mic-btn')).not.toBeNull();

    // 各類覆蓋層開啟時按 Enter 不應誤觸發開始錄音
    await act(async () => useUiStore.getState().openStudy('CAT'));
    await pressKey('Enter');
    expect(mock.startCalls).toBe(0);

    await act(async () => {
      useUiStore.getState().closeStudy();
      useUiStore.getState().setHintOpen(true);
    });
    await pressKey('Enter');
    expect(mock.startCalls).toBe(0);

    await act(async () => {
      useUiStore.getState().setHintOpen(false);
      useUiStore.getState().setRetreatAsk(true);
    });
    // 撤退確認開啟時 Esc 取消，絕不觸發錄音
    await pressKey('Escape');
    expect(useUiStore.getState().retreatAsk).toBe(false);
    expect(mock.startCalls).toBe(0);

    await act(async () => {
      useUiStore.getState().celebrate({ icon: '✨', title: '說明', blocking: true });
    });
    await pressKey('Enter');
    expect(mock.startCalls).toBe(0);

    // 焦點在其他按鈕上時不搶 Enter
    await act(async () => {
      useUiStore.getState().dismissCelebration();
    });
    const fallbackBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('改用拼寫')) as HTMLButtonElement;
    fallbackBtn.focus();
    await pressKey('Enter');
    expect(mock.startCalls).toBe(0);
    fallbackBtn.blur();

    // 正常作答狀態按 Enter：啟動收音，並辨識包含時間數字的句子過關
    await pressKey('Enter');
    expect(mock.startCalls).toBe(1);
    await act(async () => {
      mock.emitStart();
      mock.emitResult([['it is 2:00']]);
      mock.emitEnd();
    });
    expect(useBattleStore.getState().stageHits).toBe(1);
  });

  it('QuizRunner（區域試煉／程度測驗／敗北復健通用）：Enter 觸發口說錄音、辨識各級題目並可接續下一題', async () => {
    const QuizRunner = (await import('./QuizRunner')).default;
    const onAnswer = vi.fn();
    const qs = [
      { type: 'voice' as const, desc: '請唸出：零信任架構', ans: 'ZERO TRUST ARCHITECTURE', speak: 'zero trust architecture' },
      { type: 'voice' as const, desc: '請唸出：毒丸防禦', ans: 'A POISON PILL DEFENCE', speak: 'a poison pill defence' },
    ];
    await act(async () => {
      root.render(
        <QuizRunner
          questions={qs}
          label={i => `第 ${i + 1} / 2 題`}
          onAnswer={onAnswer}
        />,
      );
    });

    const mock1 = MockSpeechRecognition.instances.at(-1)!;
    expect(mock1).toBeDefined();

    // 焦點在跳過／切換按鈕時不搶 Enter
    const switchBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('改用拼寫')) as HTMLButtonElement;
    switchBtn.focus();
    await pressKey('Enter');
    expect(mock1.startCalls).toBe(0);
    switchBtn.blur();

    // 按 Enter 開始錄音 → 唸對第一題（0 trust）→ 再按 Enter 進第二題
    await pressKey('Enter');
    expect(mock1.startCalls).toBe(1);
    await act(async () => {
      mock1.emitStart();
      mock1.emitResult([['0 trust architecture']]);
      mock1.emitEnd();
    });
    expect(document.body.textContent).toContain('✔ 正確！');

    await act(async () => {
      const nextBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('下一題')) as HTMLButtonElement;
      nextBtn.click();
    });
    expect(onAnswer).toHaveBeenCalledWith(true, false);

    // 第二題（英式拼法 vs 美式轉寫）一樣可用 Enter 啟動並辨識
    const mock2 = MockSpeechRecognition.instances.at(-1)!;
    await pressKey('Enter');
    expect(mock2.startCalls).toBe(1);
    await act(async () => {
      mock2.emitStart();
      mock2.emitResult([['a poison pill defense']]);
      mock2.emitEnd();
    });
    expect(document.body.textContent).toContain('✔ 正確！');
  });

  it('TrueNameModal：發音考驗可用 Enter 啟動並完成英雄真名試煉', async () => {
    const TrueNameModal = (await import('./TrueNameModal')).default;
    useSaveStore.setState(s => ({ heroes: [...new Set([...s.heroes, 'cat'])] }));
    useUiStore.setState({ modal: 'trueName', heroId: 'cat' });

    await act(async () => root.render(<TrueNameModal />));
    const challengeButtons = Array.from(document.querySelectorAll('.trial-row button')) as HTMLButtonElement[];
    await act(async () => {
      challengeButtons[3].click(); // TRIALS[3] is voice
    });

    const mock = MockSpeechRecognition.instances.at(-1)!;
    expect(mock).toBeDefined();
    await pressKey('Enter');
    expect(mock.startCalls).toBe(1);
    await act(async () => {
      mock.emitStart();
      mock.emitResult([['cat']]);
      mock.emitEnd();
    });
    expect(useSaveStore.getState().trueName.cat?.[3]).toBe(true);
  });

  it('WorldBossModal：Enter 可重新開麥詠唱、在關鍵詞輸入框內 Enter 保留送出不開麥，並支援數字古咒', async () => {
    const WorldBossModal = (await import('./WorldBossModal')).default;
    useUiStore.setState({ modal: 'worldBoss' });
    await act(async () => root.render(<WorldBossModal />));

    const startBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('開始詠唱')) as HTMLButtonElement;
    await act(async () => startBtn.click());

    const mock = MockSpeechRecognition.instances.at(-1)!;
    expect(mock).toBeDefined();

    // 在關鍵詞輸入框內按 Enter 不應開麥
    const kwInput = document.querySelector('input[aria-label="拼寫關鍵詞"]') as HTMLInputElement;
    kwInput.focus();
    await pressKey('Enter');
    expect(mock.startCalls).toBe(0);

    // 焦點離開輸入框後按 Enter 可立即啟動詠唱錄音
    kwInput.blur();
    await pressKey('Enter');
    expect(mock.startCalls).toBe(1);
    await act(async () => {
      mock.emitStart();
      mock.emitResult([['by the sacred flame of truth consume all darkness']]);
      mock.emitEnd();
    });
    expect(useBattleStore.getState()).toBeDefined();
    expect(document.body.textContent).toContain('詠唱成功');
  });

  it('堆疊上層 Modal 開啟、IME 組字中或 defaultPrevented 時，Enter 絕不穿透啟動背景麥克風', async () => {
    const { useState } = await import('react');
    const Modal = (await import('./Modal')).default;
    const WorldBossModal = (await import('./WorldBossModal')).default;
    const QuizRunner = (await import('./QuizRunner')).default;

    function StackedHarness() {
      const [upperOpen, setUpperOpen] = useState(false);
      return (
        <div className="game-shell">
          <WorldBossModal />
          <Modal title="區域試煉" onClose={() => {}}>
            <QuizRunner
              questions={[{ type: 'voice', desc: '請唸出：天空', ans: 'SKY', speak: 'sky' }]}
              label={() => '第 1 / 1 題'}
              onAnswer={() => {}}
            />
            <button id="open-upper" onClick={() => setUpperOpen(true)}>開上層</button>
          </Modal>
          {upperOpen && (
            <Modal title="選擇要保留的存檔" closable={false} onClose={() => setUpperOpen(false)}>
              <p>上層彈窗</p>
            </Modal>
          )}
        </div>
      );
    }

    useUiStore.setState({ modal: 'worldBoss' });
    await act(async () => root.render(<StackedHarness />));

    const startBoss = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('開始詠唱')) as HTMLButtonElement;
    await act(async () => startBoss.click());

    const callsBefore = MockSpeechRecognition.instances.map(m => m.startCalls);

    // 1. 尚無上層遮罩時：IME 組字中（isComposing）與 defaultPrevented 事件本身就必須被阻擋
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
      const canceled = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      canceled.preventDefault();
      window.dispatchEvent(canceled);
    });
    expect(MockSpeechRecognition.instances.map(m => m.startCalls)).toEqual(callsBefore);

    // 2. 開啟上層 Modal（如雲端衝突視窗）：下層所有視窗皆設為 inert/aria-hidden，正常 Enter 亦絕不可穿透啟動背景麥克風
    await act(async () => document.getElementById('open-upper')!.click());
    await pressKey('Enter');
    expect(MockSpeechRecognition.instances.map(m => m.startCalls)).toEqual(callsBefore);
  });

  it('非 HTTPS 區域網路或 not-allowed 時，不無聲強制切拼寫，改清楚提示真實原因', async () => {
    const MicPermissionModal = (await import('./MicPermissionModal')).default;
    const { recognitionErrorText } = await import('../game/speech');
    const prevSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    const switchSpy = vi.spyOn(useBattleStore.getState(), 'switchToSpelling');
    try {
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
      expect(recognitionErrorText('not-allowed')).toContain('http://');

      useUiStore.setState({ modal: 'mic' });
      await act(async () => root.render(<MicPermissionModal />));
      const allowBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('允許麥克風')) as HTMLButtonElement;
      await act(async () => allowBtn.click());
      expect(document.body.textContent).toContain('麥克風無法啟用');
      expect(document.body.textContent).toContain('http://');
      expect(switchSpy).not.toHaveBeenCalled();

      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
      expect(recognitionErrorText('not-allowed')).toContain('系統設定');

      // BattleHUD VoiceAnswer 收到 not-allowed 時亦不可無聲切拼寫
      const BattleHUD = (await import('./BattleHUD')).default;
      const voiceQ = { type: 'voice' as const, skill: 'speaking' as const, desc: '請唸出：hello', ans: 'HELLO', speak: 'hello' };
      useUiStore.setState({ modal: null });
      useBattleStore.setState({ phase: 'answering', question: voiceQ, original: voiceQ, active: true, mode: 'normal' });
      await act(async () => root.render(<BattleHUD />));
      const micBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('點我開始說')) as HTMLButtonElement;
      await act(async () => micBtn.click());
      const mock = MockSpeechRecognition.instances.at(-1)!;
      await act(async () => mock.onerror?.({ error: 'not-allowed' }));
      expect(switchSpy).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain('系統設定');
    } finally {
      switchSpy.mockRestore();
      if (prevSecure) Object.defineProperty(window, 'isSecureContext', prevSecure);
    }
  });
});
