import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import type { CSSProperties } from 'react';
import Modal from './Modal';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { LEVELS } from '../game/QuestionData';
import { regionName } from '../game/regions';
import { codexItems } from '../game/codex';
import type { CodexItem } from '../game/codex';
import { themeCssVars, themeForRegionIndex } from '../game/regionTheme';
import { useSpeak } from './useSpeak';
import { keepFocus } from './keepFocus';
import { loadBank, loadBanksFrom } from '../game/questions/bank/loader';
import { PixelIcon } from './ui/PixelIcon';

type KindFilter = 'all' | 'word' | 'phrase' | 'grammar';
type StatusFilter = 'all' | 'seen' | 'review' | 'master';

const KIND_TABS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: '全部類型' },
  { id: 'word', label: '📖 單字' },
  { id: 'phrase', label: '🧩 片語' },
  { id: 'grammar', label: '📐 文法' },
];

const REGION_TABS = [
  { key: 'PRE', name: '失語之境 (Pre-A1)' },
  ...LEVELS.map(lv => ({ key: lv, name: regionName(lv) })),
];

const PAGE_SIZE = 80;

// 詞性色彩分類輔助函式
function getPosClass(pos: string | undefined): string {
  if (!pos) return 'pos-default';
  const p = pos.toLowerCase();
  if (p.includes('n.')) return 'pos-noun';
  if (p.includes('v.')) return 'pos-verb';
  if (p.includes('adj.')) return 'pos-adj';
  if (p.includes('adv.')) return 'pos-adv';
  if (p.includes('phr.')) return 'pos-phr';
  if (p.includes('prep.')) return 'pos-prep';
  if (p.includes('conj.')) return 'pos-conj';
  return 'pos-default';
}

// 例句中智慧高亮目標詞彙
function highlightKeyword(text: string, target: string) {
  const words = target.match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g);
  if (!text || !words?.length || words.join('').length < 2) return text;
  const pattern = words.map(word => word.replace(/['’]/g, "['’]")).join('[\\s\\-‐‑‒–—]+');
  const parts = text.split(new RegExp(`\\b(${pattern})\\b`, 'gi'));
  return parts.map((part, idx) =>
    idx % 2 === 0 ? part : <mark key={idx} className="word-kw-highlight">{part}</mark>,
  );
}

// 圖鑑：收錄遇過的單字、片語與文法，支援即時關鍵字搜尋、進階狀態過濾、平滑分批載入與沉浸式連貫卡片翻閱
export default function CodexModal() {
  const codex = useSaveStore(s => s.codex);
  const mistakes = useSaveStore(s => s.mistakes);
  const unlockedIndex = useSaveStore(s => s.unlockedIndex);
  const prologueDone = useSaveStore(s => s.prologueDone);
  const closeModal = useUiStore(s => s.closeModal);
  const say = useSpeak();

  // 預設切換到目前解鎖的最高區域（序章未完預設 PRE，之後為 LEVELS）
  const [regionKey, setRegionKey] = useState<string>(() => {
    if (!prologueDone) return 'PRE';
    return LEVELS[Math.min(unlockedIndex, LEVELS.length - 1)];
  });
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedItem, setSelectedItem] = useState<CodexItem | null>(null);
  const [loadedVersion, setLoadedVersion] = useState(0);
  const popupCardRef = useRef<HTMLDivElement>(null);
  const popupPrevFocusRef = useRef<HTMLElement | null>(null);
  const codexTheme = useMemo(
    () => (regionKey === 'PRE' ? themeForRegionIndex(-1, true) : themeForRegionIndex(LEVELS.indexOf(regionKey))),
    [regionKey],
  );

  // 打開圖鑑時，背景自動預加載所有分區題庫
  useEffect(() => {
    void loadBanksFrom(0).then(() => setLoadedVersion(v => v + 1));
  }, []);

  // 當切換區域時，確保該區域的題庫與詞庫已完整下載載入
  useEffect(() => {
    const idx = LEVELS.indexOf(regionKey);
    if (idx >= 0) {
      void loadBank(idx).then(() => setLoadedVersion(v => v + 1));
    }
  }, [regionKey]);

  // 搜尋防抖優化（150ms 響應極致平滑）
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const items = useMemo(() => {
    void loadedVersion;
    return codexItems(regionKey, codex, mistakes);
  }, [regionKey, codex, mistakes, loadedVersion]);

  // 類型數量即時統計
  const kindCounts = useMemo(() => ({
    all: items.length,
    word: items.filter(i => i.kind === 'word').length,
    phrase: items.filter(i => i.kind === 'phrase').length,
    grammar: items.filter(i => i.kind === 'grammar').length,
  }), [items]);

  // 各狀態數量即時統計
  const statusCounts = useMemo(() => {
    let pool = items;
    if (kindFilter !== 'all') pool = pool.filter(i => i.kind === kindFilter);
    return {
      all: pool.length,
      seen: pool.filter(i => i.seen).length,
      review: pool.filter(i => i.needsReview).length,
      master: pool.filter(i => i.stars === 3).length,
    };
  }, [items, kindFilter]);

  const filteredItems = useMemo(() => {
    let result = items;
    if (kindFilter !== 'all') {
      result = result.filter(i => i.kind === kindFilter);
    }
    if (statusFilter === 'seen') {
      result = result.filter(i => i.seen);
    } else if (statusFilter === 'review') {
      result = result.filter(i => i.needsReview);
    } else if (statusFilter === 'master') {
      result = result.filter(i => i.stars === 3);
    }
    if (debouncedQuery.trim()) {
      const q = debouncedQuery.trim().toLowerCase();
      result = result.filter(i =>
        i.title.toLowerCase().includes(q) ||
        i.subtitle.toLowerCase().includes(q) ||
        i.example.toLowerCase().includes(q)
      );
    }
    return result;
  }, [items, kindFilter, statusFilter, debouncedQuery]);

  const displayedItems = useMemo(() => {
    return filteredItems.slice(0, visibleCount);
  }, [filteredItems, visibleCount]);

  const seen = filteredItems.filter(i => i.seen).length;
  const mastered = filteredItems.filter(i => i.stars === 3).length;

  // 彈窗內部的卡片前後切換導航
  const selectedIndex = useMemo(() => {
    if (!selectedItem) return -1;
    return filteredItems.findIndex(i => i.id === selectedItem.id);
  }, [selectedItem, filteredItems]);

  const hasPrevCard = selectedIndex > 0;
  const hasNextCard = selectedIndex >= 0 && selectedIndex < filteredItems.length - 1;

  const goPrevCard = useCallback(() => {
    if (hasPrevCard) {
      const nextItem = filteredItems[selectedIndex - 1];
      setSelectedItem(nextItem);
      if (nextItem.audio) say(nextItem.audio);
    }
  }, [hasPrevCard, selectedIndex, filteredItems, say]);

  const goNextCard = useCallback(() => {
    if (hasNextCard) {
      const nextItem = filteredItems[selectedIndex + 1];
      setSelectedItem(nextItem);
      if (nextItem.audio) say(nextItem.audio);
    }
  }, [hasNextCard, selectedIndex, filteredItems, say]);

  // 鍵盤左右鍵切換卡片、Tab 焦點圈限與 Esc 優先關閉卡片彈窗
  useEffect(() => {
    if (!selectedItem) return;
    popupPrevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const cardEl = popupCardRef.current;
    if (cardEl && !cardEl.contains(document.activeElement)) {
      const closeBtn = cardEl.querySelector<HTMLElement>('.codex-popup-close-btn') ?? cardEl;
      closeBtn.focus({ preventScroll: true });
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      // 若上層另有全域視窗（例如 CloudConflict 或 WordStudy）將圖鑑標記為 inert/aria-hidden，或慶祝遮罩開啟中，不可搶奪鍵盤事件
      if (!cardEl || document.querySelector('.celebrate')) return;
      for (let cur: HTMLElement | null = cardEl; cur; cur = cur.parentElement) {
        if (cur.inert || cur.hasAttribute('inert') || cur.getAttribute('aria-hidden') === 'true') return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrevCard();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNextCard();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSelectedItem(null);
      } else if (e.key === 'Tab') {
        const focusables = [...cardEl.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
          el => !el.hasAttribute('hidden') && !el.closest('[hidden], [inert], [aria-hidden="true"]') && getComputedStyle(el).display !== 'none',
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !cardEl.contains(active))) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!e.shiftKey && (active === last || !cardEl.contains(active))) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (popupPrevFocusRef.current?.isConnected) {
        popupPrevFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [selectedItem, goPrevCard, goNextCard]);

  const onCardClick = (item: CodexItem) => {
    setSelectedItem(item);
    if (item.audio) say(item.audio);
  };

  const getKindLabel = (k: CodexItem['kind']) => {
    if (k === 'word') return '單字';
    if (k === 'phrase') return '片語';
    return '文法';
  };

  const handleRegionChange = (key: string) => {
    setRegionKey(key);
    setSelectedItem(null);
    setVisibleCount(PAGE_SIZE);
  };

  const handleKindChange = (k: KindFilter) => {
    setKindFilter(k);
    setVisibleCount(PAGE_SIZE);
  };

  const handleStatusChange = (s: StatusFilter) => {
    setStatusFilter(s);
    setVisibleCount(PAGE_SIZE);
  };

  const statusTabs: { id: StatusFilter; label: string; count: number }[] = [
    { id: 'all', label: '全部狀態', count: statusCounts.all },
    { id: 'seen', label: '🔓 僅已解鎖', count: statusCounts.seen },
    { id: 'review', label: '⚠️ 待複習', count: statusCounts.review },
    { id: 'master', label: '🏆 滿星精通', count: statusCounts.master },
  ];

  return (
    <Modal title={<><PixelIcon name="codex" /> 古代語典・冒險圖鑑</>} onClose={closeModal} wide variant="vellum">
      <div className="codex-vellum-shell" style={themeCssVars(codexTheme) as CSSProperties}>
      <div className="codex-restore-strip">
        <span className="codex-restore-seal">
          <PixelIcon name="seal" /> {codexTheme.label}・{codexTheme.sealName}
        </span>
        <div className="codex-restore-bar" aria-hidden>
          <div className="codex-restore-fill" style={{ width: `${filteredItems.length ? Math.round((seen / filteredItems.length) * 100) : 0}%` }} />
        </div>
        <span className="muted" style={{ fontSize: 12 }}>語典修復 {seen}/{filteredItems.length}</span>
      </div>
      {/* 區域橫向滑動分頁：涵蓋 Pre-A1 失語之境到 C2 王城 */}
      <div className="tabs tabs-scroll" role="tablist">
        {REGION_TABS.map(tab => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={tab.key === regionKey}
            className={`tab ${tab.key === regionKey ? 'is-active' : ''}`}
            onMouseDown={keepFocus}
            onClick={() => handleRegionChange(tab.key)}
          >
            {tab.name}
          </button>
        ))}
      </div>

      {/* 搜尋與進階過濾控制列 */}
      <div className="codex-filter-panel">
        <div className="codex-search-row">
          <input
            type="text"
            className="codex-search-input"
            placeholder="🔍 搜尋單字、片語、中文釋義或例句關鍵字..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              className="codex-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="清除搜尋"
            >
              ✕
            </button>
          )}
        </div>

        {/* 類型膠囊（附帶即時計數徽章） */}
        <div className="codex-filter-row">
          <span className="codex-filter-label">類型：</span>
          {KIND_TABS.map(t => (
            <button
              key={t.id}
              className={`pill ${kindFilter === t.id ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={() => handleKindChange(t.id)}
            >
              {t.label} <b style={{ opacity: 0.85, fontSize: '11px', marginLeft: 2 }}>{kindCounts[t.id]}</b>
            </button>
          ))}
        </div>

        {/* 狀態膠囊（附帶即時計數徽章） */}
        <div className="codex-filter-row">
          <span className="codex-filter-label">狀態：</span>
          {statusTabs.map(t => (
            <button
              key={t.id}
              className={`pill ${statusFilter === t.id ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={() => handleStatusChange(t.id)}
            >
              {t.label} <span className="pill-badge">{t.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 頂部收集進度與滿星精通儀表板 */}
      <div className="codex-dashboard">
        <div className="codex-stat-chip">
          <div className="codex-stat-top">
            <span className="codex-stat-label">
              {kindFilter === 'word' ? '📖 已收錄單字' : kindFilter === 'phrase' ? '🧩 已收錄片語' : kindFilter === 'grammar' ? '📐 已收錄文法' : '📖 已收錄項目'}
            </span>
            <span className="codex-stat-val"><b>{seen}</b> / {filteredItems.length}</span>
          </div>
          <div className="codex-mini-bar" aria-hidden>
            <span style={{ width: `${filteredItems.length ? (seen / filteredItems.length) * 100 : 0}%` }} />
          </div>
        </div>

        <div className="codex-stat-chip is-mastered">
          <div className="codex-stat-top">
            <span className="codex-stat-label">🏆 滿星精通（★★★）</span>
            <span className="codex-stat-val"><b className="gold-text">{mastered}</b> 條</span>
          </div>
          <div className="codex-mini-bar is-gold" aria-hidden>
            <span style={{ width: `${seen ? (mastered / seen) * 100 : 0}%` }} />
          </div>
        </div>
      </div>

      {/* 無匹配結果空狀態提示 */}
      {filteredItems.length === 0 && (
        <div className="codex-empty-tip">
          🔍 未找到符合條件的圖鑑卡片，換個關鍵字或切換狀態試試看吧！
        </div>
      )}

      {/* 卡片網格（高效分批渲染） */}
      {displayedItems.length > 0 && (
        <ul className="codex-grid">
          {displayedItems.map(item => {
            const isMaster = item.stars === 3;
            const isUnseen = !item.seen;
            return (
              <li key={item.id} className={`codex-card ${isUnseen ? 'is-unseen' : ''} ${isMaster ? 'is-master' : ''}`}>
                <button
                  className="codex-card-btn"
                  onMouseDown={keepFocus}
                  onClick={() => onCardClick(item)}
                  aria-label={`查看 ${item.title}`}
                >
                  <div className="codex-card-top">
                    <span className="codex-title">{item.title}</span>
                    {item.seen ? (
                      item.needsReview && <span className="review-tag">待複習</span>
                    ) : (
                      <span className="unseen-tag">🔒 待探索</span>
                    )}
                  </div>
                  <div className="codex-card-bottom">
                    <span className="stars" aria-label={`熟練度 ${item.stars} 星`}>
                      {'★'.repeat(item.stars)}{'☆'.repeat(3 - item.stars)}
                    </span>
                    <span className={`codex-pos-tag ${getPosClass(item.pos)}`}>
                      {item.pos || getKindLabel(item.kind)}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* 底部平滑分批載入控制 */}
      {filteredItems.length > visibleCount && (
        <div className="codex-load-more-box">
          <button
            className="codex-load-more-btn"
            onMouseDown={keepFocus}
            onClick={() => setVisibleCount(c => c + PAGE_SIZE)}
          >
            ⏬ 載入更多卡片 (+{Math.min(PAGE_SIZE, filteredItems.length - visibleCount)})
          </button>
          <span className="codex-load-info">
            已顯示 {displayedItems.length} / 總共 {filteredItems.length} 條卡片
          </span>
        </div>
      )}

      {/* 獨立彈出的單字／片語／文法詳情卡片 (Popup Card) 支援沉浸式前後切換 */}
      {selectedItem && (
        <div className="codex-popup-overlay" role="dialog" aria-modal="true" aria-label={selectedItem.title} onClick={() => setSelectedItem(null)}>
          <div ref={popupCardRef} tabIndex={-1} className="codex-popup-card" onClick={e => e.stopPropagation()}>
            <div className="codex-popup-header">
              <button
                className="codex-popup-audio-btn"
                onMouseDown={keepFocus}
                onClick={() => say(selectedItem.audio || selectedItem.title)}
                aria-label="播放發音"
                disabled={!selectedItem.audio && !selectedItem.title}
              >
                <PixelIcon name="speaker" size={18} />
              </button>
              <div className="codex-popup-title-box">
                <h3 className="codex-popup-word">{selectedItem.title}</h3>
                <span className="codex-popup-pos">
                  <span className={`pos-tag-inline ${getPosClass(selectedItem.pos)}`}>
                    {selectedItem.kind === 'word' ? '📖 單字' : selectedItem.kind === 'phrase' ? '🧩 片語' : '📐 文法考點'}
                    {selectedItem.pos && selectedItem.pos !== 'grammar' && selectedItem.pos !== 'phrase' ? ` · ${selectedItem.pos}` : ''}
                  </span>
                </span>
              </div>
              <button
                className="codex-popup-close-btn"
                onMouseDown={keepFocus}
                onClick={() => setSelectedItem(null)}
                aria-label="關閉卡片"
              >
                ✕
              </button>
            </div>

            <div className="codex-popup-body">
              {!selectedItem.seen && (
                <div className="codex-unseen-hint">
                  <span aria-hidden>🔒</span>
                  <span>此項目尚未在戰鬥中遇到。先在此預習發音與例句，在冒險中答對即可解鎖熟練星級！</span>
                </div>
              )}

              <div className="codex-popup-section">
                <h4>釋義與核心意涵</h4>
                <p className="codex-popup-def">{selectedItem.subtitle || '暫無中文釋義'}</p>
              </div>

              {selectedItem.example && (
                <div className="codex-popup-section">
                  <h4>冒險例句 / 考點原句</h4>
                  <div className="codex-popup-example-box">
                    {selectedItem.example.split('\n').map((line, idx) => (
                      <p key={idx} className={idx === 0 ? 'codex-popup-en' : 'codex-popup-zh'}>
                        {idx === 0 ? highlightKeyword(line, selectedItem.title) : line}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              <div className="codex-popup-stats">
                <span className="muted">戰鬥作答紀錄：答對 {selectedItem.correct} 次 / 答錯 {selectedItem.wrong} 次</span>
                <span className="codex-popup-star-track">
                  {'★'.repeat(selectedItem.stars)}{'☆'.repeat(3 - selectedItem.stars)}
                </span>
              </div>
            </div>

            {/* 彈窗底部前後卡片無縫導航與操作列：雙排自適應對齊，徹底消除手機端擠壓折行 */}
            <div className="codex-popup-actions">
              <div className="codex-popup-main-btns">
                <button
                  className="btn btn-primary"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    if (selectedItem.audio) say(selectedItem.audio);
                  }}
                >
                  <PixelIcon name="speaker" /> 發音朗讀
                </button>
                {selectedItem.kind === 'word' && (
                  <button
                    className="btn btn-secondary"
                    onMouseDown={keepFocus}
                    onClick={() => {
                      const w = selectedItem.vocabKey || selectedItem.title;
                      setSelectedItem(null);
                      useUiStore.getState().openStudy(w);
                    }}
                    title="開啟詳細單字學習卡"
                  >
                    <PixelIcon name="codex" /> 單字卡
                  </button>
                )}
              </div>
              <div className="codex-popup-nav-btns">
                <button
                  className="btn btn-ghost btn-small"
                  disabled={!hasPrevCard}
                  onMouseDown={keepFocus}
                  onClick={goPrevCard}
                  title="快捷鍵: ← 鍵"
                >
                  ◀ 上一張
                </button>
                <button
                  className="btn btn-ghost btn-small"
                  disabled={!hasNextCard}
                  onMouseDown={keepFocus}
                  onClick={goNextCard}
                  title="快捷鍵: → 鍵"
                >
                  下一張 ▶
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </Modal>
  );
}
