import { useState, type CSSProperties, type MouseEvent } from 'react';
import Modal from './Modal';
import { TICKET_BUY_WEEKLY, useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { ITEMS, UPGRADES, comboMultiplier, playerStats, regionUpgradeCap, upgradeAtkBonus, upgradeComboStep, upgradeCost, upgradeGoldBonus, upgradeHpBonus, upgradeUnlockRegion } from '../game/progression';
import { buildParty } from '../game/party';
import { REGIONS, regionStageCount } from '../game/regions';
import { HEROES, SHARD_EXCHANGE_COST, SHARD_EXCHANGE_GOLD, SHARD_EXCHANGE_WEEKLY_MAX, TICKET_GOLD_PRICE, exchangeableWishShards, heroDef, reservedShards } from '../game/heroes';
import { MATERIAL_PACK } from '../game/equipment';
import { classDef } from '../game/character';
import {
  ALL_WEAPONS, WEAPON_MAX_LEVEL, WEAPON_TICKET_BUY_WEEKLY, WEAPON_TICKET_GOLD_PRICE, weaponUpgradeCost, weaponAtkMultiplier, wishForNextWeaponLevel,
} from '../game/weapons';
import { sfx } from '../game/sfx';
import { keepFocus } from './keepFocus';

// 冒險工坊：整合永久升級、戰鬥道具與專武神兵強化（一般裝備鍛造在「成長」鍛造坊）
export default function ShopModal() {
  const sv = useSaveStore();
  const {
    gold, upgrades, items, tickets, weaponTickets, weekly, ticketBuys, weaponTicketBuys,
    materialPackBuys, shardExchange, unlockedIndex, heroes, heroShards, heroStars, heroTier, wishShards,
    buyUpgrade, buyItem, buyTicket, buyWeaponTicket, buyMaterialPack, exchangeHeroShards, exchangeWishForWeaponShard,
    weapons, weaponShards, upgradeWeapon,
  } = sv;
  const currentWeek = weekly?.week ?? '';
  const heroTicketBought = ticketBuys.week === currentWeek ? ticketBuys.count : 0;
  const weaponTicketBought = weaponTicketBuys?.week === currentWeek ? weaponTicketBuys.count : 0;
  const materialPackBought = materialPackBuys?.week === currentWeek ? materialPackBuys.count : 0;
  const shardExchanged = shardExchange?.week === currentWeek ? shardExchange.count : 0;
  const shardRemain = Math.max(0, SHARD_EXCHANGE_WEEKLY_MAX - shardExchanged);
  const { closeModal, shopTab, openShop, openModal } = useUiStore();
  const [tab, setTab] = useState<'upgrades' | 'weapons'>(shopTab === 'weapons' ? 'weapons' : 'upgrades');
  const [shopSubTab, setShopSubTab] = useState<'upgrades' | 'items' | 'tickets' | 'shards'>('upgrades');
  const [weaponFilter, setWeaponFilter] = useState<'all' | 'protagonist' | 'hero'>('all');
  const exchangeableHeroes = heroes
    .map(id => {
      const def = heroDef(id);
      const own = heroShards[id] ?? 0;
      const keep = reservedShards(id, heroStars[id] ?? 0, heroTier[id] ?? 0);
      const canMake = exchangeableWishShards(id, true, own, heroStars[id] ?? 0, heroTier[id] ?? 0);
      return { id, def, own, keep, canMake, rate: SHARD_EXCHANGE_COST[def.rarity] };
    })
    .filter(x => x.rate > 0 && x.canMake > 0)
    .sort((a, b) => b.canMake - a.canMake);

  const resetModalScroll = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.closest('.modal-body')?.scrollTo?.({ top: 0, behavior: 'auto' });
  };
  return (
    <Modal title="⚒️ 冒險工坊" onClose={closeModal} wide>
      <div className="shop-header-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <p className="shop-gold" style={{ margin: 0 }}>持有金幣 <b>🪙 {gold}</b></p>
        <button
          className="btn btn-small btn-ghost"
          style={{ fontSize: 12, padding: '3px 8px' }}
          onMouseDown={keepFocus}
          onClick={() => useUiStore.getState().openGrowth('forge')}
          title="打造與升品階一般武器、防具、飾品"
        >
          🛡️ 前往成長鍛造坊 ➔
        </button>
      </div>

      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'upgrades'}
          className={`tab ${tab === 'upgrades' ? 'is-active' : ''}`}
          onMouseDown={keepFocus}
          onClick={(e) => { sfx.click(); setTab('upgrades'); openShop('upgrades'); resetModalScroll(e); }}
        >
          🏪 雜貨商會
        </button>
        <button
          role="tab"
          aria-selected={tab === 'weapons'}
          className={`tab ${tab === 'weapons' ? 'is-active' : ''}`}
          onMouseDown={keepFocus}
          onClick={(e) => { sfx.click(); setTab('weapons'); openShop('weapons'); resetModalScroll(e); }}
        >
          ⚔️ 專武強化
        </button>
      </div>

      {tab === 'upgrades' && (
        <>
          <div className="forge-filter-tabs" style={{ marginBottom: 10 }}>
            <button
              className={`pill ${shopSubTab === 'upgrades' ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => { sfx.click(); setShopSubTab('upgrades'); resetModalScroll(e); }}
            >
              ⚔️ 永久升級
            </button>
            <button
              className={`pill ${shopSubTab === 'items' ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => { sfx.click(); setShopSubTab('items'); resetModalScroll(e); }}
            >
              🧪 戰鬥道具
            </button>
            <button
              className={`pill ${shopSubTab === 'tickets' ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => { sfx.click(); setShopSubTab('tickets'); resetModalScroll(e); }}
            >
              🎟️ 券類／補給
            </button>
            <button
              className={`pill ${shopSubTab === 'shards' ? 'is-on' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => { sfx.click(); setShopSubTab('shards'); resetModalScroll(e); }}
            >
              ✨ 碎片兌換
            </button>
          </div>

          {shopSubTab === 'upgrades' ? (
            <ul className="shop-list">
              {UPGRADES.map(u => {
                const level = upgrades[u.id];
                const cap = regionUpgradeCap(u, unlockedIndex);
                const maxed = level >= u.maxLevel;
                const lockedByRegion = !maxed && level >= cap;
                const nextRegionIdx = lockedByRegion ? upgradeUnlockRegion(u, level + 1) : 0;
                const nextRegionName = REGIONS[nextRegionIdx]?.name ?? '下一區';
                const cost = upgradeCost(u, level);
                const curRegionIdx = Math.min(unlockedIndex, REGIONS.length - 1);
                const curRegion = REGIONS[curRegionIdx] ?? REGIONS[0];
                const curTotal = regionStageCount(curRegionIdx);
                const curCleared = Math.min(curTotal, sv.bestStage[curRegion.id] ?? 0);
                let deltaText = '';
                if (!maxed && !lockedByRegion) {
                  const partyOpts = sv.character ? {
                    tiers: sv.heroTier,
                    stars: sv.heroStars,
                    heroLevels: sv.heroLevel,
                    trueName: sv.trueName,
                    growth: {
                      level: sv.player.level,
                      classPath: sv.player.classPath,
                      equipped: Object.values(sv.equipped).map(uid => sv.equipment.find(e => e.uid === uid)).filter(e => e !== undefined),
                    },
                    weapons: sv.weapons,
                  } : undefined;
                  const curPlayer = sv.character && partyOpts
                    ? buildParty(sv.party, sv.heroes, sv.character, playerStats({ upgrades }), partyOpts).find(m => m.id === 'player') ?? null
                    : null;
                  const nextPlayer = sv.character && partyOpts
                    ? buildParty(sv.party, sv.heroes, sv.character, playerStats({ upgrades: { ...upgrades, [u.id]: level + 1 } }), partyOpts).find(m => m.id === 'player') ?? null
                    : null;
                  if (u.id === 'hp') {
                    const hpDelta = upgradeHpBonus(level + 1) - upgradeHpBonus(level);
                    deltaText = curPlayer && nextPlayer
                      ? `（本次基礎 +${hpDelta} HP・主角 ${curPlayer.maxHp} → ${nextPlayer.maxHp} HP）`
                      : `（本次基礎 +${hpDelta} HP）`;
                  } else if (u.id === 'atk') {
                    const pp = Math.round((upgradeAtkBonus(level + 1) - upgradeAtkBonus(level)) * 100);
                    const curMult = 1 + upgradeAtkBonus(level);
                    const rel = (((1 + upgradeAtkBonus(level + 1)) / curMult - 1) * 100).toFixed(1);
                    deltaText = curPlayer && nextPlayer
                      ? `（本次 +${pp} 百分點／相對 +${rel}%・主角 ATK ${Math.round(curPlayer.atk)} → ${Math.round(nextPlayer.atk)}）`
                      : `（本次 +${pp} 百分點／相對 +${rel}%）`;
                  } else if (u.id === 'combo') {
                    const stepCur = upgradeComboStep(level);
                    const stepNext = upgradeComboStep(level + 1);
                    const pp = +((stepNext - stepCur) * 100).toFixed(1);
                    const cCur = comboMultiplier(100, stepCur);
                    const cNext = comboMultiplier(100, stepNext);
                    const rel = ((cNext / cCur - 1) * 100).toFixed(1);
                    deltaText = `（本次每連 +${pp} 百分點・百連倍率 ×${cCur.toFixed(2)} → ×${cNext.toFixed(2)}，相對 +${rel}%）`;
                  } else {
                    const pp = +((upgradeGoldBonus(level + 1) - upgradeGoldBonus(level)) * 100).toFixed(1);
                    const curMult = 1 + upgradeGoldBonus(level);
                    const rel = (((1 + upgradeGoldBonus(level + 1)) / curMult - 1) * 100).toFixed(1);
                    deltaText = `（本次 +${pp} 百分點／相對 +${rel}%）`;
                  }
                }
                return (
                  <li key={u.id} className="shop-item">
                    <span className="shop-icon" aria-hidden="true">{u.icon}</span>
                    <div className="shop-info">
                      <b>{u.name} <small className="muted">Lv.{level}/{cap}{cap < u.maxLevel ? `（全遊戲上限 ${u.maxLevel}）` : ''}</small></b>
                      <span className="muted">目前：{level ? u.desc(level) : '尚未升級'}</span>
                      {!maxed && (
                        <span>
                          {lockedByRegion
                            ? `下一級解鎖：抵達「${nextRegionName}」（本區進度 ${curCleared}/${curTotal} 關；可先去「成長→鍛造坊」或「隊伍→訓練」強化）`
                            : `下一級：${u.desc(level + 1)}${deltaText}`}
                        </span>
                      )}
                    </div>
                    <button
                      className="btn btn-primary btn-small"
                      onMouseDown={keepFocus}
                      onClick={() => {
                        if (buyUpgrade(u.id)) sfx.upgrade();
                        else sfx.cantAfford();
                      }}
                      disabled={maxed || lockedByRegion || gold < cost}
                    >
                      {maxed ? '已滿級' : lockedByRegion ? `待解鎖` : `🪙 ${cost}`}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : shopSubTab === 'items' ? (
            <ul className="shop-list">
              {ITEMS.map(it => (
                <li key={it.id} className="shop-item">
                  <span className="shop-icon" aria-hidden="true">{it.icon}</span>
                  <div className="shop-info">
                    <b>{it.name} <small className="muted">持有 {items[it.id]}</small></b>
                    <span className="muted">{it.desc}</span>
                  </div>
                  <button
                    className="btn btn-primary btn-small"
                    onMouseDown={keepFocus}
                    onClick={() => {
                      if (buyItem(it.id)) sfx.coin();
                      else sfx.cantAfford();
                    }}
                    disabled={gold < it.cost}
                  >
                    🪙 {it.cost}
                  </button>
                </li>
              ))}
            </ul>
          ) : shopSubTab === 'tickets' ? (
            <ul className="shop-list">
              <li className="shop-item">
                <span className="shop-icon" aria-hidden="true">🎫</span>
                <div className="shop-info">
                  <b>英雄召喚券 <small className="muted">持有 {tickets} 張</small></b>
                  <span className="muted">於「召喚」招募新夥伴與累積碎片（本週已購 {heroTicketBought}/{TICKET_BUY_WEEKLY}）</span>
                </div>
                <button
                  className="btn btn-primary btn-small"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    if (buyTicket()) sfx.coin();
                    else sfx.cantAfford();
                  }}
                  disabled={gold < TICKET_GOLD_PRICE || heroTicketBought >= TICKET_BUY_WEEKLY}
                >
                  {heroTicketBought >= TICKET_BUY_WEEKLY ? '本週已售罄' : `🪙 ${TICKET_GOLD_PRICE}`}
                </button>
              </li>
              <li className="shop-item">
                <span className="shop-icon" aria-hidden="true">⚒️</span>
                <div className="shop-info">
                  <b>專武召喚券 <small className="muted">持有 {weaponTickets} 張</small></b>
                  <span className="muted">於「真名鍛爐」抽取主角與 SSR 專屬神兵（本週已購 {weaponTicketBought}/{WEAPON_TICKET_BUY_WEEKLY}）</span>
                </div>
                <button
                  className="btn btn-primary btn-small"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    if (buyWeaponTicket()) sfx.coin();
                    else sfx.cantAfford();
                  }}
                  disabled={gold < WEAPON_TICKET_GOLD_PRICE || weaponTicketBought >= WEAPON_TICKET_BUY_WEEKLY}
                >
                  {weaponTicketBought >= WEAPON_TICKET_BUY_WEEKLY ? '本週已售罄' : `🪙 ${WEAPON_TICKET_GOLD_PRICE}`}
                </button>
              </li>
              <li className="shop-item">
                <span className="shop-icon" aria-hidden="true">📦</span>
                <div className="shop-info">
                  <b>素材補給包 <small className="muted">魔核×{MATERIAL_PACK.core}・龍晶×{MATERIAL_PACK.dragon}・屬性結晶×{MATERIAL_PACK.crystalOwn}</small></b>
                  <span className="muted">
                    {unlockedIndex < MATERIAL_PACK.unlockRegion
                      ? `通過第 ${MATERIAL_PACK.unlockRegion} 區（解鎖龍晶區）後開放`
                      : `後期鍛造穩定補給（本週已購 ${materialPackBought}/${MATERIAL_PACK.weeklyLimit}）`}
                  </span>
                </div>
                <button
                  className="btn btn-primary btn-small"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    if (buyMaterialPack()) sfx.coin();
                    else sfx.cantAfford();
                  }}
                  disabled={unlockedIndex < MATERIAL_PACK.unlockRegion || gold < MATERIAL_PACK.gold || materialPackBought >= MATERIAL_PACK.weeklyLimit}
                >
                  {unlockedIndex < MATERIAL_PACK.unlockRegion
                    ? '未解鎖'
                    : materialPackBought >= MATERIAL_PACK.weeklyLimit
                      ? '本週已售罄'
                      : `🪙 ${MATERIAL_PACK.gold}`}
                </button>
              </li>
            </ul>
          ) : (
            <>
              <p className="muted" style={{ margin: '0 0 8px' }}>
                持有願望碎片 <b>✨ {wishShards}</b> ｜ 本週額度 <b>{shardExchanged} / {SHARD_EXCHANGE_WEEKLY_MAX}</b>（僅可使用扣除升星／晉升保留量後的溢出碎片；每換 1 枚需 🪙 {SHARD_EXCHANGE_GOLD}）。
              </p>
              {exchangeableHeroes.length === 0 ? (
                <div className="codex-empty-tip">
                  目前沒有可兌換的溢出英雄碎片。匯率：N {SHARD_EXCHANGE_COST.N}片 / R {SHARD_EXCHANGE_COST.R}片 / SR {SHARD_EXCHANGE_COST.SR}片 / SSR {SHARD_EXCHANGE_COST.SSR}片 → 願望碎片 ×1。
                </div>
              ) : (
                <ul className="shop-list">
                  {exchangeableHeroes.map(({ id, def, own, keep, canMake, rate }) => {
                    const batch = Math.min(canMake, shardRemain, Math.floor(gold / SHARD_EXCHANGE_GOLD));
                    return (
                      <li key={id} className="shop-item">
                        <span className="shop-icon" aria-hidden="true">✨</span>
                        <div className="shop-info">
                          <b>{def.meaning}（{def.id.toUpperCase()}）<small className="muted">{def.rarity} ・ 每 {rate} 片換 1</small></b>
                          <span className="muted">持有 {own} 片（保留 {keep} 片），可換 {canMake} 枚願望碎片</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            className="btn btn-primary btn-small"
                            onMouseDown={keepFocus}
                            disabled={shardRemain < 1 || gold < SHARD_EXCHANGE_GOLD}
                            onClick={() => {
                              if (exchangeHeroShards(id, 1)) sfx.coin();
                              else sfx.cantAfford();
                            }}
                          >
                            換 1（🪙{SHARD_EXCHANGE_GOLD}）
                          </button>
                          {batch > 1 && (
                            <button
                              className="btn btn-ghost btn-small"
                              onMouseDown={keepFocus}
                              onClick={() => {
                                if (exchangeHeroShards(id, batch)) sfx.coin();
                                else sfx.cantAfford();
                              }}
                            >
                              換 {batch}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          <p className="muted shop-note">💡 打倒怪獸、通過 Boss 都能獲得金幣；就算體力耗盡，賺到的金幣也會保留。</p>
        </>
      )}

      {tab === 'weapons' && (
        <>
          <div className="forge-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div className="forge-filter-tabs">
              {([['all', `全部 (${ALL_WEAPONS.length})`], ['protagonist', '👑 主角神兵 (5)'], ['hero', `🌟 SSR 專武 (${ALL_WEAPONS.length - 5})`]] as const).map(([id, label]) => (
                <button
                  key={id}
                  className={`pill ${weaponFilter === id ? 'is-on' : ''}`}
                  onMouseDown={keepFocus}
                  onClick={() => { sfx.click(); setWeaponFilter(id); }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              className="btn btn-small btn-secondary"
              onMouseDown={keepFocus}
              onClick={() => { closeModal(); openModal('summon'); }}
            >
              🔮 前往真名鍛爐召喚 ➔
            </button>
          </div>
          <p className="forge-tip" style={{ margin: '6px 0 0' }}>💡 專武提供獨立攻擊加成（+7%～+15%）與專屬特色被動。可消耗金幣與專屬碎片提升神兵等階！</p>

          <ul className="weapon-forge-list">
            {ALL_WEAPONS
              .filter(wp => weaponFilter === 'all' || (weaponFilter === 'protagonist' ? !!wp.classId : !!wp.heroId))
              .map(wp => {
                const owned = weapons[wp.id];
                const isUnlocked = !!owned?.unlocked;
                const curLvl = owned?.level ?? 0;
                const shards = weaponShards[wp.id] ?? 0;
                const cost = weaponUpgradeCost(curLvl);
                const isMax = curLvl >= WEAPON_MAX_LEVEL;
                const canUpgrade = isUnlocked && !isMax && cost !== null && gold >= cost.gold && shards >= cost.shards;
                const wishFill = isUnlocked && !isMax ? wishForNextWeaponLevel(curLvl, shards, wishShards) : { need: 0, canFill: false };
                const atkBonusPct = Math.round(weaponAtkMultiplier(curLvl) * 100);
                const ownerName = wp.heroId
                  ? (HEROES.find(h => h.id === wp.heroId)?.meaning ?? wp.heroId)
                  : wp.classId
                    ? classDef(wp.classId)?.name ?? wp.classId
                    : '專屬';
                const wpColor = isUnlocked ? '#ffd15c' : '#c084fc';

                return (
                  <li key={wp.id} className={`weapon-forge-item ${!isUnlocked ? 'is-locked' : ''}`} style={{ '--rarity': wpColor } as CSSProperties}>
                    <div className="weapon-forge-icon" aria-hidden="true">{wp.icon}</div>
                    <div className="weapon-forge-info">
                      <div className="weapon-forge-title-row">
                        <span className="rarity-tag inline" style={{ borderColor: wpColor, color: wpColor }}>
                          {wp.heroId ? 'SSR專武' : '主角神兵'}
                        </span>
                        <b style={{ color: wpColor }}>{wp.name}</b>
                        {isUnlocked ? (
                          <span className="hero-tag" style={{ background: '#ffd15c', color: '#1a1000' }}>+{curLvl}</span>
                        ) : (
                          <span className="muted" style={{ fontSize: 11 }}>未擁有</span>
                        )}
                      </div>
                      <div className="weapon-forge-meta">
                        <span style={{ color: '#ffd15c' }}>專屬：<b>{ownerName}</b></span>
                        <span>攻擊加成：<b>+{atkBonusPct}%</b></span>
                        {isUnlocked && <span>持有碎片：<b>{shards}</b> 枚</span>}
                      </div>
                      <div className="weapon-forge-passive">{wp.passiveDesc}</div>
                      {!isUnlocked && (
                        <div className="lock-text muted">🔒 獲取途徑：真名鍛爐召喚 或 完成英雄真名試煉解鎖</div>
                      )}
                      {isUnlocked && !isMax && cost && (
                        <div className="cost-line" style={{ marginTop: 2 }}>
                          下一級消耗：🪙{cost.gold} ｜ 🪓碎片×{cost.shards} {shards < cost.shards && <span className="short">(缺 {cost.shards - shards}，持有願望✨{wishShards})</span>}
                        </div>
                      )}
                    </div>
                    <div className="weapon-forge-actions" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {isUnlocked ? (
                        <>
                          <button
                            className="btn btn-small btn-primary"
                            onMouseDown={keepFocus}
                            disabled={!canUpgrade}
                            onClick={() => {
                              if (upgradeWeapon(wp.id)) sfx.forge();
                              else sfx.cantAfford();
                            }}
                          >
                            {isMax ? '★ 已滿級' : '強化神兵'}
                          </button>
                          {!isMax && wishFill.need > 0 && (
                            <button
                              className="btn btn-small btn-ghost"
                              onMouseDown={keepFocus}
                              disabled={!wishFill.canFill}
                              onClick={() => {
                                if (exchangeWishForWeaponShard(wp.id, wishFill.need)) sfx.coin();
                                else sfx.cantAfford();
                              }}
                            >
                              ✨ 願望補足（{wishFill.need}）
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          className="btn btn-small btn-ghost"
                          onMouseDown={keepFocus}
                          onClick={() => { closeModal(); openModal('summon'); }}
                        >
                          去鍛爐 ➔
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
          </ul>
        </>
      )}
    </Modal>
  );
}
