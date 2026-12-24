// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { clearAnswerBeams, fireAnswerBeam, recordBeamOrigin, subscribeAnswerBeams, type BeamRequest } from './battleBeam';
import { BATTLE_LOGICAL_HEIGHT, BATTLE_LOGICAL_WIDTH, FORMATION, GROUND_Y, FIGHTER_CHEST_OFFSET_Y } from './battleFormation';

describe('battleBeam', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.stubGlobal('innerWidth', 1366);
  });

  afterEach(() => {
    clearAnswerBeams();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('沒有戰鬥畫布或無監聽者時不拋錯且不送出光束', () => {
    const received: Array<BeamRequest | 'clear'> = [];
    const unsub = subscribeAnswerBeams(msg => received.push(msg));
    fireAnswerBeam({ color: '#ff5500', light: '#ffaa55', partyIndex: 0, partyCount: 4, calm: false });
    expect(received).toHaveLength(0);
    unsub();
  });

  it('記錄作答元件中心並依畫布比例換算隊伍目標座標', () => {
    document.body.innerHTML = `
      <div class="is-battle">
        <div class="game-canvas"><canvas></canvas></div>
        <div class="answer-panel"><button id="opt-a">A</button></div>
      </div>
    `;
    const canvas = document.querySelector('canvas')!;
    const btn = document.querySelector('#opt-a')!;
    canvas.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 480, right: 900, bottom: 530, x: 100, y: 50, toJSON: () => ({}) });
    btn.getBoundingClientRect = () => ({ left: 200, top: 400, width: 120, height: 48, right: 320, bottom: 448, x: 200, y: 400, toJSON: () => ({}) });

    const received: Array<BeamRequest | 'clear'> = [];
    const unsub = subscribeAnswerBeams(msg => received.push(msg));

    recordBeamOrigin(btn);
    fireAnswerBeam({ color: '#ff5500', light: '#ffaa55', partyIndex: 0, partyCount: 4, calm: false });

    expect(received).toHaveLength(1);
    const beam = received[0] as BeamRequest;
    expect(beam.fromX).toBe(260);
    expect(beam.fromY).toBe(424);
    expect(beam.toX).toBe(100 + FORMATION[0].x);
    expect(beam.toY).toBe(50 + GROUND_Y + FORMATION[0].dy + FIGHTER_CHEST_OFFSET_Y);
    expect(beam.durationMs).toBe(170);
    expect(beam.isMobile).toBe(false);
    expect(beam.calm).toBe(false);
    unsub();
  });

  it('手機寬度改用 150ms 且第 4 位隊員對齊實際 FORMATION[3]（非線性平均）', () => {
    vi.stubGlobal('innerWidth', 375);
    document.body.innerHTML = `<div class="is-battle"><div class="game-canvas"><canvas></canvas></div></div>`;
    const canvas = document.querySelector('canvas')!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 375, height: 225, right: 375, bottom: 225, x: 0, y: 0, toJSON: () => ({}) });

    const received: Array<BeamRequest | 'clear'> = [];
    const unsub = subscribeAnswerBeams(msg => received.push(msg));

    fireAnswerBeam({ color: '#44aaff', light: '#cceeff', partyIndex: 3, partyCount: 4, calm: true });
    clearAnswerBeams();

    expect(received).toHaveLength(2);
    const beam = received[0] as BeamRequest;
    expect(beam.durationMs).toBe(150);
    expect(beam.isMobile).toBe(true);
    expect(beam.calm).toBe(true);
    expect(beam.toX).toBeCloseTo((FORMATION[3].x / BATTLE_LOGICAL_WIDTH) * 375, 4);
    expect(beam.toY).toBeCloseTo(((GROUND_Y + FORMATION[3].dy + FIGHTER_CHEST_OFFSET_Y) / BATTLE_LOGICAL_HEIGHT) * 225, 4);
    expect(received[1]).toBe('clear');
    unsub();
  });

  it('使用後的起點會重置，下一次無 origin 時改由 answer-panel 中央發出', () => {
    document.body.innerHTML = `
      <div class="is-battle">
        <div class="game-canvas"><canvas></canvas></div>
        <div class="answer-panel"><button id="opt-a">A</button></div>
      </div>
    `;
    const canvas = document.querySelector('canvas')!;
    const panel = document.querySelector('.answer-panel')!;
    const btn = document.querySelector('#opt-a')!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 480, right: 800, bottom: 480, x: 0, y: 0, toJSON: () => ({}) });
    panel.getBoundingClientRect = () => ({ left: 100, top: 380, width: 600, height: 100, right: 700, bottom: 480, x: 100, y: 380, toJSON: () => ({}) });
    btn.getBoundingClientRect = () => ({ left: 100, top: 380, width: 100, height: 48, right: 200, bottom: 428, x: 100, y: 380, toJSON: () => ({}) });

    const received: BeamRequest[] = [];
    const unsub = subscribeAnswerBeams(msg => { if (msg !== 'clear') received.push(msg); });

    recordBeamOrigin(btn);
    fireAnswerBeam({ color: '#111', light: '#fff', partyIndex: 0, partyCount: 1, calm: false });
    fireAnswerBeam({ color: '#111', light: '#fff', partyIndex: 0, partyCount: 1, calm: false });

    expect(received[0].fromX).toBe(150);
    expect(received[1].fromX).toBe(400);
    expect(received[1].fromY).toBe(430);
    unsub();
  });
});
