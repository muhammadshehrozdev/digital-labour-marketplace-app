// Module 9: the word lists of the rule-based claim finder (services/dispute/claims/rules.js). Written for complaints
// in English, Roman Urdu and Urdu. They were tuned on the DEVELOPMENT statements only.
//
// CLASSES   a name -> its words. Whole words only. Small spelling differences are taken care of by wordKey() in rules.js (aa = a, v = w).
// PATTERNS  a kind of claim -> its word sequences:
//   word      this word            @name  a word of this class      a|b   one of them
//   #         an amount of money   %      a number that is no money ~3    up to three other words (never across a full stop)
//   !x        the next word must NOT be x (at the beginning: the word before)     <x    the word before must NOT be x
//   $ ^       the end, the beginning of a thought
// A pattern of PAIRS says one side; with "not" it says the other side. A pattern of ONLY_NOT counts only with "not".
const words = (text) => Object.freeze(text.trim().split(/\s+/));

export const CLASSES = Object.freeze({
  // ---- small words
  not: words('nahi nhi nai nahin nahee nae ni nai na nah nahe nahn mat not never nt cannot without baghair bagair neither nobody none nothing نہیں نہ نہی نا بغیر'),
  particle: words(`hi hii bhi b to tau tu abhi ab tak tk taak kuch kuchh kuj koi hai hain he hy h ha hein hen tha thi thay thy the hoon hun hu ho ne ko se me mein main mai pe par p ka ki ke k aur or ek aik sirf bas ji phir bilkul
    is are was were be been being has have had do did does yet still even ever any the a an it to me my him his her their us at all of actually really fully once either
    ہی بھی تو ابھی اب تک کچھ کوئی ہے ہیں تھا تھی تھے تھیں ہوں نے کو سے میں پر کا کی کے اور ایک صرف بالکل جی`),
  // "tor diya", "laga diye": here diya only completes another verb, nothing was given
  stem: words('tor kar kr bana laga bula nikal nikaal chor chhor chorr daal dal maar mar phek phenk gira jala kaat rakh likh bata press bhaga barha badha suna dikha rok uda hila chala chamka khol band mana bhar daba utha uthaa lag phaar jawab sunwa kr bigar توڑ کر بنا لگا بلا نکال چھوڑ ڈال مار پھینک گرا جلا کاٹ رکھ لکھ بتا بھگا بڑھا سنا دکھا روک اڑا ہلا چلا چمکا کھول بند بھر دبا اٹھا جواب پھاڑ'),
  light: words('hua hui hue huay huwa huwi huwe howa hoa hoi hoe ho gaya gya gaye gai gayi gyi gey geya kiya kia kiye kiay ki kar kr karke di diya diye dia raha rahi rahe rha rhi rhe liya liye li chuka chuki chuke saka sake saki ہوا ہوئی ہوئے ہو گیا گئی گئے کیا کی کیے کئے کر دی دیا دیے رہا رہی رہے لیا لیے چکا چکی چکے سکا سکی سکے'),
  verb: words(`paying giving included include come close open shut start starts reach arrive rakha rakhe rakhi rakh رکھا رکھے رکھی aya aye ayi aai ata ati ate mila mile mily mili milay milta diye diya dia di diay de deta deti dete dya dye pohncha pohanch pohncha tora toda tori chala chali chalta chalti karta karti karte kiya kia hua hui lagaya lagai banaya bana chora dikhai dikhaya
    kaha bola liya liye maanga manga raha uthaya paid pay given give gave come came show showed shown turn turned get got received receive finish finished complete completed done touch touched work working works clean cleaned fix fixed stop return returned set foot shown appear go went sit cancel cancelled canceled
    karwana karwani karwane karwaana chahiye chahye karna kren کروانا کروانی کرنا چاہیے آیا آئے آئی آتا آتی ملا ملے ملی ملتا دیے دیا دی دیئے دیتا دیتے دے پہنچا پہنچے پہنچی توڑا توڑی چلا چلی چلتا چلتی کرتا کرتی کرتے لگایا بنایا چھوڑا دکھائی کہا بولا لیا مانگا اٹھایا`),
  // a word that joins two thoughts: "not" and a gap do not reach over it easily
  joiner: words('and but lekin lekn lakin magar mgr aur or phir so because then jabke halanke although though while isliye kyunke warna ta لیکن مگر اور پھر جبکہ حالانکہ کیونکہ اسلیے تاکہ'),
  contrast: words('but lekin lekn lakin magar mgr jabke halanke although though while whereas however لیکن مگر جبکہ حالانکہ'),
  first: words('i we maine mene mainay meine humne hamne ham hum ہم'),
  says: words('says claims claiming telling saying alleges kehna کہنا pretending accuses accusing kehta kehti kehte kahta kahte kahti kehtay kehty bolta bolti bolte likhte likhta ilzam ilzaam jhoot jhootha jhooti likha likh likhdiya لکھا لکھ tells shows کہتا کہتی کہتے بولتا بولتے لکھتا لکھتے الزام جھوٹ'),
  only: words('sirf bas kul total only just صرف بس کل ٹوٹل'),
  same: words('it same wohi wahi wohe utne utna itne wohe wahe وہی اتنے اتنی'), // "3000 was agreed and I paid it"
  sum: words('total makes altogether kul mila ٹوٹل کل'),
  // English words with the amount BEHIND them ("paid 5000"); in Urdu and Roman Urdu the amount stands in front ("5000 diye")
  leads: words('paid pay gave give given agreed agree decided settled fixed confirmed asked asking wants want demanded demanding demands received recieved recieve receive got get owes owe charged charging took taken deal rate price bill'),
  // ---- money
  money: words(`payment* payments pymnt pement pemnt money amount raqam rakam raqm rqm paise paisa paise paisay paisy paisey pese pesay paise paison paiso pasy pasay pesy rupees rupee rupay rupaye rupya rupaya rupye rupya cash advance* bayana fee wages salary mazdori
    mazdoori mazduri ujrat labour labor balance dues پیسے پیسہ پیسوں رقم روپے روپیہ روپئے پیمنٹ ادائیگی ایڈوانس کیش نقد مزدوری اجرت بیعانہ پےمنٹ`),
  gave: words('diye diya dia dya dye diay diey dyae di diyay deye diyey dain gave given دیے دیئے دئیے دئے دیا دی دیں'),
  giving: words('de dete deta deti detay dey dene dena deny دے دیتا دیتے دیتی دینے دینا دیتیں'),
  handed: words('pakraye pakrae pakraya pakrai pakray thamaye thamae thama thamaya handed hand jama sent send bheja bheje bheji bhej bhejay transfer transferred transfered پکڑائے پکڑا تھمائے تھما بھیجے بھیجا بھیج جمع ٹرانسفر'),
  got: words('mila mile mily mili milay milgaye milgae milgay mil receive* received* recieve recieved recived recvd got wasool wasul vasool وصول ملا ملے ملی مل'),
  owing: words('baqi baki bqi baqaya bakaya baqya bqaya pending due remaining* rest outstanding rehta rehte rehti rehtay rehty rahta rahte rahti stuck phansi phansay phanse phase atke atkay atki atka ruki ruke ruka rukay hold withheld باقی بقایا رہتا رہتے رہتی رہتیں رکی رکے رکا پھنسے پھنسی پھنس اٹکے اٹکی پینڈنگ واجب'),
  rest: words('baqi baki bqi baqaya bakaya bqaya pending remaining* rest outstanding balance باقی بقایا پینڈنگ'),
  dihari: words('dihari dehari dehadi dihadi diharian dihariyan دیہاڑی دیہاڑیاں دہاڑی'),
  kept: words('rok roke rokay roka daba dabaye dabay dabaa روک دبا ہضم hazam'),
  zero: words('zero no صفر'),
  settled: words('clear cleared clr done complete completed full settled chuki chuka ho hogayi hogai ki kar kr kardi krdi کر کی ہو کلیئر مکمل چکی'),
  pay: words('payment* payments pymnt pement pemnt advance* raqam rakam raqm پیمنٹ پےمنٹ ادائیگی رقم ایڈوانس'),
  shut: words('band tala khula khali locked lock بند تالا کھلا خالی'),
  // ---- agreeing a price
  agreed: words(`agree agreed settled decide decided decied agreement fix fixed final finalised finalized confirm confirmed deal tay tai tey tae taye tei tye taay pakka pakki pakke pukka pkka pakay razi raazi zuban zubaan zaban sauda soda contract package rate rates price quoted
    muqarar muqarrar mukarar thehra thehri thehre thehray thahra thahri طے طےشدہ پکا پکی پکے راضی زبان سودا ریٹ مقرر ٹھہرا ٹھہری ٹھہرے اتفاق فائنل ڈیل قیمت پیکج معاہدہ`),
  per: words('daily hourly rozana rozana dihari dehari dihaari dehadi dihadi dehaari ghanta ghante ghnta ghantay دیہاڑی دہاڑی روزانہ گھنٹہ گھنٹے یومیہ'),
  // ---- asking for more, extra cost
  asked: words(`maang mang maanga manga mange mangay maange mangta mangti mangte mangny mangne maangne mangi mangra demand* demands demanded demanding dimand demnad dmand asked asking asks wants wanted want taqaza takaza taqaaza mutalba mutalbaa mtalba
    مانگ مانگا مانگے مانگتا مانگتے مانگی مانگنے مانگ تقاضا مطالبہ ڈیمانڈ`),
  ziyada: words('zyada ziada ziyada zyda zada zayada ziyda zeyada jyada زیادہ above'),
  more: words('zyada ziada ziyada zyda zada zayada ziyda zeyada jyada more زیادہ'),
  extra: words('extra xtra ekstra additional separate separately alag alagh izafi izaafi izafa zaid zaaid faltu faaltu ایکسٹرا الگ اضافی زائد فالتو علیحدہ alehda'),
  upar: words('upar uper oopar ooper opar on اوپر'),
  cost: words('cost costs charge charges charged bill kharcha kharch kharcha kharche expense expenses material materials samaan saman saaman rate price paisa paise lage lagay laga lagaye lagi add added bana bane banay banta bante banti bante خرچہ خرچ خرچے بل لگے لگا لگائے سامان میٹریل پیسے بنے بنا بنتے چارج'),
  // ---- coming
  came: words('aya aaya aye aaye ayi aai aayi aae ay aey ayay ayee ayin came آیا آئے آئی آئیں'),
  // "nazar aya", "paise aye", "samajh nahi ayi": something else came
  thing: words(`nazar pasand samajh samjh yaad kaam masla bill call msg message messages reply jawab phone maza gussa ghussa baad kuch yaqeen bijli pani paani awaz awaaz smell badbu bu light sms email notification rate farq problem
    نظر پسند سمجھ یاد مسئلہ مسلہ بل کال میسج جواب فون غصہ یقین بجلی پانی آواز بو کام فرق payment* paise paisay paisa amount money رقم پیسے bari baari waqt sharam sharm crack darar daraar mutalba nikal gira کریک what nothing which utar abhi باری شرم دراڑ مطالبہ نکل گرا اتر`),
  arrived: words('came come arrived showed turned walked reached appears appeared tashreef shakal تشریف'),
  daytime: words('subah subha صبح fajr zuhr zuhar zohar asar asr maghrib isha esha lunch dopahar dopehar shaam sham raat night evening فجر ظہر عصر مغرب عشا عشاء شام رات دوپہر'),
  reached: words('pohncha pohancha pahuncha pahucha pohcha puhncha poncha phoncha phonch pohnch pohanch pahunch pohch ponch puhnch puhnchi pohnchi pohanchi pahunchi pohnche pohnchay pahunche pohchi pohche phonchay phonche phonchi reached arrived visited visit پہنچا پہنچے پہنچی پہنچ'),
  gone: words('gaya gya gaye gai gayi gyi geya gia gey گیا گئے گئی'),
  place: words('ghar gate darwaze darwaza darwazay wahan wahaan udhar site location shop dukan dukaan address jagah unke unkay گھر گیٹ دروازے وہاں ادھر سائٹ دکان جگہ'),
  someone: words('banda bnda worker plumber plumbr electrician* carpenter* painter* technician* mistri mistry maid cook cleaner karigar ustad banday bande koi team larka aadmi بندہ ورکر پلمبر الیکٹریشن کارپینٹر پینٹر مستری ماسی کک کاریگر استاد ٹیکنیشن لڑکا آدمی کوئی'),
  absent: words('ghayab gayab gaib ghaib absent غائب'),
  // ---- time
  late: words('late lait لیٹ delayed delay'),
  der: words('der dair dayr deir dheir daer دیر'),
  span: words('ghante ghanta ghantay ghnte ghnta ghanton din dino dinon hours hour days day minute minutes min mins hafte hafta week weeks گھنٹے گھنٹہ گھنٹوں دن منٹ ہفتے ہفتہ دنوں'),
  oclock: words('baje bje bajay bajy oclock pm am بجے'),
  weekday: words('monday tuesday wednesday thursday friday saturday sunday peer pir mangal budh jumerat juma jumma hafta itwar somwar somvar jumay jume jumme haftay hafte itwaar mungal budhwar kal parso پیر منگل بدھ جمعرات جمعہ ہفتہ ہفتے اتوار کل پرسوں سوموار'),
  // ---- the work
  work: words(`kaam kam work job service fitting fiting installation instalation repair repairing wiring cleaning safai painting paint polish plaster tiles tile tiling project kitchen bathroom bathrooms washroom room rooms kamra kamre kamray wall walls deewar deewarein diwar almari cupboard cabinet cabinets darwaza darwaze
    grouting khana cooking roof chhat chat ceiling fence grill gate wardrobe shutter chairs table bed doors installation refill refilling tank garden pipe pipes socket sockets fan fans pankhe switch board farsh floor polishing waterproofing geyser motor
    کام سروس فٹنگ مرمت وائرنگ صفائی پینٹ رنگ پالش پلستر ٹائل ٹائلیں ٹائلز کچن باتھ باتھ روم کمرہ کمرے کمروں دیوار دیواریں الماری دروازہ دروازے چھت فرش پنکھے پنکھا بورڈ پائپ موٹر گیزر کھانا انسٹالیشن ٹینکی گرل گیٹ`),
  job: words('kaam kam work job service safai cleaning کام سروس صفائی wiring fitting painting polish paint'),
  complete: words('complete* completed* complt cmplete finish* finished* finishd mukammal mukamal mukmal mukamal khatam khatm ready مکمل ختم کمپلیٹ'),
  whole: words('poora pura poori puri poore pure پورا پوری پورے'),
  all: words('sab sara saara sari saari sare saray saaray tamam sabhi everything all سب سارا ساری سارے تمام'),
  made: words('kar kr laga lagaa bana saaf saf clean paint polish chamka fit final install کر لگا بنا صاف چمکا فٹ'),
  half: words('adhoora adhora adhoori adhori adhure adhoore adhura adhuri incomplete* unfinished half adha aadha adhi aadhi ادھورا ادھوری ادھورے آدھا آدھی نامکمل'),
  untouched: words('unpainted untouched undone unpolished uncleaned'),
  middle: words('beech beach bech bich darmiyan middle midway halfway بیچ درمیان'),
  leave: words('chor chora chhor chhora chhod chhoda chod choda chorr chori chodi chorh chala left leaving chhori chhora chorke چھوڑ چھوڑا چھوڑی چھوڑے چلا'),
  // ---- the result is bad
  bad: words(`kharab khrab ghatiya ghatia bekar bekaar bakwas crooked uneven terha terhi terhay tedha tedhi teda tedi tirchi tircha rough peeling sloppy loose swollen hollow ukhar ukharne ukhad ukhri ukharna bulbule bulbulay blisters noise noisy dheela dheeli dhili dhila
    hilta hilti hiltay hilte wobbly wobbles sticky chipak chip chipchipa chipchipi patches brushmarks dhabbe dhabbay lakeerein streaks bubbles bulging fused patchy bumpy faulty tasteless kachi kacha undercooked bland
    خراب گھٹیا بیکار بےکار ٹیڑھا ٹیڑھی ٹیڑھے ترچھی ترچھا ڈھیلا ڈھیلی ڈھیلے ہلتا ہلتی چپک چپکتا چپکتی دھبے ناقص بکواس بدمزہ کچی کچا کچے اکھڑ اکھڑنے اکھڑی بلبلے شور`),
  poor: words('weak cheap useless horrible terrible worst poor awful substandard low =bad ganda gandi pathetic disgusting کمزور گندا گندی بدترین'),
  leak: words('leak* leaking leaks leaked leakage tapak tapakta tapakti tapakne tpk tapk tapakna dripping drips drip لیک لیکیج ٹپک ٹپکتا ٹپکنے ٹپکتی ٹپکنا رستا رسنے'),
  // "mood kharab", "bike kharab": not the work
  notwork: words('mood dimagh dimag time waqt bike motorcycle din month tabiyat tabiat health habit aadat maahol relations name naam reputation موڈ دماغ وقت دن طبیعت بائیک نام مہینہ zuban zaban زبان'),
  result: words('work kaam finishing finish quality result paint color colour rang job kaam کام رنگ کوالٹی فنشنگ رزلٹ'),
  good: words('theek thik theak sahi sahih acha accha achha achi good properly proper properly level straight smooth seedha seedhi چھا اچھا اچھی ٹھیک صحیح سیدھا سیدھی'),
  runs: words('chal chalta chalti chalte chalti chalrahi thanda thandi cooling working works چل چلتا چلتی چلتے ٹھنڈا ٹھنڈی'),
  cooling: words('cooling quality result kooling کولنگ کوالٹی رزلٹ'),
  // ---- damage
  broke: words('broke broken break brekk smashed shattered tor tora tori toray tore toda todi tod tordi tordia tordiya tordi توڑ توڑا توڑی توڑے'),
  gotbroken: words('toot tut tuti toota tooti tuta tutt phat phut phoot ٹوٹ ٹوٹا ٹوٹی ٹوٹے ٹوٹی پھٹ پھوٹ'),
  harm: words('damage* damaged damages crack cracked cracks darar dararein daraar scratch scratched scratches kharoch kharochein ragar ragrein dent dents dented ruined spoiled spoilt spilled spilt spill hole holes surakh sorakh sooraakh barbad barbaad burned scorched ڈیمیج دراڑ دراڑیں خراش خراشیں رگڑ سوراخ برباد کریک سکریچ ڈینٹ'),
  loss: words('nuqsan nuksan nuksaan nuqsaan nuksaan نقصان'),
  already: words('already before pehle پہلے'),
  spoil: words('jala jali jal kaat kat کاٹ gira giri giraa daagh dagh dhabba stain stained stains burn burnt burned dropped جلا جل گرا گرائی داغ دھبہ'),
  // ---- cancelling
  cancel: words('cancel* cancelled* canceled cancle cancled cancl cncl cansel kainsal mansookh mansukh mansuh منسوخ کینسل کینسیل'),
  other: words(`he she they customer* client owner worker plumber electrician* carpenter* painter* technician* maid cook usne unho unhon unhone unhonne inho inhone usi unki unke uski sahab sahib madam baji aunty banda bande banday malik landlord party
    اس انہوں ان مالک گاہک کسٹمر صاحب باجی میڈم بندے ورکر پلمبر الیکٹریشن کارپینٹر پینٹر مستری آنٹی مالکن اسی انھوں`),
  mine: words('mera meri mery mere hamari humari میری ہماری'),
  side: words('taraf tarf side طرف'),
  // ---- behaviour
  insult: words(`gaali gaaliyan gaaliyaan galiyan galian galiyaan gaalian gaaliya galiya badtameezi badtamizi badtameez badtamiz btameezi batameezi badtmizi badtmeezi badtameezy badzubani badzabani badzuban badzaban badzbani badkalami dhamki dhamkiyan dhamkian dhamkiya dhamkaya dhamkane dhmki
    threat threats threatened threatening threatning threaten shout shouted shouting yelled yelling screamed screaming chillaya chillana chillane chilane chillata chillati chillayi chilaya chilla chillaaya cheekha cheekhi chikha chikhi cheekhna cheekhne chikhne cheekh rude rudely abuse abused abusive abusing insult* insulted insulting beizzati bezati beizati beizzat bezzati
    zaleel zalil zaleel swore swearing cursed cursing misbehave* misbehaved misbehaving misbehavior misbehaviour thappar thapar slapped slap pushed =shoved dhakka dhakke dhaka grabbed girebaan gireban collar harassed harassing harass jahil jaahil aukaat aukat oqat auqat
    گالم گالی گالیاں گالیوں بدتمیزی بدتمیز بدزبانی بدزبان دھمکی دھمکیاں دھمکیوں دھمکایا چیخا چیخ چیخنے چیخی ذلیل بےعزتی بیعزتی تھپڑ دھکا دھکے گریبان جاہل اوقات بدکلامی بےعزت بدسلوکی badsuluki badsalooki`),
  thief: words('chor chorr thief fraud liar cheat cheater dog dogs names kutta kutte kutti gadha kameena kamina idiot stupid bhikari کتا کتے گدھا کمینہ بھکاری چور فراڈ فراڈیا جھوٹا'),
  called: words('kaha kha bola called calling keh kehte kehta bolte کہا بولا کہہ کہتے'),
  tongue: words('zuban zaban zubaan language* alfaaz alfaz words lehja lehje lahja lehjay زبان الفاظ لہجہ لہجے attitude behaviour behavior rawaiya rawayya ravaiya رویہ tone'),
  foul: words('gandi ganda gande ghalat galat bura buri =bad foul dirty filthy cheap harsh sakht kharab ghatiya buray گندی گندا گندے غلط برا بری برے سخت خراب گھٹیا'),
});

export const PAIRS = Object.freeze({ paid: 'not_paid', came: 'not_came', finished: 'not_finished' });

// Two thoughts in one word list line would be hard to read, so each line holds the sequences that belong together.
const list = (text) => Object.freeze(text.trim().split(/\s*[,\n]\s*/).filter(Boolean));

export const PATTERNS = Object.freeze({
  price: list(`
    # ~5 <@foul @agreed, !@foul @agreed ~4 #, # done|ڈن ~1 hua|hui|tha|thi|ہوا|تھا, # ~4 hami|haami|ہامی, we|i|he|she had|have ~0 said #, we said #, we had said #, @agreed ~9 for|in|at #, # ~2 @per, @per ~2 #, per day|hour|din|ghanta|ghante|hr ~2 #, # ~2 per|a|an|every|each|fi|فی|ہر day|hour|din|ghanta|ghante|hr|گھنٹہ|دن
    # ~2 baat|baatcheet|بات !khatam|khatm|ختم|nahi|نہیں, baat|baatcheet|بات #, baat|بات ~2 hui|hoi|pakki|thi|final|ہوئی|پکی|تھی ~3 #, # ka|ki|ke|کا|کی|کے tha|thi|thay|the|تھا|تھی|تھے
  `),
  asked_more: list(`
    # ~4 <i|we @asked, !i|we @asked ~4 #, @more|mazeed|مزید ~3 <i|we @asked, !i|we @asked ~3 @more|mazeed|مزید|extra, extra|ایکسٹرا|اضافی ~2 <i|we @asked, @ziyada ~1 #, # ~2 @ziyada, upar|uper|اوپر ~1 @asked, # above|over|more ~4 @agreed
    @says ~3 # ~1 bante|bntay|banta|bntey|بنتے, says|say|saying|said ~1 give #, # se|سے neeche|neechay|niche|nechay|nichay|نیچے, rate|price|ریٹ ~2 change|changed|badal|بدل
    aur|or|اور paise|paisay|paisy|پیسے ~3 @asked|do|dedo|chahiye|chahiyen|چاہیے|چاہییں, rate|price|charges|amount|bill|paise|paisay|ریٹ|قیمت|پیسے ~3 barha|barhaya|barhata|badha|badhaya|increase|increased|raised|raising|بڑھا|بڑھایا|بڑھاتا
    increase|increased|increasing|increases|raised|raising|raises|changed ~3 rate|price|amount|charges, bill|بل ~3 #, # ~2 bill|بل, <@extra charge|charging|charged ~3 #|@more, bill|بل ~2 @more, @more ~2 bill|بل, overcharge*|overcharged*|overcharging*
    # ~1 chahiye|chahiyen|chahye|chahie|نکالو|nikalo|چاہیے|چاہئیں|چاہییں, @agreed ~3 <upar|uper|اوپر se|sy|سے ~1 @more|#, more than ~5 @agreed, se|سے ~1 @more ~2 @money
  `),
  extra_cost: list(`
    @extra ~3 #, # ~3 @extra, @extra ~2 @cost, @cost|@money ~3 @extra, @work ~2 @extra, @extra ~1 @work, extra|xtra|ekstra|ایکسٹرا|اضافی|izafi !@asked
    upar|uper|oopar|ooper|opar|اوپر se|ke|sy|سے|کے ~2 #|bana|bane|banay|banta|bante|lage|lagay|laga|lagte|lagta|kharcha|بنے|بنا|بنتے|لگے|لگتے|لگا|خرچہ, @money upar|uper|اوپر se|سے, # ~3 upar|uper|oopar|ooper|اوپر, over and above, on top
  `),
  paid: list(`
    @money ~4 <@stem @gave, # ~4 <@stem @gave, !@stem @gave @only #, gave|given ~4 #|@money, !@stem @gave ~2 @money, <be|to|getting paid|payed, !@made|ke|k|کے de|دے diya|diye|dia|di|diay|dya|chuka|chuki|chuke|chukay|deye|dein|دیا|دیے|دی|دیئے|چکا|چکی|چکے
    haath|hath|haathon|ہاتھ mein|me|main|per|pe|میں|پر ~1 rakhe|rakha|rakhi|rakh|رکھے|رکھی|رکھ, @money|# ~3 pakra|پکڑا, taken ~2 @money|#, @money ~3 ada|ادا, # ~3 ada|ادا, @pay ~5 clear|complete|done|full|transfer|clr, @pay ~5 kar|kr|کر di|diya|dia|chuka|chuki|دی|چکا|چکی, pay ~1 kar|kr|kiya|kia|kiye|kie|ki|krdi|krdiye|kardi|kardiye|kardia
    ada ~1 kar|kr|kiya|kiye|ki|kia|kie|hue|hui|kardi|kardiye|krdi, ادا ~1 کر|کی|کیے|کیا|کئے|ہو|ہوئے|ہوئی, @money ~4 @handed, # ~3 @handed, @handed ~4 #, @handed ~4 @money
    @money ~4 <@shut @got, # ~4 <@shut @got, !@shut @got @only #, received|recieved|receive|recieve|got ~4 #|@money, !@shut @got ~4 @money, @money ~2 clear|cleared|clr|complete|completed|done|chuki|chuka|full|کلیئر|مکمل|چکی|settled, clear|cleared|settled ~4 @money|bill, # ~2 clear|cleared|clr|کلیئر
    @pay ki|کی thi|hai|hy|تھی|ہے, @money ~2 ki|kardi|krdi|کی $, @money ~1 kar|kr|کر ~1 di|diya|chuka|chuki|دی|چکا|چکی, @money ~1 ho|ہو ~1 gai|gayi|gyi|gaye|chuki|chuka|گئی|چکی, @money ~4 le|ly|ley|لے, # ~3 le|ly|ley|لے, @money ~4 <ke|k|kay|کے|@asked liye|liya|liay|لیے|لیا|لی, # ~3 <ke|k|kay|کے|@asked liye|liya|liay|لیے|لیا, # ~1 easypaisa|jazzcash|online|bank|account ~3 kar|kr|kiye|kia|کر
    took ~4 #, took ~3 @money, # ~2 aye|aaye|آئے, @money ~2 aye|aaye|aa|آئے, cash|haath|hath|hand|نقد|ہاتھ ~1 mein|me|main|in|میں ~2 #
  `),
  not_paid: list(`
    # ~3 @owing, @rest ~2 #, @money ~4 @owing, @rest ~2 @money, # ~2 left, @money ~2 left, #|@money ~3 still with, owe|owes|owed|unpaid, @money ~2 zero|incomplete*, zero|no ~2 @money|rupee|rupya, # ~3 @kept, @money ~3 @kept
    kha|کھا ~1 gaya|gaye|gye|گیا|گئے, waiting for ~4 @money|#, refuse|refused|refuses|refusing|inkar|inkaar|انکار ~4 pay|@money|@gave|@giving, @money ~4 inkar|inkaar|انکار, half ~2 @money !ki|kar|kr, bina|baghair|without ~2 @money, @money ~1 kam|kum|less|short|کم ~2 @gave|paid|@got, to be paid, not paid, @money ~2 missing|pending
  `),
  came: list(`
    !@thing @came !back|out|off|down|loose|undone|ke|kar|kr|apart|ga|gi|ge|کے|گا|گی|گے, !@thing aa|a|آ gaya|gya|gaye|gayi|gai|گیا|گئے|گئی, !@thing @reached, @place @gone, @place pe|par|mein|me|bhi|tak|khud|to|پر|بھی|تک|میں|خود @gone, main|mein|mai|men|me|میں ~1 @gone tha|thi|hoon|hu|hun|تھا|تھی|ہوں, main|mein|mai|men|میں @gone
    ^ @gone tha|thi|تھا|تھی, pe|par|پر|bhi|b|بھی @gone tha|تھا, le ~1 kar|ke|kr @gone tha, did come|go, i was ~2 at|outside|in his|her|their|the|customers ~1 house|gate|home|place|shop|site|door|kitchen
    @first went ~2 to|there|@place, he|she went to, @first ~1 was|were ~1 there|@place, was|were at|outside ~1 @place, showed|shown|show|turned|turn up, visit ~2 kiya|kia|ki|kya, mojood|maujood|mojud|موجود tha|thi|thay|تھا|تھی, set foot, @place ~1 pohnch|pohanch|پہنچ
  `),
  not_came: list(`
    no show, noshow, @someone ~4 @absent, @absent ~1 @someone, no one|worker|plumber|electrician|carpenter|painter|technician|cook|maid|body ~2 came|showed|turned|reached|arrived|visited, stood me up
  `),
  wrong_time: list(`
    late|lait|لیٹ|delayed !night|fee|fees|father|mother|husband|wife|brother|کر, @der ~1 se|sy|سے, @der ~2 kar|kr|ho|hui|hogayi|laga|lagai|lagaya|کر|کی|ہو|ہوئی|لگا|لگائی, % @span ~1 baad|bad|later|after|بعد ~1 @came|@reached|@asked, bajaye|bajaey|=bajay|بجائے, instead of|than ~2 %|@weekday|@daytime
    % @oclock ~14 % @oclock ~2 @came|@reached, @weekday ~8 @weekday ~3 @came|@reached|@arrived, wrong|ghalat|galat|غلط ~1 day|din|time|waqt|دن|وقت, agle|doosre|dusre|dosre|اگلے|دوسرے din|roz|دن|روز ~1 @came|@reached, @came|@reached|@arrived ~4 next|another|other|different day, next|another|other|different day ~3 @came|@reached|@arrived, a|one day|week|hour after|later
    @arrived ~2 after, @arrived ~3 @weekday ~8 @weekday, @weekday ~8 @arrived ~3 @weekday, @daytime ~1 baad|bad|بعد|waqt|وقت ~1 @came|@reached, @daytime ~6 @daytime ~1 @came|@reached, @came|@reached ~5 % @span ~1 baad|bad|later|late|بعد|لیٹ, @arrived ~1 at % ~8 %
  `),
  finished: list(`
    @work ~4 @complete, <to|let|him|her|them|should|must|will|can|could @complete ~3 @work, @job ~2 @whole ~1 @light|@complete, @whole ~1 @job ~2 @light|@complete|کر|ہو, @work ~3 done, done with ~2 @work, @all ~4 @made ~3 di|diya|dia|diye|dein|دی|دیا|دیے|دیں, @job ~2 <@harm|@cancel|@bad|@half|@money kar|kr|کر di|diya|dia|دی|دیا, tayar|tayyar|tyar|تیار ~1 kar|kr|ho|hai|کر|ہو|ہے
    everything ~3 done|finished|polished|painted|cleaned|installed, ban|بن gaya|gya|gayi|gai|chuka|chuki|گیا|گئی|چکا|چکی, painted|cleaned|polished|installed|fixed fully|completely, fully|completely painted|cleaned|polished|installed|fixed, @work ~3 <@bad|@leak|@gotbroken|@late|band|bnd|jam|slow|بند ho|hogaya|hogya|ہو ~1 gaya|gya|gyi|gai|gayi|chuka|chuki|گیا|گئی|چکا|چکی, 100 percent|fisad|fisd|فیصد, <@money|to|let|him|her|should|must|will|can|could|ke|ka|@says complete*|completed*|finish*|finished*|mukammal|مکمل !@money|ka, job|work done
  `),
  not_finished: list(`
    @work ~3 @half, @half ~2 @work, @half ~3 @leave, !@money @untouched, !@money incomplete*|unfinished|adhoora|adhora|adhura|adhoori|adhori|ادھورا|ادھوری|ادھورے|نامکمل, @middle ~4 @leave, @leave ~4 @middle, !koi|no|کوئی @work ~3 @owing, @owing ~3 @work, @work ~3 left
    <hairan|heran|pareshan|حیران reh|rah|رہ gaya|gaye|gai|gayi|gya|gyi|گیا|گئے|گئی|گئیں, @work ~2 chor|chora|chhor|chorr|chod|چھوڑ, left ~2 @work, still to be, still ~3 left, left|leaves|went|gone|gaya|gaye|chala|چلا|گیا ~2 before ~2 finishing|completing|finished|completed|complete|done, walked out|off, half|adha|aadha|آدھا done|complete|finished
  `),
  bad_quality: list(`
    !@notwork @bad !@tongue|machine|kar|kr|کر, @result|@work ~3 @poor, @poor ~1 @result|@work, @leak !ka|ki|ke|theek|fix|repair|کا|کی|ٹھیک, @result ~3 zero|kharab, zero ~1 @result, stopped|stops|stop ~1 working|cooling|again, still|bhi ~1 dead, dobara|phir|fir|again|wapas|دوبارہ|پھر ~2 @gotbroken|@bad|band|bnd|بند|dead
    phir|fir|پھر ~1 jal|جل, third class, same problem|issue|haal|jagah|place, bura|buri|bure|برا|بری ~1 @job, @work ~3 ghalat|galat|غلط ~1 ki|kiya|kia|laga|lagaya|lagayi|lagi|bana|bani|banayi|کی|کیا|لگا|لگائی|بنا|بنی, wrong ~1 @work, wahi|wohi|وہی haal|masla|حال|مسئلہ, @work ~2 teri|terhi meri|merhi, @work ~2 jala|jali|جلا|جلی hua|hui|ہوا|ہوئی, coming|came|comes|come off, rang|paint|polish|رنگ|پینٹ|پالش ~2 utar|utr|utarta|utarna|اتر|اترتا|اترنے, @cooling ~5 zero|زیرو, brush|برش ~3 marks|nishan|nishaan|نشان, utar|utr|اتر jata|jati|jate|raha|rahi|جاتا|جاتی|رہا|رہی, food|khana|roti|salan|کھانا|روٹی|سالن ~5 burnt|raw|jala|kacha|kachi|kache|جلا|کچا|کچی, went ~1 cold|dead|bad ~1 again, blows|blowing ~1 hot, trips|tripping
  `),
  damage: list(`
    !lunch|tea|chai|coffee|prayer|would|will|to|must @broke !dunga|doonga|dega|dain|doon, !@notwork @gotbroken !phoot|phut, @harm !wali|wala|ka|ki|ke|charges|والی|والا|کا|کی, @loss ~2 kar|kr|kiya|hua|pohncha|کر|کیا|ہوا|پہنچا, <phir|fir|dobara|پھر|دوبارہ|haath|hath|ungli|ہاتھ|انگلی @spoil ~1 di|diya|dia|diye|gaya|gayi|gai|دی|دیا|گیا|گئی|on|the|my|دیے, kharab|خراب kar|kr|کر ~1 di|diya|dia|diye|دی|دیا|دیے, chori ho|hui|kar|kr|ki, stolen|lost, چوری|گم|gum ~1 ہو|کر|ho|kar|kr, gir|گر ~1 ke|kar|gaya|gayi|gai|کر|کے|گیا|گئی
  `),
  cancelled: list(`
    @cancel !karna|karne|karwana|karo, called|calling ~2 off, booking|بکنگ|order|آرڈر ~4 khatam|khatm|ختم
  `),
  behaviour: list(`
    @insult, @thief ~2 @called, @called ~4 @thief, @foul ~1 @tongue, @tongue ~4 @foul, bura|برا bhala|بھلا, haath|hath|ہاتھ uthaya|uthane|uthana|اٹھایا|اٹھانے, hit|hitting|beat|pushed me, get out, پر|par|pe چلایا|چلائی|چلائے|چلانے|chilaya|chillai, زبان|zuban|zaban چلاتی|چلاتا|چلائی|chalati|chalata|chalayi|chalai, used|such ~3 words|language, gande|gandi|ganda|dirty|filthy|گندے|گندی messages|message|msg|msgs|sms|میسج|میسجز|comments, @foul ~1 sulook|salook|sulooq|سلوک, treated|treats|treat ~3 badly|bad|poorly|dog|servant, baatein|baten|batein|باتیں|aisi|ایسی ~1 sunai|sunayin|sunain|sunayi|sunaye|سنائیں|سنائی, threw ~4 at me, =gali ~1 di|de|deta|dete|deti|dena|galoch
  `),
});

// Sequences that count only together with "not": "chal nahi raha", "time pe nahi aya", "paise nahi de raha".
export const ONLY_NOT = Object.freeze({
  extra_cost: list(`shamil|include|included|شامل`),
  not_finished: list(`@work ~4 touch|touched|چھوا|chua|chhua, touched, @work ~3 laga|lagay|lagaye|lage|lagi|لگا|لگے|لگی|لگائے|bana|bani|bane|بنا|بنی|بنے, cleaned|painted|polished|installed|fitted, saaf|saf|clean|صاف ~2 kiya|ki|kiye|kia|hua|hui|کیا|کی|کیے|ہوا`),
  not_paid: list(`# ~5 give|pay|giving|paying|gives|pays, give|giving|gives|pay|paying ~3 @money|#, @money ~7 @gave|@got, @money ~5 aye|aaye|ayi|aai|aae|ai|آئے|آئی|reached|pohnchi|pohnche|پہنچے|پہنچی, # ~5 aye|aaye|آئے|reached|pohnche|پہنچے, @rest ~4 @gave|@got|gave|given, tak|tk|تک ~2 @gave|@got, wo|woh|yeh|ye|وہ|یہ ~2 @got, @pay ~6 hui|hue|huwi|ki|ہوئی|کی, @dihari ~4 @gave|@got, @money, nobody ~3 given|paid, @money ~4 @giving, # ~4 @giving, @got ~2 kuch|kuchh|anything|nothing|کچھ, kuch|anything|کچھ ~2 @got, ek|one|single|ایک ~1 rupya|rupaya|rupee|rupay|paisa|روپیہ|پیسہ ~3 @gave|@got|reached|paid`),
  not_came: list(`come|show|turn|appear|appeared, main|mein|mai|men|me|میں ~2 @gone, i ~4 go|gone, shakal|shakl|شکل ~2 dikhai|dikhayi|dikhaya|دکھائی, tashreef|تشریف, visit ~2 hua|hui|ہوا, @someone ~2 dikha|nazar|دکھا`),
  wrong_time: list(`come|came|reach|arrive|show|start|@came|@reached ~3 on time, time|waqt|وقت|ٹائم ~1 pe|par|پر ~3 @came|@reached|@gone, on time, on ~2 day, pabandi|پابندی`),
  bad_quality: list(`@result|@work ~4 @good, @good ~2 kiya|hua|laga|lagaya|bana|banaya|chal|kar|کیا|ہوا|لگا|بنا|چل, @runs, kaam|kam|کام ~2 karta|karti|karte|kar|kr|کرتا|کرتی|کر raha|rahi|rahe|hai|رہا|رہی, close|open|cool|cools, @runs ~1 karta|karti|karte|کرتا|کرتی|کرتے, thandi|ٹھنڈی hawa|ہوا ~2 ati|aati|ata|aa|a|آتی|آ, qabil|laiq|layak|قابل|لائق`),
});

// Who cancelled: words in front of "cancel", and words that may also stand behind it ("cancel main ne kiya")
export const WHO = Object.freeze({
  me: list(`i|we, maine|mene|mainay|meine|humne, main|mein|me|mai|men|میں|hum|ham|ہم ~1 ne|نے, @mine @side, میری|ہماری طرف`),
  other: list(`he|she|they, usne|unhone|unhonne, @other ~1 cancel|cancelled|canceled|cancle|cancled, un|unki|uski|unke|ان|اس ~1 @side, apni|اپنی @side`),
});
export const WHO_BEHIND = Object.freeze({
  me: list(`maine|mene|mainay|meine|humne, main|mein|me|mai|men|میں|hum|ham|ہم ~1 ne|نے, @mine ~1 @side, my ~1 side|end|fault, myself`),
  other: list(`usne|unhone|unhonne, us|un|unho|unhon|is|inho|usi|unhi|اس|انہوں|ان|انھوں|اسی ~1 ne|نے, un|us|unki|uski|unke|ان|اس ~2 @side, his|her|their ~1 side|end, himself|herself|themselves, by|from ~2 @other`),
});
