// For the e-reader: books sent from the same network in the last hour, or the books for a code.
import { inbox, networks, bookByCode, normCode } from '../lib/store.js';
import { json } from '../lib/http.js';
const pick = (r) => ({ code: r.code, title: r.title, name: r.name, format: r.format, size: r.size, url: r.url, at: r.at });
export default async function handler(req, res) {
  try {
    if (req.query.code) {
      const r = await bookByCode(normCode(req.query.code));
      if (!r) return json(res, 404, { error: 'Nothing was sent with that code.' });
      if (r.expired) return json(res, 404, { error: 'Nothing was sent with that code.' }); // same answer, so old codes can't be told from unused ones
      return json(res, 200, { books: r.books.map(pick) });
    }
    const books = await inbox(networks(req, req.headers['x-ipv4-proof']));
    json(res, 200, { books: books.map(pick) });
  } catch {
    json(res, 500, { error: 'Something went wrong. Try again.' });
  }
}
