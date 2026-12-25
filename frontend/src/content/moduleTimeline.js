// "What's new": the parts of the website and when they were added, written by hand for workers and
// customers in plain words. Plain data: one entry per module, newest first, each with the
// day it was finished, a title and at most three points, one sentence each,
// in English, Urdu and Roman Urdu.
// Content rules (tested): simple words, no file names, test numbers, percentages or technical words.

export const MODULE_TIMELINE = Object.freeze([
  {
    module: 6,
    date: '2026-11-24',
    // the hybrid went live. Only "updated", never "better" (on the synthetic test file the
    // hybrid's answers were right less often than the word lists')
    update: { date: '2026-12-03', label: { en: 'updated', ur: 'اپ ڈیٹ', 'ur-Latn': 'update' } },
    title: { en: 'Describe a job', ur: 'کام بتائیں', 'ur-Latn': 'Kaam batayein' },
    points: {
      en: [
        'Customers can describe the work they need in their own words, by typing or speaking, in Urdu, Roman Urdu or English.',
        'The website picks out the kind of worker, the city, the day and the budget, and the customer checks everything before saving.',
        'The customer then sees workers for that job and sends it to the one they choose.',
      ],
      ur: [
        'گاہک اپنی ضرورت کا کام اپنے الفاظ میں لکھ کر یا بول کر بتا سکتے ہیں، اردو، رومن اردو یا انگریزی میں۔',
        'ویب سائٹ کاریگر کی قسم، شہر، دن اور بجٹ پہچانتی ہے، اور گاہک محفوظ کرنے سے پہلے سب کچھ جانچ لیتا ہے۔',
        'پھر گاہک اس کام کے کاریگر دیکھتا ہے اور جسے چاہے اسے کام بھیجتا ہے۔',
      ],
      'ur-Latn': [
        'Gahak apni zaroorat ka kaam apne alfaaz mein likh kar ya bol kar bata sakte hain, Urdu, Roman Urdu ya English mein.',
        'Website karigar ki qism, shehar, din aur budget pehchanti hai, aur gahak mehfooz karne se pehle sab kuch jaanch leta hai.',
        'Phir gahak us kaam ke karigar dekhta hai aur jise chahe use kaam bhejta hai.',
      ],
    },
  },
  {
    module: 5,
    date: '2026-11-23',
    title: { en: 'Fair pay and safe work', ur: 'جائز اجرت اور محفوظ کام', 'ur-Latn': 'Jaiz ujrat aur mehfooz kaam' },
    points: {
      en: [
        'When agreeing on a price, both sides can see the usual price for that work and the government minimum wage.',
        'The agreed price and conditions are written on the booking for both to see.',
        'Workers can see their earnings, and the Help centre has tips for fair pay and safe work.',
      ],
      ur: [
        'قیمت طے کرتے وقت دونوں اس کام کی عام قیمت اور حکومت کی کم از کم اجرت دیکھ سکتے ہیں۔',
        'طے شدہ قیمت اور شرائط بکنگ پر لکھی جاتی ہیں تاکہ دونوں دیکھ سکیں۔',
        'کاریگر اپنی کمائی دیکھ سکتے ہیں، اور مدد کے حصے میں جائز اجرت اور محفوظ کام کے مشورے ہیں۔',
      ],
      'ur-Latn': [
        'Qeemat tay karte waqt dono us kaam ki aam qeemat aur hukoomat ki kam az kam ujrat dekh sakte hain.',
        'Tay shuda qeemat aur sharait booking par likhi jati hain taake dono dekh sakein.',
        'Karigar apni kamai dekh sakte hain, aur madad ke hisse mein jaiz ujrat aur mehfooz kaam ke mashware hain.',
      ],
    },
  },
  {
    module: 4,
    date: '2026-11-17',
    title: { en: 'Bookings, reviews and reputation', ur: 'بکنگ، ریویو اور ساکھ', 'ur-Latn': 'Booking, review aur saakh' },
    points: {
      en: [
        'Customers can request a worker, and phone numbers are shared only after the worker accepts.',
        'After the work is done, the customer can leave a review.',
        'Profiles show stars and past work, and say in plain words how sure the rating is.',
      ],
      ur: [
        'گاہک کاریگر کو کام کی درخواست بھیج سکتے ہیں، اور فون نمبر صرف کاریگر کے ہاں کہنے کے بعد دکھائے جاتے ہیں۔',
        'کام ہو جانے کے بعد گاہک ریویو دے سکتا ہے۔',
        'پروفائل پر ستارے اور پچھلے کام نظر آتے ہیں، اور سادہ الفاظ میں بتایا جاتا ہے کہ ریٹنگ پر کتنا بھروسہ کیا جا سکتا ہے۔',
      ],
      'ur-Latn': [
        'Gahak karigar ko kaam ki darkhwast bhej sakte hain, aur phone number sirf karigar ke haan kehne ke baad dikhaye jate hain.',
        'Kaam ho jane ke baad gahak review de sakta hai.',
        'Profile par sitare aur pichhle kaam nazar aate hain, aur saada alfaaz mein bataya jata hai ke rating par kitna bharosa kiya ja sakta hai.',
      ],
    },
  },
  {
    module: 3,
    date: '2026-11-09',
    title: { en: 'Proof of skills', ur: 'ہنر کا ثبوت', 'ur-Latn': 'Hunar ka saboot' },
    points: {
      en: [
        'Workers can upload photos of certificates, finished work or reference letters.',
        'The team checks the proof, and the skill then shows "Verified by evidence".',
      ],
      ur: [
        'کاریگر سرٹیفکیٹ، مکمل کیے ہوئے کام یا سفارشی خط کی تصویریں لگا سکتے ہیں۔',
        'ٹیم ثبوت جانچتی ہے، پھر ہنر کے ساتھ "ثبوت سے تصدیق شدہ" لکھا آتا ہے۔',
      ],
      'ur-Latn': [
        'Karigar certificate, mukammal kiye hue kaam ya sifarishi khat ki tasveerein laga sakte hain.',
        'Team saboot jaanchti hai, phir hunar ke saath "Saboot se tasdeeq shuda" likha aata hai.',
      ],
    },
  },
  {
    module: 2,
    date: '2026-11-09',
    title: { en: 'Skills from your own words', ur: 'اپنے الفاظ سے ہنر', 'ur-Latn': 'Apne alfaaz se hunar' },
    points: {
      en: [
        'Workers describe their work in their own words, and the website suggests matching skills.',
        'Nothing is saved until the worker chooses the skills to add.',
      ],
      ur: [
        'کاریگر اپنا کام اپنے الفاظ میں بتاتے ہیں، اور ویب سائٹ اس سے ملتے ہنر تجویز کرتی ہے۔',
        'جب تک کاریگر خود ہنر نہ چنے، کچھ محفوظ نہیں ہوتا۔',
      ],
      'ur-Latn': [
        'Karigar apna kaam apne alfaaz mein batate hain, aur website us se milte hunar tajweez karti hai.',
        'Jab tak karigar khud hunar na chune, kuch mehfooz nahi hota.',
      ],
    },
  },
  {
    module: 1,
    date: '2026-11-09',
    title: { en: 'Accounts and worker profiles', ur: 'اکاؤنٹ اور کاریگر کی پروفائل', 'ur-Latn': 'Account aur karigar ki profile' },
    points: {
      en: [
        'Workers and customers create a secure account with step-by-step help.',
        'Workers build a profile with their trade, city and experience, and an admin checks their identity.',
        'The CNIC number is kept private and protected.',
      ],
      ur: [
        'کاریگر اور گاہک قدم بہ قدم مدد کے ساتھ محفوظ اکاؤنٹ بناتے ہیں۔',
        'کاریگر اپنے شعبے، شہر اور تجربے کے ساتھ پروفائل بناتے ہیں، اور ایڈمن ان کی شناخت کی تصدیق کرتا ہے۔',
        'شناختی کارڈ کا نمبر نجی اور محفوظ رکھا جاتا ہے۔',
      ],
      'ur-Latn': [
        'Karigar aur gahak qadam ba qadam madad ke saath mehfooz account banate hain.',
        'Karigar apne shobe, shehar aur tajurbe ke saath profile banate hain, aur admin un ki shanakht ki tasdeeq karta hai.',
        'Shanakhti card ka number niji aur mehfooz rakha jata hai.',
      ],
    },
  },
]);

// The timeline in one language, newest module first (a later module first when two were finished on the same day).
export function timelineIn(lang) {
  const pick = (v) => v[lang] ?? v.en;
  return [...MODULE_TIMELINE]
    .sort((a, b) => b.date.localeCompare(a.date) || b.module - a.module)
    .map((m) => ({
      module: m.module,
      date: m.date,
      update: m.update ? { date: m.update.date, label: pick(m.update.label) } : null,
      title: pick(m.title),
      points: [...pick(m.points)],
    }));
}
