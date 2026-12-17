// For the e-reader: get a short code to show, and check what has been delivered to it.
// POST {}                      -> { code, secret, ttl }   a new code (pass secret to keep the same mailbox)
// POST { secret, check, from } -> { books, next }         books delivered since delivery number `from`
import { newPair, mailbox, validSecret } from '../lib/store.js';
import { json, readJSONBody } from '../lib/http.js';
const pick = (r) => ({ code: r.code, title: r.title, name: r.name, format: r.format, size: r.size, url: r.url, at: r.at });
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
  let b;
  try { b = await readJSONBody(req); } catch { return json(res, 400, { error: 'Bad request' }); }
  try {
    if (b.check) {
      if (!validSecret(b.secret)) return json(res, 400, { error: 'Bad request' });
      const { books, next } = await mailbox(b.secret, b.from);
      return json(res, 200, { books: books.map(pick), next });
    }
    json(res, 200, await newPair(b.secret));
  } catch {
    json(res, 500, { error: 'Something went wrong. Try again.' });
  }
}
