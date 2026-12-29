// Module 9: number words for reading an amount of money in a person's own words (services/dispute/claims/amounts.js).
// People say "attais so" (28 hundred) and "pandrah hazar" (15 thousand), so every number up to 99 is needed. The team's own list.
// number -> its spellings, separated by spaces. A word counts only in front of a multiplier (so, hazar, lakh, hundred, thousand).
const list = (rows) => Object.freeze(new Map(rows.trim().split('\n').flatMap((row) => { const [n, ...words] = row.trim().split(/\s+/); return words.map((w) => [w, Number(n)]); })));

export const CLAIM_NUMBERS = list(`
  1 one ek aik ik ایک
  2 two do دو
  3 three teen tin تین
  4 four char chaar چار
  5 five panch paanch panj پانچ
  6 six che chay chhe chhay cheh chey چھ چھے چھہ
  7 seven saat sat سات
  8 eight aath ath aat آٹھ
  9 nine nau نو
  10 ten das dus دس
  11 eleven gyarah gyara giyarah giyara گیارہ
  12 twelve barah bara baara baarah بارہ
  13 thirteen terah tera تیرہ
  14 fourteen chaudah chauda choda chodah choudah چودہ
  15 fifteen pandrah pandra pndra pndrah pandara پندرہ
  16 sixteen solah sola سولہ
  17 seventeen satrah satra سترہ
  18 eighteen atharah athara attharah اٹھارہ
  19 nineteen unees unnis unnees unis انیس
  20 twenty bees bis بیس
  21 ikkees ikees ikkis اکیس
  22 baees bais baais بائیس
  23 teis teyis taees تئیس تیئیس
  24 chaubees chobis chobees chaubis چوبیس
  25 pachees pachis پچیس
  26 chabbees chabees chabbis چھبیس
  27 sattais sattaees satais ستائیس
  28 atthais athais attais athaees اٹھائیس
  29 untees untis unattis انتیس
  30 thirty tees tis تیس
  31 ikattees iktis ikatis اکتیس
  32 battees batees battis batis بتیس
  33 tentees taintees tentis تینتیس
  34 chauntees chontis چونتیس
  35 paintees pentis pentees پینتیس
  36 chattees chatis chattis چھتیس
  37 saintees sentis sentees سینتیس
  38 artees artis arhtis اڑتیس
  39 untalees untalis انتالیس
  40 forty chalees chalis چالیس
  41 iktalees iktalis اکتالیس
  42 bayalees biyalis bialis bayalis بیالیس
  43 tentalees taintalees tentalis تینتالیس
  44 chawalees chawalis چوالیس
  45 paintalees pentalis pentalees پینتالیس
  46 chiyalees chiyalis چھیالیس
  47 saintalees sentalis sentalees سینتالیس
  48 artalees artalis اڑتالیس
  49 unchas انچاس
  50 fifty pachas pachaas پچاس
  51 ikyawan ikawan اکیاون اکاون
  52 bawan باون
  53 tirpan tarepan ترپن تریپن
  54 chawan chauwan چون چوون
  55 pachpan پچپن
  56 chappan chapan چھپن
  57 satawan sattawan ستاون
  58 athawan atthawan اٹھاون
  59 unsath انسٹھ
  60 sixty saath ساٹھ
  61 iksath اکسٹھ
  62 basath باسٹھ
  63 tresath tirsath تریسٹھ
  64 chaunsath chonsath چونسٹھ
  65 painsath pensath پینسٹھ
  66 chiyasath چھیاسٹھ
  67 sarsath سڑسٹھ
  68 arsath اڑسٹھ
  69 unhattar انہتر
  70 seventy sattar ستر
  71 ikhattar اکہتر
  72 bahattar بہتر
  73 tihattar تہتر
  74 chauhattar چوہتر
  75 pachattar pichattar پچھتر پچہتر
  76 chihattar چھہتر
  77 satattar ستتر
  78 athattar اٹھہتر
  79 unasi اناسی
  80 eighty assi اسی
  81 ikyasi اکیاسی
  82 bayasi بیاسی
  83 tirasi تراسی
  84 chaurasi چوراسی
  85 pachasi پچاسی
  86 chiyasi چھیاسی
  87 satasi ستاسی
  88 athasi اٹھاسی
  89 nawasi نواسی
  90 ninety nawway nabbe nawe نوے
  91 ikyanway اکیانوے
  92 banway بانوے
  93 tiranway ترانوے
  94 chauranway چورانوے
  95 pachanway پچانوے
  96 chiyanway چھیانوے
  97 satanway ستانوے
  98 athanway اٹھانوے
  99 ninanway ننانوے
`);
// English only: "twenty two" = 22
export const ENGLISH_TENS = Object.freeze(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
export const ENGLISH_ONES = Object.freeze(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']);

// "dedh hazar" = 1,500; "sadhe teen hazar" = 3,500; "sawa do hazar" = 2,250; "paune do hazar" = 1,750
export const FRACTIONS = list(`
  1.5 dedh derh dairh dehr deirh ڈیڑھ
  2.5 dhai dhaai dhaee adhai ڈھائی اڑھائی
`);
export const FRACTION_BEFORE = list(`
  0.5 sadhe sarhe saarhe saadhe sadhay sarhay ساڑھے
  0.25 sawa سوا
  -0.25 paune ponay pone pauney پونے
`);
export const MULTIPLIERS = list(`
  100 hundred so sau saw سو
  1000 thousand hazar hazaar hzar hazr ہزار k
  100000 lakh lac laakh لاکھ
`);
export const MONEY_MARKS = Object.freeze(['rs', 'pkr', 'rupay', 'rupaye', 'rupye', 'rupees', 'rupee', 'rupey', 'rupy', 'rupaya', 'rupya', 'rupe', 'روپے', 'روپیہ', 'روپئے', 'روپوں']);

// A number in front of one of these words is not money. Times and days count only below 150: "500 ghanta" is a price per hour.
export const MEASURES = Object.freeze((
  'feet foot ft fut meter metre meters m gaz gz inch inches cm mm km kg kilo gram litre liter litres ltr watt watts w volt volts v amp amps ampere ton tons marla kanal sq square percent pct degree degrees points point '
  + 'dafa daffa bar baar times log logon logo bande bandon mehman guests people number no crore karor logs فٹ میٹر گز انچ کلو گرام لیٹر واٹ وولٹ ایمپیئر ٹن مرلہ مرلے کنال فیصد ڈگری دفعہ بار لوگ لوگوں بندے مہمان نمبر کروڑ'
).split(' '));
export const TIME_WORDS = Object.freeze((
  'din dino dinon day days ghanta ghante ghantay ghnte ghanton hour hours hr hrs minute minutes min mins baje bje bajay oclock am pm mahine mahina month months saal sal year years yr hafte hafta week weeks tareekh tarikh '
  + 'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec '
  + 'دن دنوں گھنٹہ گھنٹے گھنٹوں منٹ بجے مہینے مہینہ سال ہفتے ہفتہ تاریخ جنوری فروری مارچ اپریل مئی جون جولائی اگست ستمبر اکتوبر نومبر دسمبر'
).split(' '));
// A number after one of these words is a place, a model or a year
export const PLACES = Object.freeze((
  'room flat house makan ghar number no street gali block sector plot shop phase floor lane model nokia samsung redmi infinix tecno oppo vivo version code booking case year san since '
  + 'کمرہ فلیٹ مکان نمبر گلی بلاک سیکٹر پلاٹ دکان فیز ماڈل نوکیا سنہ سال'
).split(' '));
export const RANGE_WORDS = Object.freeze(['or', 'ya', 'to', 'se', 'یا', 'سے', 'تا']);
export const AMOUNT_LIMITS = Object.freeze({ BARE_MIN: 100, BARE_MAX: 1000000, MARKED_MIN: 10, MAX: 5000000, TIMES_BELOW: 150 });
