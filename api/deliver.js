// For the phone: send the books of one of its codes to the e-reader showing a short code.
// POST { code, pair } -> { count }
import { deliver, normCode, normPair } from '../lib/store.js';
import { json, readJSONBody } from '../lib/http.js';
const ERRORS = {
  pair: 'That code isn’t showing on any e-reader. Check it, or reload the page on the e-reader for a new one.',
  send: 'This send has expired. Send the book again.',
  full: 'That e-reader has had enough books for now. Reload its page for a new code.',
};
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
  let b;
  try { b = await readJSONBody(req); } catch { return json(res, 400, { error: 'Bad request' }); }
  try {
    const r = await deliver(normCode(b.code), normPair(b.pair));
    if (r.error) return json(res, 404, { error: ERRORS[r.error] });
    json(res, 200, r);
  } catch {
    json(res, 500, { error: 'Something went wrong. Try again.' });
  }
}
