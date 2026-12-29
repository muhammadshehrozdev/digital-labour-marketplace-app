// Settings of the claims evaluation.
export const MODEL_FILE = 'claims-847e43912c88.json'; // made by npm run claims:train, chosen by cross-validation on the development statements

// Set it before a test run, { date, files }: the SHA-256 of the files in evaluate.js, fingerprint(). The test run refuses without it, and when
// one of the files is different.
export const FROZEN = null;
