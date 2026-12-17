// Calls an API handler the way Vercel does, with a fake request and response.
export async function call(handler, { method = 'GET', query = {}, body, headers = {} } = {}) {
  const req = { method, query, body, headers: { 'x-real-ip': '203.0.113.7', ...headers } };
  const res = {
    statusCode: 200, headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
  await handler(req, res);
  let json = null;
  try { json = JSON.parse(res.body); } catch {}
  return { status: res.statusCode, headers: res.headers, json };
}
