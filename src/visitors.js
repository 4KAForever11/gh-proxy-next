// One SQLite-backed Durable Object per site. Rows are append-only, so the
// highest sequential number gives the total without scanning every visitor.
export class VisitorCounter {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS visitors (n INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL)');
  }

  async fetch(request) {
    const id = request.headers.get('X-Visitor-Id');
    this.sql.exec('INSERT OR IGNORE INTO visitors (id) VALUES (?)', id);
    const { count } = this.sql.exec('SELECT MAX(n) AS count FROM visitors').one();
    return Response.json({ count }, { headers: { 'cache-control': 'no-store' } });
  }
}

export async function recordVisit(request, namespace) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  const id = request.headers.get('X-Visitor-Id');
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    return new Response(null, { status: 400 });
  }
  if (!namespace) return new Response(null, { status: 204 });
  try {
    const counter = namespace.getByName(url.host + url.pathname);
    return await counter.fetch('https://counter.internal/', { headers: { 'X-Visitor-Id': id } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
