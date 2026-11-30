import { it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const builder=fileURLToPath(new URL('./build.mjs',import.meta.url));
function rejectedBuildPreservesFiles(data, expectedError) {
 const dir=mkdtempSync(join(tmpdir(),'enggame-bank-preflight-'));
 try {
  mkdirSync(join(dir,'scripts/question-bank/sources'),{recursive:true});
  mkdirSync(join(dir,'src/game/questions/bank'),{recursive:true});
  writeFileSync(join(dir,'scripts/question-bank/sources/001-fixture.mjs'),`export const data=${JSON.stringify(data)};`);
  const files=[6,7,8].flatMap(r=>[`r${r}.json`,`vocab-r${r}.json`]);
  for(const file of files)writeFileSync(join(dir,'src/game/questions/bank',file),`original:${file}`);
  const result=spawnSync(process.execPath,[builder],{cwd:dir,encoding:'utf8'});
  expect(result.error).toBeUndefined();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(expectedError);
  for(const file of files)expect(readFileSync(join(dir,'src/game/questions/bank',file),'utf8')).toBe(`original:${file}`);
 } finally {rmSync(dir,{recursive:true,force:true});}
}
it('rejects a spaced fill target before replacing any existing bank',()=>{
 rejectedBuildPreservesFiles({6:{reading:[[1,'A valid earlier region','right|wrong|other|last','fixture']]},7:{fills:[['BOTTLE NECK','n.','fixture','A fixture.','測試。']]}},'001-fixture.mjs: r7 fills: expected one uppercase word');
});
it('keeps every existing file intact when the last region has duplicate questions',()=>{
 const duplicate=[1,'A repeated final-region question','right|wrong|other|last','fixture'];
 rejectedBuildPreservesFiles({6:{reading:[[1,'A valid earlier region','right|wrong|other|last','fixture']]},8:{reading:[duplicate,duplicate]}},'r8: duplicate questions');
});
it('normalizes typographic apostrophes consistently for speech answers and vocabulary lookup',()=>{
 const dir=mkdtempSync(join(tmpdir(),'enggame-bank-apostrophe-'));
 try {
  mkdirSync(join(dir,'scripts/question-bank/sources'),{recursive:true});
  mkdirSync(join(dir,'src/game/questions/bank'),{recursive:true});
  const data={6:{voices:[['someone else’s answer','別人的回答',3]]}};
  writeFileSync(join(dir,'scripts/question-bank/sources/001-fixture.mjs'),`export const data=${JSON.stringify(data)};`);
  const result=spawnSync(process.execPath,[builder],{cwd:dir,encoding:'utf8'});
  expect(result.status,result.stderr).toBe(0);
  const bank=JSON.parse(readFileSync(join(dir,'src/game/questions/bank/r6.json'),'utf8'));
  const vocab=JSON.parse(readFileSync(join(dir,'src/game/questions/bank/vocab-r6.json'),'utf8'));
  const q=bank.normal[0];
  expect(q.ans).toBe("SOMEONE ELSE'S ANSWER");
  expect(q.speak).toBe("someone else's answer");
  expect(vocab[q.vocabId].word).toBe(q.speak);
 } finally {rmSync(dir,{recursive:true,force:true});}
});

it('merges source updates into a >500KB existing r6.json while keeping external items and vocab', () => {
 const dir = mkdtempSync(join(tmpdir(), 'enggame-bank-r6merge-'));
 try {
  mkdirSync(join(dir, 'scripts/question-bank/sources'), { recursive: true });
  mkdirSync(join(dir, 'src/game/questions/bank'), { recursive: true });
  const data = {
   6: {
    reading: [[2, 'Updated source reading prompt', 'Updated right|Updated wrong 1|Updated wrong 2|Updated wrong 3', 'updated explain']],
   },
  };
  writeFileSync(join(dir, 'scripts/question-bank/sources/001-fixture.mjs'), `export const data=${JSON.stringify(data)};`);
  const existing = {
   normal: [
    {
     type: 'choice', skill: 'reading', difficulty: 1, knowledgeType: 'discourse',
     desc: 'Updated source reading prompt',
     options: ['A. Old wrong 1', 'B. Old wrong 2', 'C. Old wrong 3', 'D. Old right'],
     ans: 'D', explain: 'old explain',
    },
    {
     type: 'choice', skill: 'reading', difficulty: 1, knowledgeType: 'discourse',
     desc: 'External preserved question',
     options: ['A. Keep', 'B. Other 1', 'C. Other 2', 'D. Other 3'],
     ans: 'A', explain: 'x'.repeat(520000),
    },
   ],
   boss: [],
  };
  writeFileSync(join(dir, 'src/game/questions/bank/r6.json'), JSON.stringify(existing, null, 2));
  writeFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), '{"KEEP":true}');
  const result = spawnSync(process.execPath, [builder], { cwd: dir, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  const merged = JSON.parse(readFileSync(join(dir, 'src/game/questions/bank/r6.json'), 'utf8'));
  expect(merged.normal).toHaveLength(2);
  expect(merged.normal[0].ans).toBe('D');
  expect(merged.normal[0].options[3]).toBe('D. Updated right');
  expect(merged.normal[0].explain).toBe('updated explain');
  expect(merged.normal[1].desc).toBe('External preserved question');
  expect(readFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), 'utf8')).toBe('{"KEEP":true}');
 } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('aborts cleanly before overwriting when an existing >500KB r6.json has invalid JSON', () => {
 const dir = mkdtempSync(join(tmpdir(), 'enggame-bank-r6corrupt-'));
 try {
  mkdirSync(join(dir, 'scripts/question-bank/sources'), { recursive: true });
  mkdirSync(join(dir, 'src/game/questions/bank'), { recursive: true });
  const data = {
   6: {
    reading: [[1, 'Source reading prompt', 'Right|Wrong 1|Wrong 2|Wrong 3', 'explain']],
   },
  };
  writeFileSync(join(dir, 'scripts/question-bank/sources/001-fixture.mjs'), `export const data=${JSON.stringify(data)};`);
  const brokenR6 = '{"normal":[' + ' '.repeat(520000);
  writeFileSync(join(dir, 'src/game/questions/bank/r6.json'), brokenR6);
  writeFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), '{"KEEP":true}');
  const result = spawnSync(process.execPath, [builder], { cwd: dir, encoding: 'utf8' });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('r6: invalid existing');
  expect(readFileSync(join(dir, 'src/game/questions/bank/r6.json'), 'utf8')).toBe(brokenR6);
  expect(readFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), 'utf8')).toBe('{"KEEP":true}');
 } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('aborts cleanly before overwriting when a <=500KB truncated or invalid r6.json exists', () => {
 for (const brokenSmallR6 of ['{"normal":[', '{"wrong":true}']) {
  const dir = mkdtempSync(join(tmpdir(), 'enggame-bank-r6smallcorrupt-'));
  try {
   mkdirSync(join(dir, 'scripts/question-bank/sources'), { recursive: true });
   mkdirSync(join(dir, 'src/game/questions/bank'), { recursive: true });
   const data = {
    6: {
     reading: [[1, 'Source reading prompt', 'Right|Wrong 1|Wrong 2|Wrong 3', 'explain']],
    },
   };
   writeFileSync(join(dir, 'scripts/question-bank/sources/001-fixture.mjs'), `export const data=${JSON.stringify(data)};`);
   writeFileSync(join(dir, 'src/game/questions/bank/r6.json'), brokenSmallR6);
   writeFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), '{"KEEP":true}');
   const result = spawnSync(process.execPath, [builder], { cwd: dir, encoding: 'utf8' });
   expect(result.status).not.toBe(0);
   expect(result.stderr).toContain('r6: invalid existing');
   expect(readFileSync(join(dir, 'src/game/questions/bank/r6.json'), 'utf8')).toBe(brokenSmallR6);
   expect(readFileSync(join(dir, 'src/game/questions/bank/vocab-r6.json'), 'utf8')).toBe('{"KEEP":true}');
  } finally { rmSync(dir, { recursive: true, force: true }); }
 }
});
