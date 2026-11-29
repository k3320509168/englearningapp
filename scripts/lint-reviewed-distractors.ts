import './loadBanks';
import { QUESTION_POOL, LEVELS } from '../src/game/QuestionData';

// 已修正明顯長度暗示的高階聽讀題。只約束已審過的題，舊候選另排審查。
const reviewed: [number, string, ('reading' | 'listening')?][] = [
  [6, "【語意】The system is reliable on the whole", "reading"],
  [6, "【短文】A reviewer praises a restaurant for using local produce", "reading"],
  [7, "【短文】A museum removed entry fees, and attendance doubled", "reading"],
  [7, "【短文】A compensation process requires evidence that the operator failed to provide", "reading"],
  [8, "【立場】The critic objects less to the categories themselves", "reading"],
  [8, "【修辭】The report treats the map’s blank spaces", "reading"],
  [6, "【語意】The new park is a welcome addition", "reading"],
  [7, "【短文】Two flatmates agree that chores should be shared fairly", "reading"],
  [8, "【短文】The treaty permits resistance to unlawful commands", "reading"],
  [6, 'The visitor centre is nearby as the crow flies'],
  [7, 'The process becomes circular when'],
  [7, 'The menu is concise, but'],
  [7, 'The assurance applies to the stated route'],
  [8, 'The narrative withholds the easy comfort'],
  [7, "For all the talk of innovation"],
  [8, "The anomaly may expose"],
  [6, "The confirmation sounded reassuring"],
  [8, "He need not be mendacious"],
  [8, "The review turns the diner"],
  [8, "The critic’s praise is qualified"],
  [7, "The offer restores access"],
  [7, "I would be wary"],
  [8, "The difficulty is not that the distinction"],
  [8, "What is presented as intellectual modesty"],
  [8, "It is not that the meal lacked pleasure"],
  [8, "For all its studied informality"],
  [6, "Seeing fewer birds today"],
  [8, "One can acknowledge the tact of the formulation while noticing that its tact depends on making the other party infer a refusal the speaker declines to own."],
  [7, "The agreement is durable only if the concession is understood as a genuine exchange rather than a favour that one side can withdraw at will."],
  [7, "The remark may have been meant kindly"],
  [8, "I am not imputing bad faith"],
  [8, "It is a peculiar form of responsiveness that requires the customer to translate the problem into a category that omits what made it a problem."],
  [8, "The austerity seems earned rather than affected"],
  [7, "I am wary of celebrating empowerment where the organisation has delegated the consequences but retained all the consequential choices."],
  [7, "The hospitality never felt calculated"],
  [7, "We have a convincing description of one event"],
  [7, "The restraint would seem evasive if the withheld explanation wer"],
  [8, "The poignancy lies not in what is said, but in how little the sp"],
  [6, "I would rather know that you cannot make it than keep the evenin"],
  [7, "The system accommodates routine cases reasonably well; the diffi"],
  [6, "I do not doubt that the captain wants peace; I doubt that demand"],
  [7, "【語意】The exception is discretionary, not automatic. Which expectation i", "reading"],
  [6, "【短文】A friend says, Any evening is fine, then rejects each proposed eve", "reading"],
  [8, "【短文】A ruler claims that the people’s gratitude proves his authority le", "reading"],
  [7, "【短文】A redevelopment promises a net gain in green space by replacing se", "reading"],
  [8, "The qualification is framed as a minor technicality, when it is i"],
  [6, "I would welcome the improvement, but only if the households most "],
  [8, "The promise to preserve what matters is reassuring only until we "],
  [6, "The new tool saves time on routine tasks, although checking the r"],
  [8, "We risk laundering a judgement into an apparently impersonal resu"],
  [7, "The comparison would be more persuasive if the students had faced"],
  [8, "The scene is sentimental only if we mistake its exposure of a des"],
  [7, "The promise to protect everyone becomes difficult to evaluate whe"],
  [8, "【細微語意】The response is rueful rather than remorseful. What distinction ", "reading"],
  [8, "【語用】I only wanted you to be happy, he says, as though this settled whe", "reading"],
  [8, "【立場】To call the reform cosmetic is not to deny that appearances matter", "reading"],
  [8, "【短文】An official says that the consultation demonstrated public support", "reading"],
  [7, "【範圍】The pattern is suggestive of seasonal movement, though the observa", "reading"],
  [6, "【語氣】The scout says, The path is passable, though I would not call it s", "reading"],
  [8, "【文法】Had the ombudsman not intervened ex officio, the systemic", "reading"],
  [8, "What is presented as a rebellion against authority may be an ins"],
  [6, "Her review is enthusiastic about the cooking, less so about wha"],
  [8, "To say the outcome was foreseeable is not to say that any parti"],
  [7, "What troubles me is not that the exhibition takes a position, b"],
  [6, "The screenshot may be genuine, but without the surrounding conv"],
  [6, "It is tempting to choose the familiar expression, but the quest"],
  [6, "The request sounds reasonable in isolation, but we need to cons"],
  [7, "The boundary is being presented as a withdrawal of affection, w"],
  [8, "He is punctilious about courtesy in a way that makes declining "],
  [8, "The invitation to choose is oddly weighted when one answer is d"],
  [6, "I am not saying the schedule is impossible; I am saying it leav"],
  [8, "The insistence on consistency becomes less persuasive when it "],
  [6, "The warning may be intended to protect us, but we should still "],
  [7, "The claim of authenticity seems less a description of a stable"],
  [8, "The residents are visible in the account as obstacles to be man"],
  [8, "The joke is at the narrator’s expense, although he appears to i"],
  [8, "Her composure is not the absence of feeling, but a way of keepi"],
  [8, "I am not persuaded that giving a burden a monetary equivalent m"],
  [6, "The quotation is accurate, but removing the next sentence makes"],
  [6, "What disappointed me was not the lack of a happy ending, but th"],
  [6, "It is not that I doubt your judgement; I need a record of the "],
  [8, "To call the procedure accessible because anyone may begin it is"],
  [6, "The progress is encouraging, though we need to see whether it p"],
  [7, "His silence is open to interpretation; it should not be recruit"],
  [7, "The distinction is pertinent because it determines which proces"],
  [6, "I would recommend it for a relaxed lunch, but perhaps not for a"],
  [8, "It is a curious kind of participation in which residents may sp"],
  [8, "What is offered as a concession to dissent may be a way of givi"],
  [8, "The apology asks to be judged by the pain of making it rather t"],
  [7, "It is reassuring to be told that someone owns the problem, but "],
  [6, "an acquired taste"],
  [6, "That sound could be a bird, but I would rather check than put a"],
  [7, "The foreign minister urged negotiating parties not to let the p"],
  [6, "The booking is for the court, not for a lesson, so nobody will "],
  [7, "【企業併購】In corporate acquisitions, what is the primary purpose of co", "reading"],
  [7, "It would be premature to attribute the decline solely to the ne"],
  [8, "The phrase does rhetorical work that the supporting evidence ha"],
  [8, "The disclaimer is doing much of the work that an explicit refus"],
  [8, "I can admire her forbearance while wondering how long the relat"],
  [8, "The explanation is dilatory without quite being a refusal,"],
  [6, "The service was slow rather than unfriendly; the staff apolog"],
  [7, "The problem with the metric is not that it measures nothing,"],
  [8, "casuistry"],
  [8, "What is described as an unfortunate oversight has recurred o"],
  [7, "a discerning palate"],
  [7, "The curator is not asking us to distrust memory, but to noti"],
  [8, "Such overt discriminatory conduct during judicial proceedings"],
  [7, "I do not dispute the need for investment; I question the ass"],
  [7, "What is being mistaken for intellectual independence may si"],
  [7, "The adaptation is faithful in a more demanding sense than li"],
  [7, "The request is framed as an exception, but granting it would"],
  [6, "I would not rule it out, but I would not count on it either."],
  [8, "The argument trades on an ambiguity that disappears as soon"],
  [8, "The choice is presented as voluntary, though refusal exacts "],
  [6, "I support improving the road, but I am not convinced widening"],
  [7, "We have made the instructions clearer; whether that has made "],
  [7, "What passes for harmony may depend on one person continuousl"],
  [8, "The undertaking is impressive chiefly in the ingenuity with w"],
  [8, "The disclaimer preserves the provider’s freedom at the expen"],
  [6, "The messenger carried an order, not an explanation, and we s"],
  [6, "Her allegiance is to the people of the valley, not necessari"],
  [6, "The portions are smaller than they used to be, but the price"],
  [8, "The dish courts nostalgia without quite surrendering to it, "],
  [8, "The account is not implausible; it is simply more determinat"],
  [8, "His equanimity is admirable, though the commentators seem de"],
  [6, "I heard the door, not the footsteps, so I am sure someone ca"],
];
for (const [region, prefix, skill = 'listening'] of reviewed) {
  const pool = QUESTION_POOL[LEVELS[region]];
  const matches = [...pool.normal, ...pool.boss].filter(q => q.skill === skill && (skill === 'reading' ? q.desc : q.speak)?.startsWith(prefix));
  const question = matches[0];
  const options = question?.options ?? [];
  const answer = options.find(option => option.startsWith(question.ans + '. '));
  const length = (option: string) => Array.from(option.slice(3)).length;
  const longestDistractor = Math.max(...options.filter(option => option !== answer).map(length));
  if (matches.length !== 1 || options.length !== 4 || !answer || length(answer) > longestDistractor * 1.3) {
    console.error(`已審聽讀題的正解長度可能提示答案：${prefix}`);
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log(`已審 ${reviewed.length} 道聽讀題的選項長度檢查通過`);

for (const region of [6, 7, 8]) {
  for (const [deckName, deck] of Object.entries(QUESTION_POOL[LEVELS[region]])) {
    for (const skill of ['reading', 'listening']) {
      const choices = deck.filter(q => q.type === 'choice' && q.skill === skill);
      const totals = [...'ABCD'].map(letter => choices.filter(q => q.ans === letter).length);
      if (choices.length >= 12 && Math.max(...totals) - Math.min(...totals) > 2) {
        console.error(`R${region} ${deckName} ${skill} 正解位置偏斜：${totals.join('/')}`);
        process.exitCode = 1;
      }
    }
  }
}
