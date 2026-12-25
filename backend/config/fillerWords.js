// Module 6: the everyday filler words of English, Roman Urdu and
// Urdu script. PLAIN DATA, no import: the frontend keeps an exact copy (frontend/src/features/jobs/fillerWords.js; a
// frontend test checks that both are equal), because the website's build (Vercel, root folder `frontend`) does not
// import backend files.
//
// Two uses, one list:
//   - the classifier's reject option (services/jobAnalyzer/naiveBayes.js, `minEvidence`): a filler-only feature never
//     counts as evidence for a trade;
//   - the website: a filler-only word is never shown as a reason for a suggested trade.
//
// Rules for the list (tests in tests/unit/jobGate.test.js):
//   - every entry is written exactly as the model sees it: the token that services/jobAnalyzer/tokens.js (jobTokens)
//     makes of it (one token; spelling variants already mapped, e.g. "krna" -> "karna", "chahye" -> "chahiye");
//   - everyday words only: NEVER a trade, appliance, part or problem word ("theek" alone, "kharab", "kaam", "ghar",
//     "light", "pani", "bijli", "deewar", "kamra" / "kamre" are not here); no term of the word lists may be made of
//     filler words only;
//   - the day and urgency words kal, aaj, abhi are here: they are filler as reasons for a TRADE (the word lists still
//     read them for the day and urgency).
// A change of the list gets a new version (the gate's δ was chosen with a given version; GATE-dev-*.json records it).
export const FILLER_WORDS_VERSION = '2026-12-04-v1';

const ENGLISH = [
  'a', 'an', 'the', 'is', 'are', 'am', 'to', 'for', 'of', 'in', 'on', 'and', 'or', 'i', 'we', 'my', 'our', 'you',
  'it', 'this', 'that', 'some', 'someone', 'please', 'need', 'want', 'hello', 'hi', 'hey', 'thanks', 'thank',
  'work', 'job', 'how', 'what', 'ok', 'okay',
];
const ROMAN_URDU = [
  'hai', 'hain', 'ho', 'hua', 'hui', 'hoi', 'gaya', 'gayi', 'raha', 'rahi', 'rahe', 'tha', 'thi', 'ka', 'ki', 'ke',
  'ko', 'se', 'mein', 'me', 'main', 'par', 'liye', 'aur', 'ya', 'yeh', 'ye', 'woh', 'wo', 'kya', 'koi', 'kuch',
  'bhi', 'na', 'nahi', 'ek', 'aik', 'mujhe', 'mera', 'meri', 'mere', 'hum', 'hamara', 'hamari', 'hamare', 'hamein',
  'humein', 'aap', 'ap', 'plz', 'chahiye', 'karna', 'karni', 'karwana', 'karwani', 'salam', 'assalam', 'alaikum',
  'haal', 'hal', 'kaise', 'kaisa', 'kesay', 'shukriya', 'bhai', 'sir', 'kal', 'aaj', 'abhi', 'acha', 'achha',
  'accha', 'ji', 'haan', 'lie', 'wala', 'wali', 'wale', 'sakte', 'sakta', 'sakti', 'de', 'do', 'dein',
];
const URDU = [
  'ہے', 'ہیں', 'ہو', 'ہوا', 'ہوئی', 'گیا', 'گئی', 'رہا', 'رہی', 'رہے', 'تھا', 'تھی', 'کا', 'کی', 'کے', 'کو', 'سے',
  'میں', 'پر', 'لیے', 'اور', 'یا', 'یہ', 'وہ', 'کیا', 'کوئی', 'کچھ', 'بھی', 'ہی', 'نہیں', 'ایک', 'مجھے', 'میرا',
  'میری', 'میرے', 'ہم', 'ہمارا', 'ہماری', 'ہمارے', 'ہمیں', 'آپ', 'چاہیے', 'کرنا', 'کرنی', 'کروانا', 'کروانی',
  'بھائی', 'ہیلو', 'سلام', 'حال', 'کیسے', 'شکریہ', 'کل', 'آج', 'ابھی', 'جی', 'ہاں', 'اچھا', 'لئے', 'والا', 'والی',
  'والے', 'سکتے', 'سکتا', 'سکتی', 'دے', 'دو', 'دیں', 'اوکے',
];
// Whole phrases that are filler although one of their words is not ("theek hai" = "it is fine"; "theek karna" is a
// repair). They count only as a WHOLE feature.
const PHRASES = ['theek hai', 'ٹھیک ہے'];

export const FILLER_WORDS = Object.freeze(new Set([...ENGLISH, ...ROMAN_URDU, ...URDU]));
export const FILLER_PHRASES = Object.freeze(new Set(PHRASES));

// True when every space-separated token of the feature (a model feature: one word or a word pair, already normalised)
// is a filler word, or when the whole feature is a filler phrase.
export function isFillerFeature(feature) {
  const text = String(feature ?? '');
  if (FILLER_PHRASES.has(text)) return true;
  return text.split(' ').filter(Boolean).every((t) => FILLER_WORDS.has(t));
}
