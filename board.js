// board data: 34 squares, the printed Egyptian edition (BANK ELHAZ)
// order runs from البداية at the bottom-right, up the right column, across the top
// right to left, down the left column, then along the bottom left to right.
// ألوان المجموعات: درجات متقاربة في الإضاءة والتشبّع عشان يبانوا حلوين جنب بعض
const GROUPS = {
  red:    { name: 'أحمر',    color: '#CE4A45' },
  orange: { name: 'برتقالي', color: '#E07A33' },
  gold:   { name: 'ذهبي',    color: '#D5A227' },
  green:  { name: 'أخضر',    color: '#2E9E5B' },
  teal:   { name: 'تركواز',  color: '#2A8F8B' },
  navy:   { name: 'كحلي',    color: '#3D63BF' },
  purple: { name: 'بنفسجي',  color: '#7C5BC7' },
};

const CARD_DATA = (typeof module !== 'undefined') ? require('./cards.js').CARDS : (globalThis.CARDS || {});
// اختبار محلي بس: CARDS_FORCE=1 في node أو globalThis.CARDS_FORCE في المتصفح بيشغّل الموديل الجديد قبل تفعيله
const CARDS_READY = (typeof module !== 'undefined')
  ? (process.env.CARDS_FORCE === '1' ? true : process.env.CARDS_FORCE === '0' ? false : require('./cards.js').CARDS_READY)
  : (globalThis.CARDS_FORCE != null ? !!globalThis.CARDS_FORCE : !!globalThis.CARDS_READY);

function city(name, price, g, icon) {
  const round5 = (v) => Math.round(v / 5) * 5;
  return {
    t: 'prop', name, g, price, icon, card: CARD_DATA[name] || null,
    house: round5(price * 0.5),
    // rent is a fixed percentage of the price, so it scales with the country
    rents: [price * 0.20, price * 0.50, price * 1.00, price * 1.70, price * 2.50, price * 3.30].map(v => Math.round(v)),
  };
}

const SQUARES = [
  // البلاد مرتّبة بالمجموعات: كل لون جنب بعضه، والكروت الخاصة بين المجموعات
  // --- bottom-right corner, then up the right column ---
  { t:'go',      name:'البداية', icon:'go',    corner:true, ccol:'#901818', note:'عدّي واستلم 200' },
  city('القدس', 250, 'navy', 'qubba'),
  city('غزة', 240, 'navy', 'port'),
  { t:'both',    name:'؟', short:'؟', icon:'q', note:'اسحب ورقة حظك وورقة المحاكمة' },
  city('بيروت', 260, 'purple', 'raouche'),
  city('السعودية', 300, 'purple', 'kaaba'),
  city('بغداد', 280, 'purple', 'arch'),
  // --- top-right corner, then the top row right to left ---
  { t:'free',    name:'الراحة', icon:'cup',   corner:true, ccol:'#DE860B', note:'اقعد وارتاح شوية' },
  city('بنغازي', 110, 'orange', 'palm'),
  city('مصر', 100, 'orange', 'pyramids'),
  city('البحرين', 90, 'orange', 'pearl'),
  city('الخرطوم', 120, 'orange', 'niles'),
  city('عمان', 130, 'orange', 'roman'),
  { t:'station', name:'محطة بنزين', price:150, icon:'pump', g:'green' },
  city('الدار البيضاء', 220, 'green', 'hassan'),
  city('تونس', 210, 'green', 'sidi'),
  city('الجزائر', 230, 'green', 'maqam'),
  // --- top-left corner, then down the left column ---
  { t:'station', name:'القطار السريع', price:200, icon:'train', corner:true, ccol:'#2148C2', note:'محطة' },
  { t:'money',   name:'محاكمة', icon:'scales' },
  city('أسوان', 320, 'red', 'temple'),
  city('دمشق', 350, 'red', 'umayyad'),
  city('الرياض', 400, 'red', 'kingdom'),
  { t:'chance',  name:'حظك', icon:'dice' },
  { t:'money',   name:'محاكمة', icon:'scales' },
  // --- bottom-left corner, then the bottom row left to right ---
  { t:'jail',    name:'سجن الحظ', icon:'bars', corner:true, ccol:'#A12123', note:'زيارة بس' },
  city('الإسكندرية', 190, 'teal', 'fort'),
  city('حلب', 200, 'teal', 'citadel'),
  city('الأقصر', 180, 'teal', 'karnak'),
  city('بورسعيد', 170, 'teal', 'ship'),
  { t:'money',   name:'محاكمة', icon:'scales' },
  city('صنعاء', 150, 'gold', 'sanaa'),
  city('الكويت', 160, 'gold', 'kuwait'),
  city('السودان', 140, 'gold', 'meroe'),
  { t:'chance',  name:'حظك', icon:'dice' },
];

// every square shows its full name; long names wrap instead of being shortened
const SHORT = {};

// two stations on the board: the fuel pump and the train corner
const STATION_RENT = [0, 30, 75, 150];
const UTILITY_MULT = [0, 4, 10];

const CHANCE = [
  { text:'حماتك بتحبك وجابتلك هدية، خد 100 جنيه', f:'حماتك بتحبك وجابتلك هدية، خدي 100 جنيه', act:{kind:'gain', amount:100} },
  { text:'إنت كثير الهزار، اذهب للسجن حالاً', f:'إنتي كتير الهزار، اروحي للسجن حالاً', act:{kind:'jail'} },
  { text:'كسبت قضية تعويض، خد 150 جنيه', f:'كسبتي قضية تعويض، خدي 150 جنيه', act:{kind:'gain', amount:150} },
  { text:'رحت المصيف وصرفت كل حاجة، ادفع 80 جنيه', f:'رحتي المصيف وصرفتي كل حاجة، ادفعي 80 جنيه', act:{kind:'pay', amount:80} },
  { text:'لاقيت محفظة في الشارع ورجعتها لصاحبها، خد 50 جنيه', f:'لاقيتي محفظة في الشارع ورجعتيها لصاحبها، خدي 50 جنيه', act:{kind:'gain', amount:50} },
  { text:'معاك عزومة، كل اللاعبين يدفعولك 30 جنيه', f:'معاكي عزومة، كل اللاعبين يدفعولك 30 جنيه', act:{kind:'collectEach', amount:30} },
  { text:'وصلت الشغل متأخر، ادفع 60 جنيه', f:'وصلتي الشغل متأخرة، ادفعي 60 جنيه', act:{kind:'pay', amount:60} },
  { text:'عربيتك عطلت في الصحراوي، ادفع 120 جنيه', f:'عربيتك عطلت في الصحراوي، ادفعي 120 جنيه', act:{kind:'pay', amount:120} },
  { text:'معاك ورقة خروج من السجن، احتفظ بيها لحد ما تحتاجها', f:'معاكي ورقة خروج من السجن، احتفظي بيها لحد ما تحتاجيها', act:{kind:'jailFree'} },
  { text:'رجعت من أول وجديد، ارجع للانطلاق واستلم 200', f:'رجعتي من أول وجديد، ارجعي للانطلاق واستلمي 200', act:{kind:'move', to:0, collect:true} },
  { text:'اشتركت في جمعية وحلّت، خد 100 جنيه', f:'اشتركتي في جمعية وحلّت، خدي 100 جنيه', act:{kind:'gain', amount:100} },
  { text:'القرعة جت عليك، ادفع 50 جنيه', f:'القرعة جت عليكي، ادفعي 50 جنيه', act:{kind:'pay', amount:50} },
  { text:'عملت صيانة لكل عقاراتك، ادفع 25 لكل بيت و100 لكل فندق', f:'عملتي صيانة لكل عقاراتك، ادفعي 25 لكل بيت و100 لكل فندق', act:{kind:'repairs', house:25, hotel:100} },
  { text:'حد قربك ببلاش، استلم 40 جنيه', f:'حد قربك ببلاش، استلمي 40 جنيه', act:{kind:'gain', amount:40} },
];

const MONEY = [
  { text:'المحكمة حكمت لصالحك، خد 200 جنيه', f:'المحكمة حكمت لصالحك، خدي 200 جنيه', act:{kind:'gain', amount:200} },
  { text:'غرامة تأخير في الضرايب، ادفع 100 جنيه', f:'غرامة تأخير في الضرايب، ادفعي 100 جنيه', act:{kind:'pay', amount:100} },
  { text:'قضية تعويض عن أرضك، خد 150 جنيه', f:'قضية تعويض عن أرضك، خدي 150 جنيه', act:{kind:'gain', amount:150} },
  { text:'محاميك خد أتعابه، ادفع 75 جنيه', f:'محاميك خد أتعابه، ادفعي 75 جنيه', act:{kind:'pay', amount:75} },
  { text:'شاهد زور، المحكمة زعقتلك، ادفع 50 جنيه', f:'شاهد زور، المحكمة زعقتلك، ادفعي 50 جنيه', act:{kind:'pay', amount:50} },
  { text:'كسبت الاستئناف، خد 120 جنيه', f:'كسبتي الاستئناف، خدي 120 جنيه', act:{kind:'gain', amount:120} },
  { text:'حكم عليك تدفع لكل اللاعبين 20 جنيه', f:'حكم عليكي تدفعي لكل اللاعبين 20 جنيه', act:{kind:'payEach', amount:20} },
  { text:'قضية جماعية لصالحكم، كل اللاعبين يدفعولك 20 جنيه', act:{kind:'collectEach', amount:20} },
  { text:'خالفت قانون البناء، ادفع 25 لكل بيت و100 لكل فندق', f:'خالفتي قانون البناء، ادفعي 25 لكل بيت و100 لكل فندق', act:{kind:'repairs', house:25, hotel:100} },
  { text:'المحكمة شافت إنك بريء، خد 60 جنيه', f:'المحكمة شافت إنك بريئة، خدي 60 جنيه', act:{kind:'gain', amount:60} },
  { text:'اتأخرت عن الجلسة، اذهب للسجن', f:'اتأخرتي عن الجلسة، اروحي للسجن', act:{kind:'jail'} },
  { text:'حكم ببراءتك وخرجت بكفالة مدفوعة، خد ورقة خروج من السجن', f:'حكم ببراءتك وخرجتي بكفالة مدفوعة، خدي ورقة خروج من السجن', act:{kind:'jailFree'} },
  { text:'اتهموك بمخالفة المرور، ادفع 40 جنيه', f:'اتهموكي بمخالفة المرور، ادفعي 40 جنيه', act:{kind:'pay', amount:40} },
];

const __board = { SQUARES, GROUPS, CHANCE, MONEY, STATION_RENT, UTILITY_MULT, CARDS: CARD_DATA, CARDS_READY };
if (typeof module !== 'undefined') module.exports = __board;
else globalThis.Board = __board;
