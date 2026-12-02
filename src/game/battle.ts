import type { Question } from './types';

// 戰鬥規則的純函式：不依賴 React / Phaser，方便單元測試。

export const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];
export const BASE_DAMAGE = 50;
export const PLAYER_MAX_HP = 100;
export const WRONG_ANSWER_DAMAGE = 10;
// 句子題：唸對的單字比例達到此門檻即判定通過
export const SENTENCE_PASS_RATIO = 0.8;

// ---------- 計時 ----------
// 每題 20 秒的「combo 計時」：20 秒內答對 combo +1，越快答對傷害越高。
// 前 25 關超時只會讓 combo 歸零（不扣血、不算錯題），可以繼續慢慢想；
// 第 26 關之後超時就算答錯。
export const QUESTION_LIMIT = 20_000;
export const LENIENT_STAGE_COUNT = 25;
export const FAST_TIME = 5_000;   // 5 秒內答對：傷害 ×1.5
export const QUICK_TIME = 10_000; // 10 秒內答對：傷害 ×1.2

export const isLenientStage = (stageIdx: number) => stageIdx < LENIENT_STAGE_COUNT;

export function speedMultiplier(elapsedMs: number): number {
  if (elapsedMs <= FAST_TIME) return 1.5;
  if (elapsedMs <= QUICK_TIME) return 1.2;
  return 1;
}

export function shuffleArray<T>(array: T[], random: () => number = Math.random): T[] {
  const newArr = [...array];
  for (let i = newArr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [newArr[i], newArr[j]] = [newArr[j], newArr[i]];
  }
  return newArr;
}

const HAS_OPTION_CTX_RE = /選項|正確答案|答案(?:為|是)|故選|因此選|所以選|應選|[（(][A-D][）)]/;
const EXPLAIN_LETTER_RE =
  /([（(])([A-D])([）)])|((?:選項|正確答案(?:為|是)?|答案(?:為|是)?|故選|因此選|所以選|應選|選)\s*)([A-D])(?![A-Za-z0-9])|([；;、，,]\s*|(?:和|與|或)\s+)([A-D])(?![A-Za-z0-9:])(?=\s*(?:[、；，。：:]|\s*(?:[是為用表指對應可跟則不皆均與和或缺冠形動名單複]|[\u4e00-\u9fff]|[a-z]+(?:\s|$|[，。；])|[（(「])))/g;
const NON_OPTION_PREFIX_RE = /(?:維生素|維他命|Vitamin|Level|Grade|Plan|Type|Part|Class)\s*$/i;

function remapExplainLetters(explain: string | undefined, letterMap: Record<string, string>): string | undefined {
  if (!explain || !/[\u4e00-\u9fff]/.test(explain)) return explain;
  const hasOptionCtx = HAS_OPTION_CTX_RE.test(explain);
  return explain.replace(
    EXPLAIN_LETTER_RE,
    (full, open, parenLetter, close, kwPrefix, kwLetter, enumPrefix, enumLetter, offset, src) => {
      if (parenLetter) {
        const before = src.slice(Math.max(0, offset - 12), offset);
        if (NON_OPTION_PREFIX_RE.test(before)) return full;
        return `${open}${letterMap[parenLetter] ?? parenLetter}${close}`;
      }
      if (kwLetter) return `${kwPrefix}${letterMap[kwLetter] ?? kwLetter}`;
      if (enumLetter && hasOptionCtx) return `${enumPrefix}${letterMap[enumLetter] ?? enumLetter}`;
      return full;
    },
  );
}

// 打亂選擇題選項並重新標上 A-D，避免玩家背答案位置，同時同步更新解析中的選項代號
export function shuffleChoice(q: Question, random: () => number = Math.random): Question {
  if (q.type !== 'choice' || !q.options) return q;
  const correctIdx = CHOICE_LETTERS.indexOf(q.ans);
  const items = q.options.map((opt, i) => ({
    text: opt.replace(/^[A-D]\.\s*/, ''),
    correct: i === correctIdx,
    origLetter: CHOICE_LETTERS[i],
  }));
  const shuffled = shuffleArray(items, random);
  const letterMap: Record<string, string> = {};
  shuffled.forEach((it, i) => {
    if (it.origLetter) letterMap[it.origLetter] = CHOICE_LETTERS[i];
  });
  return {
    ...q,
    options: shuffled.map((it, i) => `${CHOICE_LETTERS[i]}. ${it.text}`),
    ans: CHOICE_LETTERS[shuffled.findIndex(it => it.correct)],
    ...(q.explain !== undefined ? { explain: remapExplainLetters(q.explain, letterMap) } : {}),
  };
}

// 拼寫／填空：自由輸入（最多到答案的長度），按 Enter 或「送出」才判定對錯，
// 打錯可以用 Backspace 改，讓玩家有思考的空間
// 可以接受的拼法（答案＋同義的寫法，例如 THANK／THANKS）
// 只接受「同義寫法」；口說題的 accept 是辨識容錯（例如 STAR），拼寫時接受會教錯
const typedCandidates = (q: Question) => [q.ans, ...(q.type === 'spell' ? q.spellAccept ?? [] : [])];
const maxTypedLength = (q: Question) => Math.max(...typedCandidates(q).map(a => a.length));

export function applyLetter(q: Question, typed: string, letter: string): string {
  return typed.length >= maxTypedLength(q) ? typed : typed + letter.toUpperCase();
}

export const checkTypedAnswer = (q: Question, typed: string) => typedCandidates(q).includes(typed.toUpperCase());

export function checkChoice(q: Question, letter: string): boolean {
  return letter.toUpperCase() === q.ans;
}

// 語音辨識常把 I am、do not 寫成縮寫（I'm、don't），題目答案多半是完整寫法：比對前兩邊都展開
const CONTRACTIONS: Record<string, string> = {
  "I'M": 'I AM', "YOU'RE": 'YOU ARE', "WE'RE": 'WE ARE', "THEY'RE": 'THEY ARE',
  "IT'S": 'IT IS', "HE'S": 'HE IS', "SHE'S": 'SHE IS', "THAT'S": 'THAT IS', "WHAT'S": 'WHAT IS', "WHERE'S": 'WHERE IS', "THERE'S": 'THERE IS',
  "HERE'S": 'HERE IS', "WHO'S": 'WHO IS', "HOW'S": 'HOW IS', "WHY'S": 'WHY IS', "WHEN'S": 'WHEN IS',
  "LET'S": 'LET US', "DON'T": 'DO NOT', "DOESN'T": 'DOES NOT', "DIDN'T": 'DID NOT', "ISN'T": 'IS NOT', "AREN'T": 'ARE NOT',
  "WASN'T": 'WAS NOT', "WEREN'T": 'WERE NOT', "HAVEN'T": 'HAVE NOT', "HASN'T": 'HAS NOT', "HADN'T": 'HAD NOT',
  "CAN'T": 'CANNOT', "WON'T": 'WILL NOT', "WOULDN'T": 'WOULD NOT', "COULDN'T": 'COULD NOT', "SHOULDN'T": 'SHOULD NOT',
  "MUSTN'T": 'MUST NOT', "NEEDN'T": 'NEED NOT', "MIGHTN'T": 'MIGHT NOT',
  "I'LL": 'I WILL', "YOU'LL": 'YOU WILL', "WE'LL": 'WE WILL', "HE'LL": 'HE WILL', "SHE'LL": 'SHE WILL',
  "THEY'LL": 'THEY WILL', "IT'LL": 'IT WILL', "THAT'LL": 'THAT WILL', "THERE'LL": 'THERE WILL', "WHO'LL": 'WHO WILL',
  "I'D": 'I WOULD', "YOU'D": 'YOU WOULD', "HE'D": 'HE WOULD', "SHE'D": 'SHE WOULD', "WE'D": 'WE WOULD',
  "THEY'D": 'THEY WOULD', "IT'D": 'IT WOULD', "THAT'D": 'THAT WOULD', "WHO'D": 'WHO WOULD', "THERE'D": 'THERE WOULD',
  "I'VE": 'I HAVE', "YOU'VE": 'YOU HAVE', "WE'VE": 'WE HAVE', "THEY'VE": 'THEY HAVE',
  "WOULD'VE": 'WOULD HAVE', "COULD'VE": 'COULD HAVE', "SHOULD'VE": 'SHOULD HAVE',
  "O'CLOCK": 'OCLOCK',
};

// 英式／美式常見拼字等價（瀏覽器 WebSpeech en-US 常把題庫裡的英式拼法辨識成美式）
const SPELLING_VARIANTS: Record<string, string> = {
  COLOUR: 'COLOR', COLOURS: 'COLORS', FAVOUR: 'FAVOR', FAVOURS: 'FAVORS', FAVOURITE: 'FAVORITE', FAVOURITES: 'FAVORITES',
  LABOUR: 'LABOR', LABOURS: 'LABORS', HONOUR: 'HONOR', HONOURS: 'HONORS', NEIGHBOUR: 'NEIGHBOR', NEIGHBOURS: 'NEIGHBORS',
  BEHAVIOUR: 'BEHAVIOR', BEHAVIOURS: 'BEHAVIORS', HUMOUR: 'HUMOR', FLAVOUR: 'FLAVOR', RUMOUR: 'RUMOR', VALOUR: 'VALOR',
  DEFENCE: 'DEFENSE', DEFENCES: 'DEFENSES', OFFENCE: 'OFFENSE', OFFENCES: 'OFFENSES',
  LICENCE: 'LICENSE', PRACTISE: 'PRACTICE', PRETENCE: 'PRETENSE',
  CENTRE: 'CENTER', CENTRES: 'CENTERS', THEATRE: 'THEATER', THEATRES: 'THEATERS',
  METRE: 'METER', METRES: 'METERS', KILOMETRE: 'KILOMETER', KILOMETRES: 'KILOMETERS',
  LITRE: 'LITER', LITRES: 'LITERS', FIBRE: 'FIBER', FIBRES: 'FIBERS',
  TRAVELLER: 'TRAVELER', TRAVELLERS: 'TRAVELERS', TRAVELLING: 'TRAVELING', TRAVELLED: 'TRAVELED',
  CANCELLING: 'CANCELING', CANCELLED: 'CANCELED', LABELLING: 'LABELING', LABELLED: 'LABELED',
  ORGANISE: 'ORGANIZE', ORGANISES: 'ORGANIZES', ORGANISED: 'ORGANIZED', ORGANISATION: 'ORGANIZATION',
  REALISE: 'REALIZE', REALISES: 'REALIZES', REALISED: 'REALIZED',
  RECOGNISE: 'RECOGNIZE', RECOGNISES: 'RECOGNIZES', RECOGNISED: 'RECOGNIZED',
  ANALYSE: 'ANALYZE', ANALYSES: 'ANALYZES', ANALYSED: 'ANALYZED',
  APOLOGISE: 'APOLOGIZE', CRITICISE: 'CRITICIZE', EMPHASISE: 'EMPHASIZE', SPECIALISE: 'SPECIALIZE',
  PRIORITISE: 'PRIORITIZE', MINIMISE: 'MINIMIZE', MAXIMISE: 'MAXIMIZE', OPTIMISE: 'OPTIMIZE',
  UTILISE: 'UTILIZE', SUMMARISE: 'SUMMARIZE', AUTHORISE: 'AUTHORIZE',
  CATALOGUE: 'CATALOG', DIALOGUE: 'DIALOG', PROGRAMME: 'PROGRAM', PROGRAMMES: 'PROGRAMS',
  CHEQUE: 'CHECK', TYRE: 'TIRE', GREY: 'GRAY', AGEING: 'AGING', JUDGEMENT: 'JUDGMENT',
  FULFIL: 'FULFILL', ENROL: 'ENROLL', SCEPTICAL: 'SKEPTICAL', OKAY: 'OK',
};

const NUM_UNITS = [
  'ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
  'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN',
];
const NUM_TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const ORDINAL_UNITS = [
  'ZEROTH', 'FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH', 'NINTH',
  'TENTH', 'ELEVENTH', 'TWELFTH', 'THIRTEENTH', 'FOURTEENTH', 'FIFTEENTH', 'SIXTEENTH', 'SEVENTEENTH', 'EIGHTEENTH', 'NINETEENTH',
];
const ORDINAL_TENS = ['', '', 'TWENTIETH', 'THIRTIETH', 'FORTIETH', 'FIFTIETH', 'SIXTIETH', 'SEVENTIETH', 'EIGHTIETH', 'NINETIETH'];

function integerToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 999999) return String(n);
  if (n < 20) return NUM_UNITS[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    return u === 0 ? NUM_TENS[t] : `${NUM_TENS[t]} ${NUM_UNITS[u]}`;
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rest = n % 100;
    return rest === 0 ? `${NUM_UNITS[h]} HUNDRED` : `${NUM_UNITS[h]} HUNDRED ${integerToWords(rest)}`;
  }
  const th = Math.floor(n / 1000);
  const rest = n % 1000;
  return rest === 0 ? `${integerToWords(th)} THOUSAND` : `${integerToWords(th)} THOUSAND ${integerToWords(rest)}`;
}

function ordinalToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 999999) return String(n);
  if (n < 20) return ORDINAL_UNITS[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    return u === 0 ? ORDINAL_TENS[t] : `${NUM_TENS[t]} ${ORDINAL_UNITS[u]}`;
  }
  const base = Math.floor(n / 100) * 100;
  const rest = n % 100;
  return rest === 0 ? `${integerToWords(n)}TH` : `${integerToWords(base)} ${ordinalToWords(rest)}`;
}

// 常見被語音辨識引擎拆開或連寫的複合詞
const MERGED_COMPOUNDS: Record<string, string> = {
  'O|CLOCK': 'OCLOCK',
  'E|MAIL': 'EMAIL',
  'T|SHIRT': 'TSHIRT',
  'X|RAY': 'XRAY',
  'ICE|CREAM': 'ICECREAM',
};

export function normalizeWords(text: string): string[] {
  const withWords = text
    .toUpperCase()
    .replace(/[’]/g, "'")
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/\b(\d{1,2}):00\b/g, (_m, h) => {
      const hour = Number(h);
      return hour <= 23 ? `${integerToWords(hour)} OCLOCK` : `${h} 00`;
    })
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, h, m) => {
      const hour = Number(h);
      const min = Number(m);
      if (hour > 23 || min > 59) return `${h} ${m}`;
      return min < 10 ? `${integerToWords(hour)} OH ${integerToWords(min)}` : `${integerToWords(hour)} ${integerToWords(min)}`;
    })
    .replace(/\b(\d+)(?:ST|ND|RD|TH)\b/g, (_m, d) => {
      const n = Number(d);
      return n <= 999999 ? ordinalToWords(n) : d;
    })
    .replace(/\b(\d+)\b/g, (_m, d) => {
      const n = Number(d);
      return n <= 999999 ? integerToWords(n) : d;
    });

  const expanded = withWords
    .replace(/[^A-Z0-9' ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(w => (CONTRACTIONS[w] ?? w).split(' '))
    .map(w => SPELLING_VARIANTS[w] ?? w);

  const merged: string[] = [];
  for (let i = 0; i < expanded.length; i++) {
    const pairKey = i + 1 < expanded.length ? `${expanded[i]}|${expanded[i + 1]}` : '';
    if (pairKey && MERGED_COMPOUNDS[pairKey]) {
      merged.push(MERGED_COMPOUNDS[pairKey]);
      i++;
    } else {
      merged.push(expanded[i]);
    }
  }
  return merged;
}

function lcsCount(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

// 關鍵否定詞清單：句中否定詞必須嚴格一致，避免漏唸／多唸或移位顛倒句義
const NEGATION_WORDS = new Set(['NOT', 'NO', 'NEVER', 'NEITHER', 'NOR', 'NONE', 'CANNOT']);

// 常見反義前綴清單：相差此類前綴代表詞義完全相反，絕對不能納入發音容錯
const OPPOSING_PREFIXES = ['UN', 'IN', 'IM', 'DIS', 'NON', 'IR', 'IL', 'MIS', 'MAL', 'ANTI'];

function hasOpposingPrefixMismatch(a: string, b: string): boolean {
  const [longer, shorter] = a.length >= b.length ? [a, b] : [b, a];
  for (const p of OPPOSING_PREFIXES) {
    if (longer.startsWith(p) && longer.slice(p.length) === shorter) {
      return true;
    }
  }
  return false;
}

// 否定詞旁邊常見可省略的程度副詞（不影響否定對象的核心動詞）
const OPTIONAL_NEG_FILLERS = new Set(['REALLY', 'EVEN', 'EVER', 'QUITE', 'AT', 'ALL']);

// 否定詞分片對齊比例：
// 1. 否定詞數量、用字與順序必須完全一致；
// 2. 緊鄰否定詞前後的核心錨點詞不可跨否定詞移位（防 "did not promise" -> "did promise not"）；
// 3. 在各否定詞切割的子句內計算 LCS，總比例仍須達門檻。
function negationAlignedMatchRatio(expWords: string[], heardWords: string[]): number | null {
  if (expWords.length === 0) return null;
  const expNeg: number[] = [];
  const heardNeg: number[] = [];
  for (let i = 0; i < expWords.length; i++) {
    if (NEGATION_WORDS.has(expWords[i])) expNeg.push(i);
  }
  for (let j = 0; j < heardWords.length; j++) {
    if (NEGATION_WORDS.has(heardWords[j])) heardNeg.push(j);
  }
  if (expNeg.length !== heardNeg.length) return null;
  if (expNeg.length === 0) return lcsCount(expWords, heardWords) / expWords.length;

  for (let k = 0; k < expNeg.length; k++) {
    if (expWords[expNeg[k]] !== heardWords[heardNeg[k]]) return null;
  }

  let matched = expNeg.length;
  let prevE = 0;
  let prevH = 0;
  for (let k = 0; k <= expNeg.length; k++) {
    const endE = k < expNeg.length ? expNeg[k] : expWords.length;
    const endH = k < heardNeg.length ? heardNeg[k] : heardWords.length;
    const eSlice = expWords.slice(prevE, endE);
    const hSlice = heardWords.slice(prevH, endH);
    matched += lcsCount(eSlice, hSlice);

    if (k < expNeg.length) {
      // 略過可省略副詞後，檢查緊鄰否定詞右側與左側的核心詞是否因否定詞移位而跨邊交換
      const nextEndE = k + 1 < expNeg.length ? expNeg[k + 1] : expWords.length;
      const eAfterAll = expWords.slice(endE + 1, nextEndE);
      const eRight = eAfterAll.find(w => !OPTIONAL_NEG_FILLERS.has(w));
      const nextEndH = k + 1 < heardNeg.length ? heardNeg[k + 1] : heardWords.length;
      const hAfter = heardWords.slice(endH + 1, nextEndH);
      if (eRight) {
        const rightWindow = hAfter.filter(w => !OPTIONAL_NEG_FILLERS.has(w)).slice(0, 2);
        if (!rightWindow.includes(eRight) && hSlice.includes(eRight)) return null;
      }
      const eLeft = [...eSlice].reverse().find(w => !OPTIONAL_NEG_FILLERS.has(w));
      if (eLeft) {
        const leftWindow = hSlice.filter(w => !OPTIONAL_NEG_FILLERS.has(w)).slice(-2);
        if (!leftWindow.includes(eLeft) && hAfter.includes(eLeft)) return null;
      }
    }

    prevE = endE + 1;
    prevH = endH + 1;
  }
  return matched / expWords.length;
}

// 依序比對（最長共同子序列），計算玩家唸對的單字比例
export function sentenceMatchRatio(expected: string, transcript: string): number {
  const a = normalizeWords(expected);
  const b = normalizeWords(transcript);
  return a.length === 0 ? 0 : lcsCount(a, b) / a.length;
}

// 兩個字差幾個字母（編輯距離）
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// 單字口說專用同音字組：獨立唸一個英文單字沒有上下文時，Chrome WebSpeech 極常把同音字互相轉寫；
// 僅在 checkVoice 單字比對時生效，絕對不套用在拼字或句子模式（避免 no/know 等混淆）。
const HOMOPHONE_GROUPS: readonly (readonly string[])[] = [
  ['KNOW', 'NO'], ['KNOWS', 'NOSE'], ['KNEW', 'NEW'], ['KNIGHT', 'NIGHT'], ['KNOT', 'NOT'],
  ['SEE', 'SEA', 'C'], ['SUN', 'SON'], ['HERE', 'HEAR'], ['HOUR', 'OUR'], ['WEAR', 'WHERE'],
  ['BLUE', 'BLEW'], ['RED', 'READ'], ['RIGHT', 'WRITE', 'RITE'], ['BUY', 'BY', 'BYE'],
  ['MEET', 'MEAT'], ['WEEK', 'WEAK'], ['WAIT', 'WEIGHT'], ['MAIL', 'MALE'], ['PAIR', 'PEAR', 'PARE'],
  ['SALE', 'SAIL'], ['PEACE', 'PIECE'], ['STEAL', 'STEEL'], ['WHOLE', 'HOLE'], ['BRAKE', 'BREAK'],
  ['BOARD', 'BORED'], ['WOOD', 'WOULD'], ['DEER', 'DEAR'], ['FARE', 'FAIR'], ['EYE', 'I'],
  ['ARE', 'R'], ['BE', 'BEE', 'B'], ['TEA', 'TEE', 'T'], ['ONE', 'WON'], ['TWO', 'TO', 'TOO'],
  ['FOUR', 'FOR', 'FORE'], ['EIGHT', 'ATE'], ['CITE', 'SITE', 'SIGHT'], ['ALLOWED', 'ALOUD'],
  ['PRINCIPAL', 'PRINCIPLE'], ['THERE', 'THEIR'], ['TAIL', 'TALE'], ['PLAIN', 'PLANE'],
  ['FLOUR', 'FLOWER'], ['WAIST', 'WASTE'], ['STAIR', 'STARE'], ['WEATHER', 'WHETHER'],
  ['SELL', 'CELL'], ['CENT', 'SCENT', 'SENT'], ['BARE', 'BEAR'], ['SOUL', 'SOLE'],
  ['PAIN', 'PANE'], ['MAIN', 'MANE'], ['MAID', 'MADE'], ['ROAD', 'RODE', 'ROWED'],
  ['ROLE', 'ROLL'], ['SEAM', 'SEEM'], ['SEEN', 'SCENE'], ['HEAL', 'HEEL'], ['SOAR', 'SORE'],
  ['COURSE', 'COARSE'], ['MORNING', 'MOURNING'], ['PEAK', 'PEEK'], ['STATIONARY', 'STATIONERY'],
  ['COMPLEMENT', 'COMPLIMENT'], ['WONDER', 'WANDER'], ['CHECK', 'CHEQUE'], ['ALTAR', 'ALTER'],
  ['AISLE', 'ISLE'], ['BAND', 'BANNED'], ['BERRY', 'BURY'],
  ['DIE', 'DYE'], ['DUAL', 'DUEL'], ['FEAT', 'FEET'], ['FINED', 'FIND'],
  ['FLEE', 'FLEA'], ['GENE', 'JEAN'], ['GRATE', 'GREAT'], ['GROAN', 'GROWN'], ['HAIR', 'HARE'],
  ['HALL', 'HAUL'], ['HAY', 'HEY'], ['HERD', 'HEARD'], ['HI', 'HIGH'], ['HYMN', 'HIM'],
  ['IN', 'INN'], ['JEWEL', 'JOULE'], ['KNIT', 'NIT'], ['LEAD', 'LED'], ['LEAK', 'LEEK'],
  ['LOAN', 'LONE'], ['MINER', 'MINOR'], ['MISSED', 'MIST'], ['MUSCLE', 'MUSSEL'],
  ['NONE', 'NUN'], ['OAR', 'OR', 'ORE'], ['PAIL', 'PALE'], ['PASSED', 'PAST'], ['POOR', 'POUR'],
  ['PRAY', 'PREY'], ['PROFIT', 'PROPHET'], ['RAIN', 'REIGN', 'REIN'], ['RAISE', 'RAYS'],
  ['REAL', 'REEL'], ['RING', 'WRING'], ['ROOT', 'ROUTE'], ['ROSE', 'ROWS'], ['SAUCE', 'SOURCE'],
  ['SOW', 'SEW', 'SO'], ['SUITE', 'SWEET'], ['TEAM', 'TEEM'], ['THREW', 'THROUGH'],
  ['THRONE', 'THROWN'], ['TIDE', 'TIED'], ['TIRE', 'TYRE'], ['TOE', 'TOW'], ['VAIN', 'VEIN'],
  ['WARE', 'WEAR', 'WHERE'], ['WAY', 'WEIGH'], ['WHICH', 'WITCH'],
];
const HOMOPHONE_MAP = new Map<string, Set<string>>();
for (const group of HOMOPHONE_GROUPS) {
  const expanded = new Set(group.map(g => g.toUpperCase()));
  for (const word of expanded) {
    const existing = HOMOPHONE_MAP.get(word);
    if (existing) {
      for (const item of expanded) existing.add(item);
    } else {
      HOMOPHONE_MAP.set(word, new Set(expanded));
    }
  }
}

// 僅對「原始單字縮寫寫法」對應目標單字同音（例如 Chrome 單唸時寫成 "they're" 對應 THERE／THEIR），
// 不把展開後的完整兩個字（例如 "they are"）當成單字同音等價。
const CONTRACTION_HOMOPHONES: Record<string, readonly string[]> = {
  THERE: ["THEY'RE"],
  THEIR: ["THEY'RE"],
  YOUR: ["YOU'RE"],
  WHOSE: ["WHO'S"],
  ITS: ["IT'S"],
};

// 辨識出來的字算不算唸對：完全一樣、單複數（reservation / reservations），
// 或長字只差一個字母（辨識引擎常見的小誤差，例如 luggage → luggages）
// 長單字容許的誤差：電腦/手機麥克風收音常見一兩個音素微差（例如 helicopter 聽成 hellicopter，accommodation 聽成 accomadation）。
// 短字維持嚴格避免誤判（例如 apple 不能算 apply、start 不能算 restart）
const CONFUSABLE_PAIRS = [
  ['INCREASE', 'DECREASE'], ['ALTITUDE', 'ATTITUDE'], ['ECONOMIC', 'ECONOMICAL'],
] as const;
const isConfusablePair = (a: string, b: string) =>
  CONFUSABLE_PAIRS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

function hasSentenceSemanticMismatch(expWords: string[], heardWords: string[]): boolean {
  const uniqueExp = [...new Set(expWords)];
  const uniqueHeard = [...new Set(heardWords)];
  const sensitive = new Set<string>();
  for (const e of uniqueExp) {
    for (const h of uniqueHeard) {
      if (e !== h && (hasOpposingPrefixMismatch(h, e) || isConfusablePair(h, e))) {
        sensitive.add(e);
        sensitive.add(h);
      }
    }
  }
  if (sensitive.size === 0) return false;
  const expSeq = expWords.filter(w => sensitive.has(w));
  const heardSeq = heardWords.filter(w => sensitive.has(w));
  return heardSeq.length !== expSeq.length || lcsCount(expSeq, heardSeq) !== expSeq.length;
}

const wordTolerance = (len: number) => (len >= 12 ? 3 : len >= 8 ? 2 : len >= 6 ? 1 : 0);
function wordMatches(heard: string, target: string): boolean {
  if (heard === target) return true;
  if (isConfusablePair(heard, target)) return false;
  if (heard === `${target}S` || heard === `${target}ES` || `${heard}S` === target) return true;
  // 反義前綴保護（R2）：若相差否定/反義前綴（如 conspicuous vs inconspicuous），絕不容錯
  if (hasOpposingPrefixMismatch(heard, target)) return false;
  if (HOMOPHONE_MAP.get(target)?.has(heard)) return true;
  const tol = wordTolerance(target.length);
  return tol > 0 && Math.abs(heard.length - target.length) <= tol && editDistance(heard, target) <= tol;
}
// 辨識結果把一個字拆成幾個詞（例如 heli copter）：相鄰 1～3 個詞合起來比對
function anySpanMatches(words: string[], target: string): boolean {
  for (let i = 0; i < words.length; i++) {
    let joined = '';
    for (let j = i; j < Math.min(words.length, i + 3); j++) {
      joined += words[j];
      if (wordMatches(joined, target)) return true;
    }
  }
  return false;
}

// transcripts：辨識引擎給的所有候選，任何一個唸對就算對
export function checkVoice(q: Question, transcripts: string | string[]): boolean {
  const heardList = Array.isArray(transcripts) ? transcripts : [transcripts];
  const candidates = [q.ans, ...(q.accept ?? []), ...(q.spellAccept ?? [])];
  return heardList.some(transcript => {
    const rawSingle = transcript.trim().toUpperCase().replace(/[’]/g, "'");
    const heardWords = normalizeWords(transcript);
    if (heardWords.length === 0) return false;
    const joined = heardWords.join('');
    return candidates.some(c => {
      const expWords = normalizeWords(c);
      if (expWords.length === 0) return false;
      if (expWords.length > 1) {
        // 關鍵否定詞一致性／順序對齊與反義前綴／混淆詞句義保護
        if (hasSentenceSemanticMismatch(expWords, heardWords)) return false;
        const alignedRatio = negationAlignedMatchRatio(expWords, heardWords);
        return alignedRatio !== null && alignedRatio >= SENTENCE_PASS_RATIO;
      }
      const target = expWords[0];
      if (CONTRACTION_HOMOPHONES[target]?.includes(rawSingle)) return true;
      return anySpanMatches(heardWords, target) || joined === target;
    });
  });
}

// 只聽到開頭一小段（例如 helicopter 只聽到 "Hel"）：收音被提早切斷，不是唸錯，讓玩家免費再唸一次
export function isVoiceFragment(q: Question, transcripts: string[]): boolean {
  const target = normalizeWords(q.speak ?? q.ans).join('');
  const words = normalizeWords(transcripts[0] ?? '').filter(w => !['UH', 'UM', 'AH', 'OH', 'A', 'THE'].includes(w));
  const heard = words.join('');
  if (!heard) return true;
  if (heard.length <= target.length * 0.65) {
    if (target.startsWith(heard.slice(0, 2))) return true;
    if (words.some(w => target.startsWith(w.slice(0, 2)))) return true;
  }
  return false;
}

// 從題目描述取出中文提示，例如「請拼出：書本」→「書本」、「填空題：B U D G _ T (預算)」→「預算」
export function questionHint(q: Question): string {
  // 只有填空題的中文放在最後的括號裡；其他題目的中文本身可能就有括號（例如「附加（檔案）」），整段都要
  if (q.desc.startsWith('填空題')) {
    const paren = q.desc.match(/[(（]([^)）]+)[)）]\s*$/);
    if (paren) return paren[1];
  }
  if (q.type === 'choice') return '';
  return (q.desc.split('：').pop() ?? '').trim();
}

// 瀏覽器不支援語音辨識時，把單字語音題改為拼寫題，讓玩家仍能練到這個字
export function voiceFallback(q: Question): Question {
  if (q.type !== 'voice') return q;
  // 只帶「同義寫法」；辨識容錯（accept）是給語音用的，拼寫時不能算對
  if (/^[A-Z]+$/.test(q.ans)) return { ...q, type: 'spell', desc: `請拼出：${questionHint(q)}`, accept: undefined };
  // 片語、短句（例如 GOOD MORNING）：鍵盤只能打字母，所以去掉空格與撇號連在一起拼
  const letters = q.ans.replace(/[^A-Z]/g, '');
  return { ...q, type: 'spell', ans: letters, desc: `請先聽發音，再拼出英文（不用打空格）：${questionHint(q)}`, accept: undefined, spellAccept: undefined };
}

// 拼寫／填空的進度顯示：拼寫顯示字母格，填空把已輸入的字母填進題目的空格
export interface AnswerSlot {
  char: string;
  blank: boolean;
}

export function answerSlots(q: Question, typed: string): AnswerSlot[] {
  if (q.type === 'spell') {
    // 格子數是答案的長度；打的是較長的可接受拼法（例如 THANKYOU）時跟著延長
    const n = Math.max(q.ans.length, typed.length);
    return Array.from({ length: n }, (_, i) => ({ char: typed[i] ?? '', blank: true }));
  }
  if (q.type === 'fill') {
    const pattern = (q.desc.split('：').pop() ?? '').split(/[(（]/)[0].trim().split(/\s+/);
    let i = 0;
    return pattern.map(ch => (ch === '_' ? { char: typed[i++] ?? '', blank: true } : { char: ch, blank: false }));
  }
  return [];
}

// 選擇題：把正確選項填回題目，得到完整句子供學習回饋使用
export function completedSentence(q: Question): string {
  if (q.type !== 'choice' || !q.options) return '';
  const answer = q.options.find(o => o.startsWith(`${q.ans}.`))?.replace(/^[A-D]\.\s*/, '') ?? '';
  const sentence = q.desc.replace(/^【[^】]*】/, '').trim();
  return sentence.includes('___') ? sentence.replace('___', answer) : '';
}

// 這一題「答案」要唸的英文（答錯回饋、錯題本、圖鑑共用）：
// 聽力題唸題目播放的英文；有空格的句子唸填好答案的完整句子；正確選項是英文就唸選項；
// 都沒有就是空字串（不要把中文選項或空白交給英文語音去唸——會沒有聲音）
export function questionAudio(q: Question): string {
  const sentence = completedSentence(q);
  if (sentence) return sentence;
  if (q.speak?.trim()) return q.speak;
  if (q.type !== 'choice') return q.ans;
  const option = q.options?.find(o => o.startsWith(`${q.ans}.`))?.replace(/^[A-D]\.\s*/, '') ?? '';
  return /[A-Za-z]/.test(option) ? option : '';
}

// 援軍：連續答錯幾次後出現
export const ASSIST_STREAK = 3;

export interface Assist {
  hiddenOptions: string[]; // 選擇題：被刪掉的兩個錯誤選項
  revealed: string;        // 拼寫／填空：預先填好的字母
  showWord: boolean;       // 語音題：直接顯示要唸的單字
}

export function buildAssist(q: Question, random: () => number = Math.random): Assist {
  const assist: Assist = { hiddenOptions: [], revealed: '', showWord: false };
  if (q.type === 'choice') {
    const wrong = CHOICE_LETTERS.filter(l => l !== q.ans);
    assist.hiddenOptions = shuffleArray(wrong, random).slice(0, 2);
  } else if ((q.type === 'spell' || q.type === 'fill') && q.ans.length > 1) {
    // 只剩一個字母的填空題不提示，否則等於直接給答案
    assist.revealed = q.ans[0];
  } else if (q.type === 'voice') {
    assist.showWord = true;
  }
  return assist;
}

// 錯題紀錄的 key：同一題型同一答案視為同一題
export function questionKey(q: Question): string {
  return `${q.type}:${q.type === 'choice' ? `${q.desc}${q.speak ? `|${q.speak}` : ''}` : q.ans}`;
}

// 第一場戰鬥：把同一關的題目依難度排序（選擇題最簡單、再來是短的拼寫），
// 讓新玩家前幾題一定答得出來、先建立信心。題目本身不變，只換順序。
const TYPE_EASE: Record<string, number> = { choice: 0, spell: 1, fill: 2, voice: 3 };
export function easeOrder(questions: Question[]): Question[] {
  const score = (q: Question) => (TYPE_EASE[q.type] ?? 2) * 100 + q.ans.length;
  return [...questions].sort((a, b) => score(a) - score(b));
}
