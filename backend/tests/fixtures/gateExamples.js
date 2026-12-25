// Module 6: the example texts of the batch plan, for the backend unit tests
// (tests/unit/jobGateLive.test.js, with the live model) and the e2e test (frontend/e2e/module6-gate.e2e.js). They are
// NOT in the check set (benchmark/irrelevant-check-v1.csv) and none comes from the test file. SYNTHETIC texts.

// Irrelevant texts: no trade. The first nine got a trade from the live hybrid.
export const IRRELEVANT_LATIN = Object.freeze([
  'Hello, kya haal hai',
  'Mera naam Ali hai',
  'Cricket match kab hai',
  'Mujhe pizza order karna hai',
  'What is your name?',
  'How are you doing today?',
  'Please call me later',
  'Car ka engine check karwana hai',
  'Mere bete ke liye tuition teacher chahiye',
  'Shaadi ke liye caterer chahiye',
  'Mobile phone ki battery kharab hai',
  'Kutte ko walk karwana hai',
  'Photo shoot karwana hai',
  'Biryani kaise banate hain',
  'Kal school jana hai',
  'acha theek hai shukriya',
]);
export const IRRELEVANT_URDU = Object.freeze([
  'میرا نام علی ہے',
  'آج موسم اچھا ہے',
  'مجھے ڈرائیور چاہیے',
  'کرکٹ میچ کب ہے',
  'السلام علیکم کیا حال ہے',
]);
export const IRRELEVANT = Object.freeze([...IRRELEVANT_LATIN, ...IRRELEVANT_URDU]);

// The e2e test types 12 of them, 3 per script.
export const E2E_IRRELEVANT = Object.freeze({
  english: ['What is your name?', 'How are you doing today?', 'Please call me later'],
  roman_urdu: ['Mera naam Ali hai', 'Cricket match kab hai', 'Kutte ko walk karwana hai'],
  urdu: ['میرا نام علی ہے', 'آج موسم اچھا ہے', 'مجھے ڈرائیور چاہیے'],
  mixed: ['Hello, kya haal hai', 'Mujhe pizza order karna hai', 'Car ka engine check karwana hai'],
});

// The e2e test's 3 relevant texts, which behave as in A word-list trade (pre-selected), a
// classifier trade with a clear word (a "Maybe" card, its word the reason), and an Urdu word-list trade.
export const E2E_RELEVANT = Object.freeze([
  Object.freeze({ text: 'Bathroom ka nalka tapak raha hai', category: 'plumbing_sanitary', source: 'rules' }),
  Object.freeze({ text: 'Roof ka masla hai', category: 'construction_masonry', source: 'nb', word: 'roof' }),
  Object.freeze({ text: 'پنکھا نہیں چل رہا، آج شام کو کوئی آ جائے', category: 'electrical_solar', source: 'rules' }),
]);

// The word lists find the trade: unchanged by the gate.
export const RULES_TRADE = Object.freeze({ text: 'Bathroom ka nalka tapak raha hai', category: 'plumbing_sanitary' });
// A real but vague job: the gate may take its hint away; the customer then chooses, as with no hint.
export const VAGUE_REAL = 'Kamre ki deewar kharab ho gayi hai';
