import { describe, expect, it } from 'vitest';
import type { Question } from './types';
import { isVoiceFragment, questionAudio,
  applyLetter, checkChoice, checkVoice, isLenientStage,
  questionHint, sentenceMatchRatio, shuffleChoice, speedMultiplier,
} from './battle';

const choiceQ: Question = { type: 'choice', desc: 'I ___ a student.', options: ['A. am', 'B. is', 'C. are', 'D. be'], ans: 'A' };

describe('shuffleChoice', () => {
  it('keeps the correct answer text attached to the new answer letter', () => {
    for (let seed = 0; seed < 20; seed++) {
      let s = seed;
      const random = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      const shuffled = shuffleChoice(choiceQ, random);
      const correct = shuffled.options!.find(o => o.startsWith(shuffled.ans + '.'));
      expect(correct).toBe(`${shuffled.ans}. am`);
      expect(shuffled.options!.map(o => o[0])).toEqual(['A', 'B', 'C', 'D']);
    }
  });

  it('leaves non-choice questions untouched', () => {
    const q: Question = { type: 'spell', desc: '請拼出：書本', ans: 'BOOK' };
    expect(shuffleChoice(q)).toBe(q);
  });

  it('remaps option letters referenced in explain across all 24 permutations while preserving content letters', () => {
    const base: Question = {
      type: 'choice',
      desc: 'The lamp is ___ the desk.',
      options: ['A. in', 'B. on', 'C. of', 'D. to'],
      ans: 'B',
      explain:
        '正確答案是 B。選項 A in 是在裡面；B on 是在表面上；C of 和 D to 不合。選項 A、C、D 皆錯，(B) 為正解，故選 B。維生素（A）與 Vitamin A / Option A 不變。',
    };
    const perms: number[][] = [];
    const permute = (arr: number[], l = 0) => {
      if (l === arr.length - 1) { perms.push([...arr]); return; }
      for (let i = l; i < arr.length; i++) {
        [arr[l], arr[i]] = [arr[i], arr[l]];
        permute(arr, l + 1);
        [arr[l], arr[i]] = [arr[i], arr[l]];
      }
    };
    permute([0, 1, 2, 3]);
    expect(perms).toHaveLength(24);

    for (const perm of perms) {
      // shuffleArray picks index j = floor(random() * (i + 1)) from i = 3 down to 1
      const working = [0, 1, 2, 3];
      const rolls: number[] = [];
      for (let i = 3; i > 0; i--) {
        const idx = working.indexOf(perm[i]);
        rolls.push((idx + 0.1) / (i + 1));
        [working[i], working[idx]] = [working[idx], working[i]];
      }
      let step = 0;
      const shuffled = shuffleChoice(base, () => rolls[step++] ?? 0);
      const letterFor = (word: string) => shuffled.options!.find(o => o.endsWith(`. ${word}`))![0];
      const inL = letterFor('in');
      const onL = letterFor('on');
      const ofL = letterFor('of');
      const toL = letterFor('to');
      expect(shuffled.ans).toBe(onL);
      expect(shuffled.explain).toBe(
        `正確答案是 ${onL}。選項 ${inL} in 是在裡面；${onL} on 是在表面上；${ofL} of 和 ${toL} to 不合。選項 ${inL}、${ofL}、${toL} 皆錯，(${onL}) 為正解，故選 ${onL}。維生素（A）與 Vitamin A / Option A 不變。`,
      );
    }

    const englishOnly: Question = {
      type: 'choice',
      desc: 'Select the nutrient.',
      options: ['A. Vitamin A', 'B. Iron', 'C. Zinc', 'D. Water'],
      ans: 'A',
      explain: '(A) Vitamin A is essential; Option A matches.',
    };
    expect(shuffleChoice(englishOnly, () => 0).explain).toBe(englishOnly.explain);
  });
});

describe('applyLetter', () => {
  const q: Question = { type: 'spell', desc: '請拼出：書本', ans: 'BOOK' };
  it('lets the player type freely up to the answer length (judged only on submit)', () => {
    // 自由輸入、不當場判定；最多打到答案的長度
    expect(applyLetter(q, '', 'b')).toBe('B');
    expect(applyLetter(q, 'BO', 'X')).toBe('BOX');
    expect(applyLetter(q, 'BOOK', 'S')).toBe('BOOK');
  });
});

describe('checkChoice', () => {
  it('is case-insensitive', () => {
    expect(checkChoice(choiceQ, 'a')).toBe(true);
    expect(checkChoice(choiceQ, 'B')).toBe(false);
  });
});

describe('voice', () => {
  it('matches single words as whole words, including accept list', () => {
    const q: Question = { type: 'voice', desc: '', ans: 'START', accept: ['STAR'] };
    expect(checkVoice(q, 'start')).toBe(true);
    expect(checkVoice(q, 'a star')).toBe(true);
    expect(checkVoice(q, 'restart')).toBe(false);
  });

  it('長單字容許電腦麥克風常見的誤聽：差兩個字母、或被拆成幾個詞', () => {
    const q: Question = { type: 'voice', desc: '請唸出單字：直升機', ans: 'HELICOPTER', speak: 'helicopter' };
    expect(checkVoice(q, 'Helicopter')).toBe(true);
    expect(checkVoice(q, 'hellicopter')).toBe(true);
    expect(checkVoice(q, 'a helicopters')).toBe(true);
    expect(checkVoice(q, 'heli copter')).toBe(true);
    expect(checkVoice(q, 'helly copter')).toBe(true);
    expect(checkVoice(q, 'apple')).toBe(false);
    expect(checkVoice(q, 'hello')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '', ans: 'APPLE' }, 'apply')).toBe(false);
  });

  it('passes sentences at 80% of words in order', () => {
    const q: Question = { type: 'voice', desc: '', ans: 'PLEASE SEND ME THE REPORT TODAY' };
    expect(sentenceMatchRatio(q.ans, 'please send me the report today')).toBe(1);
    expect(checkVoice(q, 'please send me a report today')).toBe(true); // 5/6 ≈ 83%
    expect(checkVoice(q, 'please send report')).toBe(false); // 3/6
  });

  it('treats contractions from speech recognition as the full form', () => {
    expect(checkVoice({ type: 'voice', desc: '', ans: 'I AM AN ENGINEER' }, "I'm an engineer")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '', ans: 'DO NOT WORRY ABOUT IT' }, 'don’t worry about it')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '', ans: 'LET US GO SWIMMING' }, "let's go swimming")).toBe(true);
  });

  it('R2回歸：反義前綴保護（INCONSPICUOUS 唸成 conspicuous 絕不能算對）', () => {
    const q: Question = { type: 'voice', desc: '請唸出單字：不顯眼的', ans: 'INCONSPICUOUS', speak: 'inconspicuous' };
    expect(checkVoice(q, 'inconspicuous')).toBe(true);
    expect(checkVoice(q, 'inconspicous')).toBe(true); // 合理微小發音誤差容錯仍生效
    expect(checkVoice(q, 'conspicuous')).toBe(false); // 缺少反義前綴 IN-，意思相反，必須判定失敗！
  });

  it('R2回歸：關鍵否定詞保護（漏唸 NOT 導致整句意思顛倒，絕不能算對）', () => {
    const q1: Question = {
      type: 'voice',
      desc: '',
      ans: 'COMPARABLE PRICES DO NOT ESTABLISH INTERCHANGEABLE FUNCTIONS',
      speak: 'Comparable prices do not establish interchangeable functions',
    };
    // 完整唸出包含 NOT：通過
    expect(checkVoice(q1, 'comparable prices do not establish interchangeable functions')).toBe(true);
    // 漏唸 NOT：即使單字匹配率達 6/7 (85.7%)，也必須判定失敗！
    expect(checkVoice(q1, 'comparable prices do establish interchangeable functions')).toBe(false);

    const q2: Question = {
      type: 'voice',
      desc: '',
      ans: 'SINCERE MOTIVES DO NOT BY THEMSELVES VINDICATE OUTCOMES',
      speak: 'Sincere motives do not by themselves vindicate outcomes',
    };
    expect(checkVoice(q2, 'sincere motives do not by themselves vindicate outcomes')).toBe(true);
    expect(checkVoice(q2, 'sincere motives do by themselves vindicate outcomes')).toBe(false);
  });
});

describe('combo timer rules', () => {
  it('rewards fast answers', () => {
    expect(speedMultiplier(3000)).toBe(1.5);
    expect(speedMultiplier(8000)).toBe(1.2);
    expect(speedMultiplier(15_000)).toBe(1);
  });

  it('the first 25 stages are lenient', () => {
    expect(isLenientStage(0)).toBe(true);
    expect(isLenientStage(24)).toBe(true);
    expect(isLenientStage(25)).toBe(false);
  });
});

describe('questionHint', () => {
  it('extracts the Chinese hint from desc', () => {
    expect(questionHint({ type: 'spell', desc: '請拼出：書本', ans: 'BOOK' })).toBe('書本');
    expect(questionHint({ type: 'fill', desc: '填空題：B U D G _ T (預算)', ans: 'E' })).toBe('預算');
    expect(questionHint(choiceQ)).toBe('');
  });
});

describe('口說轉拼寫：辨識容錯不能當成正確拼法（N1）', () => {
  it('全題庫掃描：拼寫時只接受答案與同義寫法', async () => {
    const { LEVELS, getPool } = await import('./QuestionData');
    const { voiceFallback, checkTypedAnswer } = await import('./battle');
    let checked = 0;
    for (const level of LEVELS) {
      const pool = getPool(level);
      for (const q of [...pool.normal, ...pool.boss]) {
        if (q.type !== 'voice') continue;
        const spell = voiceFallback(q);
        if (spell.type !== 'spell') continue;
        checked++;
        expect(checkTypedAnswer(spell, q.ans.replace(/[^A-Z]/g, ''))).toBe(true); // 鍵盤只打得出字母
        for (const heard of q.accept ?? []) {
          if (!(q.spellAccept ?? []).includes(heard)) expect(checkTypedAnswer(spell, heard)).toBe(false);
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('同義寫法在拼寫與口說都接受；誤聽只在口說接受', async () => {
    const { voiceFallback, checkTypedAnswer, checkVoice } = await import('./battle');
    const thank = { type: 'voice', desc: '請唸出單字：謝謝', ans: 'THANK', speak: 'thank you', spellAccept: ['THANKS', 'THANKYOU'] };
    expect(checkTypedAnswer(voiceFallback(thank), 'THANKS')).toBe(true);
    expect(checkVoice(thank, 'thanks')).toBe(true);
    const start = { type: 'voice', desc: '請唸出單字：開始', ans: 'START', speak: 'start', accept: ['STAR'] };
    expect(checkVoice(start, 'star')).toBe(true);
    expect(checkTypedAnswer(voiceFallback(start), 'STAR')).toBe(false);
  });
});

describe('questionAudio：答案要唸的英文', () => {
  it('聽力題唸題目播放的英文，不唸中文選項或空白', () => {
    const word = { type: 'choice', skill: 'listening' as const, desc: '🎧 聽一聽，選出正確的意思', speak: 'Office', options: ['A. 辦公室', 'B. 餐廳', 'C. 機場', 'D. 飯店'], ans: 'A' };
    expect(questionAudio(word)).toBe('Office');
    const reply = { type: 'choice', skill: 'listening' as const, desc: '🎧 聽到這句話，最適合的回應是？', speak: 'Whose bag is this?', options: ['A. It belongs to Mr. Lin.', 'B. x', 'C. y', 'D. z'], ans: 'A' };
    expect(questionAudio(reply)).toBe('Whose bag is this?');
  });

  it('有空格的句子唸完整句子；選項是英文就唸選項；都沒有就不唸', () => {
    expect(questionAudio({ type: 'choice', desc: '【生活文法】She ___ a teacher.', options: ['A. is', 'B. am'], ans: 'A' })).toBe('She is a teacher.');
    expect(questionAudio({ type: 'choice', desc: '早餐的英文是？', options: ['A. breakfast', 'B. lunch'], ans: 'A' })).toBe('breakfast');
    expect(questionAudio({ type: 'choice', desc: '【短文理解】How much?', options: ['A. $120', 'B. $90'], ans: 'A' })).toBe('');
    expect(questionAudio({ type: 'spell', desc: '請拼出：書', ans: 'BOOK', speak: 'book' })).toBe('book');
  });
});

describe('isVoiceFragment：收音被切斷', () => {
  const heli = { type: 'voice', desc: '請唸出單字：直升機', ans: 'HELICOPTER', speak: 'helicopter' };
  it('只聽到開頭一小段算被切斷（免費重唸）；唸成別的字不算', () => {
    expect(isVoiceFragment(heli, ['Hel'])).toBe(true);
    expect(isVoiceFragment(heli, [''])).toBe(true);
    expect(isVoiceFragment(heli, ['apple'])).toBe(false);
    expect(isVoiceFragment(heli, ['helicopter'])).toBe(false);
  });
});

it('口說相近但不同義/反義詞不可由編輯距離放行，正常拼讀容錯保留', () => {
  for (const [target, heard] of [['INCREASE', 'decrease'], ['DECREASE', 'increase'], ['ALTITUDE', 'attitude'], ['ECONOMIC', 'economical']]) {
    expect(checkVoice({ type: 'voice', desc: '請唸出', ans: target }, heard)).toBe(false);
  }
  expect(checkVoice({ type: 'voice', desc: '請唸出', ans: 'HELICOPTER' }, 'hellicopter')).toBe(true);
});

describe('口說辨識全面強化：數字／時間／縮寫／英美拼法／複合詞／單字同音／全等級掃描', () => {
  it('辨識數字、序數與時間格式（如 2:00、2nd、10,000、0 trust、scope 3）', () => {
    expect(checkVoice({ type: 'voice', desc: '現在兩點整', ans: "IT IS TWO O'CLOCK" }, 'it is 2:00')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '在二樓', ans: 'ON THE SECOND FLOOR' }, 'on the 2nd floor')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '零信任架構', ans: 'ZERO TRUST ARCHITECTURE' }, '0 trust architecture')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '範疇三排放', ans: 'SCOPE THREE EMISSIONS' }, 'scope 3 emissions')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '兩千', ans: 'TWO THOUSAND' }, '2,000')).toBe(true);
    expect(isVoiceFragment({ type: 'voice', desc: '兩點整', ans: "TWO O'CLOCK", speak: "two o'clock" }, ['2'])).toBe(true);
    expect(isVoiceFragment({ type: 'voice', desc: '現在兩點整', ans: "IT IS TWO O'CLOCK", speak: "it is two o'clock" }, ['it'])).toBe(true);
  });

  it('擴充縮寫、英美拼字差異與連寫／拆詞複合詞皆可正確辨識，且否定保護不退讓', () => {
    expect(checkVoice({ type: 'voice', desc: '她會去', ans: 'SHE WOULD GO' }, "she'd go")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '在這裡', ans: 'HERE IS THE KEY' }, "here's the key")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '以前不在', ans: 'IT WAS NOT READY' }, "it wasn't ready")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '絕對不能去', ans: 'WE MUST NOT LEAVE' }, 'we must leave')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '毒丸防禦', ans: 'A POISON PILL DEFENCE' }, 'a poison pill defense')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '顏色', ans: 'COLOUR' }, 'color')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '勞動分工', ans: 'DIVISION OF LABOUR' }, 'division of labor')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '電子郵件', ans: 'EMAIL' }, 'e-mail')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '電子郵件', ans: 'E-MAIL' }, 'email')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '冰淇淋', ans: 'ICECREAM' }, 'ice cream')).toBe(true);
  });

  it('獨立單字口說接受同音字誤寫，但拼字備援仍嚴格拒絕錯拼同音字', async () => {
    const { voiceFallback, checkTypedAnswer } = await import('./battle');
    const twoQ: Question = { type: 'voice', desc: '請唸出單字：二', ans: 'TWO', speak: 'two' };
    expect(checkVoice(twoQ, 'too')).toBe(true);
    expect(checkVoice(twoQ, 'to')).toBe(true);
    expect(checkTypedAnswer(voiceFallback(twoQ), 'TOO')).toBe(false);

    const knowQ: Question = { type: 'voice', desc: '請唸出單字：知道', ans: 'KNOW', speak: 'know' };
    expect(checkVoice(knowQ, 'no')).toBe(true);
    expect(checkTypedAnswer(voiceFallback(knowQ), 'NO')).toBe(false);

    const seaQ: Question = { type: 'voice', desc: '請唸出單字：看見', ans: 'SEE', speak: 'see' };
    expect(checkVoice(seaQ, 'sea')).toBe(true);

    const aloudQ: Question = { type: 'voice', desc: '請唸出單字：被允許', ans: 'ALLOWED', speak: 'allowed' };
    expect(checkVoice(aloudQ, 'aloud')).toBe(true);

    expect(checkVoice({ type: 'voice', desc: '那裡', ans: 'THERE' }, "they're")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '那裡', ans: 'THERE' }, 'they are')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '你的', ans: 'YOUR' }, "you're")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '你的', ans: 'YOUR' }, 'you are')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '誰的', ans: 'WHOSE' }, "who's")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '它的', ans: 'ITS' }, "it's")).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '漂白', ans: 'BLEACH' }, 'breech')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '原因', ans: 'CAUSE' }, 'claws')).toBe(false);
  });

  it('句子模式仍嚴守反義前綴、混淆詞對與否定詞位置保護（防 unsafe/decrease/正反義對調/NOT 跨詞移位繞過）', () => {
    expect(checkVoice({ type: 'voice', desc: '我需要安全的車', ans: 'I NEED A CAR WHICH IS SAFE' }, 'I need a car which is unsafe')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '我們會提升產能效率', ans: 'WE WILL INCREASE PRODUCTION EFFICIENCY TODAY' }, 'We will decrease production efficiency today')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '不應忽視明確警告', ans: 'WE SHOULD NOT IGNORE THE CLEAR WARNINGS TODAY' }, 'We should ignore the clear warnings not today')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '沒有承諾幫忙', ans: 'I DID NOT PROMISE TO HELP YOU WITH YOUR HOMEWORK AFTER SCHOOL TODAY' }, 'I did promise not to help you with your homework after school today')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '並非真的想幫', ans: 'I DID NOT REALLY WANT TO HELP YOU WITH YOUR HOMEWORK AFTER SCHOOL TODAY' }, 'I did really want not to help you with your homework after school today')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '左右安全狀態', ans: 'THE SAFE DEVICE IS ON THE LEFT AND THE UNSAFE DEVICE IS ON THE RIGHT' }, 'the unsafe device is on the left and the safe device is on the right')).toBe(false);
    expect(checkVoice({ type: 'voice', desc: '不接受遲交', ans: 'HE DOES NOT ORDINARILY ACCEPT LATE WORK AFTER FRIDAY' }, 'he does not accept late work after friday')).toBe(true);
    expect(checkVoice({ type: 'voice', desc: '比較安全與不安全狀態', ans: 'COMPARE SAFE AND UNSAFE STATES CAREFULLY' }, 'compare safe and unsafe states carefully')).toBe(true);
  });

  it('世界王詠唱 checkChant 支援數字與全部 75 首古咒', async () => {
    const { CHANT_SPELLS, checkChant } = await import('./worldBoss');
    const c22 = CHANT_SPELLS.find(c => c.id === 'c22')!;
    expect(checkChant(c22, 'The sovereign realm shall endure for 10,000 years!')).toBe(true);
    for (const spell of CHANT_SPELLS) {
      expect(checkChant(spell, spell.en.toLowerCase()), `${spell.id} en`).toBe(true);
      expect(checkChant(spell, spell.speak), `${spell.id} speak`).toBe(true);
    }
  });

  it('全等級（PRE + A1..C2）、程度測驗 diag、技能首領與 50 位英雄真名口說考驗皆可正確辨識', async () => {
    const { LEVELS, QUESTION_POOL } = await import('./QuestionData');
    const { PROLOGUE_KEY } = await import('./stageLayout');
    const { loadBank } = await import('./questions/bank/loader');
    const { HEROES } = await import('./heroes');
    const { trialQuestion } = await import('./trueName');
    const { prepareSkillBossPool, skillBossQuestions } = await import('./skillBosses');
    const { default: diag } = await import('./questions/bank/diag.json');

    for (let i = 0; i < LEVELS.length; i++) await loadBank(i);

    const regions = [PROLOGUE_KEY, ...LEVELS];
    for (const key of regions) {
      const pool = QUESTION_POOL[key];
      const allQs = [...(pool?.normal ?? []), ...(pool?.boss ?? [])];
      const voiceQs = allQs.filter(q => q.type === 'voice');
      expect(voiceQs.length, `${key} 應有口說題`).toBeGreaterThan(0);
      for (const q of voiceQs) {
        expect(checkVoice(q, q.ans.toLowerCase()), `${key} ans: ${q.ans}`).toBe(true);
        if (q.speak) expect(checkVoice(q, q.speak), `${key} speak: ${q.speak}`).toBe(true);
      }
    }

    const diagVoice = (diag as Question[]).filter(q => q.type === 'voice');
    expect(diagVoice.length).toBeGreaterThan(0);
    for (const q of diagVoice) {
      expect(checkVoice(q, q.ans.toLowerCase()), `diag ans: ${q.ans}`).toBe(true);
      if (q.speak) expect(checkVoice(q, q.speak), `diag speak: ${q.speak}`).toBe(true);
    }

    for (let region = 0; region < LEVELS.length; region++) {
      const bossPool = prepareSkillBossPool(region);
      const bossVoice = skillBossQuestions('speaking', bossPool);
      expect(bossVoice.length, `skillBoss R${region} 應有口說題`).toBeGreaterThan(0);
      for (const q of bossVoice) {
        expect(checkVoice(q, q.ans.toLowerCase()), `skillBoss R${region}: ${q.ans}`).toBe(true);
      }
    }

    for (const hero of HEROES) {
      const tq = trialQuestion(hero.id, 3, () => 0);
      expect(tq.kind).toBe('voice');
      const voiceQ: Question = { type: 'voice', desc: tq.prompt, ans: tq.answer, accept: tq.speak ? [tq.speak] : undefined };
      expect(checkVoice(voiceQ, tq.answer.toLowerCase()), `trueName ${hero.id} ans: ${tq.answer}`).toBe(true);
      if (tq.speak) expect(checkVoice(voiceQ, tq.speak), `trueName ${hero.id} speak: ${tq.speak}`).toBe(true);
    }
  });
});
