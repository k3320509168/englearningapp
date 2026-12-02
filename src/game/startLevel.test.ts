import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from './QuestionData';

const mock = vi.hoisted(() => ({
  loaded: new Set<number>(),
  loadBank: vi.fn(async (idx: number) => { mock.loaded.add(idx); }),
  startLevel: vi.fn(),
  setLevelLoading: vi.fn(),
}));

vi.mock('./questions/bank/loader', () => ({
  loadBank: mock.loadBank,
}));

vi.mock('./QuestionData', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./QuestionData')>();
  return {
    ...actual,
    isBankLoaded: (idx: number) => mock.loaded.has(idx),
  };
});

vi.mock('../store/battleStore', () => ({
  useBattleStore: {
    getState: () => ({ active: false, startLevel: mock.startLevel }),
    subscribe: () => () => {},
  },
}));

vi.mock('../store/uiStore', () => ({
  useUiStore: {
    getState: () => ({ setLevelLoading: mock.setLevelLoading }),
    subscribe: () => () => {},
  },
}));

describe('beginLevel 跨區螺旋前置題庫載入', () => {
  beforeEach(() => {
    mock.loaded.clear();
    mock.loadBank.mockClear();
    mock.startLevel.mockClear();
    mock.setLevelLoading.mockClear();
  });

  it('跳級進入 B1+（第 4 區）時會先載入 0..4 所有前區題庫再開戰，使螺旋題池有完整前區詞庫', async () => {
    const { beginLevel } = await import('./startLevel');
    beginLevel(LEVELS[4], 0);
    await vi.waitFor(() => {
      expect(mock.startLevel).toHaveBeenCalledWith(LEVELS[4], undefined, 0);
    });
    expect(mock.loadBank.mock.calls.map(c => c[0])).toEqual([0, 1, 2, 3, 4]);
  });
});
