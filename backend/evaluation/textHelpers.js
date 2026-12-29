// Small text and CSV helpers of the synthetic datasets.
export const URDU_LETTER = /(?=\p{Script=Arabic})\p{L}/u;
export const hasUrduLetters = (text) => URDU_LETTER.test(text);
export const wordCount = (text) => text.trim().split(/\s+/u).filter(Boolean).length;

const field = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const csvLine = (cells) => cells.map((c) => field(String(c ?? ''))).join(',');
