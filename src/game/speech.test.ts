// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  throwOnStart = false;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
  start() {
    this.startCalls++;
    if (this.throwOnStart) throw new DOMException('busy', 'InvalidStateError');
  }
  stop() {
    this.stopCalls++;
  }
  emitStart() {
    this.onstart?.();
  }
  emitResult(resultIndex: number, results: string[][]) {
    const fakeResults = Object.assign(
      results.map(alts => Object.assign(alts.map(t => ({ transcript: t })), { length: alts.length })),
      { length: results.length },
    );
    this.onresult?.({ resultIndex, results: fakeResults });
  }
  emitEnd() {
    this.onend?.();
  }
  emitError(error: string) {
    this.onerror?.({ error });
  }
}

beforeEach(() => {
  vi.resetModules();
  MockSpeechRecognition.instances = [];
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
      speak: vi.fn(),
      getVoices: () => [],
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createRecognizer', () => {
  it('cross-combines multi-segment alternatives so accept matches mixed alt indices', async () => {
    const { createRecognizer } = await import('./speech');
    const onResult = vi.fn();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onError = vi.fn();
    const rec = createRecognizer({
      onStart,
      onResult,
      onError,
      onEnd,
      accept: transcripts => transcripts.some(t => t.toLowerCase() === 'i want two apples'),
    });
    expect(rec).not.toBeNull();
    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    expect(mock.startCalls).toBe(1);
    mock.emitStart();
    expect(onStart).toHaveBeenCalledTimes(1);

    mock.emitResult(0, [
      ['i want', 'i wont'],
      ['too', 'two'],
      ['apple', 'apples'],
    ]);

    expect(onResult).toHaveBeenCalledTimes(1);
    const list = onResult.mock.calls[0][0] as string[];
    expect(list[0]).toBe('i want too apple');
    expect(list).toContain('i want two apples');
    expect(mock.stopCalls).toBe(1);
  });

  it('truncates stale segments when interim results shrink across revisions', async () => {
    const { createRecognizer } = await import('./speech');
    const onResult = vi.fn();
    const rec = createRecognizer({
      onStart: vi.fn(),
      onResult,
      onError: vi.fn(),
      onEnd: vi.fn(),
    });
    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    mock.emitStart();

    mock.emitResult(0, [['hello'], ['world'], ['extra']]);
    mock.emitResult(0, [['hello world']]);
    mock.emitEnd();

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0][0]).toEqual(['hello world']);
  });

  it('queues start() called while stopping until onend fires (no dropped restart)', async () => {
    const { createRecognizer } = await import('./speech');
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onResult = vi.fn();
    const rec = createRecognizer({
      onStart,
      onResult,
      onError: vi.fn(),
      onEnd,
      accept: t => t.some(x => x.toLowerCase() === 'alpha'),
    });

    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    mock.emitStart();
    mock.emitResult(0, [['alpha']]);
    expect(mock.stopCalls).toBe(1);
    expect(mock.startCalls).toBe(1);

    // Caller immediately requests next recognition (e.g., WorldBoss 200ms next spell before async onend)
    rec!.start();
    expect(mock.startCalls).toBe(1);

    mock.emitEnd();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(mock.startCalls).toBe(2);
    mock.emitStart();
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it('cancels queued restart when stop() is explicitly called', async () => {
    const { createRecognizer } = await import('./speech');
    const rec = createRecognizer({
      onStart: vi.fn(),
      onResult: vi.fn(),
      onError: vi.fn(),
      onEnd: vi.fn(),
      accept: () => true,
    });
    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    mock.emitStart();
    mock.emitResult(0, [['done']]);
    rec!.start();
    rec!.stop();
    mock.emitEnd();
    expect(mock.startCalls).toBe(1);
  });

  it('surfaces start-failed immediately if SpeechRecognition.start() throws', async () => {
    const { createRecognizer } = await import('./speech');
    const onError = vi.fn();
    const rec = createRecognizer({
      onStart: vi.fn(),
      onResult: vi.fn(),
      onError,
      onEnd: vi.fn(),
    });
    const mock = MockSpeechRecognition.instances[0];
    mock.throwOnStart = true;
    rec!.start();
    expect(onError).toHaveBeenCalledWith('start-failed');
  });

  it('fires startup-timeout after 10s when onstart never arrives', async () => {
    vi.useFakeTimers();
    const { createRecognizer } = await import('./speech');
    const onError = vi.fn();
    const phases: string[] = [];
    const rec = createRecognizer({
      onPhase: p => phases.push(p),
      onStart: vi.fn(),
      onResult: vi.fn(),
      onError,
      onEnd: vi.fn(),
    });
    rec!.start();
    expect(phases).toEqual(['waiting']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onError).toHaveBeenCalledWith('startup-timeout');
    expect(phases).toEqual(['waiting', 'idle']);
  });

  it('calls recognition.stop() even when stop() is called after recognition.start() before onstart', async () => {
    const { createRecognizer } = await import('./speech');
    const onStart = vi.fn();
    const rec = createRecognizer({
      onStart,
      onResult: vi.fn(),
      onError: vi.fn(),
      onEnd: vi.fn(),
    });
    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    expect(mock.startCalls).toBe(1);
    rec!.stop();
    expect(mock.stopCalls).toBe(1);
    mock.emitStart();
    expect(onStart).not.toHaveBeenCalled();
    expect(mock.stopCalls).toBe(2);

    // 之後再立即呼叫 start() 應排進 pendingRestart，等 onend 到達再重啟，絕不會 busy
    rec!.start();
    expect(mock.startCalls).toBe(1);
    mock.emitEnd();
    expect(mock.startCalls).toBe(2);
  });

  it('does not leak standalone sub-segment transcripts across multi-segment speech (prevents negation bypass)', async () => {
    const { createRecognizer } = await import('./speech');
    const { checkVoice } = await import('./battle');
    const q = { type: 'voice' as const, desc: '我需要安全的車', ans: 'I NEED A CAR WHICH IS SAFE' };
    const onResult = vi.fn();
    const rec = createRecognizer({
      onStart: vi.fn(),
      onResult,
      onError: vi.fn(),
      onEnd: vi.fn(),
      accept: transcripts => checkVoice(q, transcripts),
    });
    rec!.start();
    const mock = MockSpeechRecognition.instances[0];
    mock.emitStart();
    mock.emitResult(0, [['not'], ['I need a car which is safe']]);
    expect(onResult).not.toHaveBeenCalled();
    mock.emitEnd();
    expect(onResult).toHaveBeenCalledTimes(1);
    const list = onResult.mock.calls[0][0] as string[];
    expect(list).toEqual(['not I need a car which is safe']);
    expect(checkVoice(q, list)).toBe(false);
  });
});
