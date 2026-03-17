// ═══════════════════════════════════════════════════════════════════
//  mispesos.ar — server.js  (v4 — servidor unificado)
//
//  Un solo proceso. Un solo puerto. Todo funciona con: node server.js
//
//  ENDPOINTS:
//  ─ GET  /                    → index.html (public/)
//  ─ GET  /api/tasas           → ranking pesos (ArgentinaDatos + CAFCI)
//  ─ GET  /api/health          → estado del servidor
//  ─ POST /api/refresh         → limpiar cache de tasas
//  ─ GET  /api/fci-debug       → debug de fondos calculados
//
//  ─ GET  /api/chart/:ticker   → proxy Yahoo Finance (velas OHLCV)
//  ─ GET  /api/quote/:ticker   → proxy Yahoo Finance (datos + dividendos)
//  ─ GET  /api/search?q=       → proxy Yahoo Finance (autocompletado)
//
//  ─ GET  /api/db              → leer watchlist + portfolio + divcal (SQLite)
//  ─ POST /api/db              → guardar watchlist + portfolio + divcal (SQLite)
//
//  INSTALACIÓN:
//    npm install          (instala express, node-fetch, node-cache, sql.js, cors)
//    node server.js
//    → http://localhost:3000
//
//  La base de datos se guarda en watchlist.db (misma carpeta).
//  Los archivos HTML/CSS/JS van en la carpeta public/.
// ═══════════════════════════════════════════════════════════════════

const express    = require('express');
const fetch      = require('node-fetch');
const https      = require('https');
const fs         = require('fs');
const path       = require('path');
const NodeCache  = require('node-cache');
const cors       = require('cors');

const app   = express();
const cache = new NodeCache({ stdTTL: 600 }); // cache 10 min
const PORT  = process.env.PORT || 3000;

// ── Middlewares ──────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Agente HTTPS que ignora SSL inválido (BCRA tiene cert issues) ─
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

// ═══════════════════════════════════════════════════════════════════
//  SECCIÓN A: SQLite via sql.js (watchlist / portfolio / divcal)
// ═══════════════════════════════════════════════════════════════════
const DB_FILE = path.join(__dirname, 'watchlist.db');
let db, SQL;

async function initDb() {
  try {
    const initSqlJs = require('sql.js');
    SQL = await initSqlJs();

    if (fs.existsSync(DB_FILE)) {
      db = new SQL.Database(fs.readFileSync(DB_FILE));
      console.log('  ✓ watchlist.db cargada');
    } else {
      db = new SQL.Database();
      console.log('  ✓ watchlist.db nueva');
    }

    db.run(`
      CREATE TABLE IF NOT EXISTS watchlist (
        ticker  TEXT PRIMARY KEY, type TEXT NOT NULL, pos INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS portfolio (
        ticker  TEXT PRIMARY KEY, type TEXT NOT NULL,
        qty     REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0,
        pos     INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS divcal (
        ticker      TEXT PRIMARY KEY, name TEXT,
        yield_pct   REAL, rate_annual REAL, currency TEXT,
        pay_month   INTEGER, ex_date_ts INTEGER, frequency TEXT,
        pos         INTEGER DEFAULT 0
      );
    `);
    persistDb();

    const counts = db.exec('SELECT (SELECT COUNT(*) FROM watchlist),(SELECT COUNT(*) FROM portfolio),(SELECT COUNT(*) FROM divcal)');
    if (counts.length) {
      const [wl, pt, dc] = counts[0].values[0];
      console.log(`  ✓ DB: watchlist ${wl} · portfolio ${pt} · divcal ${dc}`);
    }
  } catch (e) {
    console.error('\n  ✕ No se pudo cargar sql.js. Ejecutá: npm install');
    console.error('  Error:', e.message, '\n');
    // No detener el servidor — las rutas de tasas y Yahoo siguen funcionando
  }
}

function persistDb() {
  if (!db) return;
  try { fs.writeFileSync(DB_FILE, Buffer.from(db.export())); }
  catch (e) { console.error('  ⚠ Error al guardar watchlist.db:', e.message); }
}

function execToObjects(sql) {
  if (!db) return [];
  const res = db.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map(row => {
    const obj = {}; columns.forEach((col, i) => { obj[col] = row[i]; }); return obj;
  });
}

function dbToJs() {
  const wl = execToObjects('SELECT ticker, type FROM watchlist ORDER BY pos ASC');
  const pt = execToObjects('SELECT ticker, type, qty, cost FROM portfolio ORDER BY pos ASC');
  const dc = execToObjects('SELECT ticker,name,yield_pct,rate_annual,currency,pay_month,ex_date_ts,frequency FROM divcal ORDER BY pos ASC');
  return {
    watchlist: wl.map(r => ({ t: r.ticker, tp: r.type })),
    portfolio: pt.map(r => ({ t: r.ticker, tp: r.type, qty: r.qty, cost: r.cost })),
    divcal:    dc.map(r => ({ ticker: r.ticker, name: r.name, yieldPct: r.yield_pct, rateAnnual: r.rate_annual, currency: r.currency, payMonth: r.pay_month, exDateTs: r.ex_date_ts, frequency: r.frequency })),
  };
}

function replaceWatchlist(rows) {
  db.run('DELETE FROM watchlist');
  const s = db.prepare('INSERT OR REPLACE INTO watchlist(ticker,type,pos)VALUES(?,?,?)');
  rows.forEach((r, i) => s.run([r.t, r.tp, i])); s.free(); persistDb();
}
function replacePortfolio(rows) {
  db.run('DELETE FROM portfolio');
  const s = db.prepare('INSERT OR REPLACE INTO portfolio(ticker,type,qty,cost,pos)VALUES(?,?,?,?,?)');
  rows.forEach((r, i) => s.run([r.t, r.tp, r.qty ?? 0, r.cost ?? 0, i])); s.free(); persistDb();
}
function replaceDivcal(rows) {
  db.run('DELETE FROM divcal');
  const s = db.prepare('INSERT OR REPLACE INTO divcal(ticker,name,yield_pct,rate_annual,currency,pay_month,ex_date_ts,frequency,pos)VALUES(?,?,?,?,?,?,?,?,?)');
  rows.forEach((r, i) => s.run([r.ticker, r.name ?? r.ticker, r.yieldPct ?? null, r.rateAnnual ?? 0, r.currency ?? 'USD', r.payMonth ?? null, r.exDateTs ?? null, r.frequency ?? null, i]));
  s.free(); persistDb();
}

// ── Rutas DB ────────────────────────────────────────────────────
app.get('/api/db', (req, res) => {
  if (!db) return res.status(503).json({ error: 'DB no disponible. Instalá sql.js: npm install' });
  try { res.json(dbToJs()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/db', (req, res) => {
  if (!db) return res.status(503).json({ error: 'DB no disponible. Instalá sql.js: npm install' });
  try {
    const d = req.body, saved = [];
    if (Array.isArray(d.watchlist)) { replaceWatchlist(d.watchlist); saved.push('watchlist'); }
    if (Array.isArray(d.portfolio)) { replacePortfolio(d.portfolio); saved.push('portfolio'); }
    if (Array.isArray(d.divcal))    { replaceDivcal(d.divcal);       saved.push('divcal');    }
    res.json({ ok: true, saved });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════
//  SECCIÓN B: Yahoo Finance proxy (watchlist / indicadores / dividendos)
// ═══════════════════════════════════════════════════════════════════
const YH_HEADERS = {
  'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  'Accept':          'application/json',
  'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
  'Referer':         'https://finance.yahoo.com/',
};

function yhPipe(yhUrl, res) {
  https.get(yhUrl, { headers: YH_HEADERS }, yhRes => {
    res.setHeader('Content-Type', 'application/json');
    res.status(yhRes.statusCode);
    yhRes.pipe(res);
  }).on('error', e => res.status(502).json({ error: e.message }));
}

// Velas históricas (para indicadores técnicos y dividendos históricos)
app.get('/api/chart/:ticker', (req, res) => {
  const { interval = '1d', range = '1mo' } = req.query;
  const ticker = req.params.ticker;
  yhPipe(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&events=div%7Csplit&corsDomain=finance.yahoo.com`, res);
});

// Quote (precio + yield + ex-date)
app.get('/api/quote/:ticker', (req, res) => {
  const fields = 'shortName,longName,regularMarketPrice,currency,trailingAnnualDividendRate,trailingAnnualDividendYield,dividendDate,exDividendDate,dividendYield';
  yhPipe(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(req.params.ticker)}&fields=${fields}&corsDomain=finance.yahoo.com`, res);
});

// Búsqueda por nombre/ticker (autocompletado en calendaro de dividendos)
app.get('/api/search', (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.status(400).json({});
  yhPipe(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&enableFuzzyQuery=false&corsDomain=finance.yahoo.com`, res);
});

// ═══════════════════════════════════════════════════════════════════
//  SECCIÓN C: Tasas argentinas (mispesos — ArgentinaDatos + CAFCI)
// ═══════════════════════════════════════════════════════════════════
const AD = 'https://api.argentinadatos.com/v1';

async function fetchJSON(url, ms = 10000) {
  const ctrl = new AbortController();
  const t    = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      agent:  /^https/.test(url) ? httpsAgent : undefined,
      headers: { 'User-Agent': 'mispesos/4.0', 'Accept': 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

function tna2tea(tna) {
  return parseFloat(((Math.pow(1 + tna / 100 / 365, 365) - 1) * 100).toFixed(2));
}
function hoy() { return new Date().toISOString().slice(0, 10); }

// Mapeo fondo CAFCI → app/broker
const FONDO_MAP = [
  { p: /mercado\s*fondo|mercado\s*pago/i, app: 'Mercado Pago',        url: 'https://www.mercadopago.com.ar',  isApp: true  },
  { p: /ual[aá]/i,                        app: 'Ualá',                url: 'https://www.uala.com.ar',         isApp: true  },
  { p: /personal\s*pay|sigma\s*pesos/i,   app: 'Personal Pay',        url: 'https://www.personalpay.com.ar',  isApp: true  },
  { p: /cocos/i,                          app: 'Cocos Pay',           url: 'https://www.cocos.capital/pay',   isApp: true  },
  { p: /prex/i,                           app: 'Prex',                url: 'https://www.prex.com.ar',         isApp: true  },
  { p: /lemon/i,                          app: 'Lemon Cash',          url: 'https://www.lemon.me',            isApp: true  },
  { p: /naranja/i,                        app: 'Naranja X',           url: 'https://www.naranjax.com',        isApp: true  },
  { p: /brubank/i,                        app: 'Brubank',             url: 'https://www.brubank.com.ar',      isApp: true  },
  { p: /belo/i,                           app: 'Belo',                url: 'https://www.belo.app',            isApp: true  },
  { p: /fiwind/i,                         app: 'Fiwind',              url: 'https://www.fiwind.io',           isApp: true  },
  { p: /tacataca|taca\s*taca/i,           app: 'Taca Taca',           url: 'https://tacataca.com.ar',         isApp: true  },
  { p: /modo/i,                           app: 'Modo',                url: 'https://www.modo.com.ar',         isApp: true  },
  { p: /balanz/i,                         app: 'Balanz',              url: 'https://www.balanz.com',          isApp: false },
  { p: /consultatio/i,                    app: 'Consultatio (IOL)',   url: 'https://www.invertironline.com',  isApp: false },
  { p: /adcap/i,                          app: 'Adcap',               url: 'https://www.adcap.com.ar',        isApp: false },
  { p: /toronto\s*trust/i,               app: 'Toronto Trust',       url: 'https://www.torontotrust.com.ar', isApp: false },
  { p: /premier.*renta|premier.*pesos|santander.*super|santander.*ahorro/i, app: 'Santander (Premier)', url: 'https://www.santander.com.ar', isApp: false },
  { p: /galicia.*ahorro|galicia.*pesos|fima/i, app: 'Banco Galicia (FIMA)', url: 'https://www.galicia.com.ar', isApp: false },
  { p: /macro.*ahorro|macro.*pesos/i,     app: 'Banco Macro',         url: 'https://www.macro.com.ar',        isApp: false },
  { p: /supervielle/i,                    app: 'Supervielle',         url: 'https://www.supervielle.com.ar',  isApp: false },
  { p: /icbc/i,                           app: 'ICBC',                url: 'https://www.icbc.com.ar',         isApp: false },
  { p: /bull\s*market/i,                  app: 'Bull Market Brokers', url: 'https://www.bullmarketbrokers.com', isApp: false },
  { p: /allaria/i,                        app: 'Allaria',             url: 'https://www.allaria.com.ar',      isApp: false },
  { p: /pellegrini/i,                     app: 'Pellegrini',          url: 'https://www.pellegrini.com.ar',   isApp: false },
];
const mapearFondo = n => FONDO_MAP.find(e => e.p.test(n)) || null;

const BANCOS_GRANDES = new Set([
  'Banco de la Nación Argentina','Banco de la Provincia de Buenos Aires',
  'Banco Galicia','Banco Santander','BBVA','Banco Macro','HSBC','ICBC',
  'Banco Supervielle','Banco BIND','Banco Ciudad de Buenos Aires','Banco de la Provincia de Córdoba',
]);

async function fetchFCI() {
  const [ult, pen] = await Promise.all([
    fetchJSON(`${AD}/finanzas/fci/mercadoDinero/ultimo`),
    fetchJSON(`${AD}/finanzas/fci/mercadoDinero/penultimo`),
  ]);
  if (!Array.isArray(ult) || !ult.length) throw new Error('FCI: respuesta vacía');
  const prevMap = {};
  if (Array.isArray(pen)) pen.forEach(f => { prevMap[f.fondo] = f; });
  const fondos = [];
  ult.forEach(f => {
    const prev = prevMap[f.fondo];
    if (!prev || !f.vcp || !prev.vcp || f.vcp <= 0 || prev.vcp <= 0) return;
    const dias = Math.max(1, Math.round((new Date(f.fecha) - new Date(prev.fecha)) / 86400000));
    const tna  = (f.vcp / prev.vcp - 1) / dias * 365 * 100;
    if (tna < 1 || tna > 300) return;
    const m = mapearFondo(f.fondo);
    fondos.push({
      fondoNombre: f.fondo,
      appNombre:   m ? m.app  : f.fondo.replace(/ - Clase\s+[A-Z]$/i, '').trim(),
      appUrl:      m ? m.url  : null,
      esApp:       m ? m.isApp : false,
      tna:         parseFloat(tna.toFixed(2)),
      tea:         tna2tea(tna),
      rendDiario:  parseFloat(((f.vcp / prev.vcp - 1) / dias * 100).toFixed(4)),
      fechaUltimo: f.fecha,
    });
  });
  if (!fondos.length) throw new Error('FCI: sin fondos válidos');
  return fondos.sort((a, b) => b.tna - a.tna);
}

async function fetchPF() {
  const data = await fetchJSON(`${AD}/finanzas/tasas/plazoFijo`);
  if (!Array.isArray(data) || !data.length) throw new Error('PF: respuesta vacía');
  return data
    .filter(b => b.tnaClientes > 0)
    .map(b => ({
      nombre:        b.entidad,
      tnaClientes:   parseFloat((b.tnaClientes * 100).toFixed(2)),
      tnaNoClientes: b.tnaNoClientes ? parseFloat((b.tnaNoClientes * 100).toFixed(2)) : null,
      tnaMejor:      parseFloat((Math.max(b.tnaClientes, b.tnaNoClientes || 0) * 100).toFixed(2)),
      esGrande:      BANCOS_GRANDES.has(b.entidad),
      url:           null,
    }))
    .sort((a, b) => b.tnaMejor - a.tnaMejor);
}

async function fetchTasaRef() {
  // Intento 1: ArgentinaDatos depósitos 30d
  try {
    const d = await fetchJSON(`${AD}/finanzas/tasas/depositos30Dias`);
    if (Array.isArray(d) && d.length) {
      const u = d[d.length - 1];
      const v = u.valor > 1 ? u.valor : u.valor * 100;
      return { tna: parseFloat(v.toFixed(2)), fecha: u.fecha, fuente: 'ArgentinaDatos dep.30d' };
    }
  } catch (_) {}
  // Intento 2: estadisticasbcra
  try {
    const d = await fetchJSON('https://api.estadisticasbcra.com/tasa_politica_monetaria');
    if (Array.isArray(d) && d.length) {
      const u = d[d.length - 1];
      return { tna: parseFloat(u.v), fecha: u.d, fuente: 'estadisticasbcra.com' };
    }
  } catch (_) {}
  return { tna: 29.0, fecha: hoy(), fuente: 'Fallback curado' };
}

async function fetchRendimientos() {
  const d = await fetchJSON(`${AD}/finanzas/rendimientos`);
  if (!Array.isArray(d)) throw new Error('Rendimientos: inválido');
  const out = [];
  d.forEach(ent => {
    const r = ent.rendimientos?.find(r => /ars|pesos?/i.test(r.moneda));
    if (!r?.apy) return;
    const apy = r.apy > 1 ? r.apy : r.apy * 100;
    if (apy < 1 || apy > 300) return;
    const m = mapearFondo(ent.entidad);
    out.push({ nombre: m ? m.app : ent.entidad, tna: parseFloat(apy.toFixed(2)), tea: tna2tea(apy), url: m ? m.url : null, nota: 'APY reportado', fuente: 'ArgentinaDatos /rendimientos', fecha: r.fecha || hoy() });
  });
  return out.sort((a, b) => b.tna - a.tna);
}

// ── GET /api/tasas ───────────────────────────────────────────────
app.get('/api/tasas', async (req, res) => {
  const cached = cache.get('tasas');
  if (cached) return res.json(cached);

  const [rFCI, rPF, rPM, rRend] = await Promise.allSettled([fetchFCI(), fetchPF(), fetchTasaRef(), fetchRendimientos()]);
  const errores = [];

  let todosFCI = [];
  if (rFCI.status === 'fulfilled') { todosFCI = rFCI.value; }
  else { errores.push({ fuente: 'FCI', error: rFCI.reason?.message }); }

  let todosPF = [];
  if (rPF.status === 'fulfilled') { todosPF = rPF.value; }
  else { errores.push({ fuente: 'Plazo fijo', error: rPF.reason?.message }); }

  const pm = rPM.status === 'fulfilled' ? rPM.value : { tna: 29.0, fecha: hoy(), fuente: 'Fallback' };

  let rendBill = [];
  if (rRend.status === 'fulfilled') rendBill = rRend.value;

  const fciApps = todosFCI.filter(f => f.esApp);
  const fciBrok = todosFCI.filter(f => !f.esApp);
  const bancosG = todosPF.filter(b =>  b.esGrande).sort((a, b) => b.tnaMejor - a.tnaMejor);
  const bancosM = todosPF.filter(b => !b.esGrande).sort((a, b) => b.tnaMejor - a.tnaMejor);

  // Billeteras: FCI (más preciso) + rendimientos API
  const billMap = new Map();
  fciApps.forEach(f => {
    const k = f.appNombre.toLowerCase();
    if (!billMap.has(k) || billMap.get(k).tna < f.tna) {
      billMap.set(k, { nombre: f.appNombre, tna: f.tna, tea: f.tea, url: f.appUrl, nota: `FCI: ${f.rendDiario}% diario`, fuente: 'ArgentinaDatos FCI', fechaVerificacion: f.fechaUltimo });
    }
  });
  rendBill.forEach(b => { const k = b.nombre.toLowerCase(); if (!billMap.has(k)) billMap.set(k, { nombre: b.nombre, tna: b.tna, tea: b.tea, url: b.url, nota: b.nota, fuente: b.fuente, fechaVerificacion: b.fecha }); });
  const billeteras = Array.from(billMap.values()).sort((a, b) => b.tna - a.tna);

  const fondosMM    = fciBrok.length ? fciBrok : todosFCI.slice(0, 10);
  const caucionTNA  = parseFloat((pm.tna + 0.5).toFixed(2));
  const instrumentos = [];

  if (billeteras.length) instrumentos.push({
    id: 'billetera', nombre: 'Billetera virtual / Cuenta remunerada',
    descripcion: 'Tu saldo rinde desde el primer peso, todos los días, sin plazo mínimo. El dinero se invierte automáticamente en un FCI money market de muy bajo riesgo. Podés usar la plata cuando quieras.',
    tipo: 'liquido', tipo_label: 'Liquidez inmediata',
    tna: billeteras[0].tna, tea: billeteras[0].tea,
    riesgo: 'Muy bajo', minimo: 'Desde $1', plazo: 'Sin plazo mínimo', garantia: 'FCI regulado por CNV / CAFCI',
    fuente: 'ArgentinaDatos – FCI cuotaparte diaria', fuenteUrl: 'https://comparatasas.ar',
    top_opciones: billeteras.slice(0, 5).map(b => ({ nombre: b.nombre, tna: b.tna, nota: b.nota, url: b.url, fechaVerificacion: b.fechaVerificacion })),
  });

  if (fondosMM.length) instrumentos.push({
    id: 'fci_mm', nombre: 'FCI Money Market (brokers)',
    descripcion: 'Fondos Comunes de Inversión accesibles desde brokers y bancos. Invierten en plazos fijos, cauciones y cuentas remuneradas. Liquidez en 24/48hs hábiles. Regulado por CNV y CAFCI.',
    tipo: 'variable', tipo_label: 'Tasa variable',
    tna: fondosMM[0].tna, tea: fondosMM[0].tea,
    riesgo: 'Muy bajo', minimo: 'Desde $1', plazo: 'Rescate en 24/48hs hábiles', garantia: 'Regulado CNV / CAFCI',
    fuente: 'ArgentinaDatos – FCI cuotaparte diaria', fuenteUrl: 'https://argentinadatos.com',
    top_opciones: fondosMM.slice(0, 5).map(f => ({ nombre: f.appNombre, tna: f.tna, nota: `Rend. diario ${f.rendDiario}%`, url: f.appUrl })),
  });

  if (bancosM.length) { const m = bancosM[0]; instrumentos.push({
    id: 'pf_mediano', nombre: 'Plazo fijo — banco mediano / chico',
    descripcion: 'Depósito a término mínimo 30 días con tasa fija. Los bancos medianos y regionales pagan más que los grandes. Garantizado por FGD hasta $25 millones.',
    tipo: 'fijo', tipo_label: 'Tasa fija',
    tna: m.tnaMejor, tea: tna2tea(m.tnaMejor),
    riesgo: 'Muy bajo', minimo: 'Varía por banco', plazo: 'Mínimo 30 días', garantia: 'FGD hasta $25 millones por CUIT',
    fuente: 'ArgentinaDatos – Tasas plazo fijo (BCRA)', fuenteUrl: `${AD}/finanzas/tasas/plazoFijo`,
    top_opciones: bancosM.slice(0, 5).map(b => ({ nombre: b.nombre, tna: b.tnaMejor, nota: b.tnaNoClientes ? `Acepta no clientes: ${b.tnaNoClientes}% TNA` : `Solo clientes: ${b.tnaClientes}% TNA`, url: b.url })),
  }); }

  instrumentos.push({
    id: 'caucion', nombre: 'Caución bursátil',
    descripcion: 'Préstamo de corto plazo en el mercado de valores (Byma). Prestás pesos a otros operadores con garantía de títulos. Prácticamente sin riesgo de crédito. Necesitás cuenta en un broker.',
    tipo: 'bursatil', tipo_label: 'Mercado bursátil',
    tna: caucionTNA, tea: tna2tea(caucionTNA),
    riesgo: 'Muy bajo', minimo: 'Desde $1', plazo: '1 a 7 días', garantia: 'Garantía Byma (colateral de títulos)',
    fuente: 'Estimación: tasa dep.30d + spread histórico Byma', fuenteUrl: 'https://www.byma.com.ar',
    metodologia: `Tasa ref. (${pm.tna}%) + spread histórico caución 1d (~0.5pp). El spread real varía.`,
    top_opciones: [
      { nombre: 'Balanz',             tna: caucionTNA, nota: 'Desde $1 · web y app',   url: 'https://www.balanz.com' },
      { nombre: 'Cocos Capital',      tna: caucionTNA, nota: 'App amigable',            url: 'https://www.cocos.capital' },
      { nombre: 'IOL InvertirOnline', tna: caucionTNA, nota: 'Mayor volumen operado',   url: 'https://www.invertironline.com' },
      { nombre: 'Bull Market Brokers',tna: caucionTNA, nota: 'Sin comisión de caución', url: 'https://www.bullmarketbrokers.com' },
    ],
  });

  if (bancosG.length) { const m = bancosG[0]; instrumentos.push({
    id: 'pf_grande', nombre: 'Plazo fijo — banco grande',
    descripcion: 'Depósito a término en los bancos de mayor volumen (Nación, Galicia, Santander, BBVA, Macro, etc). Pagan menos que los medianos pero mayor infraestructura. Garantizado por FGD hasta $25 millones.',
    tipo: 'fijo', tipo_label: 'Tasa fija',
    tna: m.tnaMejor, tea: tna2tea(m.tnaMejor),
    riesgo: 'Muy bajo', minimo: 'Varía por banco', plazo: 'Mínimo 30 días', garantia: 'FGD hasta $25 millones por CUIT',
    fuente: 'ArgentinaDatos – Tasas plazo fijo (BCRA)', fuenteUrl: `${AD}/finanzas/tasas/plazoFijo`,
    top_opciones: bancosG.slice(0, 5).map(b => ({ nombre: b.nombre, tna: b.tnaMejor, nota: b.tnaNoClientes ? `Acepta no clientes: ${b.tnaNoClientes}% TNA` : `Solo clientes: ${b.tnaClientes}% TNA`, url: b.url })),
  }); }

  instrumentos.sort((a, b) => b.tna - a.tna);
  instrumentos.forEach((inst, i) => { inst.rank = i + 1; });

  const payload = {
    ultima_actualizacion: new Date().toISOString(),
    tasa_politica_monetaria: pm,
    fuentes_activas: { fci: rFCI.status === 'fulfilled', pf: rPF.status === 'fulfilled', rend: rRend.status === 'fulfilled' },
    errores_de_fuentes: errores,
    instrumentos,
  };
  cache.set('tasas', payload);
  res.json(payload);
});

app.get('/api/fci-debug', async (req, res) => {
  try {
    const f = await fetchFCI();
    res.json({ total: f.length, apps: f.filter(x=>x.esApp).length, brokers: f.filter(x=>!x.esApp).length, fondos: f.map(x=>({ fondo: x.fondoNombre, app: x.appNombre, esApp: x.esApp, tna: x.tna })) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString(), version: '4.0 unified', db: !!db }));

app.post('/api/refresh', (req, res) => { cache.del('tasas'); res.json({ ok: true }); });

// ═══════════════════════════════════════════════════════════════════
//  ARRANQUE
// ═══════════════════════════════════════════════════════════════════
initDb().then(() => {
  app.listen(PORT, () => {
    console.log('');
    console.log('  ✅  mispesos.ar corriendo en http://localhost:' + PORT);
    console.log('');
    console.log('  Rutas disponibles:');
    console.log('    GET  /              → frontend');
    console.log('    GET  /api/tasas     → tasas argentinas (ArgentinaDatos)');
    console.log('    GET  /api/chart/:t  → Yahoo Finance proxy (indicadores)');
    console.log('    GET  /api/quote/:t  → Yahoo Finance proxy (dividendos)');
    console.log('    GET  /api/search    → Yahoo Finance autocomplete');
    console.log('    GET  /api/db        → leer watchlist/portfolio/divcal');
    console.log('    POST /api/db        → guardar watchlist/portfolio/divcal');
    console.log('    GET  /api/fci-debug → debug fondos MM');
    console.log('    GET  /api/health    → estado');
    console.log('');
    console.log('  📁  Archivos frontend en: public/');
    console.log('  💾  Base de datos: watchlist.db');
    console.log('');
  });
});
