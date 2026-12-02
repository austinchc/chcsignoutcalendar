'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const USERNAME = process.env.CHC_USERNAME || 'chc';
const PASSWORD = process.env.CHC_PASSWORD || '216';
const COOKIE_SECURE = process.env.CHC_SECURE_COOKIES === 'true' || process.env.CHC_SECURE_COOKIES === '1' || (process.env.NODE_ENV === 'production' && process.env.CHC_SECURE_COOKIES !== 'false' && process.env.CHC_SECURE_COOKIES !== '0');
const COOKIE_NAME = 'chc_session';
const SESSION_SECONDS = 12 * 60 * 60;
const EMPLOYEES = Object.freeze(JSON.parse(fs.readFileSync(path.join(__dirname, 'employees.json'), 'utf8')));
const CATEGORIES = Object.freeze(['Job', 'WFH', 'Personal', 'Vacation', 'Other']);
const publicDir = path.join(__dirname, 'public');

fs.mkdirSync(DATA_DIR, { recursive: true });
const database = new DatabaseSync(path.join(DATA_DIR, 'chc-signouts.sqlite'));
database.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    csrf_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee TEXT NOT NULL,
    category TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    start_time TEXT,
    end_time TEXT,
    location TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    returned_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS entries_dates ON entries(start_date, end_date);
`);

// IP-based throttling reduces accidental and automated password guessing.
// For a public deployment, add firewall / reverse-proxy rate limits as well.
const attempts = new Map();
const FAILURE_WINDOW = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const randomToken = () => crypto.randomBytes(32).toString('hex');
const nowISO = () => new Date().toISOString();

function headers(res, status, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...extra
  });
}
function json(res, code, obj, extra = {}) { headers(res, code, 'application/json; charset=utf-8', extra); res.end(JSON.stringify(obj)); }
function fail(res, code, message) { json(res, code, { error: message }); }
function cookie(value, maxAge) {
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${COOKIE_SECURE ? '; Secure' : ''}`;
}
function getCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim()).filter(x => x.includes('=')).map(x => {
    const i = x.indexOf('='); return [x.slice(0,i), x.slice(i+1)];
  }));
}
function sessionFor(req) {
  const token = getCookies(req)[COOKIE_NAME];
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const session = database.prepare('SELECT csrf_token, expires_at FROM sessions WHERE token_hash = ?').get(sha256(token));
  if (!session || session.expires_at < Date.now()) return null;
  return { token, csrf: session.csrf_token };
}
function validCsrf(req, session) {
  const candidate = req.headers['x-csrf-token'];
  if (typeof candidate !== 'string' || !/^[0-9a-f]{64}$/.test(candidate)) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(session.csrf));
}
function safeCompare(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
async function getBody(req) {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new Error('Send JSON data.');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 32_768) throw new Error('Request is too large.');
  }
  try {
    const data = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch { throw new Error('Invalid request.'); }
}
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const test = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(test.getTime()) && test.toISOString().slice(0,10) === value;
}
function dateDiffDays(a,b) { return Math.round((Date.parse(b+'T12:00:00Z') - Date.parse(a+'T12:00:00Z')) / 86_400_000); }
function getRange(url) {
  const start = url.searchParams.get('start');
  const end = url.searchParams.get('end');
  if (!isValidDate(start) || !isValidDate(end) || end < start || dateDiffDays(start,end) > 400) throw new Error('Choose a valid date range (up to 400 days).');
  return { start, end };
}
function validateEntry(input) {
  const employee = typeof input.employee === 'string' ? input.employee.trim() : '';
  const category = typeof input.category === 'string' ? input.category.trim() : '';
  const startDate = input.startDate;
  const endDate = input.endDate;
  const allDay = input.allDay === true;
  const startTime = allDay ? null : input.startTime;
  const endTime = allDay ? null : input.endTime;
  const location = typeof input.location === 'string' ? input.location.trim() : '';
  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (!EMPLOYEES.includes(employee)) throw new Error('Select an employee from the list.');
  if (!CATEGORIES.includes(category)) throw new Error('Select a valid category.');
  if (!isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate || dateDiffDays(startDate,endDate) > 366) throw new Error('Choose valid start and end dates (maximum 366 days).');
  if (!allDay) {
    if (typeof startTime !== 'string' || typeof endTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) throw new Error('Enter valid departure and return times.');
    if (startDate === endDate && endTime <= startTime) throw new Error('Expected return must be later than departure.');
  }
  if (location.length > 150 || notes.length > 1000) throw new Error('Location or notes are too long.');
  return { employee, category, startDate, endDate, allDay: allDay ? 1 : 0, startTime, endTime, location, notes };
}
function listEntries(start, end) {
  return database.prepare(`SELECT id,employee,category,start_date AS startDate,end_date AS endDate,
    all_day AS allDay,start_time AS startTime,end_time AS endTime,location,notes,
    returned_at AS returnedAt,created_at AS createdAt,updated_at AS updatedAt
    FROM entries WHERE start_date <= ? AND end_date >= ? ORDER BY start_date,start_time,employee`).all(end,start)
    .map(row=>({...row,allDay: Boolean(row.allDay)}));
}
function entryById(id) {
  const row = database.prepare(`SELECT id,employee,category,start_date AS startDate,end_date AS endDate,
    all_day AS allDay,start_time AS startTime,end_time AS endTime,location,notes,
    returned_at AS returnedAt,created_at AS createdAt,updated_at AS updatedAt FROM entries WHERE id=?`).get(id);
  return row ? {...row, allDay: Boolean(row.allDay)} : null;
}
function csvEscape(value) {
  let s = String(value ?? '');
  // Avoid spreadsheet formula injection on untrusted notes and locations.
  if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
  return '"'+s.replaceAll('"','""')+'"';
}
function serveFile(res, filename, type, code = 200) {
  const filepath = path.join(publicDir, filename);
  const buffer = fs.readFileSync(filepath);
  headers(res,code,type);
  res.end(buffer);
}

async function handle(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const method = req.method;
    if (method === 'GET' && url.pathname === '/health') return json(res,200,{ ok:true });
    const session = sessionFor(req);
    if (method === 'GET' && url.pathname === '/login') {
      return session ? (headers(res,302,'text/plain',{Location:'/app'}),res.end()) : serveFile(res,'login.html','text/html; charset=utf-8');
    }
    if (method === 'GET' && (url.pathname === '/' || url.pathname === '/app')) {
      if (!session) { headers(res,302,'text/plain',{Location:'/login'}); return res.end(); }
      return serveFile(res,'index.html','text/html; charset=utf-8');
    }
    const assets = { '/app.css':['app.css','text/css; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8'], '/login.js':['login.js','text/javascript; charset=utf-8'] };
    if (method === 'GET' && assets[url.pathname]) return serveFile(res,...assets[url.pathname]);
    if (url.pathname === '/api/login' && method === 'POST') {
      const ip = req.socket.remoteAddress || 'unknown';
      const attempt = attempts.get(ip);
      if (attempt && attempt.until > Date.now() && attempt.count >= MAX_FAILURES) return fail(res,429,'Too many attempts. Try again in 15 minutes.');
      const input = await getBody(req);
      const ok = safeCompare(input.username || '', USERNAME) && safeCompare(input.password || '', PASSWORD);
      if (!ok) {
        const old = attempt && attempt.until > Date.now() ? attempt.count : 0;
        attempts.set(ip,{ count:old+1,until:Date.now()+FAILURE_WINDOW });
        return fail(res,401,'Incorrect username or password.');
      }
      attempts.delete(ip);
      const token = randomToken(), csrf = randomToken();
      database.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
      database.prepare('INSERT INTO sessions (token_hash,csrf_token,expires_at) VALUES (?,?,?)').run(sha256(token),csrf,Date.now()+SESSION_SECONDS*1000);
      return json(res,200,{ok:true},{'Set-Cookie':cookie(token,SESSION_SECONDS)});
    }
    if (url.pathname.startsWith('/api/')) {
      if (!session) return fail(res,401,'Please sign in.');
      if (!['GET','HEAD'].includes(method) && !validCsrf(req,session)) return fail(res,403,'Security token expired. Refresh the page and try again.');
      if (url.pathname === '/api/bootstrap' && method === 'GET') return json(res,200,{employees:EMPLOYEES,categories:CATEGORIES,csrf:session.csrf,username:USERNAME,timeZone:'America/Los_Angeles'});
      if (url.pathname === '/api/logout' && method === 'POST') {
        database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(session.token));
        return json(res,200,{ok:true},{'Set-Cookie':cookie('',0)});
      }
      if (url.pathname === '/api/entries' && method === 'GET') {
        const {start,end}=getRange(url); return json(res,200,{entries:listEntries(start,end)});
      }
      if (url.pathname === '/api/export' && method === 'GET') {
        const {start,end}=getRange(url);
        const lines = [['Employee','Category','Start Date','End Date','All Day','Time Out','Expected Return','Job / Location','Notes','Returned At','Created At']];
        for (const x of listEntries(start,end)) lines.push([x.employee,x.category,x.startDate,x.endDate,x.allDay?'Yes':'No',x.startTime,x.endTime,x.location,x.notes,x.returnedAt,x.createdAt]);
        headers(res,200,'text/csv; charset=utf-8',{'Content-Disposition':`attachment; filename="chc-signouts-${start}-to-${end}.csv"`});
        return res.end('\uFEFF'+lines.map(row=>row.map(csvEscape).join(',')).join('\r\n'));
      }
      if (url.pathname === '/api/entries' && method === 'POST') {
        const entry = validateEntry(await getBody(req)), timestamp=nowISO();
        const result=database.prepare(`INSERT INTO entries (employee,category,start_date,end_date,all_day,start_time,end_time,location,notes,created_at,updated_at)
          VALUES (@employee,@category,@startDate,@endDate,@allDay,@startTime,@endTime,@location,@notes,@timestamp,@timestamp)`)
          .run({...entry,timestamp});
        return json(res,201,{entry:entryById(Number(result.lastInsertRowid))});
      }
      const match = /^\/api\/entries\/(\d+)(?:\/(return))?$/.exec(url.pathname);
      if (match) {
        const id = Number(match[1]);
        if (!Number.isSafeInteger(id) || id < 1) return fail(res,400,'Invalid entry.');
        const existing = entryById(id);
        if (!existing) return fail(res,404,'Sign-out not found.');
        if (match[2] === 'return' && method === 'POST') {
          database.prepare('UPDATE entries SET returned_at = ?, updated_at = ? WHERE id = ?').run(existing.returnedAt?null:nowISO(),nowISO(),id);
          return json(res,200,{entry:entryById(id)});
        }
        if (!match[2] && method === 'PUT') {
          const entry=validateEntry(await getBody(req));
          database.prepare(`UPDATE entries SET employee=@employee,category=@category,start_date=@startDate,end_date=@endDate,
            all_day=@allDay,start_time=@startTime,end_time=@endTime,location=@location,notes=@notes,
            updated_at=@timestamp WHERE id=@id`).run({...entry,timestamp:nowISO(),id});
          return json(res,200,{entry:entryById(id)});
        }
        if (!match[2] && method === 'DELETE') {
          database.prepare('DELETE FROM entries WHERE id=?').run(id);
          return json(res,200,{ok:true});
        }
      }
      return fail(res,404,'Not found.');
    }
    return fail(res,404,'Not found.');
  } catch (error) {
    const invalid = /^(Choose |Select |Enter |Expected |Location |Request |Invalid |Send |Security )/.test(error.message);
    if (!invalid) console.error('Request failed:', error);
    return fail(res,invalid?400:500,invalid?error.message:'Something went wrong.');
  }
}
const server = http.createServer((req,res)=>{ void handle(req,res); });
server.listen(PORT,HOST,()=>console.log(`CHC Sign-Out listening at http://${HOST}:${PORT}; database: ${DATA_DIR}`));
