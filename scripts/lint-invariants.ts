import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { Question } from '../src/game/types';
import { checkVoice, normalizeWords, voiceFallback } from '../src/game/battle';
import { CHANT_SPELLS, checkChant, type ChantSpell } from '../src/game/worldBoss';
import { LEVELS, addBank, questionSkill } from '../src/game/QuestionData';
import { addBankVocab } from '../src/game/vocab';
import { BANK_COUNT, bankFile, bankVocabFile } from '../src/game/questions/bank';
import { codexItems, type CodexItem } from '../src/game/codex';
import { DRAGON_REGION, EQUIPMENT, MAX_GRADE, RARITY_ORDER, REGION_BOSS_CORE, REGION_BOSS_DRAGON, REGION_BOSS_ORE, enhanceChance, enhanceCost, gradeRefund, holyEnhanceCost, maxPlus, resolveCost, sellValue, type EquipDef, type OwnedEquip } from '../src/game/equipment';
import { REGION_GOLD } from '../src/game/progression';
import { GOLDEN_MAX_MILESTONE_TICKETS, GOLDEN_MILESTONES, GOLDEN_STAGE_COUNT, GENTLE_PACE_GAUGE_MULT, GENTLE_PACE_TIME_MULT, NORMAL_READING_MIN_MS, applyGentlePaceGauge, applyGentlePaceLimit, claimableGoldenMilestones, listeningBaseLimit, readingBaseLimit, readingGaugeScale } from '../src/game/golden';
import { SHARD_EXCHANGE_COST, SHARD_EXCHANGE_WEEKLY_MAX, TIER_UP_SHARDS, exchangeableWishShards, reservedShards } from '../src/game/heroes';
import { EXPEDITION_REWARD_GOLD_CAP, EXPEDITION_REWARD_ORE_CAP, EXPEDITION_SIZE, STABLE_GAP, TRIAL_PASS, TRIAL_RETAKE_WINDOW_MS, TRIAL_STRICT, applyRetakeScore, canIssueRetake, eligibleRetakeSkill, isStable, rescueRewardFor, retakeAvailable, sanitizeKnowledgeRecord, shouldRecommendSeal, trialPassed, type TrialRetakeRecord } from '../src/game/knowledge';
import { ALL_WEAPONS, WEAPON_MAX_LEVEL, WISH_TO_WEAPON_SHARD_RATE, wishForNextWeaponLevel } from '../src/game/weapons';

const CONFLICT_LINE_RE = /^(?:<{7}\s|={7}\r?$|>{7}\s)/;
const SCAN_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.css', '.html', '.md']);
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git', '.playwright-cli', 'qa-artifacts']);

export function checkConflictMarkers(filePath: string, content: string): string[] {
  const errors: string[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (CONFLICT_LINE_RE.test(lines[i])) {
      errors.push(`${filePath}:${i + 1}: 發現未解決的 git 衝突標記 -> ${lines[i]}`);
    }
  }
  return errors;
}

function sliceBeforeHeading(md: string, headingPrefix: string): string {
  const idx = md.indexOf(headingPrefix);
  return idx >= 0 ? md.slice(0, idx) : md;
}

export function checkDocsConsistency(agentsMd: string, pmStatusMd: string): string[] {
  const errors: string[] = [];
  const agentsRoleSection = agentsMd.match(/##\s*現行分工[\s\S]*?(?=\n##\s|$)/)?.[0] ?? '';
  if (!agentsRoleSection) {
    errors.push('AGENTS.md: 缺少「## 現行分工」區塊');
  } else {
    if (!agentsRoleSection.includes('Antigravity 是主要程式建構者')) {
      errors.push('AGENTS.md: 現行分工區塊缺少「Antigravity 是主要程式建構者」');
    }
    if (/Codex 是主要程式建構者|GPT.*主\s*Coder/.test(agentsRoleSection)) {
      errors.push('AGENTS.md: 現行分工區塊出現衝突的主程式角色描述');
    }
  }
  const agentsTop = sliceBeforeHeading(agentsMd, '## 目前進度');
  if (!agentsTop.includes('agy/round5')) {
    errors.push('AGENTS.md: 現行工作區說明缺少現行分支 agy/round5');
  }

  const pmActive = sliceBeforeHeading(sliceBeforeHeading(pmStatusMd, '## 1. 歷史分工'), '## 0.');
  if (!pmActive.includes('Antigravity 是主要程式建構者')) {
    errors.push('docs/PM_STATUS.md: 頂部現行分工區塊缺少「Antigravity 是主要程式建構者」');
  }
  if (/Codex 是主要程式建構者|GPT\s*成為主要的\s*Coder|GPT.*主\s*Coder/.test(pmActive)) {
    errors.push('docs/PM_STATUS.md: 頂部現行分工區塊仍殘留過時或衝突的主程式描述（應置於歷史區）');
  }
  return errors;
}

function staticJsxAttrString(initializer: ts.JsxAttributeValue | undefined): { known: boolean; value: string } {
  if (!initializer) return { known: false, value: '' };
  if (ts.isStringLiteral(initializer)) return { known: true, value: initializer.text };
  if (ts.isJsxExpression(initializer)) {
    const expr = initializer.expression;
    if (!expr) return { known: true, value: '' };
    if (
      expr.kind === ts.SyntaxKind.NullKeyword ||
      expr.kind === ts.SyntaxKind.FalseKeyword ||
      (ts.isIdentifier(expr) && expr.text === 'undefined')
    ) {
      return { known: true, value: '' };
    }
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      return { known: true, value: expr.text };
    }
    return { known: false, value: expr.getText() };
  }
  return { known: false, value: '' };
}

function getJsxAttr(attrs: ts.JsxAttributes, name: string): ts.JsxAttribute | undefined {
  for (const prop of attrs.properties) {
    if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && prop.name.text === name) {
      return prop;
    }
  }
  return undefined;
}

function hasAriaHiddenTrue(attrs: ts.JsxAttributes): boolean {
  const attr = getJsxAttr(attrs, 'aria-hidden');
  if (!attr) return false;
  if (!attr.initializer) return true;
  const { known, value } = staticJsxAttrString(attr.initializer);
  if (known) return value === 'true';
  return ts.isJsxExpression(attr.initializer) && attr.initializer.expression?.kind === ts.SyntaxKind.TrueKeyword;
}

function hasAccessibleInnerText(node: ts.JsxElement): boolean {
  for (const child of node.children) {
    if (ts.isJsxText(child)) {
      if (child.getText().trim().length > 0) return true;
    } else if (ts.isJsxExpression(child)) {
      const expr = child.expression;
      if (!expr) continue;
      if (
        expr.kind === ts.SyntaxKind.NullKeyword ||
        expr.kind === ts.SyntaxKind.FalseKeyword ||
        (ts.isIdentifier(expr) && expr.text === 'undefined')
      ) {
        continue;
      }
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        if (expr.text.trim().length > 0) return true;
      } else {
        return true;
      }
    } else if (ts.isJsxSelfClosingElement(child)) {
      if (hasAriaHiddenTrue(child.attributes)) continue;
      const aria = getJsxAttr(child.attributes, 'aria-label');
      if (aria && staticJsxAttrString(aria.initializer).value.trim().length > 0) return true;
    } else if (ts.isJsxElement(child)) {
      if (hasAriaHiddenTrue(child.openingElement.attributes)) continue;
      const aria = getJsxAttr(child.openingElement.attributes, 'aria-label');
      if (aria && staticJsxAttrString(aria.initializer).value.trim().length > 0) return true;
      if (hasAccessibleInnerText(child)) return true;
    }
  }
  return false;
}

function walkAst(node: ts.Node, visitor: (n: ts.Node) => void) {
  visitor(node);
  ts.forEachChild(node, child => walkAst(child, visitor));
}

/**
 * 使用 TypeScript TSX AST 檢查所有 role="radio" / role={"radio"} 與 <input type="radio">：
 * - 明確提供空字串／null／undefined 之 aria-label / aria-labelledby 必判失敗
 * - 若未提供非空 aria-label / aria-labelledby，必須具有非隱藏子文字內容，或（原生 radio）由 <label> 包覆或 <label htmlFor={id}> 關聯
 */
export function checkRadioA11y(filePath: string, content: string): string[] {
  const errors: string[] = [];
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  const labelForIds = new Set<string>();
  walkAst(sf, node => {
    if (!ts.isJsxElement(node)) return;
    if (node.openingElement.tagName.getText(sf) !== 'label') return;
    const htmlFor = getJsxAttr(node.openingElement.attributes, 'htmlFor');
    const idInfo = htmlFor ? staticJsxAttrString(htmlFor.initializer) : null;
    if (idInfo && idInfo.known && idInfo.value.trim().length > 0 && hasAccessibleInnerText(node)) {
      labelForIds.add(idInfo.value.trim());
    }
  });

  const visit = (node: ts.Node, inLabelWrapper: boolean) => {
    let nextInLabel = inLabelWrapper;
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'label') {
      nextInLabel = true;
    }

    const opening = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : null;

    if (opening) {
      const tagName = opening.tagName.getText(sf);
      const roleAttr = getJsxAttr(opening.attributes, 'role');
      const roleVal = roleAttr ? staticJsxAttrString(roleAttr.initializer) : null;
      const typeAttr = tagName === 'input' ? getJsxAttr(opening.attributes, 'type') : undefined;
      const typeVal = typeAttr ? staticJsxAttrString(typeAttr.initializer) : null;
      const isRadio =
        (roleVal?.known && roleVal.value === 'radio') ||
        (tagName === 'input' && typeVal?.known && typeVal.value === 'radio');

      if (isRadio) {
        const line = sf.getLineAndCharacterOfPosition(opening.getStart(sf)).line + 1;
        const labelAttr = getJsxAttr(opening.attributes, 'aria-label');
        const labelledByAttr = getJsxAttr(opening.attributes, 'aria-labelledby');
        const labelInfo = labelAttr ? staticJsxAttrString(labelAttr.initializer) : null;
        const labelledByInfo = labelledByAttr ? staticJsxAttrString(labelledByAttr.initializer) : null;

        const hasEmptyExplicitLabel =
          (labelAttr && (!labelAttr.initializer || (labelInfo?.known && labelInfo.value.trim() === ''))) ||
          (labelledByAttr && (!labelledByAttr.initializer || (labelledByInfo?.known && labelledByInfo.value.trim() === '')));

        if (hasEmptyExplicitLabel) {
          errors.push(`${filePath}:${line}: radio 元件不可使用空字串、null 或 undefined 的 aria-label／aria-labelledby`);
        } else {
          const hasValidAriaAttr =
            (labelInfo && (!labelInfo.known || labelInfo.value.trim().length > 0)) ||
            (labelledByInfo && (!labelledByInfo.known || labelledByInfo.value.trim().length > 0));
          const hasVisibleInner = ts.isJsxElement(node) ? hasAccessibleInnerText(node) : false;
          const idAttr = tagName === 'input' ? getJsxAttr(opening.attributes, 'id') : undefined;
          const idInfo = idAttr ? staticJsxAttrString(idAttr.initializer) : null;
          const associatedWithLabel =
            tagName === 'input' &&
            (inLabelWrapper || (!!idInfo && idInfo.known && labelForIds.has(idInfo.value.trim())));

          if (!hasValidAriaAttr && !hasVisibleInner && !associatedWithLabel) {
            errors.push(`${filePath}:${line}: radio 元件缺少有效的 accessible name（aria-label、aria-labelledby、label 或可見文字）`);
          }
        }
      }
    }

    ts.forEachChild(node, child => visit(child, nextInLabel));
  };

  visit(sf, false);
  return errors;
}

export function checkSwAndBuildInvariants(swJs: string, viteConfigTs: string): string[] {
  const errors: string[] = [];
  const swSf = ts.createSourceFile('public/sw.js', swJs, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

  let hasCacheMarker = false;
  let hasPrecacheExtraMarker = false;
  let hasWaitUntilAtomicSkipWaiting = false;
  let hasStandaloneSkipWaiting = false;

  walkAst(swSf, node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const initWithComments = swJs.slice(node.name.getEnd(), node.initializer.getEnd());
      if (node.name.text === 'CACHE' && initWithComments.includes('/* __SW_CACHE_VERSION__ */')) {
        hasCacheMarker = true;
      }
      if (
        node.name.text === 'PRECACHE_EXTRA' &&
        initWithComments.includes('/* __SW_PRECACHE_EXTRA__ */') &&
        ts.isArrayLiteralExpression(node.initializer)
      ) {
        hasPrecacheExtraMarker = true;
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'addEventListener' &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'install'
    ) {
      const listenerCb = node.arguments[1];
      let eventParamName: string | undefined;
      if ((ts.isArrowFunction(listenerCb) || ts.isFunctionExpression(listenerCb)) && listenerCb.parameters[0]) {
        if (ts.isIdentifier(listenerCb.parameters[0].name)) eventParamName = listenerCb.parameters[0].name.text;
      }

      walkAst(listenerCb, inner => {
        if (
          ts.isCallExpression(inner) &&
          ts.isPropertyAccessExpression(inner.expression) &&
          inner.expression.name.text === 'waitUntil' &&
          (!eventParamName || inner.expression.expression.getText(swSf) === eventParamName) &&
          inner.arguments.length >= 1
        ) {
          walkAst(inner.arguments[0], waitArg => {
            if (
              ts.isCallExpression(waitArg) &&
              ts.isPropertyAccessExpression(waitArg.expression) &&
              waitArg.expression.name.text === 'then' &&
              ts.isCallExpression(waitArg.expression.expression) &&
              ts.isIdentifier(waitArg.expression.expression.expression) &&
              waitArg.expression.expression.expression.text === 'precache'
            ) {
              const thenCb = waitArg.arguments[0];
              if (thenCb) {
                walkAst(thenCb, cbNode => {
                  if (ts.isCallExpression(cbNode) && cbNode.expression.getText(swSf) === 'self.skipWaiting') {
                    hasWaitUntilAtomicSkipWaiting = true;
                  }
                });
              }
            }
          });
        }

        if (ts.isCallExpression(inner) && inner.expression.getText(swSf) === 'self.skipWaiting') {
          let cur: ts.Node | undefined = inner.parent;
          let insidePrecacheThen = false;
          while (cur && cur !== listenerCb) {
            if (
              ts.isCallExpression(cur) &&
              ts.isPropertyAccessExpression(cur.expression) &&
              cur.expression.name.text === 'then' &&
              ts.isCallExpression(cur.expression.expression) &&
              ts.isIdentifier(cur.expression.expression.expression) &&
              cur.expression.expression.expression.text === 'precache'
            ) {
              insidePrecacheThen = true;
              break;
            }
            cur = cur.parent;
          }
          if (!insidePrecacheThen) hasStandaloneSkipWaiting = true;
        }
      });
    }
  });

  if (!hasCacheMarker) errors.push('public/sw.js: CACHE 變數宣告缺少 /* __SW_CACHE_VERSION__ */ 注入標記');
  if (!hasPrecacheExtraMarker) errors.push('public/sw.js: PRECACHE_EXTRA 變數宣告缺少 /* __SW_PRECACHE_EXTRA__ */ 陣列注入標記');
  if (!hasWaitUntilAtomicSkipWaiting || hasStandaloneSkipWaiting) {
    errors.push('public/sw.js: install 事件必須將 precache().then(() => self.skipWaiting()) 包在 waitUntil 內');
  }

  const viteSf = ts.createSourceFile('vite.config.ts', viteConfigTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let hasActiveSwPrecachePlugin = false;
  walkAst(viteSf, node => {
    if (!ts.isExportAssignment(node)) return;
    let obj: ts.ObjectLiteralExpression | undefined;
    if (ts.isCallExpression(node.expression) && node.expression.arguments[0] && ts.isObjectLiteralExpression(node.expression.arguments[0])) {
      obj = node.expression.arguments[0];
    } else if (ts.isObjectLiteralExpression(node.expression)) {
      obj = node.expression;
    }
    if (!obj) return;
    const pluginsProp = obj.properties.find(
      p => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'plugins',
    );
    if (pluginsProp && ts.isPropertyAssignment(pluginsProp) && ts.isArrayLiteralExpression(pluginsProp.initializer)) {
      hasActiveSwPrecachePlugin = pluginsProp.initializer.elements.some(
        el => ts.isCallExpression(el) && ts.isIdentifier(el.expression) && el.expression.text === 'swPrecachePlugin',
      );
    }
  });

  if (!hasActiveSwPrecachePlugin) {
    errors.push('vite.config.ts: export default 設定的 plugins 陣列必須實際啟用 swPrecachePlugin()');
  }
  return errors;
}

function getSimpleFunctionBodyExpr(fn: ts.ArrowFunction | ts.FunctionExpression): ts.Expression | undefined {
  if (!ts.isBlock(fn.body)) return fn.body;
  for (const stmt of fn.body.statements) {
    if (ts.isReturnStatement(stmt) && stmt.expression) return stmt.expression;
  }
  return undefined;
}

export function checkRuntimeAndTestInvariants(files: {
  caravanModal: string;
  startLevel: string;
  battleHud: string;
  dateRolloverSpec: string;
}): string[] {
  const errors: string[] = [];

  // 1. CaravanModal: AST 檢查 PracticeBoundary 實際包覆三個延遲練習面板，且 onRetry 呼叫各自 .retry()
  const caravanSf = ts.createSourceFile('src/components/CaravanModal.tsx', files.caravanModal, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let caravanBoundaryOk = false;
  const requiredLazy = ['LazyCaravanWritingPractice', 'LazyCaravanSpeakingPractice', 'LazyOpenWritingTaskPanel'];
  walkAst(caravanSf, node => {
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText(caravanSf) !== 'PracticeBoundary') return;
    const childTags = new Set<string>();
    walkAst(node, inner => {
      if (ts.isJsxSelfClosingElement(inner)) childTags.add(inner.tagName.getText(caravanSf));
      else if (ts.isJsxOpeningElement(inner)) childTags.add(inner.tagName.getText(caravanSf));
    });
    const coversPanels = requiredLazy.every(name => childTags.has(name));
    const onRetryAttr = getJsxAttr(node.openingElement.attributes, 'onRetry');
    const retryCalls = new Set<string>();
    if (onRetryAttr?.initializer && ts.isJsxExpression(onRetryAttr.initializer)) {
      walkAst(onRetryAttr.initializer, inner => {
        if (
          ts.isCallExpression(inner) &&
          ts.isPropertyAccessExpression(inner.expression) &&
          inner.expression.name.text === 'retry' &&
          ts.isIdentifier(inner.expression.expression)
        ) {
          retryCalls.add(inner.expression.expression.text);
        }
      });
    }
    if (coversPanels && requiredLazy.every(name => retryCalls.has(name))) {
      caravanBoundaryOk = true;
    }
  });
  if (!caravanBoundaryOk) {
    errors.push('src/components/CaravanModal.tsx: PracticeBoundary 必須實際包覆三個選練面板並於 onRetry 呼叫三者 .retry()');
  }

  // 2. startLevel.ts: AST 檢查 beginLevel 生成 0..region 索引陣列並透過 filter(!isBankLoaded) + Promise.all(loadBank) 補載
  const startSf = ts.createSourceFile('src/game/startLevel.ts', files.startLevel, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let beginLevelPreloadsPrior = false;
  walkAst(startSf, node => {
    if (!ts.isFunctionDeclaration(node) || node.name?.text !== 'beginLevel' || !node.body) return;
    let hasZeroToRegionArrayFrom = false;
    let hasFilterNotLoaded = false;
    let hasLoadBankInPromiseAll = false;
    walkAst(node.body, inner => {
      if (ts.isCallExpression(inner) && inner.expression.getText(startSf) === 'Array.from' && inner.arguments.length >= 2) {
        const lenSpec = inner.arguments[0];
        const mapper = inner.arguments[1];
        let hasRegionLen = false;
        walkAst(lenSpec, ln => {
          if (ts.isBinaryExpression(ln) && ln.operatorToken.kind === ts.SyntaxKind.PlusToken) {
            if (ln.left.getText(startSf) === 'region' && ln.right.getText(startSf) === '1') hasRegionLen = true;
          }
        });
        if (hasRegionLen && (ts.isArrowFunction(mapper) || ts.isFunctionExpression(mapper)) && mapper.parameters.length >= 2) {
          const idxParam = mapper.parameters[1].name;
          const ret = getSimpleFunctionBodyExpr(mapper);
          if (ts.isIdentifier(idxParam) && ret && ts.isIdentifier(ret) && ret.text === idxParam.text) {
            hasZeroToRegionArrayFrom = true;
          }
        }
      }
      if (
        ts.isCallExpression(inner) &&
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.name.text === 'filter' &&
        inner.arguments[0] &&
        (ts.isArrowFunction(inner.arguments[0]) || ts.isFunctionExpression(inner.arguments[0]))
      ) {
        const cb = inner.arguments[0];
        const pName = cb.parameters[0]?.name;
        if (pName && ts.isIdentifier(pName)) {
          walkAst(cb.body, fNode => {
            if (
              ts.isPrefixUnaryExpression(fNode) &&
              fNode.operator === ts.SyntaxKind.ExclamationToken &&
              ts.isCallExpression(fNode.operand) &&
              ts.isIdentifier(fNode.operand.expression) &&
              fNode.operand.expression.text === 'isBankLoaded' &&
              fNode.operand.arguments[0] &&
              ts.isIdentifier(fNode.operand.arguments[0]) &&
              fNode.operand.arguments[0].text === pName.text
            ) {
              hasFilterNotLoaded = true;
            }
          });
        }
      }
      if (ts.isCallExpression(inner) && inner.expression.getText(startSf) === 'Promise.all') {
        walkAst(inner, pNode => {
          if (ts.isCallExpression(pNode) && ts.isIdentifier(pNode.expression) && pNode.expression.text === 'loadBank') {
            hasLoadBankInPromiseAll = true;
          }
        });
      }
    });
    if (hasZeroToRegionArrayFrom && hasFilterNotLoaded && hasLoadBankInPromiseAll) {
      beginLevelPreloadsPrior = true;
    }
  });
  if (!beginLevelPreloadsPrior) {
    errors.push('src/game/startLevel.ts: beginLevel 函式必須以 Array.from({ length: region + 1 }, (_, i) => i) 過濾 !isBankLoaded 並透過 Promise.all + loadBank 補載');
  }

  // 3. BattleHUD.tsx: AST 檢查 stageProgress 實際呼叫 stageInMap(...) 與參考 MAP_SIZE，且 regionProgress 為帶插值表達式之「全區」字串
  const hudSf = ts.createSourceFile('src/components/BattleHUD.tsx', files.battleHud, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasStageProgressProp = false;
  let hasRegionProgressProp = false;
  walkAst(hudSf, node => {
    if (!ts.isPropertyAssignment(node) || !ts.isIdentifier(node.name)) return;
    if (node.name.text === 'stageProgress') {
      let callsStageInMap = false;
      let refsMapSize = false;
      walkAst(node.initializer, inner => {
        if (ts.isCallExpression(inner) && ts.isIdentifier(inner.expression) && inner.expression.text === 'stageInMap') {
          callsStageInMap = true;
        }
        if (
          ts.isIdentifier(inner) &&
          inner.text === 'MAP_SIZE' &&
          !(ts.isPropertyAssignment(inner.parent) && inner.parent.name === inner)
        ) {
          refsMapSize = true;
        }
      });
      if (callsStageInMap && refsMapSize) hasStageProgressProp = true;
    }
    if (node.name.text === 'regionProgress') {
      let hasFullRegionTemplate = false;
      walkAst(node.initializer, inner => {
        if (
          ts.isTemplateExpression(inner) &&
          inner.head.text.includes('全區') &&
          inner.templateSpans.length >= 2
        ) {
          hasFullRegionTemplate = true;
        }
      });
      if (hasFullRegionTemplate) hasRegionProgressProp = true;
    }
  });
  if (!hasStageProgressProp || !hasRegionProgressProp) {
    errors.push('src/components/BattleHUD.tsx: stageProgress 須實際呼叫 stageInMap 與使用 MAP_SIZE，且 regionProgress 須以插值樣板分離標示「全區」');
  }

  // 4. e2e/date-rollover.spec.ts: AST/數值檢查午夜前緩衝時間 >= 60s
  const timeMatch = files.dateRolloverSpec.match(/new\s+Date\(['"](\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2}):(\d{2})(?:[+-]\d{2}:\d{2})?)['"]\)/);
  if (!timeMatch) {
    errors.push('e2e/date-rollover.spec.ts: 找不到模擬午夜前的起始 new Date(ISO) 設定');
  } else {
    const hour = Number(timeMatch[2]);
    const min = Number(timeMatch[3]);
    const sec = Number(timeMatch[4]);
    const secsToMidnight = (24 - hour) * 3600 - min * 60 - sec;
    if (secsToMidnight < 60) {
      errors.push(`e2e/date-rollover.spec.ts: 午夜前緩衝僅 ${secsToMidnight}s（須 >= 60s 以避免瀏覽器競態）`);
    }
  }
  return errors;
}

const EXPECTED_ORDERED_CSS_IMPORTS = [
  './styles/01-tokens.css',
  './styles/02-core-ui.css',
  './styles/03-modes-story.css',
  './styles/04-layout-c8.css',
  './styles/05-codex-polish.css',
  './styles/06-surfaces-themes.css',
];

function stripCssComments(css: string): string {
  let out = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && next !== undefined) {
        out += next;
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < css.length && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

interface ParsedCssRule {
  selector: string;
  decls: Array<{ prop: string; value: string }>;
  media?: string;
}

function parseCssDeclarations(body: string): Array<{ prop: string; value: string }> {
  const decls: Array<{ prop: string; value: string }> = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  const flush = () => {
    const trimmed = cur.trim();
    cur = '';
    if (!trimmed) return;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) return;
    decls.push({ prop: trimmed.slice(0, colon).trim(), value: trimmed.slice(colon + 1).trim() });
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && body[i + 1] !== undefined) {
        cur += body[i + 1];
        i++;
      } else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    if (ch === ';' && parenDepth === 0) {
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return decls;
}

function parseCssRuleBlocks(css: string): ParsedCssRule[] {
  const cleaned = stripCssComments(css);
  const rules: ParsedCssRule[] = [];
  const walk = (chunk: string, currentMedia?: string) => {
    let i = 0;
    let headerStart = 0;
    let quote: '"' | "'" | null = null;
    while (i < chunk.length) {
      const ch = chunk[i];
      if (quote) {
        if (ch === '\\' && chunk[i + 1] !== undefined) i++;
        else if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === ';' && i >= headerStart) {
        headerStart = i + 1;
        i++;
        continue;
      }
      if (ch === '{') {
        const selector = chunk.slice(headerStart, i).trim();
        let depth = 1;
        const bodyStart = i + 1;
        i++;
        let innerQuote: '"' | "'" | null = null;
        while (i < chunk.length && depth > 0) {
          const c = chunk[i];
          if (innerQuote) {
            if (c === '\\' && chunk[i + 1] !== undefined) i++;
            else if (c === innerQuote) innerQuote = null;
            i++;
            continue;
          }
          if (c === '"' || c === "'") innerQuote = c;
          else if (c === '{') depth++;
          else if (c === '}') depth--;
          i++;
        }
        const body = chunk.slice(bodyStart, i - 1);
        if (selector.startsWith('@media') || selector.startsWith('@supports') || selector.startsWith('@layer')) {
          const nextMedia = selector.startsWith('@media')
            ? (currentMedia ? `${currentMedia} and ${selector}` : selector)
            : currentMedia;
          walk(body, nextMedia);
        } else if (!selector.startsWith('@')) {
          rules.push({ selector, decls: parseCssDeclarations(body), media: currentMedia });
        }
        headerStart = i;
        continue;
      }
      i++;
    }
  };
  walk(cleaned);
  return rules;
}

function linearizeChannel(byte: number): number {
  const s = byte / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function parseHexLuminance(hex: string): number | null {
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = linearizeChannel((n >> 16) & 0xff);
  const g = linearizeChannel((n >> 8) & 0xff);
  const b = linearizeChannel(n & 0xff);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function wcagContrastRatio(hexA: string, hexB: string): number | null {
  const la = parseHexLuminance(hexA);
  const lb = parseHexLuminance(hexB);
  if (la === null || lb === null) return null;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

const TOKEN_CONTRAST_CHECKS: Array<[string, string, number, string]> = [
  ['--text', '--bg', 4.5, '一般文字於主背景'],
  ['--text', '--surface-slate', 4.5, '一般文字於石板面板'],
  ['--vellum-ink', '--surface-vellum', 4.5, '羊皮紙主文'],
  ['--vellum-muted', '--surface-vellum', 4.5, '羊皮紙次要文'],
  ['--accent', '--surface-slate', 4.5, '強調金於石板面板'],
  ['--vellum-border', '--surface-vellum', 3.0, '羊皮紙邊框'],
  ['--astral-border', '--surface-astral', 3.0, '星界邊框'],
];

function validateTokenScope(scopeLabel: string, vars: Map<string, string>, errors: string[]) {
  for (const [fgKey, bgKey, minRatio, label] of TOKEN_CONTRAST_CHECKS) {
    const fg = vars.get(fgKey);
    const bg = vars.get(bgKey);
    if (!fg || !bg) {
      errors.push(`${scopeLabel}: 缺少對比驗證 Token（${fgKey} / ${bgKey}）`);
      continue;
    }
    const ratio = wcagContrastRatio(fg, bg);
    if (ratio === null || ratio < minRatio) {
      errors.push(
        `${scopeLabel}: ${label}（${fgKey}=${fg} on ${bgKey}=${bg}）對比度 ${ratio?.toFixed(2) ?? '未知'} < ${minRatio}:1`,
      );
    }
  }

  const fontNum = vars.get('--font-num') ?? '';
  if (!/^["']?UiDigits["']?/.test(fontNum)) {
    errors.push(`${scopeLabel}: --font-num 必須以 "UiDigits" 為首（目前：${fontNum || '未定義'}）`);
  }
  const fontWord = vars.get('--font-word') ?? '';
  if (!fontWord) {
    errors.push(`${scopeLabel}: 缺少 --font-word 定義`);
  } else if (/Press Start 2P|Pixelify Sans/i.test(fontWord)) {
    errors.push(`${scopeLabel}: --font-word 禁用像素字型（目前：${fontWord}）`);
  }
}

export function checkCssContrastAndTypography(tokensCss: string, otherCssOrFiles: string | Record<string, string> = ''): string[] {
  const errors: string[] = [];
  const orderedFiles: Array<[string, string]> = [
    ['src/styles/01-tokens.css', tokensCss],
    ...(typeof otherCssOrFiles === 'string'
      ? (otherCssOrFiles ? [['additional.css', otherCssOrFiles] as [string, string]] : [])
      : Object.entries(otherCssOrFiles).sort(([a], [b]) => a.localeCompare(b))),
  ];

  const rootVars = new Map<string, string>();
  const scopedBySelector = new Map<string, { file: string; overrides: Map<string, string> }>();
  const checkedTokenNames = new Set<string>([
    ...TOKEN_CONTRAST_CHECKS.flatMap(([a, b]) => [a, b]),
    '--font-num',
    '--font-word',
  ]);

  for (const [fileName, css] of orderedFiles) {
    for (const rule of parseCssRuleBlocks(css)) {
      const selectors = rule.selector.split(',').map(s => s.trim()).filter(Boolean);
      const isRootRule = selectors.some(s => s === ':root');
      const localVars = new Map<string, string>();
      for (const { prop, value } of rule.decls) {
        if (prop.startsWith('--')) {
          if (isRootRule) rootVars.set(prop, value);
          else if (checkedTokenNames.has(prop)) localVars.set(prop, value);
        }
        if (prop === 'font-family' && /Press Start 2P|Pixelify Sans/i.test(value)) {
          if (/\.(?:option-btn|q-word|q-desc|codex-popup-word)\b/.test(rule.selector)) {
            errors.push(`${fileName} (${rule.selector}): 學習題幹與英文選項禁止使用像素字型`);
          }
        }
      }
      if (!isRootRule && localVars.size > 0) {
        for (const sel of selectors) {
          const entry = scopedBySelector.get(sel) ?? { file: fileName, overrides: new Map<string, string>() };
          entry.file = fileName;
          for (const [k, v] of localVars) entry.overrides.set(k, v);
          scopedBySelector.set(sel, entry);
        }
      }
    }
  }

  validateTokenScope('CSS :root 級聯結果', rootVars, errors);
  for (const [sel, scoped] of scopedBySelector.entries()) {
    const merged = new Map(rootVars);
    for (const [k, v] of scoped.overrides) merged.set(k, v);
    validateTokenScope(`${scoped.file} (${sel})`, merged, errors);
  }
  return errors;
}

function checkForbiddenModuleSpecifier(rel: string, spec: string, kindLabel: string): string | null {
  if (spec === 'phaser' || spec.startsWith('phaser/') || /(?:^|\/)backgrounds(?:\.ts)?$/.test(spec)) {
    return `${rel}: UI 層不得${kindLabel} '${spec}'，以免將 Phaser 拉進首包`;
  }
  return null;
}

function allNamedBindingsTypeOnly(elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): boolean {
  return elements.length > 0 && elements.every(el => el.isTypeOnly);
}

export function checkZeroPhaserUiLeak(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const typeOnly = Boolean(
          clause?.isTypeOnly ||
          (clause?.namedBindings && ts.isNamedImports(clause.namedBindings) && allNamedBindingsTypeOnly(clause.namedBindings.elements) && !clause.name),
        );
        if (!typeOnly) {
          const msg = checkForbiddenModuleSpecifier(rel, node.moduleSpecifier.text, '靜態匯入');
          if (msg) errors.push(msg);
        }
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const named = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : undefined;
        const typeOnly = Boolean(node.isTypeOnly || (named && allNamedBindingsTypeOnly(named)));
        if (!typeOnly) {
          const msg = checkForbiddenModuleSpecifier(rel, node.moduleSpecifier.text, 're-export 匯出');
          if (msg) errors.push(msg);
        }
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      ) {
        const arg = node.arguments[0];
        if (!arg) {
          errors.push(`${rel}: UI 元件不得有無參數動態載入`);
        } else if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
          const msg = checkForbiddenModuleSpecifier(rel, arg.text, '動態匯入');
          if (msg) errors.push(msg);
        } else {
          errors.push(`${rel}: UI 層零 Phaser 邊界禁止不可靜態解析的動態 import/require`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return errors;
}

function containsCall(node: ts.Node, pred: (call: ts.CallExpression) => boolean): boolean {
  let found = false;
  const walk = (n: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(n) && pred(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return found;
}

function containsExprMatching(root: ts.Node, pred: (n: ts.Node) => boolean): boolean {
  let ok = false;
  const walk = (n: ts.Node) => {
    if (ok) return;
    if (pred(n)) {
      ok = true;
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(root);
  return ok;
}

function isKeyCompare(node: ts.Node, keyValue: string): boolean {
  if (!ts.isBinaryExpression(node)) return false;
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsToken) {
    return false;
  }
  const isKeyAccess = (n: ts.Node) => ts.isPropertyAccessExpression(n) && n.name.text === 'key';
  const isKeyStr = (n: ts.Node) => ts.isStringLiteral(n) && n.text === keyValue;
  return (isKeyAccess(node.left) && isKeyStr(node.right)) || (isKeyAccess(node.right) && isKeyStr(node.left));
}

export function checkModalFocusContract(modalTsx: string): string[] {
  const errors: string[] = [];
  const sf = ts.createSourceFile('src/components/Modal.tsx', modalTsx, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasRoleDialog = false;
  let hasAriaModal = false;
  let hasKeydownEffectContract = false;
  let hasEscapeInHandler = false;
  let hasTabTrapInHandler = false;
  let hasPrevFocusedRestoreInCleanup = false;
  let hasInertCleanup = false;

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const role = staticJsxAttrString(getJsxAttr(node.attributes, 'role')?.initializer);
      const modal = staticJsxAttrString(getJsxAttr(node.attributes, 'aria-modal')?.initializer);
      if (role.known && role.value === 'dialog') hasRoleDialog = true;
      if (modal.known && modal.value === 'true') hasAriaModal = true;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'useEffect') {
      const effectFn = node.arguments[0];
      if (effectFn && (ts.isArrowFunction(effectFn) || ts.isFunctionExpression(effectFn))) {
        let registeredHandlerName: string | null = null;
        let handlerNode: ts.Node | undefined;
        let cleanupReturnFn: ts.Node | undefined;

        const inspectEffect = (n: ts.Node) => {
          if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (n.name.text === 'onKey' || n.name.text.includes('Key'))) {
            handlerNode = n.initializer;
          }
          if (
            ts.isCallExpression(n) &&
            ts.isPropertyAccessExpression(n.expression) &&
            n.expression.name.text === 'addEventListener' &&
            ts.isStringLiteral(n.arguments[0]) &&
            n.arguments[0].text === 'keydown' &&
            n.arguments[2]?.kind === ts.SyntaxKind.TrueKeyword
          ) {
            const hArg = n.arguments[1];
            if (hArg && ts.isIdentifier(hArg)) registeredHandlerName = hArg.text;
            else if (hArg && (ts.isArrowFunction(hArg) || ts.isFunctionExpression(hArg))) handlerNode = hArg;
          }
          if (ts.isReturnStatement(n) && n.expression && (ts.isArrowFunction(n.expression) || ts.isFunctionExpression(n.expression))) {
            cleanupReturnFn = n.expression;
          }
          ts.forEachChild(n, inspectEffect);
        };
        inspectEffect(effectFn.body);

        if (registeredHandlerName && cleanupReturnFn) {
          const hasRemove = containsCall(
            cleanupReturnFn,
            c =>
              ts.isPropertyAccessExpression(c.expression) &&
              c.expression.name.text === 'removeEventListener' &&
              ts.isStringLiteral(c.arguments[0]) &&
              c.arguments[0].text === 'keydown' &&
              ts.isIdentifier(c.arguments[1]) &&
              c.arguments[1].text === registeredHandlerName &&
              c.arguments[2]?.kind === ts.SyntaxKind.TrueKeyword,
          );
          if (hasRemove) hasKeydownEffectContract = true;

          hasPrevFocusedRestoreInCleanup = containsCall(
            cleanupReturnFn,
            c =>
              ts.isPropertyAccessExpression(c.expression) &&
              c.expression.name.text === 'focus' &&
              ts.isIdentifier(c.expression.expression) &&
              c.expression.expression.text === 'prevFocused',
          );
          hasInertCleanup =
            containsCall(cleanupReturnFn, c => ts.isIdentifier(c.expression) && c.expression.text.includes('Inert')) ||
            cleanupReturnFn.getText().includes('.inert = false');
        }

        if (handlerNode) {
          let hasEscBranch = false;
          let escCloses = false;
          let hasTabBranch = false;
          let tabPrevents = false;
          let tabFocuses = false;
          let tabUsesShift = false;
          const inspectHandler = (n: ts.Node) => {
            if (ts.isIfStatement(n)) {
              if (isKeyCompare(n.expression, 'Escape')) {
                hasEscBranch = true;
                escCloses = containsCall(
                  n.thenStatement,
                  c => c.getText().includes('onClose') || c.getText().includes('onCloseRef'),
                );
              }
              if (containsExprMatching(n.expression, ex => isKeyCompare(ex, 'Tab'))) {
                hasTabBranch = true;
                tabPrevents = containsCall(n.thenStatement, c => c.getText().includes('preventDefault'));
                tabFocuses = containsCall(n.thenStatement, c => ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === 'focus');
                tabUsesShift = n.thenStatement.getText().includes('shiftKey');
              }
            }
            ts.forEachChild(n, inspectHandler);
          };
          inspectHandler(handlerNode);
          if (hasEscBranch && escCloses) hasEscapeInHandler = true;
          if (hasTabBranch && tabPrevents && tabFocuses && tabUsesShift) hasTabTrapInHandler = true;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (!hasRoleDialog || !hasAriaModal) {
    errors.push('src/components/Modal.tsx: 共用 Modal 必須設定 role="dialog" 與 aria-modal="true"');
  }
  if (!hasKeydownEffectContract) {
    errors.push('src/components/Modal.tsx: 共用 Modal 必須在 useEffect 註冊並成對移除 capture keydown 監聽器');
  }
  if (!hasEscapeInHandler) {
    errors.push('src/components/Modal.tsx: keydown 處理函式必須包含 Escape 分支並呼叫關閉回呼');
  }
  if (!hasTabTrapInHandler) {
    errors.push('src/components/Modal.tsx: keydown 處理函式必須包含 Tab / shiftKey 分支與 preventDefault + focus 圈限');
  }
  if (!hasPrevFocusedRestoreInCleanup) {
    errors.push('src/components/Modal.tsx: useEffect 清理函式必須呼叫 prevFocused.focus(...) 還原焦點');
  }
  if (!hasInertCleanup) {
    errors.push('src/components/Modal.tsx: useEffect 清理函式必須同步解除背景 inert 隔離');
  }
  return errors;
}

function hasNonEmptyLabelAttr(attrs: ts.JsxAttributes, name: string): boolean {
  const attr = getJsxAttr(attrs, name);
  if (!attr) return false;
  const res = staticJsxAttrString(attr.initializer);
  if (res.known) return res.value.trim().length > 0;
  return Boolean(attr.initializer);
}

function isAriaHiddenAttrTrue(attrs: ts.JsxAttributes): boolean {
  const attr = getJsxAttr(attrs, 'aria-hidden');
  if (!attr) return false;
  if (!attr.initializer) return true;
  if (ts.isStringLiteral(attr.initializer)) return attr.initializer.text !== 'false';
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    return attr.initializer.expression.kind === ts.SyntaxKind.TrueKeyword;
  }
  return false;
}

function exprHasAccessibleContent(expr: ts.Expression): boolean {
  if (
    expr.kind === ts.SyntaxKind.NullKeyword ||
    expr.kind === ts.SyntaxKind.FalseKeyword ||
    expr.kind === ts.SyntaxKind.TrueKeyword ||
    (ts.isIdentifier(expr) && expr.text === 'undefined')
  ) {
    return false;
  }
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text.trim().length > 0;
  }
  if (ts.isJsxElement(expr) || ts.isJsxSelfClosingElement(expr)) {
    return jsxNodeHasAccessibleContent(expr);
  }
  if (ts.isJsxFragment(expr)) {
    return jsxChildrenHaveAccessibleContent(expr.children);
  }
  if (ts.isParenthesizedExpression(expr)) {
    return exprHasAccessibleContent(expr.expression);
  }
  if (ts.isBinaryExpression(expr)) {
    if (expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return exprHasAccessibleContent(expr.right);
    }
    return exprHasAccessibleContent(expr.left) || exprHasAccessibleContent(expr.right);
  }
  if (ts.isConditionalExpression(expr)) {
    return exprHasAccessibleContent(expr.whenTrue) || exprHasAccessibleContent(expr.whenFalse);
  }
  return true;
}

function jsxNodeHasAccessibleContent(node: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  const opening = ts.isJsxElement(node) ? node.openingElement : node;
  if (isAriaHiddenAttrTrue(opening.attributes)) return false;
  const tag = opening.tagName.getText();
  if (tag === 'PixelIcon') return false;
  if (ts.isJsxSelfClosingElement(node)) {
    if (tag === 'img') return hasNonEmptyLabelAttr(node.attributes, 'alt');
    return false;
  }
  return jsxChildrenHaveAccessibleContent(node.children);
}

function jsxChildrenHaveAccessibleContent(children: ts.NodeArray<ts.JsxChild>): boolean {
  for (const child of children) {
    if (ts.isJsxText(child) && child.getText().trim().length > 0) return true;
    if (ts.isJsxExpression(child) && child.expression && exprHasAccessibleContent(child.expression)) return true;
    if ((ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) && jsxNodeHasAccessibleContent(child)) return true;
    if (ts.isJsxFragment(child) && jsxChildrenHaveAccessibleContent(child.children)) return true;
  }
  return false;
}

function buttonHasAccessibleContent(node: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  const attrs = ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes;
  if (hasNonEmptyLabelAttr(attrs, 'aria-label') || hasNonEmptyLabelAttr(attrs, 'aria-labelledby')) {
    return true;
  }
  if (ts.isJsxSelfClosingElement(node)) return false;
  return jsxChildrenHaveAccessibleContent(node.children);
}

export function checkIconOnlyButtonA11y(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (
        (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'button') ||
        (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'button')
      ) {
        if (!buttonHasAccessibleContent(node)) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          errors.push(`${rel}:${line}: 純圖示或無文字 <button> 必須具備非空 aria-label 或可見非隱藏內容`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return errors;
}

export function checkCssArchitecture(indexCss: string, styleFiles: Record<string, string>): string[] {
  const errors: string[] = [];
  const cleanedIndex = stripCssComments(indexCss);
  const imports = [...cleanedIndex.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*;/g)].map(m => m[1]);
  if (imports.length !== EXPECTED_ORDERED_CSS_IMPORTS.length) {
    errors.push(
      `src/index.css: CSS 匯入數量不符（預期 ${EXPECTED_ORDERED_CSS_IMPORTS.length} 項，實際 ${imports.length} 項）`,
    );
  }
  for (let i = 0; i < EXPECTED_ORDERED_CSS_IMPORTS.length; i++) {
    if (imports[i] !== EXPECTED_ORDERED_CSS_IMPORTS[i]) {
      errors.push(
        `src/index.css: CSS 匯入順序不可打亂（預期第 ${i + 1} 項為 ${EXPECTED_ORDERED_CSS_IMPORTS[i]}，實際為 ${imports[i] ?? '缺少'}）`,
      );
      break;
    }
  }
  if (/@layer\b/.test(cleanedIndex)) {
    errors.push('src/index.css: 禁止混用部分 @layer，以免覆寫無層級舊版 CSS 級聯');
  }
  for (const [name, css] of Object.entries(styleFiles)) {
    const cleaned = stripCssComments(css);
    if (/@layer\b/.test(cleaned)) {
      errors.push(`${name}: 禁止於拆分樣式檔混用 @layer，以免破壞級聯順序`);
    }
    if (/@import\b/.test(cleaned)) {
      errors.push(`${name}: 禁止於拆分樣式檔內新增 @import，所有樣式層必須統一由 src/index.css 依序匯入`);
    }
  }
  return errors;
}

function isTriviallyFalseExpr(expr: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expr)) return isTriviallyFalseExpr(expr.expression);
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (ts.isNumericLiteral(expr) && expr.text === '0') return true;
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = ts.isParenthesizedExpression(expr.operand) ? expr.operand.expression : expr.operand;
    return inner.kind === ts.SyntaxKind.TrueKeyword || (ts.isNumericLiteral(inner) && inner.text === '1');
  }
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return isTriviallyFalseExpr(expr.left) || isTriviallyFalseExpr(expr.right);
  }
  return false;
}

function statementAlwaysTerminates(stmt: ts.Statement): boolean {
  if (ts.isReturnStatement(stmt) || ts.isThrowStatement(stmt) || ts.isBreakStatement(stmt) || ts.isContinueStatement(stmt)) {
    return true;
  }
  if (ts.isBlock(stmt)) {
    return stmt.statements.some(s => !ts.isFunctionDeclaration(s) && statementAlwaysTerminates(s));
  }
  if (ts.isIfStatement(stmt)) {
    if (isTriviallyFalseExpr(stmt.expression)) {
      return stmt.elseStatement ? statementAlwaysTerminates(stmt.elseStatement) : false;
    }
    return !!stmt.elseStatement && statementAlwaysTerminates(stmt.thenStatement) && statementAlwaysTerminates(stmt.elseStatement);
  }
  return false;
}

function walkReachableAst(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  if (ts.isBlock(node) || ts.isSourceFile(node)) {
    let terminated = false;
    for (const stmt of node.statements) {
      if (terminated) {
        if (ts.isFunctionDeclaration(stmt)) walkReachableAst(stmt, visit);
        continue;
      }
      walkReachableAst(stmt, visit);
      if (!ts.isFunctionDeclaration(stmt) && statementAlwaysTerminates(stmt)) terminated = true;
    }
    return;
  }
  if (ts.isIfStatement(node) && isTriviallyFalseExpr(node.expression)) {
    if (node.elseStatement) walkReachableAst(node.elseStatement, visit);
    return;
  }
  ts.forEachChild(node, child => walkReachableAst(child, visit));
}

const isRecognizerStartCall = (c: ts.CallExpression, sf: ts.SourceFile) =>
  ts.isPropertyAccessExpression(c.expression) &&
  c.expression.name.text === 'start' &&
  c.expression.expression.getText(sf).includes('recognizer');

const isSpeakingHotkeyCall = (c: ts.CallExpression) =>
  ts.isIdentifier(c.expression) &&
  c.expression.text === 'canStartSpeakingByEnter' &&
  c.arguments.length >= 2 &&
  ts.isPropertyAccessExpression(c.arguments[1]) &&
  c.arguments[1].name.text === 'current';

function exprIsPositiveGuard(expr: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expr)) return exprIsPositiveGuard(expr.expression);
  if (ts.isCallExpression(expr)) return isSpeakingHotkeyCall(expr);
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return exprIsPositiveGuard(expr.left) || exprIsPositiveGuard(expr.right);
  }
  return false;
}

function exprIsNegatedGuard(expr: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expr)) return exprIsNegatedGuard(expr.expression);
  if (ts.isPrefixUnaryExpression(expr) && expr.operator === ts.SyntaxKind.ExclamationToken) {
    return exprIsPositiveGuard(expr.operand);
  }
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    return exprIsNegatedGuard(expr.left) || exprIsNegatedGuard(expr.right);
  }
  return false;
}

function isCallGatedBySpeakingGuard(callNode: ts.CallExpression, handlerRoot: ts.Node): boolean {
  let cur: ts.Node | undefined = callNode;
  while (cur && cur !== handlerRoot) {
    const parent: ts.Node | undefined = cur.parent;
    if (!parent) break;
    // 1. 直接放在 if (... && canStartSpeakingByEnter(e, ref.current)) { ... start() } 之內
    if (ts.isIfStatement(parent) && parent.thenStatement === cur && exprIsPositiveGuard(parent.expression)) {
      return true;
    }
    // 2. 在同一程式區塊前面有早退門檻 if (!canStartSpeakingByEnter(e, ref.current)) return;
    if (ts.isBlock(parent)) {
      const idx = parent.statements.indexOf(cur as ts.Statement);
      if (idx > 0) {
        for (let i = 0; i < idx; i++) {
          const prior = parent.statements[i];
          if (ts.isIfStatement(prior) && exprIsNegatedGuard(prior.expression) && statementAlwaysTerminates(prior.thenStatement)) {
            return true;
          }
        }
      }
    }
    cur = parent;
  }
  return false;
}

const isDeferredExecutableBoundary = (node: ts.Node) => ts.isFunctionLike(node) || ts.isClassLike(node);

function walkDirectControlFlow(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  if (ts.isBlock(node) || ts.isSourceFile(node)) {
    let terminated = false;
    for (const stmt of node.statements) {
      if (terminated || isDeferredExecutableBoundary(stmt)) continue;
      walkDirectControlFlow(stmt, visit);
      if (statementAlwaysTerminates(stmt)) terminated = true;
    }
    return;
  }
  if (ts.isIfStatement(node) && isTriviallyFalseExpr(node.expression)) {
    if (node.elseStatement) walkDirectControlFlow(node.elseStatement, visit);
    return;
  }
  ts.forEachChild(node, child => {
    if (isDeferredExecutableBoundary(child)) return;
    walkDirectControlFlow(child, visit);
  });
}

function functionBodyNode(fn: ts.Node): ts.Node {
  if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn)) {
    return fn.body ?? fn;
  }
  return fn;
}

function hasGatedRecognizerStart(handler: ts.Node, sf: ts.SourceFile): boolean {
  const body = functionBodyNode(handler);
  const starts: ts.CallExpression[] = [];
  walkDirectControlFlow(body, n => {
    if (ts.isCallExpression(n) && isRecognizerStartCall(n, sf)) starts.push(n);
  });
  return starts.length > 0 && starts.every(callNode => isCallGatedBySpeakingGuard(callNode, handler));
}

function resolveRegisteredKeydownHandlers(root: ts.Node, sf: ts.SourceFile): ts.Node[] {
  const fnDecls = new Map<string, ts.Node>();
  const keyRefTargets: ts.Node[] = [];
  const registeredNames: string[] = [];
  const inlineHandlers: ts.Node[] = [];
  let invokesKeyRefInKeydown = false;

  walkReachableAst(root, n => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
      fnDecls.set(n.name.text, n.initializer);
    } else if (ts.isFunctionDeclaration(n) && n.name && n.body) {
      fnDecls.set(n.name.text, n);
    } else if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(n.left) &&
      n.left.expression.getText(sf) === 'keyRef' &&
      n.left.name.text === 'current'
    ) {
      keyRefTargets.push(n.right);
    }
  });

  walkReachableAst(root, n => {
    if (
      ts.isCallExpression(n) &&
      ((ts.isIdentifier(n.expression) && n.expression.text === 'useEffect') ||
        (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'useEffect')) &&
      n.arguments[0] &&
      (ts.isArrowFunction(n.arguments[0]) || ts.isFunctionExpression(n.arguments[0]))
    ) {
      walkReachableAst(n.arguments[0], effNode => {
        if (
          ts.isCallExpression(effNode) &&
          ts.isPropertyAccessExpression(effNode.expression) &&
          effNode.expression.name.text === 'addEventListener' &&
          ts.isStringLiteral(effNode.arguments[0]) &&
          effNode.arguments[0].text === 'keydown' &&
          effNode.arguments[1]
        ) {
          const arg = effNode.arguments[1];
          if (ts.isIdentifier(arg)) {
            registeredNames.push(arg.text);
          } else if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
            inlineHandlers.push(arg);
            if (arg.getText(sf).includes('keyRef.current')) invokesKeyRefInKeydown = true;
          }
        }
      });
    }
  });

  const out: ts.Node[] = [...inlineHandlers];
  for (const name of registeredNames) {
    const resolved = fnDecls.get(name);
    if (resolved) {
      out.push(resolved);
      if (resolved.getText(sf).includes('keyRef.current')) invokesKeyRefInKeydown = true;
    }
  }
  if (invokesKeyRefInKeydown) out.push(...keyRefTargets);
  return out;
}

function hasRegisteredEnterSpeakingTrigger(source: string, fileName: string): boolean {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return resolveRegisteredKeydownHandlers(sf, sf).some(handler => hasGatedRecognizerStart(handler, sf));
}

export function checkSpeakingInvariants(input: {
  questionSets: Record<string, Question[]>;
  chantSpells?: ChantSpell[];
  speechTs: string;
  speakingHotkeyTs: string;
  battleHudTsx: string;
  quizRunnerTsx: string;
  trueNameModalTsx: string;
  worldBossModalTsx: string;
  modalTsx: string;
}): string[] {
  const errors: string[] = [];

  // 1. 每個題庫檔的口說題都要可正規化、可通過 checkVoice，並保有合法拼寫備援
  for (const [label, questions] of Object.entries(input.questionSets)) {
    const voiceQs = questions.filter(q => q.type === 'voice');
    if (voiceQs.length === 0) {
      errors.push(`${label}: 找不到任何口說題（type === 'voice'）`);
      continue;
    }
    for (const q of voiceQs) {
      if (normalizeWords(q.ans).length === 0 || !checkVoice(q, q.ans) || !checkVoice(q, q.ans.toLowerCase())) {
        errors.push(`${label}: 口說題 ans 無法通過 checkVoice 自我辨識 -> ${q.ans}`);
      }
      if (q.speak && (normalizeWords(q.speak).length === 0 || !checkVoice(q, q.speak))) {
        errors.push(`${label}: 口說題 speak 無法通過 checkVoice 辨識 -> ${q.speak}`);
      }
      const fb = voiceFallback(q);
      if (!/^[A-Z]+$/.test(fb.ans) || (fb.type !== 'spell' && fb.type !== 'fill')) {
        errors.push(`${label}: 口說題備援 voiceFallback 格式異常 -> ${q.ans}`);
      }
    }
  }

  // 2. 世界王古咒皆可通過 checkChant（含數字表現）
  for (const spell of input.chantSpells ?? []) {
    if (!checkChant(spell, spell.en.toLowerCase()) || !checkChant(spell, spell.speak)) {
      errors.push(`src/game/worldBoss.ts: 古咒 ${spell.id} 無法通過 checkChant 自我辨識`);
    }
    if (/\bten thousand\b/i.test(spell.en) && !checkChant(spell, spell.en.replace(/\bten thousand\b/gi, '10,000'))) {
      errors.push(`src/game/worldBoss.ts: 古咒 ${spell.id} 無法辨識數字形式 10,000`);
    }
  }

  // 3. speakingHotkey.ts：AST 驗證真實屬性／DOM inert／組字期早退（非字串或未呼叫函式假過）
  const hotkeySf = ts.createSourceFile('src/components/speakingHotkey.ts', input.speakingHotkeyTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let hotkeyGuardOk = false;
  walkReachableAst(hotkeySf, node => {
    if (!ts.isFunctionDeclaration(node) || node.name?.text !== 'canStartSpeakingByEnter' || !node.body) return;
    const props = new Set<string>();
    let checksInertClosest = false;
    let hasFalseReturn = false;
    walkDirectControlFlow(node.body, inner => {
      if (ts.isPropertyAccessExpression(inner)) props.add(inner.name.text);
      if (
        ts.isCallExpression(inner) &&
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.name.text === 'closest' &&
        ts.isStringLiteral(inner.arguments[0]) &&
        inner.arguments[0].text.includes('inert')
      ) {
        checksInertClosest = true;
      }
      if (ts.isReturnStatement(inner) && inner.expression?.kind === ts.SyntaxKind.FalseKeyword) {
        hasFalseReturn = true;
      }
    });
    if (
      hasFalseReturn &&
      checksInertClosest &&
      ['defaultPrevented', 'isComposing', 'studyWord', 'hintOpen', 'retreatAsk', 'blocking'].every(p => props.has(p))
    ) {
      hotkeyGuardOk = true;
    }
  });
  if (!hotkeyGuardOk) {
    errors.push('src/components/speakingHotkey.ts: canStartSpeakingByEnter 必須實際檢查 defaultPrevented、isComposing、closest(inert) 與 studyWord/hintOpen/retreatAsk/blocking');
  }

  // 4. speech.ts：onresult 必須截斷 segments.length、candidates 不可殘留單段 flat、onend 必須處理 shouldRestart、stop 必須涵蓋 engineStarted
  const speechSf = ts.createSourceFile('src/game/speech.ts', input.speechTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let hasOnResultTrim = false;
  let hasCleanSegsFlatBypass = false;
  let hasOnEndRestart = false;
  let hasEngineStopOnStop = false;
  walkReachableAst(speechSf, node => {
    if (!ts.isFunctionDeclaration(node) || node.name?.text !== 'createRecognizer' || !node.body) return;
    walkReachableAst(node.body, inner => {
      if (
        ts.isBinaryExpression(inner) &&
        inner.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(inner.left) &&
        inner.left.expression.getText(speechSf) === 'recognition'
      ) {
        if (inner.left.name.text === 'onresult') {
          walkDirectControlFlow(functionBodyNode(inner.right), resNode => {
            if (
              ts.isBinaryExpression(resNode) &&
              resNode.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              resNode.left.getText(speechSf) === 'segments.length'
            ) {
              hasOnResultTrim = true;
            }
          });
        } else if (inner.left.name.text === 'onend') {
          let checksRestart = false;
          let callsBeginStart = false;
          walkDirectControlFlow(functionBodyNode(inner.right), endNode => {
            if (ts.isIdentifier(endNode) && endNode.text === 'shouldRestart') checksRestart = true;
            if (ts.isCallExpression(endNode) && endNode.expression.getText(speechSf) === 'beginStart') callsBeginStart = true;
          });
          if (checksRestart && callsBeginStart) hasOnEndRestart = true;
        }
      }
      if (
        ts.isCallExpression(inner) &&
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.expression.getText(speechSf) === 'cleanSegs' &&
        inner.expression.name.text === 'flat'
      ) {
        hasCleanSegsFlatBypass = true;
      }
      if (ts.isPropertyAssignment(inner) && ts.isIdentifier(inner.name) && inner.name.text === 'stop') {
        let readsEngineStarted = false;
        let stopsEngine = false;
        walkDirectControlFlow(functionBodyNode(inner.initializer), stopNode => {
          if (ts.isIdentifier(stopNode) && stopNode.text === 'engineStarted') readsEngineStarted = true;
          if (ts.isCallExpression(stopNode) && stopNode.expression.getText(speechSf) === 'recognition.stop') stopsEngine = true;
        });
        if (readsEngineStarted && stopsEngine) hasEngineStopOnStop = true;
      }
    });
  });
  if (!hasOnResultTrim || hasCleanSegsFlatBypass || !hasOnEndRestart || !hasEngineStopOnStop) {
    errors.push('src/game/speech.ts: createRecognizer 必須在 onresult 截斷 segments.length、禁止 cleanSegs.flat() 拆段繞過、在 onend 處理 shouldRestart 並在 stop() 中斷已送出的 engineStarted');
  }

  // 5. BattleHUD VoiceAnswer：已註冊 keydown 必須同時在條件控制流內檢查 modal / phase 與 canStartSpeakingByEnter(e, ref.current) 再呼叫 start()
  const hudSf = ts.createSourceFile('src/components/BattleHUD.tsx', input.battleHudTsx, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasVoiceAnswerGuard = false;
  walkReachableAst(hudSf, node => {
    if (!ts.isFunctionDeclaration(node) || node.name?.text !== 'VoiceAnswer' || !node.body) return;
    for (const handler of resolveRegisteredKeydownHandlers(node.body, hudSf)) {
      if (!hasGatedRecognizerStart(handler, hudSf)) continue;
      let hasModalAndPhaseGate = false;
      walkDirectControlFlow(functionBodyNode(handler), inner => {
        if (!ts.isIfStatement(inner) || !statementAlwaysTerminates(inner.thenStatement)) return;
        const condProps = new Set<string>();
        walkDirectControlFlow(inner.expression, c => {
          if (ts.isPropertyAccessExpression(c)) condProps.add(c.name.text);
        });
        if (condProps.has('modal') && condProps.has('phase')) hasModalAndPhaseGate = true;
      });
      if (hasModalAndPhaseGate) hasVoiceAnswerGuard = true;
    }
  });
  if (!hasVoiceAnswerGuard) {
    errors.push('src/components/BattleHUD.tsx: VoiceAnswer 已註冊的 keydown 監聽器必須防護 modal、phase 與 canStartSpeakingByEnter(e, ref.current)，並呼叫 recognizer.current?.start()');
  }

  // 6. 各口說 UI 元件（QuizRunner / TrueNameModal / WorldBossModal）已註冊的 keydown 都要呼叫 canStartSpeakingByEnter(..., ref.current) 與 recognizer.current?.start()
  if (!hasRegisteredEnterSpeakingTrigger(input.quizRunnerTsx, 'src/components/QuizRunner.tsx')) {
    errors.push('src/components/QuizRunner.tsx: 已註冊的 keydown 監聽器必須透過 canStartSpeakingByEnter(..., ref.current) 呼叫 recognizer.current?.start()');
  }
  if (!hasRegisteredEnterSpeakingTrigger(input.trueNameModalTsx, 'src/components/TrueNameModal.tsx')) {
    errors.push('src/components/TrueNameModal.tsx: 已註冊的 keydown 監聽器必須透過 canStartSpeakingByEnter(..., ref.current) 呼叫 recognizer.current?.start()');
  }
  if (!hasRegisteredEnterSpeakingTrigger(input.worldBossModalTsx, 'src/components/WorldBossModal.tsx')) {
    errors.push('src/components/WorldBossModal.tsx: 已註冊的 keydown 監聽器必須透過 canStartSpeakingByEnter(..., ref.current) 呼叫 recognizer.current?.start()');
  }

  // 7. Modal.tsx 掛載 useEffect 內必須聚焦 dialog.focus() 而非自動聚焦 getFocusableElements(dialog)[0]
  const modalSf = ts.createSourceFile('src/components/Modal.tsx', input.modalTsx, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let focusesDialogInMountEffect = false;
  let focusesFirstFocusableInEffect = false;
  walkReachableAst(modalSf, node => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === 'useEffect') ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'useEffect')) &&
      node.arguments[0] &&
      (ts.isArrowFunction(node.arguments[0]) || ts.isFunctionExpression(node.arguments[0]))
    ) {
      const effBody = node.arguments[0].body;
      if (!effBody.getText(modalSf).includes('addEventListener')) return;
      walkDirectControlFlow(effBody, inner => {
        if (
          ts.isCallExpression(inner) &&
          ts.isPropertyAccessExpression(inner.expression) &&
          inner.expression.expression.getText(modalSf) === 'dialog' &&
          inner.expression.name.text === 'focus'
        ) {
          focusesDialogInMountEffect = true;
        }
        if (
          ts.isElementAccessExpression(inner) &&
          ts.isCallExpression(inner.expression) &&
          inner.expression.expression.getText(modalSf) === 'getFocusableElements' &&
          inner.expression.arguments[0]?.getText(modalSf) === 'dialog'
        ) {
          focusesFirstFocusableInEffect = true;
        }
      });
    }
  });
  if (!focusesDialogInMountEffect || focusesFirstFocusableInEffect) {
    errors.push('src/components/Modal.tsx: 掛載 useEffect 內應直接執行 dialog.focus() 而非 getFocusableElements(dialog)[0]，避免口說按 Enter 誤觸關閉按鈕');
  }

  return errors;
}

export interface ToolingInvariantContext {
  basePath?: string;
  configHost?: ts.ParseConfigHost;
  requiredFiles?: string[];
}

const REQUIRED_LINT_CONTENT_STEPS = [
  'node --import tsx scripts/lint-transfer-content.ts',
  'node --import tsx scripts/lint-review-contexts.ts',
  'node --import tsx scripts/lint-placement-review.ts',
  'node --import tsx scripts/deep-question-audit.ts',
  'node --import tsx scripts/lint-reviewed-distractors.ts',
  'node --import tsx scripts/lint-invariants.ts',
  'node scripts/question-bank/build.mjs --check',
] as const;

export function checkToolingInvariants(
  packageJsonRaw: string,
  tsconfigRaw: string,
  tsconfigTestsRaw: string,
  context: ToolingInvariantContext = {},
): string[] {
  const errors: string[] = [];
  let pkg: { scripts?: Record<string, string> };
  try {
    pkg = JSON.parse(packageJsonRaw) as { scripts?: Record<string, string> };
  } catch {
    return ['package.json: JSON 解析失敗'];
  }
  const splitCmds = (cmd: string) => cmd.split('&&').map(s => s.trim()).filter(Boolean);
  const SHELL_BYPASS_RE = /[;|\r\n<>`$]/;
  const lintCmd = pkg.scripts?.lint ?? '';
  if (SHELL_BYPASS_RE.test(lintCmd)) {
    errors.push('package.json: scripts.lint 不可包含額外 shell 控制符（; | < > ` $ 或換行）');
  }
  const lintSegs = splitCmds(lintCmd);
  const eslintSegs = lintSegs.filter(seg => /^eslint(?:\s|$)/.test(seg));
  if (eslintSegs.length !== 1) {
    errors.push('package.json: scripts.lint 必須且僅能包含一段獨立的 eslint 指令');
  } else {
    const tokens = eslintSegs[0].split(/\s+/);
    let hasDotTarget = false;
    let hasMaxZero = false;
    for (let i = 1; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok === '.') {
        hasDotTarget = true;
      } else if (tok === '--max-warnings=0') {
        hasMaxZero = true;
      } else if (tok === '--max-warnings' && tokens[i + 1] === '0') {
        hasMaxZero = true;
        i++;
      } else if (tok === '--quiet' || tok === '--cache') {
        continue;
      } else {
        errors.push(`package.json: eslint 指令包含不允許或可能削弱檢查的參數 "${tok}"`);
      }
    }
    if (!hasDotTarget) errors.push('package.json: eslint 必須掃描整個專案 (".")');
    if (!hasMaxZero) errors.push('package.json: eslint 必須設定 "--max-warnings=0"');
  }
  for (const seg of lintSegs) {
    if (!/^eslint(?:\s|$)/.test(seg) && seg !== 'npm run lint:content') {
      errors.push(`package.json: scripts.lint 包含未授權或可跳過檢查的片段 "${seg}"`);
    }
  }
  if (!lintSegs.includes('npm run lint:content')) {
    errors.push('package.json: scripts.lint 必須串接 "npm run lint:content"');
  }

  const contentCmd = pkg.scripts?.['lint:content'] ?? '';
  if (SHELL_BYPASS_RE.test(contentCmd)) {
    errors.push('package.json: scripts["lint:content"] 不可包含額外 shell 控制符（; | < > ` $ 或換行）');
  }
  const contentList = splitCmds(contentCmd);
  const allowedContentSet = new Set<string>(REQUIRED_LINT_CONTENT_STEPS);
  for (const seg of contentList) {
    if (!allowedContentSet.has(seg)) {
      errors.push(`package.json: scripts["lint:content"] 包含未授權或可跳過檢查的片段 "${seg}"`);
    }
  }
  const contentSegs = new Set(contentList);
  for (const step of REQUIRED_LINT_CONTENT_STEPS) {
    if (!contentSegs.has(step)) {
      errors.push(`package.json: scripts["lint:content"] 缺少必要檢查步驟 "${step}"`);
    }
  }

  const parsedTsconfig = ts.parseConfigFileTextToJson('tsconfig.json', tsconfigRaw);
  if (parsedTsconfig.error || !parsedTsconfig.config || typeof parsedTsconfig.config !== 'object') {
    return [...errors, 'tsconfig.json: JSON 解析失敗'];
  }
  const tsconfig = parsedTsconfig.config as { references?: Array<{ path?: string }> };
  const hasTestsRef = (tsconfig.references ?? []).some(
    ref => ref.path === './tsconfig.tests.json' || ref.path === 'tsconfig.tests.json',
  );
  if (!hasTestsRef) {
    errors.push('tsconfig.json: references 必須包含 ./tsconfig.tests.json，確保 npx tsc -b 檢查測試與 E2E');
  }

  const parsedTsconfigTests = ts.parseConfigFileTextToJson('tsconfig.tests.json', tsconfigTestsRaw);
  if (parsedTsconfigTests.error || !parsedTsconfigTests.config || typeof parsedTsconfigTests.config !== 'object') {
    return [...errors, 'tsconfig.tests.json: JSON 解析失敗'];
  }

  const host = context.configHost ?? ts.sys;
  const basePath = context.basePath ?? process.cwd();
  const parsedContent = ts.parseJsonConfigFileContent(parsedTsconfigTests.config, host, basePath);
  for (const diag of parsedContent.errors) {
    // TS18003 occurs only if no inputs matched at all, report all config errors
    const msg = ts.flattenDiagnosticMessageText(diag.messageText, ' ');
    errors.push(`tsconfig.tests.json: 設定解析錯誤 (${msg})`);
  }

  const opts = parsedContent.options;
  if (opts.noEmit !== true) errors.push('tsconfig.tests.json: 必須維持 noEmit: true');
  if ((opts as Record<string, unknown>).noCheck === true) {
    errors.push('tsconfig.tests.json: 不可設定 noCheck: true 跳過型別檢查');
  }
  if (opts.strict !== true) errors.push('tsconfig.tests.json: 必須維持 strict: true');
  const strictSubFlags = [
    'strictNullChecks',
    'noImplicitAny',
    'strictFunctionTypes',
    'strictBindCallApply',
    'strictPropertyInitialization',
    'strictBuiltinIteratorReturn',
    'noImplicitThis',
    'useUnknownInCatchVariables',
    'alwaysStrict',
  ] as const;
  for (const flag of strictSubFlags) {
    if ((opts as Record<string, unknown>)[flag] === false) {
      errors.push(`tsconfig.tests.json: 不可單獨關閉嚴格子選項 ${flag}`);
    }
  }
  if (opts.noUnusedLocals !== true) errors.push('tsconfig.tests.json: 必須維持 noUnusedLocals: true');
  if (opts.noUnusedParameters !== true) errors.push('tsconfig.tests.json: 必須維持 noUnusedParameters: true');

  const resolvedSet = new Set(parsedContent.fileNames.map(f => resolve(f)));
  const required = context.requiredFiles ?? [];
  for (const file of required) {
    const abs = resolve(basePath, file);
    if (!resolvedSet.has(abs)) {
      errors.push(`tsconfig.tests.json: 解析後實際檔案清單未涵蓋 ${file}（檢查 include/exclude 設定）`);
    }
  }
  return errors;
}

function parsePx(val: string | undefined): number | null {
  if (!val) return null;
  const m = val.trim().match(/^(-?\d+(?:\.\d+)?)px(?:\s*!important)?$/i);
  return m ? Number(m[1]) : null;
}

function extractLeafCompoundClasses(selector: string): Set<string> {
  // 去掉偽元素與偽類後取最右側 compound selector，避免 .pill-badge 誤匹配 .pill 或 .hero-filter select 誤匹配 .hero-filter
  const noPseudo = selector
    .replace(/::[a-zA-Z0-9_-]+(?:\([^)]*\))?/g, '')
    .replace(/:(?:hover|focus|focus-visible|active|disabled|visited|checked|first-child|last-child|nth-child\([^)]*\)|not\([^)]*\))/g, '')
    .trim();
  if (!noPseudo || /::/.test(selector)) return new Set();
  const parts = noPseudo.split(/[\s>+~]+/).filter(Boolean);
  const leaf = parts[parts.length - 1] ?? '';
  const classes = new Set<string>();
  for (const m of leaf.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    classes.add(m[1]);
  }
  return classes;
}

export function checkLayoutAndTouchCss(styleFiles: Record<string, string>): string[] {
  const errors: string[] = [];
  const baseProps = new Map<string, Map<string, string>>();
  const desktopProps = new Map<string, Map<string, string>>();

  const applyDecls = (map: Map<string, Map<string, string>>, selector: string, decls: Array<{ prop: string; value: string }>) => {
    for (const rawSel of selector.split(',')) {
      const sel = rawSel.trim();
      if (!sel) continue;
      let props = map.get(sel);
      if (!props) {
        props = new Map<string, string>();
        map.set(sel, props);
      }
      for (const d of decls) props.set(d.prop.toLowerCase(), d.value);
    }
  };

  interface TouchTargetSpec {
    selector: string;
    matchLeaf: (fullSelector: string, leafClasses: Set<string>, leaf: string) => boolean;
    minW?: number;
    minH: number;
  }

  const touchTargets: TouchTargetSpec[] = [
    { selector: '.btn-small', matchLeaf: (_s, c) => c.has('btn-small'), minH: 44 },
    { selector: '.btn-tiny', matchLeaf: (_s, c) => c.has('btn-tiny'), minH: 44 },
    { selector: '.segmented button', matchLeaf: (s, _c, leaf) => /\.segmented\b/.test(s) && /(?:^|\.)button\b/.test(leaf), minH: 44 },
    { selector: '.stepper .btn-small', matchLeaf: (s, c) => /\.stepper\b/.test(s) && c.has('btn-small'), minW: 44, minH: 44 },
    { selector: '.swatch', matchLeaf: (_s, c) => c.has('swatch'), minW: 44, minH: 44 },
    { selector: '.next-step', matchLeaf: (_s, c) => c.has('next-step'), minH: 44 },
    { selector: '.pill', matchLeaf: (_s, c) => c.has('pill'), minH: 44 },
    { selector: '.hero-filter .pill', matchLeaf: (s, c) => /\.hero-filter\b/.test(s) && c.has('pill'), minW: 44, minH: 44 },
    { selector: '.hero-search-input', matchLeaf: (_s, c) => c.has('hero-search-input'), minH: 44 },
    { selector: '.hero-search-clear', matchLeaf: (_s, c) => c.has('hero-search-clear'), minW: 44, minH: 44 },
    { selector: '.hero-docked-btn', matchLeaf: (_s, c) => c.has('hero-docked-btn'), minH: 44 },
    { selector: '.hero-docked-slot-pill', matchLeaf: (_s, c) => c.has('hero-docked-slot-pill'), minH: 44 },
    { selector: '.hero-docked-detail-btn', matchLeaf: (_s, c) => c.has('hero-docked-detail-btn'), minH: 44 },
    { selector: '.hd-skill', matchLeaf: (_s, c) => c.has('hd-skill'), minH: 44 },
    { selector: '.codex-popup-close-btn', matchLeaf: (_s, c) => c.has('codex-popup-close-btn'), minW: 44, minH: 44 },
    { selector: '.codex-popup-main-btns .btn', matchLeaf: (s, c) => /\.codex-popup-main-btns\b/.test(s) && c.has('btn'), minH: 44 },
    { selector: '.codex-popup-nav-btns .btn', matchLeaf: (s, c) => /\.codex-popup-nav-btns\b/.test(s) && c.has('btn'), minH: 44 },
    { selector: '.adventure-btn', matchLeaf: (_s, c) => c.has('adventure-btn'), minH: 44 },
    { selector: '.help-btn', matchLeaf: (_s, c) => c.has('help-btn'), minW: 44, minH: 44 },
  ];

  // 先對每一條規則（含所有非矮橫向螢幕的 @media 與複合選取器）檢查級聯覆寫是否縮水或破壞佈局
  for (const [, css] of Object.entries(styleFiles).sort(([a], [b]) => a.localeCompare(b))) {
    for (const rule of parseCssRuleBlocks(css)) {
      const m = rule.media ?? '';
      // 僅忽略 <=600px 矮螢幕橫向緊湊版型、列印與動態減弱媒體查詢
      if (/max-height:\s*(?:580|600)px|prefers-reduced-motion|\bprint\b/i.test(m)) continue;

      if (!m) {
        applyDecls(baseProps, rule.selector, rule.decls);
        applyDecls(desktopProps, rule.selector, rule.decls);
      } else if (/min-width:\s*1000px/.test(m) && !/max-width/.test(m)) {
        applyDecls(desktopProps, rule.selector, rule.decls);
      }

      const declMap = new Map<string, string>();
      for (const d of rule.decls) declMap.set(d.prop.toLowerCase(), d.value);

      for (const rawSel of rule.selector.split(',')) {
        const sel = rawSel.trim();
        if (!sel) continue;
        const leafClasses = extractLeafCompoundClasses(sel);
        const leafParts = sel.replace(/::[a-zA-Z0-9_-]+.*$/g, '').split(/[\s>+~]+/).filter(Boolean);
        const leaf = leafParts[leafParts.length - 1] ?? '';

        if (leafClasses.has('codex-popup-close-btn')) {
          const pos = declMap.get('position');
          if (pos === 'absolute' || pos === 'fixed') {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不得使用 position: ${pos} 疊壓標題區`);
          }
        }
        if (leafClasses.has('codex-popup-header')) {
          const disp = declMap.get('display');
          if (disp && disp !== 'grid') {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不得改用 display: ${disp}（必須維持 grid）`);
          }
          const gtc = declMap.get('grid-template-columns');
          if (gtc !== undefined && !gtc.includes('minmax(0, 1fr)')) {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 的 grid-template-columns 必須維持 minmax(0, 1fr)`);
          }
        }
        if (leafClasses.has('hero-filter')) {
          const fw = declMap.get('flex-wrap');
          const ox = declMap.get('overflow-x');
          if (fw === 'nowrap' || ox === 'auto' || ox === 'scroll') {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不得設為不換行或水平裁切捲動（flex-wrap=${fw ?? '-'}, overflow-x=${ox ?? '-'}）`);
          }
        }
        if (leafClasses.has('party-bar') && /\.is-battle\b/.test(sel) && /min-width:\s*1000px/.test(m) && !/max-width/.test(m)) {
          const gtc = declMap.get('grid-template-columns');
          if (gtc !== undefined && !gtc.includes('repeat(4')) {
            errors.push(`CSS (${m}): ${sel} 不得覆寫成非四欄 (${gtc})`);
          }
        }

        for (const spec of touchTargets) {
          if (!spec.matchLeaf(sel, leafClasses, leaf)) continue;
          const maxH = parsePx(declMap.get('max-height'));
          const minH = parsePx(declMap.get('min-height'));
          const h = parsePx(declMap.get('height'));
          if (maxH !== null && maxH < spec.minH) {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可用 max-height: ${declMap.get('max-height')} 壓低 ${spec.selector}`);
          }
          if (minH !== null && minH < spec.minH) {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可用 min-height: ${declMap.get('min-height')} 壓低 ${spec.selector}`);
          }
          if (h !== null && h < spec.minH && (minH === null || minH < spec.minH)) {
            errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可直接設定 height: ${declMap.get('height')} (< ${spec.minH}px)`);
          }
          if (spec.minW !== undefined) {
            const maxW = parsePx(declMap.get('max-width'));
            const minW = parsePx(declMap.get('min-width'));
            const w = parsePx(declMap.get('width'));
            if (maxW !== null && maxW < spec.minW) {
              errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可用 max-width: ${declMap.get('max-width')} 壓窄 ${spec.selector}`);
            }
            if (minW !== null && minW < spec.minW) {
              errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可用 min-width: ${declMap.get('min-width')} 壓窄 ${spec.selector}`);
            }
            if (w !== null && w < spec.minW && (minW === null || minW < spec.minW)) {
              errors.push(`CSS${m ? ` (${m})` : ''}: ${sel} 不可直接設定 width: ${declMap.get('width')} (< ${spec.minW}px)`);
            }
          }
        }
      }
    }
  }

  // 1) 長標題詞卡彈窗關閉鍵防重疊契約
  const popupHead = baseProps.get('.codex-popup-header');
  if (!popupHead || popupHead.get('display') !== 'grid' || !(popupHead.get('grid-template-columns') ?? '').includes('minmax(0, 1fr)')) {
    errors.push('CSS: .codex-popup-header 必須使用 grid 並以 minmax(0, 1fr) 與右側預留欄隔離關閉鍵');
  }
  const popupTitleBox = baseProps.get('.codex-popup-title-box');
  if (!popupTitleBox || popupTitleBox.get('min-width') !== '0') {
    errors.push('CSS: .codex-popup-title-box 必須設定 min-width: 0 以防止長英文字撐破網格');
  }
  const popupWord = baseProps.get('.codex-popup-word');
  const wordWrap = popupWord?.get('overflow-wrap') ?? '';
  if (wordWrap !== 'anywhere' && wordWrap !== 'break-word') {
    errors.push('CSS: .codex-popup-word 必須設定 overflow-wrap: anywhere 或 break-word');
  }
  const popupClose = baseProps.get('.codex-popup-close-btn');
  const closePos = popupClose?.get('position');
  if (closePos === 'absolute' || closePos === 'fixed') {
    errors.push('CSS: .codex-popup-close-btn 不得使用 position: absolute/fixed 疊壓標題區');
  }

  // 2) 基準觸控控制項 44px 存在與最低門檻確認
  for (const spec of touchTargets) {
    const props = baseProps.get(spec.selector);
    if (!props) {
      errors.push(`CSS: 找不到必要觸控目標規則 ${spec.selector}`);
      continue;
    }
    const maxH = parsePx(props.get('max-height'));
    const h = parsePx(props.get('height'));
    const minH = parsePx(props.get('min-height'));
    const effectiveH = Math.max(h ?? 0, minH ?? 0);
    if ((maxH !== null && maxH < spec.minH) || (h !== null && h < spec.minH && minH === null) || effectiveH < spec.minH) {
      errors.push(`CSS: ${spec.selector} 高度必須 >= ${spec.minH}px（目前 height=${props.get('height') ?? '-'}, min-height=${props.get('min-height') ?? '-'}, max-height=${props.get('max-height') ?? '-'}）`);
    }
    if (spec.minW !== undefined) {
      const w = parsePx(props.get('width'));
      const minW = parsePx(props.get('min-width'));
      const effectiveW = Math.max(w ?? 0, minW ?? 0);
      if ((w !== null && w < spec.minW && minW === null) || effectiveW < spec.minW) {
        errors.push(`CSS: ${spec.selector} 寬度必須 >= ${spec.minW}px（目前 width=${props.get('width') ?? '-'}, min-width=${props.get('min-width') ?? '-'}）`);
      }
    }
  }

  // 3) 手機英雄篩選必須換行完整呈現、不可水平滾動裁半
  const heroFilter = baseProps.get('.hero-filter');
  if (!heroFilter || heroFilter.get('flex-wrap') !== 'wrap' || heroFilter.get('overflow-x') === 'auto') {
    errors.push('CSS: .hero-filter 必須設定 flex-wrap: wrap 且不得使用 overflow-x: auto 造成選項裁切');
  }

  // 4) 1366 桌機戰鬥隊伍列 4 欄對齊（禁止 3+1 斷行）
  const desktopPartyBar = desktopProps.get('.is-battle .party-bar');
  const cols = desktopPartyBar?.get('grid-template-columns') ?? '';
  if (!cols.includes('repeat(4')) {
    errors.push('CSS: @media (min-width: 1000px) 下的 .is-battle .party-bar 必須設為 repeat(4, ...) 防止 1366x768 斷成 3+1');
  }
  return errors;
}

const CODEX_PROMPT_NOISE_RE = /請唸出|請拼出|請選出|【[^】]+】/;
const CODEX_SUBTITLE_NOISE_RE = /請唸出|請拼出|請選出|口說表達|【[^】]+】/;

export function checkCodexCleanliness(
  itemsByLevel: Record<string, Array<Pick<CodexItem, 'id' | 'title' | 'subtitle' | 'example'>>>,
): string[] {
  const errors: string[] = [];
  for (const [levelKey, items] of Object.entries(itemsByLevel)) {
    for (const item of items) {
      if (CODEX_PROMPT_NOISE_RE.test(item.title)) {
        errors.push(`codex[${levelKey}] ${item.id}: title 殘留出題指示 "${item.title}"`);
      }
      if (CODEX_SUBTITLE_NOISE_RE.test(item.subtitle)) {
        errors.push(`codex[${levelKey}] ${item.id}: subtitle 殘留出題模板 "${item.subtitle}"`);
      }
      if (item.example.startsWith('\n') || /請唸出|請拼出|請選出/.test(item.example)) {
        errors.push(`codex[${levelKey}] ${item.id}: example 格式不潔 "${item.example.slice(0, 60)}"`);
      }
      const exLines = item.example.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (new Set(exLines).size !== exLines.length) {
        errors.push(`codex[${levelKey}] ${item.id}: example 出現重複例句行 "${item.example.slice(0, 60)}"`);
      }
      if (errors.length >= 25) return errors;
    }
  }
  return errors;
}

function loadAllCodexItems(root: string): Record<string, CodexItem[]> {
  for (let i = 0; i < BANK_COUNT; i++) {
    const qFile = resolve(root, bankFile(i));
    if (existsSync(qFile)) addBank(i, JSON.parse(readFileSync(qFile, 'utf8')));
    const vFile = resolve(root, bankVocabFile(i));
    if (existsSync(vFile)) addBankVocab(JSON.parse(readFileSync(vFile, 'utf8')), i);
  }
  const out: Record<string, CodexItem[]> = {};
  for (const lvl of LEVELS) {
    out[lvl] = codexItems(lvl, {}, {});
  }
  return out;
}

function loadAllQuestionSets(root: string, includeFilter: (q: Question) => boolean): Record<string, Question[]> {
  const out: Record<string, Question[]> = {};
  const bankNames = ['r-pre.json', ...Array.from({ length: 9 }, (_, i) => `r${i}.json`)];
  for (const name of bankNames) {
    const raw = JSON.parse(readFileSync(join(root, 'src/game/questions/bank', name), 'utf8')) as {
      normal?: Question[];
      boss?: Question[];
    };
    out[`src/game/questions/bank/${name}`] = [...(raw.normal ?? []), ...(raw.boss ?? [])];
  }
  out['src/game/questions/bank/diag.json'] = JSON.parse(
    readFileSync(join(root, 'src/game/questions/bank/diag.json'), 'utf8'),
  ) as Question[];
  const generated = JSON.parse(readFileSync(join(root, 'src/game/questions/generated.json'), 'utf8')) as Record<
    string,
    { normal?: Question[]; boss?: Question[] }
  >;
  for (const [levelKey, deck] of Object.entries(generated)) {
    const combined = [...(deck.normal ?? []), ...(deck.boss ?? [])];
    if (combined.some(includeFilter)) {
      out[`src/game/questions/generated.json#${levelKey}`] = combined;
    }
  }
  return out;
}

function loadAllSpeakingSets(root: string): Record<string, Question[]> {
  return loadAllQuestionSets(root, q => q.type === 'voice');
}

function loadAllListeningSets(root: string): Record<string, Question[]> {
  return loadAllQuestionSets(root, q => questionSkill(q) === 'listening');
}

function collectFiles(rootDir: string, relTargets: string[]): string[] {
  const out: string[] = [];
  const visit = (rel: string) => {
    const abs = join(rootDir, rel);
    const st = statSync(abs);
    if (st.isDirectory()) {
      for (const name of readdirSync(abs)) {
        if (name.startsWith('._') || IGNORE_DIRS.has(name)) continue;
        visit(join(rel, name));
      }
    } else if (SCAN_EXTS.has(extname(rel))) {
      out.push(rel);
    }
  };
  for (const t of relTargets) visit(t);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.cwd();
  const errors: string[] = [];

  const scanTargets = ['AGENTS.md', 'GEMINI.md', 'package.json', 'tsconfig.json', 'tsconfig.tests.json', 'index.html', 'vite.config.ts', 'public', 'src', 'scripts', 'tests', 'e2e', 'docs'];
  for (const rel of collectFiles(root, scanTargets)) {
    const content = readFileSync(join(root, rel), 'utf8');
    errors.push(...checkConflictMarkers(rel, content));
    if (rel.startsWith('src/components/') && rel.endsWith('.tsx')) {
      errors.push(...checkRadioA11y(rel, content));
    }
  }

  errors.push(
    ...checkDocsConsistency(
      readFileSync(join(root, 'AGENTS.md'), 'utf8'),
      readFileSync(join(root, 'docs/PM_STATUS.md'), 'utf8'),
    ),
  );
  errors.push(
    ...checkSwAndBuildInvariants(
      readFileSync(join(root, 'public/sw.js'), 'utf8'),
      readFileSync(join(root, 'vite.config.ts'), 'utf8'),
    ),
  );
  errors.push(
    ...checkRuntimeAndTestInvariants({
      caravanModal: readFileSync(join(root, 'src/components/CaravanModal.tsx'), 'utf8'),
      startLevel: readFileSync(join(root, 'src/game/startLevel.ts'), 'utf8'),
      battleHud: readFileSync(join(root, 'src/components/BattleHUD.tsx'), 'utf8'),
      dateRolloverSpec: readFileSync(join(root, 'e2e/date-rollover.spec.ts'), 'utf8'),
    }),
  );

  const styleFiles: Record<string, string> = {};
  for (const rel of collectFiles(root, ['src/styles'])) {
    styleFiles[rel] = readFileSync(join(root, rel), 'utf8');
  }
  errors.push(...checkCssArchitecture(readFileSync(join(root, 'src/index.css'), 'utf8'), styleFiles));
  const tokensCss = styleFiles['src/styles/01-tokens.css'] ?? '';
  const orderedOtherCss: Record<string, string> = {};
  for (const [k, v] of Object.entries(styleFiles)) {
    if (k !== 'src/styles/01-tokens.css') orderedOtherCss[k] = v;
  }
  errors.push(...checkCssContrastAndTypography(tokensCss, orderedOtherCss));

  const uiLeakTargets: Record<string, string> = {
    'src/game/regionTheme.ts': readFileSync(join(root, 'src/game/regionTheme.ts'), 'utf8'),
  };
  const uiButtonTargets: Record<string, string> = {};
  for (const rel of collectFiles(root, ['src/components'])) {
    if ((rel.endsWith('.ts') || rel.endsWith('.tsx')) && !rel.includes('.test.')) {
      const src = readFileSync(join(root, rel), 'utf8');
      uiLeakTargets[rel] = src;
      if (rel.endsWith('.tsx')) uiButtonTargets[rel] = src;
    }
  }
  errors.push(...checkZeroPhaserUiLeak(uiLeakTargets));
  const modalTsx = readFileSync(join(root, 'src/components/Modal.tsx'), 'utf8');
  errors.push(...checkModalFocusContract(modalTsx));
  errors.push(...checkIconOnlyButtonA11y(uiButtonTargets));
  const requiredTsFiles = [
    'playwright.config.ts',
    ...collectFiles(root, ['tests', 'e2e']).filter(rel => rel.endsWith('.ts') || rel.endsWith('.tsx')),
  ];
  errors.push(
    ...checkToolingInvariants(
      readFileSync(join(root, 'package.json'), 'utf8'),
      readFileSync(join(root, 'tsconfig.json'), 'utf8'),
      readFileSync(join(root, 'tsconfig.tests.json'), 'utf8'),
      { basePath: root, configHost: ts.sys, requiredFiles: requiredTsFiles },
    ),
  );
  errors.push(...checkLayoutAndTouchCss(styleFiles));
  errors.push(...checkCodexCleanliness(loadAllCodexItems(root)));
  errors.push(...checkEquipmentProgression(EQUIPMENT, DRAGON_REGION));
  errors.push(...checkEconomyProgression({ regionGold: REGION_GOLD, bossOre: REGION_BOSS_ORE, bossCore: REGION_BOSS_CORE, bossDragon: REGION_BOSS_DRAGON, dragonRegion: DRAGON_REGION }));
  errors.push(...checkEquipmentRefunds(EQUIPMENT));
  errors.push(...checkTrialRetake());
  errors.push(...checkShardExchange());
  errors.push(...checkSaveBoundaries());
  errors.push(...checkGoldenMilestones());
  errors.push(...checkReadingTimerInvariants());
  errors.push(
    ...checkGentlePaceAndExpedition({
      battleStoreTs: readFileSync(join(root, 'src/store/battleStore.ts'), 'utf8'),
      saveStoreTs: readFileSync(join(root, 'src/store/saveStore.ts'), 'utf8'),
    }),
  );
  errors.push(
    ...checkWeaponAndStateInvariants({
      partyTs: readFileSync(join(root, 'src/game/party.ts'), 'utf8'),
      growthModalTsx: readFileSync(join(root, 'src/components/GrowthModal.tsx'), 'utf8'),
      battleStoreTs: readFileSync(join(root, 'src/store/battleStore.ts'), 'utf8'),
      knowledgeTs: readFileSync(join(root, 'src/game/knowledge.ts'), 'utf8'),
      saveStoreTs: readFileSync(join(root, 'src/store/saveStore.ts'), 'utf8'),
      storyCss: readFileSync(join(root, 'src/styles/03-modes-story.css'), 'utf8'),
    }),
  );
  errors.push(
    ...checkLongUpgradesAndBattleFx({
      saveStoreTs: readFileSync(join(root, 'src/store/saveStore.ts'), 'utf8'),
      battleStoreTs: readFileSync(join(root, 'src/store/battleStore.ts'), 'utf8'),
      mainSceneTs: readFileSync(join(root, 'src/game/MainScene.ts'), 'utf8'),
      battleHudTsx: readFileSync(join(root, 'src/components/BattleHUD.tsx'), 'utf8'),
      beamOverlayTsx: readFileSync(join(root, 'src/components/BattleBeamOverlay.tsx'), 'utf8'),
      battleBeamTs: readFileSync(join(root, 'src/game/battleBeam.ts'), 'utf8'),
      surfaceCss: readFileSync(join(root, 'src/styles/06-surfaces-themes.css'), 'utf8'),
    }),
  );
  errors.push(
    ...checkHeroAndModalStackInvariants({
      coreUiCss: readFileSync(join(root, 'src/styles/02-core-ui.css'), 'utf8'),
      storyCss: readFileSync(join(root, 'src/styles/03-modes-story.css'), 'utf8'),
      heroModalTsx: readFileSync(join(root, 'src/components/HeroModal.tsx'), 'utf8'),
    }),
  );
  errors.push(
    ...checkMobileViewportInvariants({
      layoutCss: readFileSync(join(root, 'src/styles/04-layout-c8.css'), 'utf8'),
      storyCss: readFileSync(join(root, 'src/styles/03-modes-story.css'), 'utf8'),
      shopModalTsx: readFileSync(join(root, 'src/components/ShopModal.tsx'), 'utf8'),
    }),
  );
  errors.push(
    ...checkBatch2UxInvariants({
      layoutCss: readFileSync(join(root, 'src/styles/04-layout-c8.css'), 'utf8'),
      coreUiCss: readFileSync(join(root, 'src/styles/02-core-ui.css'), 'utf8'),
      storyCss: readFileSync(join(root, 'src/styles/03-modes-story.css'), 'utf8'),
      noticesTs: readFileSync(join(root, 'src/game/notices.ts'), 'utf8'),
      celebrationTsx: readFileSync(join(root, 'src/components/CelebrationOverlay.tsx'), 'utf8'),
    }),
  );
  errors.push(
    ...checkBatch3RetentionInvariants({
      gateTrialTsx: readFileSync(join(root, 'src/components/GateTrialModal.tsx'), 'utf8'),
      shopModalTsx: readFileSync(join(root, 'src/components/ShopModal.tsx'), 'utf8'),
      ticketWheelTsx: readFileSync(join(root, 'src/components/TicketWheel.tsx'), 'utf8'),
    }),
  );
  errors.push(...checkSealRecommendation());
  errors.push(...checkWeaponShardExchange());
  const speechTs = readFileSync(join(root, 'src/game/speech.ts'), 'utf8');
  const quizRunnerTsx = readFileSync(join(root, 'src/components/QuizRunner.tsx'), 'utf8');
  errors.push(
    ...checkListeningInvariants({
      questionSets: loadAllListeningSets(root),
      speechTs,
      quizRunnerTsx,
    }),
  );
  for (const rel of collectFiles(root, ['docs']).filter(p => p.endsWith('.md'))) {
    errors.push(...checkMarkdownCharts(rel, readFileSync(join(root, rel), 'utf8')));
  }
  errors.push(
    ...checkSpeakingInvariants({
      questionSets: loadAllSpeakingSets(root),
      chantSpells: CHANT_SPELLS,
      speechTs,
      speakingHotkeyTs: readFileSync(join(root, 'src/components/speakingHotkey.ts'), 'utf8'),
      battleHudTsx: readFileSync(join(root, 'src/components/BattleHUD.tsx'), 'utf8'),
      quizRunnerTsx,
      trueNameModalTsx: readFileSync(join(root, 'src/components/TrueNameModal.tsx'), 'utf8'),
      worldBossModalTsx: readFileSync(join(root, 'src/components/WorldBossModal.tsx'), 'utf8'),
      modalTsx,
    }),
  );

  if (errors.length > 0) {
    console.error(`❌ 專案品質不變量檢查失敗（${errors.length} 項）：`);
    for (const err of errors) console.error('  -', err);
    process.exit(1);
  }
  console.log('✓ 專案品質不變量檢查通過（無衝突標記／文件分工一致／a11y／對比字型／零 Phaser 洩漏／CSS 級聯／裝備進度／SW 原子快取／全等級口說與聽力防護／圖表格式）');
}

export function checkEquipmentProgression(equipment: readonly EquipDef[], dragonRegion = DRAGON_REGION): string[] {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const bySlot = new Map<string, EquipDef[]>();

  for (const item of equipment) {
    if (seenIds.has(item.id)) {
      errors.push(`equipment: 重複的裝備 ID "${item.id}"`);
    }
    seenIds.add(item.id);
    if (item.cost.gold <= 0) {
      errors.push(`equipment[${item.id}]: 金幣價格必須大於 0（目前 ${item.cost.gold}）`);
    }
    const reqReg = item.requires?.regionsCleared;
    if ((item.cost.materials.dragon ?? 0) > 0 && reqReg !== undefined && reqReg < dragonRegion) {
      errors.push(`equipment[${item.id}]: 需要龍晶材料但 regionsCleared=${reqReg} 早於龍晶掉落區 ${dragonRegion}`);
    }
    const list = bySlot.get(item.slot) ?? [];
    list.push(item);
    bySlot.set(item.slot, list);
  }

  for (const [slot, items] of bySlot.entries()) {
    // 排除純轉職里程碑裝備（如 signature: classTier 2），檢驗所有區域進度裝備
    const regionItems = items.filter(it => it.requires?.classTier === undefined);
    for (let i = 0; i < regionItems.length; i++) {
      for (let j = 0; j < regionItems.length; j++) {
        if (i === j) continue;
        const low = regionItems[i];
        const high = regionItems[j];
        const lowRank = RARITY_ORDER[low.rarity];
        const highRank = RARITY_ORDER[high.rarity];
        const lowReg = low.requires?.regionsCleared ?? 0;
        const highReg = high.requires?.regionsCleared ?? 0;
        if (highRank > lowRank) {
          if (highReg < lowReg) {
            errors.push(
              `equipment[${slot}]: 稀有度倒置 — ${high.id} (${high.rarity}, regionsCleared=${highReg}) 早於低稀有度 ${low.id} (${low.rarity}, regionsCleared=${lowReg})`,
            );
          }
          if (high.cost.gold < low.cost.gold) {
            errors.push(
              `equipment[${slot}]: 價格倒置 — ${high.id} (${high.rarity}, ${high.cost.gold}g) 便宜於低稀有度 ${low.id} (${low.rarity}, ${low.cost.gold}g)`,
            );
          }
        } else if (highRank === lowRank && highReg > lowReg && high.cost.gold < low.cost.gold) {
          errors.push(
            `equipment[${slot}]: 同稀有度後區裝備較便宜 — ${high.id} (req=${highReg}, ${high.cost.gold}g) < ${low.id} (req=${lowReg}, ${low.cost.gold}g)`,
          );
        }
      }
    }
  }
  return errors;
}

export function checkEconomyProgression(input: {
  regionGold: readonly number[];
  bossOre: readonly number[];
  bossCore: readonly number[];
  bossDragon: readonly number[];
  dragonRegion: number;
  enhanceChanceFn?: (item: OwnedEquip) => number;
  enhanceCostFn?: (item: OwnedEquip) => { gold: number; ore: number };
  holyEnhanceCostFn?: (item: OwnedEquip) => { gold: number; ore: number };
}): string[] {
  const errors: string[] = [];
  const checkMonotonic = (name: string, arr: readonly number[], minStart: number, minEnd: number) => {
    if (arr.length !== LEVELS.length) {
      errors.push(`economy: ${name} 長度必須等於區域數 ${LEVELS.length}（目前 ${arr.length}）`);
      return;
    }
    if (arr[0] < minStart) errors.push(`economy: ${name}[0]=${arr[0]} 不可低於 ${minStart}`);
    if (arr[arr.length - 1] < minEnd) errors.push(`economy: ${name} 終區值=${arr[arr.length - 1]} 不可低於 ${minEnd}`);
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] < arr[i - 1]) {
        errors.push(`economy: ${name} 在第 ${i} 區倒退（${arr[i]} < ${arr[i - 1]}）`);
      }
    }
  };
  checkMonotonic('REGION_GOLD', input.regionGold, 1, 6);
  checkMonotonic('REGION_BOSS_ORE', input.bossOre, 3, 15);
  checkMonotonic('REGION_BOSS_CORE', input.bossCore, 1, 4);
  checkMonotonic('REGION_BOSS_DRAGON', input.bossDragon, 0, 2);

  for (let i = 0; i < input.bossDragon.length; i++) {
    if (i < input.dragonRegion && input.bossDragon[i] !== 0) {
      errors.push(`economy: REGION_BOSS_DRAGON[${i}]=${input.bossDragon[i]} 早於龍晶掉落區 ${input.dragonRegion}`);
    }
    if (i >= input.dragonRegion && input.bossDragon[i] < 1) {
      errors.push(`economy: REGION_BOSS_DRAGON[${i}]=${input.bossDragon[i]} 在龍晶掉落區後必須 >= 1`);
    }
  }

  const chanceFn = input.enhanceChanceFn ?? enhanceChance;
  const costFn = input.enhanceCostFn ?? enhanceCost;
  const holyFn = input.holyEnhanceCostFn ?? holyEnhanceCost;
  let prevChance = 1;
  for (let plus = 0; plus <= 10; plus++) {
    const sample: OwnedEquip = { uid: 'test', defId: 'blade_flame', plus };
    const ch = chanceFn(sample);
    if (ch <= 0 || ch > 1 || ch > prevChance) {
      errors.push(`economy: enhanceChance(+${plus})=${ch} 非法或高於前一級 ${prevChance}`);
    }
    prevChance = ch;
    const base = costFn(sample);
    const holy = holyFn(sample);
    if (holy.gold > base.gold || holy.ore > base.ore || holy.gold > Math.ceil(base.gold * 0.6)) {
      errors.push(`economy: holyEnhanceCost(+${plus}) 未提供有效減價（holy=${holy.gold}/${holy.ore}, base=${base.gold}/${base.ore}）`);
    }
  }
  return errors;
}

export function checkEquipmentRefunds(equipment: readonly EquipDef[]): string[] {
  const errors: string[] = [];
  for (const def of equipment) {
    for (let grade = 0; grade <= MAX_GRADE; grade++) {
      const cap = maxPlus({ uid: 't', defId: def.id, plus: 0, grade });
      const copies = 1 + grade;
      let holyGold = 0;
      let holyOre = 0;
      for (let plus = 0; plus <= cap; plus++) {
        const item: OwnedEquip = { uid: 't', defId: def.id, plus, grade };
        const minGoldIn = def.cost.gold * copies + holyGold;
        const baseMats = resolveCost(def, 'fire');
        const minMatsIn: Record<string, number> = Object.fromEntries(Object.entries(baseMats).map(([k, v]) => [k, v * copies]));
        minMatsIn.ore = (minMatsIn.ore ?? 0) + holyOre;

        const sold = sellValue(item, 'fire');
        if (sold.gold > minGoldIn) {
          errors.push(`refund[${def.id} g${grade} +${plus}]: 賣出金幣 ${sold.gold} 超過最低合法投入 ${minGoldIn}（套利漏洞）`);
        }
        for (const [k, v] of Object.entries(sold.materials)) {
          if (v > (minMatsIn[k] ?? 0)) {
            errors.push(`refund[${def.id} g${grade} +${plus}]: 賣出素材 ${k}=${v} 超過最低合法投入 ${minMatsIn[k] ?? 0}（套利漏洞）`);
          }
        }
        const gRef = gradeRefund(item);
        if (gRef > holyOre) {
          errors.push(`refund[${def.id} g${grade} +${plus}]: 升階退礦 ${gRef} 超過神聖最低礦石投入 ${holyOre}`);
        }
        const step = holyEnhanceCost(item);
        holyGold += step.gold;
        holyOre += step.ore;
      }
    }
  }
  return errors;
}

export function checkTrialRetake(): string[] {
  const errors: string[] = [];
  if (TRIAL_PASS.total !== 18 || TRIAL_PASS.each !== 4 || TRIAL_PASS.perSkill !== 6) {
    errors.push(`trialRetake: 普通試煉標準不可更動（目前 ${TRIAL_PASS.total}/${TRIAL_PASS.each}/${TRIAL_PASS.perSkill}）`);
  }
  if (TRIAL_STRICT.total !== 36 || TRIAL_STRICT.each !== 8 || TRIAL_STRICT.perSkill !== 10) {
    errors.push(`trialRetake: 高標準試煉標準不可更動（目前 ${TRIAL_STRICT.total}/${TRIAL_STRICT.each}/${TRIAL_STRICT.perSkill}）`);
  }
  const oneWeak = { listening: { correct: 3, total: 6 }, reading: { correct: 5, total: 6 }, speaking: { correct: 5, total: 6 }, writing: { correct: 5, total: 6 } };
  if (eligibleRetakeSkill(oneWeak, false) !== 'listening') {
    errors.push('trialRetake: 總分 18 且恰一項 3/6 應允許該項補考');
  }
  if (eligibleRetakeSkill(oneWeak, true) !== null) {
    errors.push('trialRetake: 高標準試煉不可開放單項補考');
  }
  const tooLow = { listening: { correct: 1, total: 6 }, reading: { correct: 6, total: 6 }, speaking: { correct: 6, total: 6 }, writing: { correct: 5, total: 6 } };
  if (eligibleRetakeSkill(tooLow, false) !== null) {
    errors.push('trialRetake: 弱項 1/6 不可開放單項補考');
  }
  const twoWeak = { listening: { correct: 3, total: 6 }, reading: { correct: 3, total: 6 }, speaking: { correct: 6, total: 6 }, writing: { correct: 6, total: 6 } };
  if (eligibleRetakeSkill(twoWeak, false) !== null) {
    errors.push('trialRetake: 兩項未達標不可開放單項補考');
  }
  const rec: TrialRetakeRecord = {
    score: oneWeak, weakSkill: 'listening', excludedKeys: ['k1'], speakingVerified: false, createdAt: 0, expiresAt: 1000, status: 'practiced',
  };
  const failReplace = applyRetakeScore(rec, 3, 6);
  const passReplace = applyRetakeScore(rec, 4, 6);
  if (failReplace.passed || !passReplace.passed || passReplace.score.reading.correct !== 5) {
    errors.push('trialRetake: 替換弱項分數後未正確重算 trialPassed');
  }
  if (trialPassed(oneWeak, false)) {
    errors.push('trialRetake: 原弱項未達標分數不可通過試煉');
  }
  if (retakeAvailable({ ...rec, status: 'consumed' }, 100) || retakeAvailable(rec, 1000)) {
    errors.push('trialRetake: 已消耗或已過期資格不可再使用');
  }
  const usedLate: TrialRetakeRecord = { ...rec, status: 'consumed', createdAt: 0, expiresAt: TRIAL_RETAKE_WINDOW_MS, usedAt: TRIAL_RETAKE_WINDOW_MS - 3600_000 };
  if (canIssueRetake(usedLate, TRIAL_RETAKE_WINDOW_MS + 60_000)) {
    errors.push('trialRetake: 補考冷卻必須自 usedAt 起算完整 24 小時（不可自 createdAt 起算）');
  }
  if (!canIssueRetake(usedLate, usedLate.usedAt! + TRIAL_RETAKE_WINDOW_MS)) {
    errors.push('trialRetake: 距離 usedAt 滿 24 小時後應允許重新取得補考資格');
  }
  return errors;
}

export function checkShardExchange(): string[] {
  const errors: string[] = [];
  if (SHARD_EXCHANGE_WEEKLY_MAX !== 30) {
    errors.push(`shardExchange: 週上限應維持 30（目前 ${SHARD_EXCHANGE_WEEKLY_MAX}）`);
  }
  if (!(SHARD_EXCHANGE_COST.N >= SHARD_EXCHANGE_COST.R && SHARD_EXCHANGE_COST.R >= SHARD_EXCHANGE_COST.SR && SHARD_EXCHANGE_COST.SR >= SHARD_EXCHANGE_COST.SSR && SHARD_EXCHANGE_COST.SSR > 0)) {
    errors.push('shardExchange: 原生稀有度兌換率必須 N >= R >= SR >= SSR > 0');
  }
  if (reservedShards('phoenix', 0, 0) !== 240 + TIER_UP_SHARDS.SSR) {
    errors.push(`shardExchange: 未升星未晉升 SSR 應保留 390 片（目前 ${reservedShards('phoenix', 0, 0)}）`);
  }
  if (reservedShards('phoenix', 4, 0) !== TIER_UP_SHARDS.SSR) {
    errors.push(`shardExchange: 4★ 未晉升 SSR 應保留 ${TIER_UP_SHARDS.SSR} 片`);
  }
  if (exchangeableWishShards('phoenix', true, 390, 0, 0) !== 0) {
    errors.push('shardExchange: 剛好等於保留量的 SSR 不可兌換溢出碎片');
  }
  if (exchangeableWishShards('phoenix', true, 400, 0, 0) !== 2) {
    errors.push('shardExchange: 超出保留量 10 片的 SSR 應可換 2 枚願望碎片');
  }
  if (exchangeableWishShards('phoenix', true, Number.NaN, 0, 0) !== 0 || exchangeableWishShards('phoenix', true, -50, 0, 0) !== 0) {
    errors.push('shardExchange: NaN 或負數碎片不可兌換');
  }
  return errors;
}

export function checkSaveBoundaries(): string[] {
  const errors: string[] = [];
  if (isStable({ wins: [1, 1, 1], dueAt: 0 }, 'w:apple')) {
    errors.push('saveBoundaries: 同日重複時間戳不可判定為跨日穩定');
  }
  const spaced = [0, STABLE_GAP, STABLE_GAP * 2];
  if (!isStable({ wins: spaced, dueAt: 0 }, 'w:apple')) {
    errors.push('saveBoundaries: 合法間隔 3 次的單字應判定為穩定');
  }
  if (isStable({ wins: spaced, dueAt: 0 }, 'g:be_verb')) {
    errors.push('saveBoundaries: 缺少 2 題不同 items 的文法紀錄不可判定為穩定');
  }
  if (!isStable({ wins: spaced, dueAt: 0, items: ['q1', 'q2'] }, 'g:be_verb')) {
    errors.push('saveBoundaries: 間隔合法且含 2 題不同 items 的文法紀錄應判定為穩定');
  }
  const cleaned = sanitizeKnowledgeRecord('g:be_verb', { wins: [100, 200, STABLE_GAP + 100], dueAt: Number.NaN });
  if (cleaned.wins.length !== 2 || !Number.isFinite(cleaned.dueAt) || !Array.isArray(cleaned.items)) {
    errors.push('saveBoundaries: sanitizeKnowledgeRecord 未正確清除同日偽紀錄與 NaN dueAt');
  }
  if (isStable({ wins: [-144000000, -72000000, 0], dueAt: 0 }, 'w:apple')) {
    errors.push('saveBoundaries: 負數時間戳不可判定為跨日穩定');
  }
  const negClean = sanitizeKnowledgeRecord('w:apple', { wins: [-144000000, 10.5, STABLE_GAP + 100], dueAt: -1.5 });
  if (negClean.wins.length !== 1 || negClean.wins[0] !== STABLE_GAP + 100 || negClean.dueAt !== 0) {
    errors.push('saveBoundaries: sanitizeKnowledgeRecord 必須清除負數與小數時間戳及 dueAt');
  }
  return errors;
}

export function checkGoldenMilestones(): string[] {
  const errors: string[] = [];
  if (GOLDEN_MAX_MILESTONE_TICKETS > 4) {
    errors.push(`goldenMilestones: 新增里程碑總券數不可超過 4（目前 ${GOLDEN_MAX_MILESTONE_TICKETS}）`);
  }
  const expectedStages = [5, 15, 25, 35];
  const actualStages = GOLDEN_MILESTONES.map(m => m.stage);
  if (actualStages.length !== expectedStages.length || actualStages.some((st, i) => st !== expectedStages[i])) {
    errors.push(`goldenMilestones: 里程碑關卡必須精確為 [${expectedStages.join(',')}]（目前 [${actualStages.join(',')}]）`);
  }
  let prev = 0;
  for (const m of GOLDEN_MILESTONES) {
    if (m.stage <= prev || m.stage >= GOLDEN_STAGE_COUNT) {
      errors.push(`goldenMilestones: 里程碑關卡 ${m.stage} 必須嚴格遞增且小於 ${GOLDEN_STAGE_COUNT}`);
    }
    prev = m.stage;
  }
  if (claimableGoldenMilestones(4, []).length !== 0) {
    errors.push('goldenMilestones: 第 4 關不可領取第 5 關里程碑');
  }
  if (claimableGoldenMilestones(15, []).length !== 2 || claimableGoldenMilestones(15, [5, 15]).length !== 0) {
    errors.push('goldenMilestones: 跳過多里程碑或已領重複判定錯誤');
  }
  if (claimableGoldenMilestones(10, [5, 15]).length !== 0) {
    errors.push('goldenMilestones: 紀錄倒退不可重領里程碑');
  }
  return errors;
}

export function checkReadingTimerInvariants(): string[] {
  const errors: string[] = [];
  const shortQ: Question = { type: 'choice', skill: 'reading', desc: 'Read: cat.', ans: 'A', options: ['A. a cat', 'B. a dog', 'C. a bird', 'D. a fish'] };
  const longWords = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const longQ: Question = { type: 'choice', skill: 'reading', desc: `Read: ${longWords}.`, ans: 'A', options: ['A. option one', 'B. option two', 'C. option three', 'D. option four'] };
  const shortNormal = readingBaseLimit(shortQ, 'normal');
  const longNormal = readingBaseLimit(longQ, 'normal');
  const longGolden = readingBaseLimit(longQ, 'golden');
  if (shortNormal < NORMAL_READING_MIN_MS || longNormal <= shortNormal) {
    errors.push(`readingTimer: 主線閱讀給時必須維持 ${NORMAL_READING_MIN_MS / 1000}s 底限且隨詞數遞增（short=${shortNormal}, long=${longNormal}）`);
  }
  if (longNormal < longGolden) {
    errors.push(`readingTimer: 主線長閱讀給時不可比黃金之路更緊（normal=${longNormal}, golden=${longGolden}）`);
  }
  const slow = readingGaugeScale(longQ, 'normal');
  if (!(slow > 0 && slow < 1)) {
    errors.push(`readingTimer: 主線長閱讀必須同步放緩敵人行動條（目前 ${slow}）`);
  }
  if (readingGaugeScale(shortQ, 'normal') !== 1 || readingGaugeScale(longQ, 'golden') !== 1) {
    errors.push('readingTimer: 短閱讀與黃金之路行動條倍率應維持 1');
  }
  return errors;
}

export function checkSealRecommendation(): string[] {
  const errors: string[] = [];
  const nearPass = { listening: { correct: 7, total: 10 }, reading: { correct: 9, total: 10 }, speaking: { correct: 9, total: 10 }, writing: { correct: 9, total: 10 } };
  const lowTotal = { listening: { correct: 8, total: 10 }, reading: { correct: 8, total: 10 }, speaking: { correct: 8, total: 10 }, writing: { correct: 8, total: 10 } };
  const lowSkill = { listening: { correct: 6, total: 10 }, reading: { correct: 10, total: 10 }, speaking: { correct: 10, total: 10 }, writing: { correct: 10, total: 10 } };
  if (shouldRecommendSeal(nearPass, true, 0)) {
    errors.push('sealRecommend: 單次接近通過的高標試煉（34/40 且各項 >=7）不應強制推薦放棄');
  }
  if (!shouldRecommendSeal(nearPass, true, 2)) {
    errors.push('sealRecommend: 近期連續 2 次高標失敗應推薦修復封印');
  }
  if (!shouldRecommendSeal(lowTotal, true, 0) || !shouldRecommendSeal(lowSkill, true, 0)) {
    errors.push('sealRecommend: 總分 <=32 或任項 <=6/10 應推薦修復封印');
  }
  if (shouldRecommendSeal(lowTotal, false, 5)) {
    errors.push('sealRecommend: 普通 24 題試煉不應觸發高標導流封印');
  }
  return errors;
}

export function checkWeaponShardExchange(): string[] {
  const errors: string[] = [];
  if (WISH_TO_WEAPON_SHARD_RATE !== 1) {
    errors.push(`weaponShardExchange: 預設匯率應為 1:1（目前 ${WISH_TO_WEAPON_SHARD_RATE}）`);
  }
  const f1 = wishForNextWeaponLevel(0, 2, 10);
  if (f1.need !== 3 || !f1.canFill) {
    errors.push(`weaponShardExchange: Lv0 缺 3 片且有 10 願望應可補足（目前 ${JSON.stringify(f1)}）`);
  }
  const fMax = wishForNextWeaponLevel(WEAPON_MAX_LEVEL, 0, 99);
  if (fMax.need !== 0 || fMax.canFill) {
    errors.push('weaponShardExchange: 滿級專武不可提示補足');
  }
  const fShort = wishForNextWeaponLevel(0, 0, 2);
  if (fShort.need !== 5 || fShort.canFill) {
    errors.push('weaponShardExchange: 願望碎片不足時 canFill 必須為 false');
  }
  return errors;
}

export function checkListeningInvariants(input: {
  questionSets: Record<string, Question[]>;
  speechTs: string;
  quizRunnerTsx: string;
}): string[] {
  const errors: string[] = [];

  // 1) AST 檢查 speech.ts：禁止寫死 5500ms 看門狗，並驗證 playing/lastActivityAt 看門狗與受 playing!==u 保護的 not-allowed 條件重置
  const speechSf = ts.createSourceFile('src/game/speech.ts', input.speechTs, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let hasHardcoded5500Watchdog = false;
  let hasDynamicWatchdogIf = false;
  let hasGuardedNotAllowedReset = false;

  const mentionsIdentifier = (n: ts.Node, name: string): boolean => {
    let found = false;
    walkAst(n, c => {
      if (ts.isIdentifier(c) && c.text === name) found = true;
    });
    return found;
  };

  const isAlwaysFalse = (n: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(n)) return isAlwaysFalse(n.expression);
    if (
      n.kind === ts.SyntaxKind.FalseKeyword ||
      n.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isIdentifier(n) && n.text === 'undefined') ||
      (ts.isNumericLiteral(n) && Number(n.text) === 0) ||
      (ts.isStringLiteral(n) && n.text === '')
    ) {
      return true;
    }
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken && n.operand.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return isAlwaysFalse(n.left) || isAlwaysFalse(n.right);
    }
    return false;
  };

  const hasGtWatchdog = (n: ts.Node): boolean => {
    if (ts.isParenthesizedExpression(n)) return hasGtWatchdog(n.expression);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return hasGtWatchdog(n.left) || hasGtWatchdog(n.right);
    }
    return (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.GreaterThanToken &&
      ts.isIdentifier(n.right) &&
      n.right.text === 'watchdogMs'
    );
  };

  const isPlayingNotU = (n: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(n)) return isPlayingNotU(n.expression);
    return (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      ((n.left.getText(speechSf) === 'playing' && n.right.getText(speechSf) === 'u') ||
        (n.left.getText(speechSf) === 'u' && n.right.getText(speechSf) === 'playing'))
    );
  };

  const isDoneOrPlayingNotU = (n: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(n)) return isDoneOrPlayingNotU(n.expression);
    if (!ts.isBinaryExpression(n) || n.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return false;
    const isDone = (e: ts.Expression) => (ts.isParenthesizedExpression(e) ? e.expression : e).getText(speechSf) === 'done';
    return (isDone(n.left) && isPlayingNotU(n.right)) || (isPlayingNotU(n.left) && isDone(n.right));
  };

  const returnsEarly = (stmt: ts.Statement): boolean => {
    if (ts.isReturnStatement(stmt)) return true;
    if (ts.isBlock(stmt)) return stmt.statements.length > 0 && ts.isReturnStatement(stmt.statements[0]);
    return false;
  };

  const isLastRequestReset = (stmt: ts.Statement): boolean => {
    const check = (s: ts.Statement): boolean => {
      if (ts.isBlock(s)) return s.statements.some(check);
      if (!ts.isExpressionStatement(s)) return false;
      const e = s.expression;
      if (!ts.isBinaryExpression(e) || e.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
      if (e.left.getText(speechSf) !== 'lastRequest') return false;
      if (!ts.isObjectLiteralExpression(e.right)) return false;
      let emptyKey = false;
      let zeroAt = false;
      for (const p of e.right.properties) {
        if (!ts.isPropertyAssignment(p)) continue;
        const name = p.name.getText(speechSf);
        if (name === 'key' && ts.isStringLiteral(p.initializer) && p.initializer.text === '') emptyKey = true;
        if (name === 'at' && ts.isNumericLiteral(p.initializer) && Number(p.initializer.text) === 0) zeroAt = true;
      }
      return emptyKey && zeroAt;
    };
    return check(stmt);
  };

  // 只檢查 speak() 頂層陳述（避免被包在 if (false) 內）與 u.onerror 頂層結構
  const isPlayingAndGtWatchdog = (expr: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(expr)) return isPlayingAndGtWatchdog(expr.expression);
    if (isAlwaysFalse(expr)) return false;
    if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return false;
    const isPlaying = (e: ts.Expression) => (ts.isParenthesizedExpression(e) ? e.expression : e).getText(speechSf) === 'playing';
    return (isPlaying(expr.left) && hasGtWatchdog(expr.right)) || (hasGtWatchdog(expr.left) && isPlaying(expr.right));
  };

  walkAst(speechSf, node => {
    if (ts.isIfStatement(node)) {
      const exprText = node.expression.getText(speechSf);
      if (ts.isBinaryExpression(node.expression) && exprText.includes('lastPlayStart') && /\b5500\b/.test(exprText)) {
        hasHardcoded5500Watchdog = true;
      }
    }
    if (
      ts.isFunctionDeclaration(node) &&
      node.name?.text === 'speak' &&
      node.body
    ) {
      for (const stmt of node.body.statements) {
        if (ts.isReturnStatement(stmt)) break;
        if (ts.isIfStatement(stmt) && isPlayingAndGtWatchdog(stmt.expression)) {
          hasDynamicWatchdogIf = true;
        }
      }
    }
    if (
      ts.isBinaryExpression(node) &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'onerror' &&
      ts.isArrowFunction(node.right) &&
      ts.isBlock(node.right.body)
    ) {
      const stmts = node.right.body.statements;
      const first = stmts[0];
      const hasFirstGuard =
        !!first &&
        ts.isIfStatement(first) &&
        isDoneOrPlayingNotU(first.expression) &&
        returnsEarly(first.thenStatement);

      let hasKeyedReset = false;
      for (let i = 1; i < stmts.length; i++) {
        const s = stmts[i];
        if (ts.isReturnStatement(s)) break;
        if (!ts.isIfStatement(s) || isAlwaysFalse(s.expression)) continue;
        if (!s.expression.getText(speechSf).includes('not-allowed')) continue;
        const innerStmts = ts.isBlock(s.thenStatement) ? s.thenStatement.statements : [s.thenStatement];
        for (const sub of innerStmts) {
          if (ts.isReturnStatement(sub)) break;
          if (!ts.isIfStatement(sub) || isAlwaysFalse(sub.expression)) continue;
          const cond = sub.expression;
          if (
            ts.isBinaryExpression(cond) &&
            cond.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
            cond.left.getText(speechSf) === 'lastRequest.key' &&
            cond.right.getText(speechSf) === 'r.key' &&
            isLastRequestReset(sub.thenStatement)
          ) {
            hasKeyedReset = true;
          }
        }
      }
      if (hasFirstGuard && hasKeyedReset) hasGuardedNotAllowedReset = true;
    }
  });
  if (hasHardcoded5500Watchdog || !hasDynamicWatchdogIf) {
    errors.push('listening(speech.ts): speak() 頂層必須以 playing && ... > watchdogMs（動態估計時長）作為有效看門狗條件，不可寫死 5500ms 或停用');
  }
  if (!hasGuardedNotAllowedReset) {
    errors.push('listening(speech.ts): u.onerror 首行必須檢查 if (done || playing !== u) return，並僅在 lastRequest.key === r.key 時以 { key: \'\', at: 0 } 重置去重鍵');
  }

  // 2) AST 檢查 QuizRunner.tsx：只檢查 useEffect 頂層可達陳述（不進入嵌套箭頭函式／按鍵監聽），遇 return 立即中止
  const qrSf = ts.createSourceFile('src/components/QuizRunner.tsx', input.quizRunnerTsx, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasUnconditionalListeningAutoPlay = false;
  let hasAutoSpeakGate = false;

  const isDirectRequestAudioCall = (stmt: ts.Statement): boolean => {
    if (ts.isBlock(stmt)) {
      for (const s of stmt.statements) {
        if (ts.isReturnStatement(s)) return false;
        if (isDirectRequestAudioCall(s)) return true;
      }
      return false;
    }
    return (
      ts.isExpressionStatement(stmt) &&
      ts.isCallExpression(stmt.expression) &&
      ts.isIdentifier(stmt.expression.expression) &&
      stmt.expression.expression.text === 'requestAudio'
    );
  };

  walkAst(qrSf, node => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'useEffect' &&
      node.arguments[0] &&
      ts.isArrowFunction(node.arguments[0]) &&
      ts.isBlock(node.arguments[0].body)
    ) {
      for (const stmt of node.arguments[0].body.statements) {
        if (ts.isReturnStatement(stmt)) break;
        if (!ts.isIfStatement(stmt)) continue;
        const cond = stmt.expression;
        if (isAlwaysFalse(cond)) continue;
        const isListeningExact = (ts.isParenthesizedExpression(cond) ? cond.expression : cond).getText(qrSf) === 'listeningQ';
        if (mentionsIdentifier(cond, 'listeningQ') && mentionsIdentifier(cond, 'autoSpeak')) {
          hasAutoSpeakGate = true;
          continue;
        }
        if (isListeningExact && isDirectRequestAudioCall(stmt.thenStatement)) {
          hasUnconditionalListeningAutoPlay = true;
        }
      }
    }
  });
  if (hasAutoSpeakGate || !hasUnconditionalListeningAutoPlay) {
    errors.push('listening(QuizRunner.tsx): 必須在 useEffect 中於 listeningQ 條件下直接呼叫 requestAudio()，且不可受 autoSpeak 限制');
  }

  // 3) 動態給時與敵人行動條縮放不變量
  const shortListen: Question = {
    type: 'choice',
    skill: 'listening',
    desc: 'Listen and choose.',
    speak: 'Good morning.',
    ans: 'A',
    options: ['A. 早安', 'B. 晚安', 'C. 謝謝', 'D. 再見'],
  };
  const longListenWords = Array.from({ length: 43 }, (_, i) => `word${i}`).join(' ');
  const longListen: Question = {
    type: 'choice',
    skill: 'listening',
    desc: 'Listen carefully.',
    speak: `${longListenWords}.`,
    ans: 'A',
    options: ['A. option one', 'B. option two', 'C. option three', 'D. option four'],
  };
  if (listeningBaseLimit(shortListen) < NORMAL_READING_MIN_MS) {
    errors.push(`listening(golden.ts): 短聽力題基礎給時不可低於 ${NORMAL_READING_MIN_MS}ms`);
  }
  const longMs = listeningBaseLimit(longListen);
  if (longMs < 40_000 || readingBaseLimit(longListen, 'normal') !== longMs) {
    errors.push(`listening(golden.ts): 43 詞長聽力題必須動態放寬給時至 >= 40000ms（目前 ${longMs}ms）`);
  }
  if (readingGaugeScale(shortListen, 'normal') !== 1) {
    errors.push('listening(golden.ts): 短聽力題敵人行動條倍率應維持 1');
  }
  const longGauge = readingGaugeScale(longListen, 'normal');
  if (!(longGauge > 0 && longGauge < 1)) {
    errors.push(`listening(golden.ts): 長聽力題必須同步放緩敵人行動條（目前 ${longGauge}）`);
  }

  // 4) 全題庫聽力題靜態健檢（涵蓋 r-pre、r0..r8、diag、generated）
  for (const [source, list] of Object.entries(input.questionSets)) {
    list.forEach((q, idx) => {
      if (questionSkill(q) !== 'listening') return;
      const sp = (q.speak ?? '').trim();
      if (/[\u4E00-\u9FFF]/.test(sp)) {
        errors.push(`listening(${source}#${idx}): 聽力題 speak 不可包含中文 -> ${sp.slice(0, 40)}`);
      }
      if (!sp || !/[A-Za-z]/.test(sp)) {
        errors.push(`listening(${source}#${idx}): 聽力題缺少有效英文 speak 音訊文本`);
        return;
      }
      if (/_{2,}|\bTODO\b|\bTBD\b|\{\{/.test(sp)) {
        errors.push(`listening(${source}#${idx}): 聽力題 speak 含佔位符 -> ${sp.slice(0, 40)}`);
      }
      if (q.type === 'choice' && (!q.options || q.options.length < 2 || q.options.some(o => !o.trim()))) {
        errors.push(`listening(${source}#${idx}): 聽力選擇題缺少有效選項`);
      }
    });
  }

  return errors;
}

export function checkMarkdownCharts(filePath: string, content: string): string[] {
  const errors: string[] = [];
  const blockRe = /```mermaid\s*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(content)) !== null) {
    const body = match[1];
    if (!/\bxychart-beta\b/.test(body)) continue;
    const line = content.slice(0, match.index).split(/\r?\n/).length;
    const hasNamedSeries = /^\s*(?:line|bar)\s+["']/m.test(body);
    const hasXAxisTitle = /^\s*x-axis\s+["']/m.test(body);
    const hasCjkXAxis = /^\s*x-axis\s[^\n]*[\u4E00-\u9FFF]/m.test(body);
    if (hasNamedSeries || hasXAxisTitle || hasCjkXAxis) {
      errors.push(`${filePath}:${line}: 專案預覽器相容性限制：Mermaid xychart-beta 含具名系列、座標標題或中文 x-axis 時可能渲染成空白圖表，請改用已檢視的 PNG 圖表`);
    }
  }
  return errors;
}

// 經 100 位基準 + solA/solB/solC 各 30 位擬人模擬與 Codex 01a28fea 校準之不變量：
// 1) gentlePace 給時倍率 × 行動條倍率必須 < 1（防滿額等待受擊反升之 1.08× 陷阱）
// 2) gentlePace 嚴禁影響黃金之路與技能挑戰模式
// 3) 弱點遠征單次獎勵必須嚴守防刷敗上限（gold <= 450, ore <= 1）
export function checkGentlePaceAndExpedition(wiring?: { battleStoreTs: string; saveStoreTs: string }): string[] {
  const errors: string[] = [];
  if (!(GENTLE_PACE_TIME_MULT > 1 && GENTLE_PACE_GAUGE_MULT > 0 && GENTLE_PACE_GAUGE_MULT < 1)) {
    errors.push(`gentlePace: 倍率範圍異常（time=${GENTLE_PACE_TIME_MULT}, gauge=${GENTLE_PACE_GAUGE_MULT}）`);
  }
  const product = GENTLE_PACE_TIME_MULT * GENTLE_PACE_GAUGE_MULT;
  if (!(product < 1)) {
    errors.push(`gentlePace: 給時×行動條乘積必須 < 1（目前 ${product.toFixed(3)}），否則滿額等待受擊期望反會上升`);
  }
  if (applyGentlePaceLimit(25_000, true, 'golden') !== 25_000 || applyGentlePaceLimit(25_000, true, 'skill') !== 25_000) {
    errors.push('gentlePace: 不可影響黃金之路或技能挑戰計時');
  }
  if (applyGentlePaceGauge(1, true, 'golden') !== 1 || applyGentlePaceGauge(1, true, 'skill') !== 1) {
    errors.push('gentlePace: 不可影響黃金之路或技能挑戰行動條');
  }
  if (applyGentlePaceLimit(25_000, false, 'normal') !== 25_000 || applyGentlePaceGauge(1, false, 'normal') !== 1) {
    errors.push('gentlePace: 預設關閉時不可改變主線數值');
  }
  const maxRw = rescueRewardFor(EXPEDITION_SIZE);
  const negRw = rescueRewardFor(-5);
  if (maxRw.gold > EXPEDITION_REWARD_GOLD_CAP || maxRw.ore > EXPEDITION_REWARD_ORE_CAP || EXPEDITION_REWARD_GOLD_CAP > 450 || EXPEDITION_REWARD_ORE_CAP > 1) {
    errors.push(`expedition: 弱點遠征獎勵不可超過防刷敗上限（目前 ${JSON.stringify(maxRw)}）`);
  }
  if (negRw.gold < 0 || negRw.ore < 0) {
    errors.push('expedition: 負答對數不可產生異常獎勵');
  }
  if (wiring) {
    if (!wiring.battleStoreTs.includes('applyGentlePaceLimit(') || !wiring.battleStoreTs.includes('applyGentlePaceGauge(')) {
      errors.push('gentlePace(battleStore.ts): 必須實際呼叫 applyGentlePaceLimit() 與 applyGentlePaceGauge()');
    }
    if (!/expeditionRewards:\s*s\.expeditionRewards/.test(wiring.saveStoreTs)) {
      errors.push('expedition(saveStore.ts): partialize 必須持久化 expeditionRewards');
    }
    if (/expeditionRewards\??\.keys[\s\S]{0,120}\.slice\(/.test(wiring.saveStoreTs)) {
      errors.push('expedition(saveStore.ts): migrateSave 不可截斷 expeditionRewards.keys，否則重載後可重領獎勵');
    }
    if (!/keys\.includes\(cleanKey\)/.test(wiring.saveStoreTs) || !/Math\.min\(450,/.test(wiring.saveStoreTs) || !/Math\.min\(1,/.test(wiring.saveStoreTs)) {
      errors.push('expedition(saveStore.ts): claimExpeditionReward 必須保留當日去重與 gold<=450 / ore<=1 發獎上限');
    }
    if (!/gentlePace:\s*migrated\.settings\.gentlePace\s*===\s*true/.test(wiring.saveStoreTs)) {
      errors.push('gentlePace(saveStore.ts): migrateSave 必須將 gentlePace 嚴格清洗為 boolean（防損壞字串 "false" 誤開）');
    }
  }
  return errors;
}

// 2026-12-23 Codex 敵意深入抓 Bug 複查（01a29ed3）後永久防護：
// 1) 所有文案含「全隊生命」的專武必須標記 teamHp: true（避免僅持有者吃到）
// 2) party.ts 英雄暴擊率必須加計 mods.crit；GrowthModal.tsx 必須傳入 weapons: sv.weapons
// 3) battleStore.ts M05 chooseModSkill 換題必須重算 freshTimer
// 4) knowledge.ts 文法 items 必須去重後再截斷（防重複答對把另一題擠掉）
// 5) saveStore.ts migrateSave 必須清洗 strictTrials/trueName 並對 levelProgress/bestStage 取整
export function checkWeaponAndStateInvariants(files: {
  partyTs: string;
  growthModalTsx: string;
  battleStoreTs: string;
  knowledgeTs: string;
  saveStoreTs: string;
  storyCss?: string;
}): string[] {
  const errors: string[] = [];
  for (const w of ALL_WEAPONS) {
    if (w.passiveDesc.includes('全隊生命') && !w.teamHp) {
      errors.push(`weapons.ts(${w.id}): 文案宣稱「全隊生命」但缺少 teamHp: true`);
    }
  }
  if (!/crit:\s*\(*hs\.crit\)*\s*\+\s*\(*mods\.crit\)*|crit:\s*\(*mods\.crit\)*\s*\+\s*\(*hs\.crit\)*/.test(files.partyTs)) {
    errors.push('party.ts: 英雄 buildMember 必須加計專武 mods.crit');
  }
  if (!/weapons:\s*sv\.weapons/.test(files.growthModalTsx)) {
    errors.push('GrowthModal.tsx: buildMember 必須傳入 weapons: sv.weapons，避免面板與實戰數值不一致');
  }
  const chooseStart = files.battleStoreTs.indexOf('chooseModSkill: (skill) =>');
  const chooseEnd = files.battleStoreTs.indexOf('requestSkill: (memberIdx) =>', chooseStart);
  const chooseBlock = chooseStart >= 0 && chooseEnd > chooseStart ? files.battleStoreTs.slice(chooseStart, chooseEnd) : '';
  if (!chooseBlock.includes('freshTimer(')) {
    errors.push('battleStore.ts: chooseModSkill 換題必須呼叫 freshTimer() 重設新題計時');
  }
  if (!/filter\(k => k !== nextItem\)/.test(files.knowledgeTs)) {
    errors.push('knowledge.ts: updateKnowledge 的文法 items 必須先去重再截斷');
  }
  if (!/migrated\.levelProgress\s*=\s*intCounts\(/.test(files.saveStoreTs) || !/migrated\.bestStage\s*=\s*intCounts\(/.test(files.saveStoreTs)) {
    errors.push('saveStore.ts: migrateSave 必須以 intCounts 清洗 levelProgress 與 bestStage');
  }
  if (!/migrated\.strictTrials\s*=\s*Object\.fromEntries\(/.test(files.saveStoreTs) || !/migrated\.trueName\s*=\s*Object\.fromEntries\(/.test(files.saveStoreTs)) {
    errors.push('saveStore.ts: migrateSave 必須清洗 strictTrials 與 trueName 動態陣列內容');
  }
  if (files.storyCss) {
    const scrollBlock = files.storyCss.match(/\.story-tabs-scroll\s*\{([^}]*)\}/)?.[1] ?? '';
    const btnBlock = files.storyCss.match(/\.story-tab-btn\s*\{([^}]*)\}/)?.[1] ?? '';
    if (!/(?:^|;|\s)flex:\s*0\s+0\s+auto\s*(?:;|$)|(?:^|;|\s)flex-shrink:\s*0(?:\.0+)?\s*(?:;|$)/.test(scrollBlock)) {
      errors.push('03-modes-story.css: .story-tabs-scroll 必須設定 flex: 0 0 auto 或 flex-shrink: 0（防被壓扁至 12px）');
    }
    if (!/min-height:\s*44px/.test(btnBlock)) {
      errors.push('03-modes-story.css: .story-tab-btn 必須設定 min-height: 44px');
    }
  }
  return errors;
}

// 2026-12-23 隊伍與英雄重設計＋冒險任務按鈕溢字永久防護（CSS 完整級聯＋AST 結構判定）：
// 1) .modal-body 直接子元素最終有效 flex-shrink 必為 0（根治雙行按鈕文字爆框）
// 2) .shard-quiz-btn 最終有效 flex-shrink 必為 0（拒收 0.5 等非零小數）且 white-space 必為 normal
// 3) .slot-num 最終有效 position 不可為 absolute（防編號壓字）；.party-slot 最終有效 overflow 不可為 hidden（防裁掉 StarBadge tooltip）
// 4) .hero-detail-aside .hd-weapon-anticipation 最終有效 grid-column 必為 1 / -1（防專武爆框）
// 5) HeroModal 必保留 .hero-workspace/.hero-detail-aside 雙欄結構，且手機詳情 <Modal> 必為父 <Modal> 平級兄弟（禁嵌套繼承 inert）
function lastCssDeclFor(css: string, matchSelector: (sel: string) => boolean, prop: string): string | null {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const propRe = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;!}]+)(\\s*!\\s*important)?`, 'gi');
  let winner: { value: string; rank: [number, number, number, number, number] } | null = null;
  let order = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const matching = m[1].split(',').map(s => s.trim()).filter(s => s && matchSelector(s));
    if (matching.length === 0) continue;
    let bestSpec: [number, number, number] = [0, 0, 0];
    for (const sel of matching) {
      const sp = cssSelectorSpecificity(sel);
      if (
        sp[0] > bestSpec[0] ||
        (sp[0] === bestSpec[0] && sp[1] > bestSpec[1]) ||
        (sp[0] === bestSpec[0] && sp[1] === bestSpec[1] && sp[2] > bestSpec[2])
      ) {
        bestSpec = sp;
      }
    }
    propRe.lastIndex = 0;
    let dm: RegExpExecArray | null;
    while ((dm = propRe.exec(m[2])) !== null) {
      order++;
      const imp = dm[2] ? 1 : 0;
      const rank: [number, number, number, number, number] = [imp, bestSpec[0], bestSpec[1], bestSpec[2], order];
      const firstDiff = winner ? rank.findIndex((rv, ri) => rv !== winner!.rank[ri]) : -1;
      if (!winner || (firstDiff >= 0 && rank[firstDiff] > winner.rank[firstDiff])) {
        winner = { value: dm[1].trim().toLowerCase(), rank };
      }
    }
  }
  return winner?.value ?? null;
}

function effectiveFlexShrink(css: string, matchSelector: (sel: string) => boolean): string | null {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const propRe = /(?:^|;)\s*(flex-shrink|flex)\s*:\s*([^;!}]+)(\s*!\s*important)?/gi;
  let winner: { value: string; rank: [number, number, number, number, number] } | null = null;
  let order = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const matching = m[1].split(',').map(s => s.trim()).filter(s => s && matchSelector(s));
    if (matching.length === 0) continue;
    let bestSpec: [number, number, number] = [0, 0, 0];
    for (const sel of matching) {
      const sp = cssSelectorSpecificity(sel);
      if (
        sp[0] > bestSpec[0] ||
        (sp[0] === bestSpec[0] && sp[1] > bestSpec[1]) ||
        (sp[0] === bestSpec[0] && sp[1] === bestSpec[1] && sp[2] > bestSpec[2])
      ) {
        bestSpec = sp;
      }
    }
    propRe.lastIndex = 0;
    let dm: RegExpExecArray | null;
    while ((dm = propRe.exec(m[2])) !== null) {
      order++;
      const prop = dm[1].toLowerCase();
      const raw = dm[2].trim().toLowerCase();
      let val: string;
      if (prop === 'flex-shrink') {
        val = raw;
      } else {
        const parts = raw.split(/\s+/);
        if (parts.length >= 2) val = parts[1];
        else if (raw === 'none') val = '0';
        else val = '1'; // 單值如 flex: 1 或 flex: auto 皆預設 shrink=1
      }
      const imp = dm[3] ? 1 : 0;
      const rank: [number, number, number, number, number] = [imp, bestSpec[0], bestSpec[1], bestSpec[2], order];
      const firstDiff = winner ? rank.findIndex((rv, ri) => rv !== winner!.rank[ri]) : -1;
      if (!winner || (firstDiff >= 0 && rank[firstDiff] > winner.rank[firstDiff])) {
        winner = { value: val, rank };
      }
    }
  }
  return winner?.value ?? null;
}

function selectorMatchesLeaf(sel: string, className: string): boolean {
  const leaf = sel.trim().split(/[\s>+~]+/).pop() ?? '';
  const clsRe = new RegExp(`\\.${className}(?=$|[.:\\[])`);
  return clsRe.test(leaf);
}

function isBaseLeafSelector(sel: string, className: string): boolean {
  const leaf = sel.trim().split(/[\s>+~]+/).pop() ?? '';
  return leaf === `.${className}`;
}

function anyStateSelectorViolates(
  css: string,
  className: string,
  prop: string,
  isBad: (val: string) => boolean,
): string | null {
  // 1) 檢查純基礎選擇器（無額外狀態/屬性）之最終級聯贏家
  const baseVal = lastCssDeclFor(css, sel => isBaseLeafSelector(sel, className), prop);
  if (baseVal && isBad(baseVal)) return `${className}: ${baseVal}`;
  // 2) 針對每個含額外狀態/屬性的複合選擇器各自取贏家，避免局部覆寫掩蓋基礎或別的狀態
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const distinctLeaves = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    for (const rawSel of m[1].split(',')) {
      const sel = rawSel.trim();
      if (!selectorMatchesLeaf(sel, className) || isBaseLeafSelector(sel, className)) continue;
      distinctLeaves.add(sel);
    }
  }
  for (const targetSel of distinctLeaves) {
    const val = lastCssDeclFor(css, sel => sel === targetSel, prop);
    if (val && isBad(val)) return `${targetSel}: ${val}`;
  }
  return null;
}

export function checkHeroAndModalStackInvariants(files: {
  coreUiCss: string;
  storyCss: string;
  heroModalTsx: string;
}): string[] {
  const errors: string[] = [];

  const modalShrink = effectiveFlexShrink(
    files.coreUiCss,
    sel => /^\.modal-body\s*>\s*:not\(\.hero-modal-layout\)/.test(sel),
  );
  if (modalShrink !== '0') {
    errors.push(`02-core-ui.css: .modal-body 直接子元素最終有效 flex-shrink 必須為 0（目前 ${modalShrink ?? '未宣告'}）`);
  }

  const shardShrink = effectiveFlexShrink(files.storyCss, sel => selectorMatchesLeaf(sel, 'shard-quiz-btn'));
  const shardWrap = lastCssDeclFor(files.storyCss, sel => selectorMatchesLeaf(sel, 'shard-quiz-btn'), 'white-space');
  if (shardShrink !== '0' || shardWrap !== 'normal') {
    errors.push(`03-modes-story.css: .shard-quiz-btn 必須設定 flex-shrink: 0 與 white-space: normal（目前 shrink=${shardShrink ?? '未宣告'}, white-space=${shardWrap ?? '未宣告'}）`);
  }

  const badSlotPos = anyStateSelectorViolates(files.coreUiCss, 'slot-num', 'position', v => v === 'absolute' || v === 'fixed');
  if (badSlotPos) {
    errors.push(`02-core-ui.css: .slot-num 不可使用 position: ${badSlotPos}（避免槽位編號壓住角色與名字）`);
  }

  const badPartyOverflow = anyStateSelectorViolates(files.coreUiCss, 'party-slot', 'overflow', v => v === 'hidden' || v === 'clip');
  if (badPartyOverflow) {
    errors.push(`02-core-ui.css: .party-slot 不可使用 overflow: ${badPartyOverflow}（會裁掉 StarBadge 的碎片提示 tooltip）`);
  }

  const weaponGridCol = lastCssDeclFor(
    files.coreUiCss,
    sel => /\.hero-detail-aside\s+\.hd-weapon-anticipation$/.test(sel),
    'grid-column',
  );
  if (!weaponGridCol || !/^1\s*\/\s*-1$/.test(weaponGridCol)) {
    errors.push(`02-core-ui.css: .hero-detail-aside .hd-weapon-anticipation 最終有效 grid-column 必須為 1 / -1（目前 ${weaponGridCol ?? '未宣告'}）`);
  }

  if (!files.heroModalTsx.includes('hero-workspace') || !files.heroModalTsx.includes('hero-detail-aside')) {
    errors.push('HeroModal.tsx: 必須保留 .hero-workspace 與 .hero-detail-aside 雙欄結構（防退回四層夾擠）');
  }

  // AST 檢查：手機詳情 <Modal> 必須存在，且不可是父 <Modal> 的 JSX 後代（防祖先 inert/aria-hidden 鎖死）
  const sf = parseTsSource('HeroModal.tsx', files.heroModalTsx);
  const topModals: ts.JsxElement[] = [];
  let nestedModal = false;
  const walkModals = (node: ts.Node, depth: number) => {
    const isModalEl = ts.isJsxElement(node) && ts.isIdentifier(node.openingElement.tagName) && node.openingElement.tagName.text === 'Modal';
    if (isModalEl) {
      if (depth > 0) nestedModal = true;
      else topModals.push(node as ts.JsxElement);
      ts.forEachChild(node, child => walkModals(child, depth + 1));
      return;
    }
    ts.forEachChild(node, child => walkModals(child, depth));
  };
  walkModals(sf, 0);
  if (nestedModal) {
    errors.push('HeroModal.tsx: 不可將手機詳情 <Modal> 嵌套在父 <Modal> 內部（會繼承父層 backdrop 的 inert 與 aria-hidden）');
  }
  if (topModals.length < 2) {
    errors.push(`HeroModal.tsx: 必須存在兩個平級 <Modal>（主隊伍視窗＋手機詳情視窗，目前偵測到 ${topModals.length} 個）`);
  }
  return errors;
}

// 2026-12-23 全站 71 屏手機巡檢（375x812 + 360x640）永久防護：
// 1) 矮手機 (max-height: 700px) 地圖必須允許捲動並留白避開固定底欄
// 2) 手機轉職樹必須直向卡片流＋禁止節點換行成 13px 直排柱子
// 3) 英雄詳情內可點擊 StarBadge（非 compact）觸控高度必須 >= 44px
// 4) ShopModal 切換分頁必須呼叫 resetModalScroll 歸頂，避免頂部金幣/按鈕停在半截
export function checkMobileViewportInvariants(files: {
  layoutCss: string;
  storyCss: string;
  shopModalTsx: string;
}): string[] {
  const errors: string[] = [];
  const layoutClean = files.layoutCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const storyClean = files.storyCss.replace(/\/\*[\s\S]*?\*\//g, '');

  const shortPhoneBlock = layoutClean.match(/@media\s*\(max-width:\s*560px\)\s*and\s*\(max-height:\s*700px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  if (!shortPhoneBlock || !/height\s*:\s*auto/.test(shortPhoneBlock) || !/padding-bottom\s*:/.test(shortPhoneBlock)) {
    errors.push('04-layout-c8.css: 矮手機 (max-width: 560px and max-height: 700px) 地圖必須設 height: auto 並留 padding-bottom 避開底欄');
  }

  const treeBlocks = [...storyClean.matchAll(/@media\s*\(max-width:\s*640px\)\s*\{([\s\S]*?)\n\}/g)].map(m => m[1]);
  const hasMobileTree = treeBlocks.some(b =>
    /\.tree-branch\s*\{[^}]*flex-direction\s*:\s*column/.test(b) &&
    /\.tree-node\s*\{[^}]*white-space\s*:\s*nowrap/.test(b),
  );
  if (!hasMobileTree) {
    errors.push('03-modes-story.css: 手機 @media (max-width: 640px) 轉職樹必須改為直向卡片流且 .tree-node 設 white-space: nowrap');
  }

  const detailStar = lastCssDeclFor(
    files.storyCss,
    sel => sel.includes('.hero-detail') && sel.includes('.star-badge:not(.is-compact)'),
    'min-height',
  );
  if (!detailStar || parseFloat(detailStar) < 44) {
    errors.push(`03-modes-story.css: .hero-detail .star-badge:not(.is-compact) 必須設 min-height >= 44px（目前 ${detailStar ?? '未宣告'}）`);
  }

  const resetCalls = (files.shopModalTsx.match(/resetModalScroll\(/g) ?? []).length;
  if (resetCalls < 5) {
    errors.push(`ShopModal.tsx: 所有主/子分頁切換應呼叫 resetModalScroll() 歸頂（目前僅偵測到 ${resetCalls} 處）`);
  }
  return errors;
}

// 2026-12-23 九區永久升級（方案 B）＋戰鬥視覺主體性三層升級永久防護（AST＋CSS 級聯判定）：
// 1) saveStore.ts buyUpgrade 必須呼叫 regionUpgradeCap() 並以 if (... >= cap) return 提前擋下
// 2) MainScene.ts bossIntro 停留+淡出總時長 <= 500ms、playSpotlight 暗幕不可使用 fillAlpha=0、SHUTDOWN 必呼叫 clearSpotlight()
// 3) BattleBeamOverlay.tsx JSX .beam-overlay 必有真實 aria-hidden="true"；CSS 最後一條 .beam-overlay pointer-events 必為 none
// 4) DOM/UI 檔不可靜態或動態 import phaser / fx(.ts|.js)
function parseTsSource(fileName: string, src: string): ts.SourceFile {
  return ts.createSourceFile(
    fileName,
    src,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function evalConstMs(node: ts.Expression | undefined): number | null {
  if (!node) return null;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isParenthesizedExpression(node)) return evalConstMs(node.expression);
  if (ts.isPrefixUnaryExpression(node)) {
    const inner = evalConstMs(node.operand);
    if (inner === null) return null;
    if (node.operator === ts.SyntaxKind.PlusToken) return inner;
    if (node.operator === ts.SyntaxKind.MinusToken) return -inner;
    return null;
  }
  if (ts.isBinaryExpression(node)) {
    const left = evalConstMs(node.left);
    const right = evalConstMs(node.right);
    if (left === null || right === null) return null;
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken: return left + right;
      case ts.SyntaxKind.MinusToken: return left - right;
      case ts.SyntaxKind.AsteriskToken: return left * right;
      case ts.SyntaxKind.SlashToken: return right === 0 ? null : left / right;
      default: return null;
    }
  }
  return null;
}

function isForbiddenDomModule(spec: string): boolean {
  return spec === 'phaser' || /(?:^|\/)fx(?:\.[tj]sx?)?$/.test(spec);
}

function hasReturnStatement(stmt: ts.Statement): boolean {
  if (ts.isReturnStatement(stmt)) return true;
  if (ts.isBlock(stmt)) return stmt.statements.some(hasReturnStatement);
  return false;
}

function cssSelectorSpecificity(selector: string): [number, number, number] {
  const cleaned = selector.replace(/:not\(([^)]*)\)/g, ' $1 ').replace(/"[^"]*"|'[^']*'/g, '');
  const ids = (cleaned.match(/#[a-zA-Z0-9_-]+/g) ?? []).length;
  const classes = (cleaned.match(/\.[a-zA-Z0-9_-]+/g) ?? []).length;
  const attrs = (cleaned.match(/\[[^\]]+\]/g) ?? []).length;
  const pseudoClasses = (cleaned.match(/(?<!:):[a-zA-Z-]+(?:\([^)]*\))?/g) ?? []).length;
  const pseudoEls = (cleaned.match(/::[a-zA-Z-]+/g) ?? []).length;
  const stripped = cleaned
    .replace(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]|::?[a-zA-Z-]+(?:\([^)]*\))?/g, ' ')
    .replace(/[>+~*]/g, ' ');
  const tags = stripped.split(/\s+/).filter(t => /^[a-zA-Z][a-zA-Z0-9-]*$/.test(t)).length;
  return [ids, classes + attrs + pseudoClasses, tags + pseudoEls];
}

function lastBeamOverlayPointerEvents(css: string): string | null {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let winner: { value: string; rank: [number, number, number, number, number] } | null = null;
  let order = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const selectors = m[1].split(',').map(s => s.trim()).filter(Boolean);
    const matching = selectors.filter(sel => /(?:^|[\s>+~])\.beam-overlay(?:$|[\s.:>+~[])/.test(sel));
    if (matching.length === 0) continue;
    let bestSpec: [number, number, number] = [0, 0, 0];
    for (const sel of matching) {
      const sp = cssSelectorSpecificity(sel);
      if (
        sp[0] > bestSpec[0] ||
        (sp[0] === bestSpec[0] && sp[1] > bestSpec[1]) ||
        (sp[0] === bestSpec[0] && sp[1] === bestSpec[1] && sp[2] > bestSpec[2])
      ) {
        bestSpec = sp;
      }
    }
    const declRe = /pointer-events\s*:\s*([^;!}]+)(\s*!\s*important)?/gi;
    let dm: RegExpExecArray | null;
    while ((dm = declRe.exec(m[2])) !== null) {
      order++;
      const imp = dm[2] ? 1 : 0;
      const rank: [number, number, number, number, number] = [imp, bestSpec[0], bestSpec[1], bestSpec[2], order];
      const beats = !winner || rank.some((v, idx) => {
        if (v === winner!.rank[idx]) return false;
        return v > winner!.rank[idx];
      }) && rank.every((v, idx) => {
        const firstDiff = rank.findIndex((rv, ri) => rv !== winner!.rank[ri]);
        return idx !== firstDiff || v > winner!.rank[idx];
      });
      if (beats) winner = { value: dm[1].trim().toLowerCase(), rank };
    }
  }
  return winner?.value ?? null;
}

function exprIsLevel(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === 'level';
}

function exprIsCap(node: ts.Expression, capVar: string | null): boolean {
  if (capVar && ts.isIdentifier(node) && node.text === capVar) return true;
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'regionUpgradeCap') {
    return true;
  }
  return false;
}

function isStrictCapGuard(cond: ts.Expression, capVar: string | null): boolean {
  if (ts.isParenthesizedExpression(cond)) return isStrictCapGuard(cond.expression, capVar);
  if (ts.isBinaryExpression(cond)) {
    const op = cond.operatorToken.kind;
    if (op === ts.SyntaxKind.BarBarToken) {
      return isStrictCapGuard(cond.left, capVar) || isStrictCapGuard(cond.right, capVar);
    }
    if (op === ts.SyntaxKind.GreaterThanEqualsToken) {
      if (exprIsLevel(cond.left) && exprIsCap(cond.right, capVar)) return true;
    }
    if (op === ts.SyntaxKind.LessThanEqualsToken) {
      if (exprIsCap(cond.left, capVar) && exprIsLevel(cond.right)) return true;
    }
  }
  return false;
}

export function checkLongUpgradesAndBattleFx(files: {
  saveStoreTs: string;
  battleStoreTs?: string;
  mainSceneTs: string;
  battleHudTsx: string;
  beamOverlayTsx: string;
  battleBeamTs: string;
  surfaceCss: string;
}): string[] {
  const errors: string[] = [];

  // 1) saveStore.ts buyUpgrade 必須真的用 regionUpgradeCap 檢查上限並提前 return
  const saveSf = parseTsSource('saveStore.ts', files.saveStoreTs);
  let buyUpgradeBody: ts.Block | null = null;
  const findBuyUpgrade = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'buyUpgrade') {
      if ((ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) && ts.isBlock(node.initializer.body)) {
        buyUpgradeBody = node.initializer.body;
      }
    }
    ts.forEachChild(node, findBuyUpgrade);
  };
  findBuyUpgrade(saveSf);
  if (!buyUpgradeBody) {
    errors.push('saveStore.ts: 找不到 buyUpgrade 函式主體');
  } else {
    let capVar: string | null = null;
    let callsCap = false;
    let guardsCap = false;
    // 只接受 buyUpgrade 頂層 block 的宣告與條件早退（避免被包進 if (false) 或誤放 level > cap）
    for (const stmt of (buyUpgradeBody as ts.Block).statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name) && decl.initializer && ts.isCallExpression(decl.initializer)) {
            if (ts.isIdentifier(decl.initializer.expression) && decl.initializer.expression.text === 'regionUpgradeCap') {
              callsCap = true;
              capVar = decl.name.text;
            }
          }
        }
      } else if (ts.isIfStatement(stmt) && hasReturnStatement(stmt.thenStatement)) {
        if (isStrictCapGuard(stmt.expression, capVar)) {
          if (stmt.expression.getText(saveSf).includes('regionUpgradeCap(')) callsCap = true;
          guardsCap = true;
        }
      }
    }
    if (!callsCap || !guardsCap) {
      errors.push('saveStore.ts: buyUpgrade 必須在頂層呼叫 regionUpgradeCap() 並以 level >= cap 早退 return');
    }
  }

  // 2) MainScene.ts bossIntro 停留+淡出 <= 500ms、playSpotlight 不可 fillAlpha=0、SHUTDOWN 必清 spotlight
  const mainSf = parseTsSource('MainScene.ts', files.mainSceneTs);
  let bossIntroBody: ts.Block | null = null;
  let spotlightBody: ts.Block | null = null;
  let clearSpotlightBody: ts.Block | null = null;
  let bossBonusBody: ts.Block | null = null;
  let syncBody: ts.Block | null = null;
  let hasShutdownClear = false;
  let hasShutdownForceClear = false;
  const scanMain = (node: ts.Node) => {
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.body) {
      if (node.name.text === 'bossIntro') bossIntroBody = node.body;
      if (node.name.text === 'playSpotlight') spotlightBody = node.body;
      if (node.name.text === 'clearSpotlight') clearSpotlightBody = node.body;
      if (node.name.text === 'bossBonusHit') bossBonusBody = node.body;
      if (node.name.text === 'sync') syncBody = node.body;
    }
    if (ts.isCallExpression(node) && node.arguments.length >= 2) {
      const arg0 = node.arguments[0].getText(mainSf);
      const cb = node.arguments[1];
      if (arg0.includes('SHUTDOWN') && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) {
        const checkCall = (n: ts.Node) => {
          if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'clearSpotlight') {
            hasShutdownClear = true;
            if (n.arguments.length >= 1 && n.arguments[0].kind === ts.SyntaxKind.TrueKeyword) {
              hasShutdownForceClear = true;
            }
          }
          ts.forEachChild(n, checkCall);
        };
        checkCall(cb.body);
      }
    }
    ts.forEachChild(node, scanMain);
  };
  scanMain(mainSf);

  if (!bossIntroBody) {
    errors.push('MainScene.ts: 找不到 bossIntro 方法');
  } else {
    let delayMs: number | null = null;
    let maxFadeMs = 0;
    let unknownDuration = false;
    const scanBoss = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === 'delayedCall' || node.expression.name.text === 'trackTimer')
      ) {
        const ms = evalConstMs(node.arguments[0]);
        if (ms === null) {
          unknownDuration = true;
        } else {
          delayMs = delayMs === null ? ms : delayMs + ms;
        }
        const cb = node.arguments[1];
        if (cb) {
          const scanFade = (fn: ts.Node) => {
            if (ts.isPropertyAssignment(fn) && ts.isIdentifier(fn.name) && fn.name.text === 'duration') {
              const d = evalConstMs(fn.initializer);
              if (d === null) unknownDuration = true;
              else if (d > maxFadeMs) maxFadeMs = d;
            }
            ts.forEachChild(fn, scanFade);
          };
          scanFade(cb);
        }
      }
      ts.forEachChild(node, scanBoss);
    };
    scanBoss(bossIntroBody);
    const totalMs = (delayMs ?? Infinity) + maxFadeMs;
    if (unknownDuration || delayMs === null || totalMs > 500) {
      errors.push(`MainScene.ts: bossIntro 停留+淡出總時長必須可靜態驗證且 <= 500ms（目前 ${unknownDuration || delayMs === null ? '未知運算式' : `${totalMs}ms`}），避免拖沓戰鬥節奏`);
    }
  }

  if (!spotlightBody) {
    errors.push('MainScene.ts: 找不到 playSpotlight 方法');
  } else {
    let zeroFillAlphaOverlay = false;
    const scanSpot = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'rectangle') {
        // rectangle(x, y, width, height, fillColor, fillAlpha)
        if (node.arguments.length >= 6) {
          const fillAlpha = evalConstMs(node.arguments[5]);
          if (fillAlpha === 0) zeroFillAlphaOverlay = true;
        }
      }
      ts.forEachChild(node, scanSpot);
    };
    scanSpot(spotlightBody);
    if (zeroFillAlphaOverlay) {
      errors.push('MainScene.ts: playSpotlight 暗幕不可將 fillAlpha 設為 0（應設為 1 並以 .setAlpha(0) 執行 tween）');
    }
  }

  if (!hasShutdownClear || !hasShutdownForceClear) {
    errors.push('MainScene.ts: SHUTDOWN 必須呼叫 this.clearSpotlight(true) 強制清理聚光與外圍暗幕');
  }
  // Batch 1 新增：防止聚光 fadeOut 未接線、clearSpotlight 誤殺相機其他 tween、bossKill 微凍結錯位與全框暗化漏同步
  if (files.mainSceneTs.includes('this.tweens?.killTweensOf(cam)') || files.mainSceneTs.includes('this.tweens.killTweensOf(cam)')) {
    errors.push('MainScene.ts: clearSpotlight 不可呼叫 killTweensOf(cam) 截斷其他相機縮放 tween，請改用 spotlightCamTween 獨立管理');
  }
  if (spotlightBody && !(spotlightBody as ts.Block).getText(mainSf).includes('duration: timing.fadeOut')) {
    errors.push('MainScene.ts: playSpotlight 必須將 timing.fadeOut 接入淡出 tween（不可只用 fadeIn + yoyo）');
  }
  if (spotlightBody && !(spotlightBody as ts.Block).getText(mainSf).includes('triggerBattleDim(')) {
    errors.push('MainScene.ts: playSpotlight 必須呼叫 triggerBattleDim() 同步壓暗 FIT 外圍延伸區');
  }
  if (/private bossBonusHit\([\s\S]*?\n {2}\}/.test(files.mainSceneTs)) {
    const bonusBlock = files.mainSceneTs.match(/private bossBonusHit\([\s\S]*?\n {2}\}/)![0];
    if (!bonusBlock.includes('triggerBattleDim(')) {
      errors.push('MainScene.ts: bossBonusHit 必須呼叫 triggerBattleDim() 同步壓暗 FIT 外圍延伸區，避免左右露出亮邊');
    }
    if (bonusBlock.includes('fillAlpha: 0.6')) {
      errors.push('MainScene.ts: bossBonusHit 不可用 fillAlpha tween（應設 fillAlpha=1 並以 alpha tween 與全框暗化同步）');
    }
  }
  const playAttackMatch = files.mainSceneTs.match(/private playAttack\([\s\S]*?\n {2}private dash\(/);
  if (playAttackMatch && playAttackMatch[0].includes('microFreezeSprite(')) {
    errors.push('MainScene.ts: bossKill microFreezeSprite 必須放在 impact() 命中瞬間，不可放在 playAttack() 起手前');
  }
  if (files.battleStoreTs && !files.battleStoreTs.includes('placementGaugeMult(s.levelIdx)')) {
    errors.push('battleStore.ts: tick() 必須乘上 placementGaugeMult(s.levelIdx)，保護程度測驗跳級未驗證的雙人無裝起步');
  }
  // AST 精準檢查 visibilitychange handler 內確實呼叫 clearSpotlight(true)（避免誤掃相鄰 SHUTDOWN）
  let visHandlerCallsClear = false;
  let visHandlerForceClears = false;
  const visHandlers = new Set<string>();
  const findClearInVis = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'clearSpotlight') {
      visHandlerCallsClear = true;
      if (n.arguments.length >= 1 && n.arguments[0].kind === ts.SyntaxKind.TrueKeyword) {
        visHandlerForceClears = true;
      }
    }
    ts.forEachChild(n, findClearInVis);
  };
  const findVis = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'addEventListener' &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'visibilitychange'
    ) {
      const h = node.arguments[1];
      if (ts.isIdentifier(h)) visHandlers.add(h.text);
      else if (ts.isArrowFunction(h) || ts.isFunctionExpression(h)) {
        findClearInVis(h.body);
      }
    }
    ts.forEachChild(node, findVis);
  };
  findVis(mainSf);
  if (!visHandlerCallsClear && visHandlers.size > 0) {
    const findNamed = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && visHandlers.has(node.name.text) && node.initializer) {
        if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) {
          findClearInVis(node.initializer.body);
        }
      }
      ts.forEachChild(node, findNamed);
    };
    findNamed(mainSf);
  }
  if (!visHandlerCallsClear || !visHandlerForceClears) {
    errors.push('MainScene.ts: visibilitychange handler 必須呼叫 this.clearSpotlight(true) 防止切背景殘留暗幕');
  }
  // 防止 SHUTDOWN 時 Phaser 已拆解 camera 拋出 TypeError: Cannot read properties of undefined (reading 'setZoom')
  if (/this\.cameras\.main\.setZoom\s*\(/.test(files.mainSceneTs)) {
    errors.push('MainScene.ts: 不可裸寫 this.cameras.main.setZoom(...)，請改用 const cam = this.cameras?.main; if (cam) cam.setZoom(...)');
  }
  const unwrapParens = (expr: ts.Expression): ts.Expression => {
    let cur = expr;
    while (ts.isParenthesizedExpression(cur)) cur = cur.expression;
    return cur;
  };
  const isStaticBool = (expr: ts.Expression): boolean | null => {
    const e = unwrapParens(expr);
    if (e.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (e.kind === ts.SyntaxKind.FalseKeyword) return false;
    return null;
  };
  const isUnreachableBranch = (node: ts.Node, stopAt?: ts.Node): boolean => {
    let cur: ts.Node = node;
    while (cur.parent && cur !== stopAt) {
      const p = cur.parent;
      if (ts.isIfStatement(p)) {
        const b = isStaticBool(p.expression);
        if (b === false && p.thenStatement === cur) return true;
        if (b === true && p.elseStatement === cur) return true;
      }
      cur = p;
    }
    return false;
  };
  const isThisDimOwnerEq = (expr: ts.Expression, expected: string): boolean => {
    const e = unwrapParens(expr);
    if (!ts.isBinaryExpression(e) || e.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false;
    const isOwnerProp = (side: ts.Expression) => {
      const s = unwrapParens(side);
      return ts.isPropertyAccessExpression(s) && s.expression.kind === ts.SyntaxKind.ThisKeyword && s.name.text === 'activeDimOwner';
    };
    const isExpectedLit = (side: ts.Expression) => {
      const s = unwrapParens(side);
      return ts.isStringLiteral(s) && s.text === expected;
    };
    return (isOwnerProp(e.left) && isExpectedLit(e.right)) || (isExpectedLit(e.left) && isOwnerProp(e.right));
  };
  const isForceDimIdent = (expr: ts.Expression): boolean => {
    const e = unwrapParens(expr);
    return ts.isIdentifier(e) && e.text === 'forceDimClear';
  };
  const isStrictOrPair = (cond: ts.Expression, matchA: (e: ts.Expression) => boolean, matchB: (e: ts.Expression) => boolean): boolean => {
    const c = unwrapParens(cond);
    if (!ts.isBinaryExpression(c) || c.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return false;
    return (matchA(c.left) && matchB(c.right)) || (matchB(c.left) && matchA(c.right));
  };
  const hasDimOwnerAssign = (node: ts.Node, expected: string, stopAt?: ts.Node): boolean => {
    let found = false;
    const scan = (n: ts.Node) => {
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(n.left) &&
        n.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
        n.left.name.text === 'activeDimOwner' &&
        ts.isStringLiteral(n.right) &&
        n.right.text === expected &&
        !isUnreachableBranch(n, stopAt)
      ) {
        found = true;
      }
      if (!found) ts.forEachChild(n, scan);
    };
    scan(node);
    return found;
  };
  const collectArrayBinding = (scope: ts.Block, arg: ts.Expression): { ids: Set<string>; immutable: boolean } | null => {
    const unwrapped = unwrapParens(arg);
    let exprToRead: ts.Expression | null = null;
    let immutable = true;
    let varName: string | null = null;
    if (ts.isArrayLiteralExpression(unwrapped)) {
      exprToRead = unwrapped;
    } else if (ts.isIdentifier(unwrapped)) {
      varName = unwrapped.text;
      const findVar = (n: ts.Node) => {
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === varName && n.initializer) {
          exprToRead = unwrapParens(n.initializer);
          const list = n.parent;
          if (ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) === 0) {
            immutable = false;
          }
        }
        if (!exprToRead) ts.forEachChild(n, findVar);
      };
      findVar(scope);
    }
    if (!exprToRead || !ts.isArrayLiteralExpression(exprToRead)) return null;
    if (varName) {
      const checkMut = (n: ts.Node) => {
        if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          const left = unwrapParens(n.left);
          if (ts.isIdentifier(left) && left.text === varName) immutable = false;
          if (ts.isPropertyAccessExpression(left) && ts.isIdentifier(left.expression) && left.expression.text === varName) immutable = false;
          if (ts.isElementAccessExpression(left) && ts.isIdentifier(left.expression) && left.expression.text === varName) immutable = false;
        }
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          ts.isIdentifier(n.expression.expression) &&
          n.expression.expression.text === varName &&
          ['push', 'pop', 'splice', 'shift', 'unshift', 'fill', 'reverse', 'sort'].includes(n.expression.name.text)
        ) {
          immutable = false;
        }
        if (immutable) ts.forEachChild(n, checkMut);
      };
      checkMut(scope);
    }
    const ids = new Set<string>();
    for (const el of exprToRead.elements) {
      const u = unwrapParens(el);
      if (!ts.isIdentifier(u)) return null;
      ids.add(u.text);
    }
    return { ids, immutable };
  };
  const sameIdSet = (a: Set<string>, b: Set<string>): boolean =>
    a.size === b.size && [...a].every(id => b.has(id));
  const isPriorityLiteral = (expr: ts.Expression, expected: number): boolean => {
    const e = unwrapParens(expr);
    return ts.isNumericLiteral(e) && Number(e.text) === expected;
  };
  // 重新驗證 SHUTDOWN / visibilitychange / sync 之 clearSpotlight(true) 可達性（阻擋 if (false)）
  let shutdownForceReachable = false;
  const checkShutdownReachable = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 2) {
      const arg0 = node.arguments[0].getText(mainSf);
      const cb = node.arguments[1];
      if (arg0.includes('SHUTDOWN') && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) {
        const chk = (n: ts.Node) => {
          if (
            ts.isCallExpression(n) &&
            ts.isPropertyAccessExpression(n.expression) &&
            n.expression.name.text === 'clearSpotlight' &&
            n.arguments.length >= 1 &&
            n.arguments[0].kind === ts.SyntaxKind.TrueKeyword &&
            !isUnreachableBranch(n, cb.body)
          ) {
            shutdownForceReachable = true;
          }
          ts.forEachChild(n, chk);
        };
        chk(cb.body);
      }
    }
    ts.forEachChild(node, checkShutdownReachable);
  };
  checkShutdownReachable(mainSf);
  if (!shutdownForceReachable) {
    errors.push('MainScene.ts: SHUTDOWN 的 this.clearSpotlight(true) 必須可達（不可包在 if (false) 等死分支）');
  }
  let visForceReachable = false;
  const checkVisBody = (body: ts.Node) => {
    const chk = (n: ts.Node) => {
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'clearSpotlight' &&
        n.arguments.length >= 1 &&
        n.arguments[0].kind === ts.SyntaxKind.TrueKeyword &&
        !isUnreachableBranch(n, body)
      ) {
        visForceReachable = true;
      }
      ts.forEachChild(n, chk);
    };
    chk(body);
  };
  const findVisReachable = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'addEventListener' &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'visibilitychange'
    ) {
      const h = node.arguments[1];
      if (ts.isArrowFunction(h) || ts.isFunctionExpression(h)) checkVisBody(h.body);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && visHandlers.has(node.name.text) && node.initializer) {
      if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) checkVisBody(node.initializer.body);
    }
    ts.forEachChild(node, findVisReachable);
  };
  findVisReachable(mainSf);
  if (!visForceReachable) {
    errors.push('MainScene.ts: visibilitychange 的 this.clearSpotlight(true) 必須可達（不可包在 if (false) 等死分支）');
  }

  if (bossIntroBody) {
    const bossBlock = bossIntroBody as ts.Block;
    const bossText = bossBlock.getText(mainSf);
    if (/scene\.pause\s*\(|timeScale\s*=\s*0\b/.test(bossText)) {
      errors.push('MainScene.ts: bossIntro 不可呼叫全域 scene.pause 或 timeScale = 0（防戰鬥卡死）');
    }
    let bannerRegistered = false;
    let bannerArgName: string | null = null;
    let bannerIds: Set<string> | null = null;
    let releaseMatches = false;
    const scanBossLifecycle = (n: ts.Node) => {
      if (ts.isIfStatement(n) && !isUnreachableBranch(n, bossBlock)) {
        const cond = unwrapParens(n.expression);
        if (
          ts.isPrefixUnaryExpression(cond) &&
          cond.operator === ts.SyntaxKind.ExclamationToken &&
          ts.isCallExpression(cond.operand) &&
          ts.isPropertyAccessExpression(cond.operand.expression) &&
          cond.operand.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
          cond.operand.expression.name.text === 'showCenterBanner' &&
          cond.operand.arguments.length >= 2 &&
          isPriorityLiteral(cond.operand.arguments[0], 2)
        ) {
          const thenStmt = ts.isBlock(n.thenStatement) ? n.thenStatement.statements[0] : n.thenStatement;
          if (thenStmt && ts.isReturnStatement(thenStmt)) {
            const arg = cond.operand.arguments[1];
            const binding = collectArrayBinding(bossBlock, arg);
            if (binding && binding.immutable && binding.ids.has('band') && binding.ids.has('label')) {
              bannerRegistered = true;
              bannerIds = binding.ids;
              if (ts.isIdentifier(arg)) bannerArgName = arg.text;
            }
          }
        }
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
        n.expression.name.text === 'releaseCenterObjs' &&
        n.arguments.length >= 1 &&
        !isUnreachableBranch(n, bossBlock)
      ) {
        const arg = n.arguments[0];
        if (bannerArgName && ts.isIdentifier(arg) && arg.text === bannerArgName) {
          releaseMatches = true;
        } else if (bannerIds) {
          const relBinding = collectArrayBinding(bossBlock, arg);
          if (relBinding && relBinding.immutable && sameIdSet(relBinding.ids, bannerIds)) releaseMatches = true;
        }
      }
      ts.forEachChild(n, scanBossLifecycle);
    };
    scanBossLifecycle(bossBlock);
    if (!bannerRegistered || !releaseMatches) {
      errors.push('MainScene.ts: bossIntro 必須以不可變 const 陣列（含 band 與 label）搭配優先級 2 進行 showCenterBanner(2, ...) early-return 守衛，並於 releaseCenterObjs(...) 銷毀完全同一組物件');
    }
  }

  // 外圍暗幕所有權 AST 檢查：clearSpotlight 必須嚴格以 forceDimClear || this.activeDimOwner === 'spotlight' 守衛 clearBattleDim()
  if (!clearSpotlightBody) {
    errors.push('MainScene.ts: 找不到 clearSpotlight 方法');
  } else {
    const clearBlock = clearSpotlightBody as ts.Block;
    let clearCalls = 0;
    let clearGuardedCorrectly = true;
    const scanClear = (n: ts.Node, inStrictGuard: boolean) => {
      if (ts.isIfStatement(n) && !isUnreachableBranch(n, clearBlock)) {
        const matchesStrict =
          isStrictOrPair(n.expression, isForceDimIdent, e => isThisDimOwnerEq(e, 'spotlight')) &&
          hasDimOwnerAssign(n.thenStatement, 'none', n.thenStatement);
        scanClear(n.thenStatement, inStrictGuard || matchesStrict);
        if (n.elseStatement) scanClear(n.elseStatement, inStrictGuard);
        return;
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'clearBattleDim') {
        clearCalls++;
        if (!inStrictGuard || isUnreachableBranch(n, clearBlock)) clearGuardedCorrectly = false;
      }
      ts.forEachChild(n, c => scanClear(c, inStrictGuard));
    };
    scanClear(clearBlock, false);
    if (clearCalls === 0 || !clearGuardedCorrectly) {
      errors.push("MainScene.ts: clearSpotlight 必須嚴格以 if (forceDimClear || this.activeDimOwner === 'spotlight') 守衛可達的 activeDimOwner 歸零與 clearBattleDim()");
    }
  }

  // playSpotlight 必須嚴格以 this.activeDimOwner === 'none' || this.activeDimOwner === 'spotlight' 守衛 triggerBattleDim()
  if (spotlightBody) {
    const spotBlock = spotlightBody as ts.Block;
    let dimCalls = 0;
    let dimGuardedCorrectly = true;
    const scanSpotDim = (n: ts.Node, inStrictGuard: boolean) => {
      if (ts.isIfStatement(n) && !isUnreachableBranch(n, spotBlock)) {
        const matchesStrict =
          isStrictOrPair(n.expression, e => isThisDimOwnerEq(e, 'none'), e => isThisDimOwnerEq(e, 'spotlight')) &&
          hasDimOwnerAssign(n.thenStatement, 'spotlight', n.thenStatement);
        scanSpotDim(n.thenStatement, inStrictGuard || matchesStrict);
        if (n.elseStatement) scanSpotDim(n.elseStatement, inStrictGuard);
        return;
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'triggerBattleDim') {
        dimCalls++;
        if (!inStrictGuard || isUnreachableBranch(n, spotBlock)) dimGuardedCorrectly = false;
      }
      ts.forEachChild(n, c => scanSpotDim(c, inStrictGuard));
    };
    scanSpotDim(spotBlock, false);
    if (dimCalls === 0 || !dimGuardedCorrectly) {
      errors.push("MainScene.ts: playSpotlight 必須嚴格以 if (this.activeDimOwner === 'none' || this.activeDimOwner === 'spotlight') 守衛可達的 activeDimOwner='spotlight' 與 triggerBattleDim()");
    }
  }

  // bossBonusHit 必須於 showCenterBanner(4, group) early-return 守衛之後取得 activeDimOwner = 'bonus'，且守衛前不得有任何指派或 triggerBattleDim
  if (bossBonusBody) {
    const bonusBlock = bossBonusBody as ts.Block;
    let guardIdx = -1;
    const assignIndices: number[] = [];
    const dimIndices: number[] = [];
    bonusBlock.statements.forEach((stmt, idx) => {
      if (ts.isIfStatement(stmt) && !isUnreachableBranch(stmt, bonusBlock)) {
        const cond = unwrapParens(stmt.expression);
        if (
          ts.isPrefixUnaryExpression(cond) &&
          cond.operator === ts.SyntaxKind.ExclamationToken &&
          ts.isCallExpression(cond.operand) &&
          ts.isPropertyAccessExpression(cond.operand.expression) &&
          cond.operand.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
          cond.operand.expression.name.text === 'showCenterBanner' &&
          cond.operand.arguments.length >= 2 &&
          isPriorityLiteral(cond.operand.arguments[0], 4)
        ) {
          const thenStmt = ts.isBlock(stmt.thenStatement) ? stmt.thenStatement.statements[0] : stmt.thenStatement;
          const binding = collectArrayBinding(bonusBlock, cond.operand.arguments[1]);
          if (
            thenStmt &&
            ts.isReturnStatement(thenStmt) &&
            binding &&
            binding.immutable &&
            binding.ids.has('dim') &&
            binding.ids.has('title') &&
            binding.ids.has('mult') &&
            binding.ids.has('line')
          ) {
            guardIdx = idx;
          }
        }
      }
      if (hasDimOwnerAssign(stmt, 'bonus', bonusBlock)) assignIndices.push(idx);
      const findDim = (n: ts.Node) => {
        if (
          ts.isCallExpression(n) &&
          ts.isIdentifier(n.expression) &&
          n.expression.text === 'triggerBattleDim' &&
          !isUnreachableBranch(n, bonusBlock)
        ) {
          dimIndices.push(idx);
        }
        ts.forEachChild(n, findDim);
      };
      findDim(stmt);
    });
    const allAfterGuard = (indices: number[]) => indices.length > 0 && indices.every(i => i > guardIdx);
    if (guardIdx < 0 || !allAfterGuard(assignIndices) || !allAfterGuard(dimIndices)) {
      errors.push("MainScene.ts: bossBonusHit 必須以優先級 4 進行 showCenterBanner(4, group) early-return 守衛，且所有 this.activeDimOwner = 'bonus' 與 triggerBattleDim() 都必須在該守衛之後可達執行");
    }
  }

  // sync() 換關時必須可達地強制 clearSpotlight(true)
  if (syncBody) {
    let stageChangeForceClear = false;
    const scanSync = (n: ts.Node) => {
      if (ts.isIfStatement(n) && !isUnreachableBranch(n, syncBody!) && n.expression.getText(mainSf).includes('stageIdx')) {
        const chk = (inner: ts.Node) => {
          if (
            ts.isCallExpression(inner) &&
            ts.isPropertyAccessExpression(inner.expression) &&
            inner.expression.name.text === 'clearSpotlight' &&
            inner.arguments.length >= 1 &&
            inner.arguments[0].kind === ts.SyntaxKind.TrueKeyword &&
            !isUnreachableBranch(inner, syncBody!)
          ) {
            stageChangeForceClear = true;
          }
          ts.forEachChild(inner, chk);
        };
        chk(n.thenStatement);
      }
      if (!stageChangeForceClear) ts.forEachChild(n, scanSync);
    };
    scanSync(syncBody);
    if (!stageChangeForceClear) {
      errors.push('MainScene.ts: sync() 換關時必須可達地呼叫 this.clearSpotlight(true) 強制清理舊關外圍暗幕');
    }
  }
  const maxConcMatch = files.beamOverlayTsx.match(/const\s+MAX_CONCURRENT\s*=\s*(\d+)/);
  if (!maxConcMatch || Number(maxConcMatch[1]) > 2) {
    errors.push(`BattleBeamOverlay.tsx: MAX_CONCURRENT 必須 <= 2（目前 ${maxConcMatch?.[1] ?? '未知'}）`);
  }
  if (files.battleStoreTs) {
    const goldenStart = files.battleStoreTs.indexOf('startGoldenRoad: (transform) =>');
    const goldenBlock = goldenStart >= 0 ? files.battleStoreTs.slice(goldenStart, goldenStart + 600) : '';
    if (!/playerStats\(\{\s*upgrades:\s*\{\s*hp:\s*0,\s*atk:\s*0,\s*combo:\s*0,\s*gold:\s*0\s*\}\s*\}\)/.test(goldenBlock)) {
      errors.push('battleStore.ts: startGoldenRoad 必須以全零 upgrades 建立 playerStats（防永久升級污染黃金之路）');
    }
  }

  // 3) BattleBeamOverlay.tsx 真正 JSX 屬性 aria-hidden="true" & CSS 最後有效 pointer-events: none
  const overlaySf = parseTsSource('BattleBeamOverlay.tsx', files.beamOverlayTsx);
  let foundBeamOverlayJsx = false;
  let hasRealAriaHidden = false;
  const scanOverlayJsx = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const clsAttr = getJsxAttr(node.attributes, 'className');
      const cls = staticJsxAttrString(clsAttr?.initializer);
      if (cls.known && cls.value.split(/\s+/).includes('beam-overlay')) {
        foundBeamOverlayJsx = true;
        if (hasAriaHiddenTrue(node.attributes)) hasRealAriaHidden = true;
      }
    }
    ts.forEachChild(node, scanOverlayJsx);
  };
  scanOverlayJsx(overlaySf);
  if (!foundBeamOverlayJsx || !hasRealAriaHidden) {
    errors.push('BattleBeamOverlay.tsx: .beam-overlay JSX 元素必須標記真實的 aria-hidden="true" 屬性');
  }

  const pointerEvents = lastBeamOverlayPointerEvents(files.surfaceCss);
  if (pointerEvents !== 'none') {
    errors.push(`06-surfaces-themes.css: .beam-overlay 最後有效 pointer-events 必須為 none（目前 ${pointerEvents ?? '未宣告'}）`);
  }

  // 4) AST 檢查靜態與動態 import，禁止 phaser 與 fx(.ts|.js) 洩漏至純 DOM/UI 層
  const noPhaserFiles: Array<[string, string]> = [
    ['BattleHUD.tsx', files.battleHudTsx],
    ['BattleBeamOverlay.tsx', files.beamOverlayTsx],
    ['battleBeam.ts', files.battleBeamTs],
  ];
  for (const [name, src] of noPhaserFiles) {
    const sf = parseTsSource(name, src);
    let leaked: string | null = null;
    const scanImports = (node: ts.Node) => {
      if (leaked) return;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        if (isForbiddenDomModule(node.moduleSpecifier.text)) leaked = node.moduleSpecifier.text;
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length >= 1) {
        const arg = node.arguments[0];
        if ((ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) && isForbiddenDomModule(arg.text)) {
          leaked = arg.text;
        }
      }
      ts.forEachChild(node, scanImports);
    };
    scanImports(sf);
    if (leaked) {
      errors.push(`${name}: 不可靜態或動態 import "${leaked}"（維持純 DOM 視覺層解耦）`);
    }
  }
  return errors;
}

export function checkBatch2UxInvariants(files: {
  layoutCss: string;
  coreUiCss: string;
  storyCss: string;
  noticesTs: string;
  celebrationTsx?: string;
}): string[] {
  const errors: string[] = [];
  // 1) .celebrate 層級必須高於 .modal-backdrop，避免慶祝被視窗壓在下方攔截點擊；且劇情視窗開啟時須延後顯示
  const celZ = files.storyCss.match(/\.celebrate\s*\{[^}]*z-index\s*:\s*(\d+)/);
  const modZ = files.coreUiCss.match(/\.modal-backdrop\s*\{[^}]*z-index\s*:\s*(\d+)/);
  if (!celZ || !modZ || Number(celZ[1]) <= Number(modZ[1])) {
    errors.push(`03-modes-story.css: .celebrate z-index (${celZ?.[1] ?? '缺'}) 必須大於 .modal-backdrop (${modZ?.[1] ?? '缺'})`);
  }
  if (files.celebrationTsx && (!files.celebrationTsx.includes("modal === 'story'") || !files.celebrationTsx.includes('!storyOpen'))) {
    errors.push("CelebrationOverlay.tsx: 劇情視窗（modal === 'story'）開啟時必須延後顯示慶祝，避免 .celebrate 蓋住略過劇情按鈕");
  }
  // 2) notices.ts 轉職提醒必須涵蓋 Lv160 第四階覺醒
  if (/tier\s*<=\s*3\b/.test(files.noticesTs)) {
    errors.push('notices.ts: classAdvance 不可只檢查 tier <= 3，必須涵蓋 Lv160 第四階覺醒（tier <= 4）');
  }
  // 3) 桌面答題區不可使用 justify-content: safe center 製造 300px 空帶；手機非 summary 結算不可用 margin-block: auto
  if (/\.is-battle\s+\.answer-panel\s*\{[^}]*justify-content\s*:\s*safe center/.test(files.layoutCss)) {
    errors.push('04-layout-c8.css: 桌面 .is-battle .answer-panel 不可用 justify-content: safe center 拉開隊伍與題卡距離');
  }
  if (/\.result:not\(\.summary\)\s*\{[^}]*margin-block\s*:\s*auto/.test(files.layoutCss)) {
    errors.push('04-layout-c8.css: 手機非 summary 結算卡不可用 margin-block: auto，避免雙人隊上方留大片空白');
  }
  return errors;
}

export function checkBatch3RetentionInvariants(files: {
  gateTrialTsx: string;
  shopModalTsx: string;
  ticketWheelTsx: string;
}): string[] {
  const errors: string[] = [];
  if (!files.gateTrialTsx.includes('練習封印缺口') || !files.gateTrialTsx.includes('兩條開區路徑')) {
    errors.push('GateTrialModal.tsx: 入口必須並列兩條開區路徑並提供常駐「練習封印缺口」按鈕');
  }
  if (files.shopModalTsx.includes('全區上限')) {
    errors.push('ShopModal.tsx: 永久升級不可再顯示混淆的「全區上限」，應標示「全遊戲上限」');
  }
  if (!files.shopModalTsx.includes('全遊戲上限') || !files.shopModalTsx.includes('deltaText')) {
    errors.push('ShopModal.tsx: 永久升級必須顯示「全遊戲上限」與本次實際增益');
  }
  if (files.shopModalTsx.includes('% step') || !files.shopModalTsx.includes('百分點') || !files.shopModalTsx.includes('相對 +') || !files.shopModalTsx.includes('本區進度')) {
    errors.push('ShopModal.tsx: 永久升級增益必須區分「百分點」與「相對 +」並於滿區時顯示「本區進度」（不可殘留 % step）');
  }
  if (files.shopModalTsx.includes('buildMember(') || !files.shopModalTsx.includes('buildParty(')) {
    errors.push('ShopModal.tsx: 主角 HP/ATK 差額預覽必須使用 buildParty(...) 以計入隊友專武全隊 HP 光環（不可用 buildMember(...)）');
  }
  if (!files.ticketWheelTsx.includes('spinBatch') || !files.ticketWheelTsx.includes('useSaveStore.getState().spinWheel()')) {
    errors.push('TicketWheel.tsx: 必須提供呼叫正式 spinWheel() 的批次轉盤 spinBatch');
  }
  return errors;
}
