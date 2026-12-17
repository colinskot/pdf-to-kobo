import { useBlob } from '../lib/store.js';
import { json } from '../lib/http.js';
export default function handler(req, res) { json(res, 200, { blob: useBlob }); }
