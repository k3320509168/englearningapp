import type { TransferItem } from './transferPractice';

export const TRANSFER_CHECK_ITEMS: readonly TransferItem[] = [
  { id: 'exhibit', objective: 'p:constraint_adjustment', family: 'conditional-consent', role: 'check', contentVersion: 'v1', batch: 1, context: '展覽手冊',
    source: 'The photographer agreed to let us print the portrait provided the subject approved the caption. The subject replied that the caption was accurate but asked us to omit their workplace before printing. The layout can still be edited this morning.',
    options: ['Send the current layout because the subject confirmed the wording was accurate.', 'Remove the workplace before sending the layout to print.', 'Remove the portrait because the photographer withdrew permission.'],
    answer: 1, explanation: '對方同意印刷前有一項具體要求。可趁排版仍能修改時移除工作地點。' },
  { id: 'workshop', objective: 'p:constraint_adjustment', family: 'accessibility-equivalence', role: 'check', contentVersion: 'v1', batch: 1, context: '工作坊教材',
    source: 'The workshop is moving online. The organiser said live attendance was optional as long as participants could complete the same exercise later. The recording will show the demonstration, but the exercise sheet is only shared in the live chat.',
    options: ['Share the recording alone because attendance is optional.', 'Ask everyone to join live even if they only need the exercise.', 'Share the exercise sheet alongside the recording so absent participants can complete the task.'],
    answer: 2, explanation: '可缺席的前提是事後能完成同一份練習，所以錄影與練習單都需要提供。' },
];

export const TRANSFER_PARALLEL_CHECK_ITEMS: readonly TransferItem[] = [
  { id: 'shuttle', objective: 'p:constraint_adjustment', family: 'route-capacity', role: 'check', contentVersion: 'v1', batch: 2, context: '接駁車調度',
    source: 'The express shuttle leaves at eight and holds twelve passengers without wheelchair space. A low-floor minibus holding six passengers departs at eight fifteen. Fourteen visitors signed up, including two wheelchair users, and everyone needs to leave before eight thirty.',
    options: [
      'Put all fourteen visitors on the eight-o-clock shuttle and depart early.',
      'Assign all fourteen visitors to wait for a single trip at eight fifteen.',
      'Seat the two wheelchair users on the low-floor minibus and distribute the other twelve visitors across remaining seats before eight thirty.',
    ],
    answer: 2, explanation: '依車型無障礙空間與載客上限分流，可在八點半前讓十四位訪客全數出發。' },
  { id: 'clinic', objective: 'p:constraint_adjustment', family: 'cold-storage-hours', role: 'check', contentVersion: 'v1', batch: 2, context: '疫苗領取站',
    source: 'The community depot opens at seven, though refrigerated crates can only be issued once the cooling log is signed at eight. A courier needs three crates delivered to the north clinic by nine, and the drive takes thirty-five minutes.',
    options: [
      'Have the courier pick up the refrigerated crates at seven so they arrive well ahead of nine.',
      'Schedule pickup right after the cooling log is signed at eight, allowing arrival around eight thirty-five.',
      'Cancel the delivery because the clinic closes before eight.',
    ],
    answer: 1, explanation: '冷藏箱須等八點簽核溫度紀錄後才可領出，八點取件加上三十五分鐘車程仍能在九點前送達。' },
];
