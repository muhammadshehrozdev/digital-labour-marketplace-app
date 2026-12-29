// The PUBLIC keys of seal keys that are not used any more (Module 8). A public key can only check a seal, never make one, so it may
// be in Git. When SEAL_KEY is changed, add the old public key here (`npm run records:check` prints the current one): the old
// seals and receipts then stay right. Without it every old seal is reported as "key_unknown".
export const RETIRED_PUBLIC_KEYS = Object.freeze([
  // { publicKey: '<44 characters, base64>', until: '2027-01-31' },
]);
