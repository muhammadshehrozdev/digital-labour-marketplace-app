// An EXACT COPY of backend/config/fillerWords.js, the one filler list of the server and the website.
// The website's build (Vercel, root folder `frontend`) does not import backend files, so the list is copied here;
// src/test/module6-gate.test.jsx fails as soon as the two differ. Change the backend file first, then copy it here.
//
// Two uses, one list: the classifier's reject option on the server (a filler-only word or pair is never evidence for
// a trade), and here (displayWords.js) the words shown as reasons for a suggested trade. Every entry is written as the
// model sees it (the server sends the model's words, already normalised). Never a trade, appliance, part or problem
// word ("theek" alone, "kharab", "kaam", "ghar", "light", "pani", "bijli", "deewar", "kamra" / "kamre").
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
