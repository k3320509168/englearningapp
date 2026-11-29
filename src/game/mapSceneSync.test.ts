import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const startSpy = vi.fn();

vi.mock('phaser', () => {
  class FakeScene {
    scene = { start: startSpy, restart: vi.fn() };
    scale = { width: 800, height: 480 };
    add = {
      tileSprite: () => ({ setOrigin: () => ({}) }),
      rectangle: () => ({ setOrigin: () => ({}) }),
      text: () => ({ setOrigin: () => ({}) }),
      image: () => ({ setOrigin: () => ({ setScale: () => ({}) }) }),
      circle: () => ({ setStrokeStyle: () => ({}) }),
      zone: () => ({ setInteractive: () => ({ on: vi.fn() }) }),
    };
    tweens = { add: vi.fn() };
    input = { enabled: true };
    time = { delayedCall: vi.fn() };
    events = { once: vi.fn() };
  }
  return {
    default: {
      Scene: FakeScene,
      Scenes: { Events: { SHUTDOWN: 'shutdown' } },
    },
  };
});

vi.mock('./art/sprites', () => ({
  flagKey: () => 'flag',
  heroKey: () => 'hero',
  registerAvatar: vi.fn(),
  registerHero: vi.fn(),
  registerSprites: vi.fn(),
}));
vi.mock('./art/avatar', () => ({ AVATAR_ORIGIN_X: 0.5, avatarKey: () => 'avatar' }));
vi.mock('./art/backgrounds', () => ({ BG_LAYERS: [], bgKey: () => 'bg', registerBackground: vi.fn(), THEMES: [{}] }));
vi.mock('./fx', () => ({ labelStyle: () => ({}), textStyle: () => ({}), burst: vi.fn() }));
vi.mock('./sfx', () => ({ sfx: { click: vi.fn() } }));

import MapScene from './MapScene';
import { useBattleStore } from '../store/battleStore';

describe('MapScene 延遲初始化同步', () => {
  beforeEach(() => {
    startSpy.mockClear();
  });

  afterEach(() => {
    useBattleStore.setState({ active: false });
  });

  it('Phaser 晚於按下開戰才建立場景時，create() 立即切換至 MainScene', () => {
    useBattleStore.setState({ active: true });
    const scene = new MapScene();
    scene.create();
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).toHaveBeenCalledWith('MainScene');
  });
});
