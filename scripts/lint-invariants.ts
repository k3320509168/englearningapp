import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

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
  const walk = (chunk: string) => {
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
          walk(body);
        } else if (!selector.startsWith('@')) {
          rules.push({ selector, decls: parseCssDeclarations(body) });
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

  const scanTargets = ['AGENTS.md', 'GEMINI.md', 'package.json', 'index.html', 'vite.config.ts', 'public', 'src', 'scripts', 'e2e', 'docs'];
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
  errors.push(...checkModalFocusContract(readFileSync(join(root, 'src/components/Modal.tsx'), 'utf8')));
  errors.push(...checkIconOnlyButtonA11y(uiButtonTargets));

  if (errors.length > 0) {
    console.error(`❌ 專案品質不變量檢查失敗（${errors.length} 項）：`);
    for (const err of errors) console.error('  -', err);
    process.exit(1);
  }
  console.log('✓ 專案品質不變量檢查通過（無衝突標記／文件分工一致／a11y／對比字型／零 Phaser 洩漏／CSS 級聯／SW 原子快取）');
}
