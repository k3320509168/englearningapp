import { useEffect, useRef, useState } from 'react';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import type { ModalName } from '../store/uiStore';
import { classDef } from '../game/character';
import { currentClassName } from '../game/growth';
import { resolveUiTheme } from '../game/regionTheme';
import { useNotices } from './useNotices';
import { keepFocus } from './keepFocus';
import { PixelIcon } from './ui/PixelIcon';

// 地圖畫面的工具列：上排是王國品牌、區域印記、主角與資源，下排是 4 個主要入口＋「更多」。
// 手機上主要入口固定在畫面底部（拇指點得到），有事可做的入口顯示紅點。
export default function MapToolbar() {
  const gold = useSaveStore(s => s.gold);
  const partySize = useSaveStore(s => s.party.length);
  const tickets = useSaveStore(s => s.tickets);
  const player = useSaveStore(s => s.player);
  const character = useSaveStore(s => s.character);
  const unlockedIndex = useSaveStore(s => s.unlockedIndex);
  const prologueDone = useSaveStore(s => s.prologueDone);
  const openModal = useUiStore(s => s.openModal);
  const notices = useNotices();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // 點選單以外的地方或按 Esc 關閉「更多」
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: PointerEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [moreOpen]);

  const dot = (on: boolean) => on && <span className="dot-badge" aria-label="有可以做的事" />;
  const open = (name: ModalName) => { setMoreOpen(false); openModal(name); };
  const className = character ? currentClassName(classDef(character.classId).name, player.classPath) : '';
  const uiTheme = resolveUiTheme({ inBattle: false, mapRegionIdx: unlockedIndex, prologueDone });

  return (
    <header className="map-toolbar">
      <div className="toolbar-row">
        <span className="brand" title="失落王國：古代咒語的勇者">
          <PixelIcon name="seal" size={18} />
          <span>失落王國</span>
        </span>
        <span className="region-seal-pill" title={`目前章節：${uiTheme.label}`}>
          {uiTheme.sealName}
        </span>
        {character && (
          <button className="hero-chip" onMouseDown={keepFocus} onClick={() => openModal('growth')} aria-label={`主角 ${character.name}，Lv ${player.level} ${className}`}>
            <b>Lv {player.level}</b> {character.name}・{className}
          </button>
        )}
        <div className="toolbar-actions">
          <span className="gold-badge" aria-label={`金幣 ${gold}`}><PixelIcon name="coin" /> {gold}</span>
          <span className="ticket-badge" aria-label={`召喚券 ${tickets}`}><PixelIcon name="ticket" /> {tickets}</span>
        </div>
      </div>
      <nav className="toolbar-nav" aria-label="主要選單">
        <button className="nav-btn" onMouseDown={keepFocus} onClick={() => open('heroes')}>
          <span className="nav-icon"><PixelIcon name="team" /></span><span>隊伍 {partySize}/4</span>{dot(notices.tierUp)}
        </button>
        <button className="nav-btn" onMouseDown={keepFocus} onClick={() => open('summon')}>
          <span className="nav-icon"><PixelIcon name="summon" /></span><span>召喚</span>{dot(notices.summon)}
        </button>
        <button className="nav-btn" onMouseDown={keepFocus} onClick={() => open('growth')}>
          <span className="nav-icon"><PixelIcon name="shield" /></span><span>成長</span>{dot(notices.classAdvance || notices.gradeUp)}
        </button>
        <button className="nav-btn" onMouseDown={keepFocus} onClick={() => useUiStore.getState().openShop()}>
          <span className="nav-icon"><PixelIcon name="forge" /></span><span>工坊</span>{dot(notices.forge)}
        </button>
        <div className="nav-more" ref={moreRef}>
          <button className="nav-btn" onMouseDown={keepFocus} onClick={() => setMoreOpen(v => !v)} aria-expanded={moreOpen} aria-haspopup="menu">
            <span className="nav-icon"><PixelIcon name="menu" /></span><span>更多</span>
          </button>
          {moreOpen && (
            <div className="more-menu" role="menu">
              <button role="menuitem" onMouseDown={keepFocus} onClick={() => open('codex')}><PixelIcon name="codex" /> 圖鑑</button>
              <button role="menuitem" onMouseDown={keepFocus} onClick={() => open('storyLog')}><PixelIcon name="scroll" /> 劇情回顧</button>
              <button role="menuitem" onMouseDown={keepFocus} onClick={() => open('tutorial')}><PixelIcon name="help" /> 說明</button>
              <button role="menuitem" onMouseDown={keepFocus} onClick={() => open('settings')}><PixelIcon name="settings" /> 設定</button>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
}
