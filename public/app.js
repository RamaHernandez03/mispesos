// ── mispesos.ar — app.js (v5 — fusión completa) ─────────────────

const MISPESOS_API = '/api/tasas';
const AD_BASE      = 'https://api.argentinadatos.com/v1';
const WL_API       = '/api';   // mismo servidor — sin hardcodear localhost

// ══════════════════════════════════════════════════════════════════
//  TAB NAVIGATION
// ══════════════════════════════════════════════════════════════════
function switchTab(name) {
  document.querySelectorAll('.tab-btn, .tab-btn-m').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === name);
  });
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  const el = document.getElementById('tab-' + name);
  if (el) el.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'cashflow') renderCalendar(), renderDivCalendar();
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function toggleMenu() {
  const m = document.getElementById('mobile-menu');
  m.classList.toggle('open');
}

// ══════════════════════════════════════════════════════════════════
//  FORMAT HELPERS
// ══════════════════════════════════════════════════════════════════
const fmt$  = (n, d=0) => n.toLocaleString('es-AR', {minimumFractionDigits:d, maximumFractionDigits:d});
const fmtU  = (n, d=2) => n.toLocaleString('en-US', {minimumFractionDigits:d, maximumFractionDigits:d});
const fmtP  = (p, cur) => cur === 'ARS'
  ? '$' + Math.round(p).toLocaleString('es-AR')
  : '$' + p.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:4});

// ══════════════════════════════════════════════════════════════════
//  TAB 1: PESOS ─ datos de /api/tasas
// ══════════════════════════════════════════════════════════════════
const HORIZONTE   = { billetera:'hoy', fci_mm:'corto', caucion:'corto', pf_mediano:'mediano', pf_grande:'mediano' };
const BAR_COLORS  = { billetera:'#1a6b3c', fci_mm:'#c8860a', caucion:'#4a3a7a', pf_mediano:'#1a4a7a', pf_grande:'#3b6d20' };
let instrumentosData = [];
let filtroActivo = 'todos';

async function cargarTasas() {
  const dot = document.getElementById('status-dot');
  const txt = document.getElementById('status-text');
  try {
    const r    = await fetch(MISPESOS_API);
    const data = await r.json();
    instrumentosData = data.instrumentos;
    const h = new Date(data.ultima_actualizacion).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'});
    dot.className   = 'dot live';
    txt.textContent = `Act. ${h}`;
    if (data.tasa_politica_monetaria) {
      document.getElementById('pm-tna').textContent = data.tasa_politica_monetaria.tna + '%';
      document.getElementById('pm-badge').style.display = '';
    }
    if (data.errores_de_fuentes?.length) {
      document.getElementById('warnings-bar').innerHTML =
        data.errores_de_fuentes.map(e => `<span class="warn-item">⚠ ${e.fuente}: ${e.error}</span>`).join('');
    }
    const d = new Date(data.ultima_actualizacion);
    document.getElementById('ranking-date').textContent =
      d.toLocaleDateString('es-AR',{day:'numeric',month:'long',year:'numeric'});
    renderHero(data.instrumentos);
    renderRankingPesos(data.instrumentos);
    renderCalcPesos(data.instrumentos);
    calcularPesos();
  } catch(e) {
    dot.className   = 'dot error';
    txt.textContent = 'Sin conexión';
  }
}

function renderHero(lista) {
  const best = lista[0]; if (!best) return;
  document.getElementById('hero-name').textContent = best.nombre;
  document.getElementById('hero-tna').textContent  = best.tna.toFixed(1) + '% TNA';
  document.getElementById('deco-pct').textContent  = Math.round(best.tna) + '%';
  document.getElementById('hero-sub').textContent  =
    [best.tea ? `TEA ~${best.tea.toFixed(1)}%` : null, best.tipo_label, best.plazo].filter(Boolean).join(' · ');
  const tops = document.getElementById('hero-tops');
  tops.innerHTML = '';
  best.top_opciones.slice(0,4).forEach(op => {
    const a = document.createElement('a');
    a.className = 'hero-chip'; a.href = op.url || 'javascript:void(0)';
    if (op.url) { a.target = '_blank'; a.rel = 'noopener'; }
    a.innerHTML = `<span>${op.nombre}</span><span class="chip-tna">${typeof op.tna==='number' ? op.tna.toFixed(1)+'%' : op.tna}</span>`;
    tops.appendChild(a);
  });
}

function renderRankingPesos(lista) {
  const maxTNA = Math.max(...lista.map(i => i.tna));
  const grid   = document.getElementById('ranking-grid');
  grid.innerHTML = '';
  lista.forEach(inst => {
    const pct   = Math.round((inst.tna / maxTNA) * 100);
    const color = BAR_COLORS[inst.id] || '#5a5a50';
    const rkCls = inst.rank <= 3 ? `rank-${inst.rank}` : '';
    const h     = HORIZONTE[inst.id] || 'todos';
    const card  = document.createElement('div');
    card.className = 'rank-card'; card.dataset.horizonte = h;
    card.innerHTML = `
      <div class="card-row" onclick="toggleCard(this)">
        <div class="rank-num ${rkCls}">${inst.rank}</div>
        <div class="card-body">
          <div class="card-nr"><span class="card-name">${inst.nombre}</span><span class="tag tag-${inst.tipo}">${inst.tipo_label}</span></div>
          <div class="card-sub">${buildSub(inst)}</div>
        </div>
        <div class="card-tna">
          <span class="tna-num">${inst.tna.toFixed(1)}%</span>
          <span class="tna-lbl">TNA <span class="chevron">▾</span></span>
        </div>
      </div>
      <div class="card-bar"><div class="bar-bg">
        <div class="bar-fill" data-pct="${pct}" style="background:${color}"></div>
      </div></div>
      <div class="card-detail">
        <p class="detail-desc">${inst.descripcion}</p>
        ${inst.id==='caucion' && inst.metodologia ? `<div class="meto-note">ℹ ${inst.metodologia}</div>` : ''}
        <div class="meta-chips">
          <span class="meta-chip"><b>TEA</b> ~${inst.tea.toFixed(1)}%</span>
          <span class="meta-chip"><b>Riesgo</b> ${inst.riesgo}</span>
          <span class="meta-chip"><b>Mínimo</b> ${inst.minimo}</span>
          <span class="meta-chip"><b>Plazo</b> ${inst.plazo}</span>
          <span class="meta-chip"><b>Garantía</b> ${inst.garantia}</span>
        </div>
        <div class="tops-lbl">Mejores opciones</div>
        <table class="tops-tbl">${inst.top_opciones.slice(0,5).map((op,i) => `
          <tr>
            <td class="t-n">${i+1}</td>
            <td class="t-nm">${op.url ? `<a href="${op.url}" target="_blank" rel="noopener">${op.nombre}</a>` : op.nombre}</td>
            <td class="t-tv">${typeof op.tna==='number' ? op.tna.toFixed(1)+'%' : op.tna||'—'}</td>
            <td class="t-nt">${op.nota||op.fechaVerificacion||''}</td>
          </tr>`).join('')}
        </table>
        <div class="fuente-line">Fuente: <a href="${inst.fuenteUrl}" target="_blank" rel="noopener">${inst.fuente}</a></div>
      </div>`;
    grid.appendChild(card);
  });
  requestAnimationFrame(() => setTimeout(() => {
    document.querySelectorAll('#ranking-grid .bar-fill[data-pct]').forEach(el => el.style.width = el.dataset.pct + '%');
  }, 100));
  aplicarFiltro(filtroActivo);
}

function buildSub(inst) {
  return inst.top_opciones.slice(0,3).map(o=>o.nombre).join(' · ') || inst.plazo || '';
}

function toggleCard(rowEl) {
  const card = rowEl.closest('.rank-card');
  const open = card.classList.contains('open');
  document.querySelectorAll('.rank-card.open').forEach(c => c.classList.remove('open'));
  if (!open) card.classList.add('open');
}

function aplicarFiltro(h) {
  filtroActivo = h;
  document.querySelectorAll('#ranking-grid .rank-card:not(.skeleton)').forEach(c => {
    c.dataset.hidden = (h==='todos' || c.dataset.horizonte===h) ? 'false' : 'true';
  });
  const vis = instrumentosData.filter(i => h==='todos' || HORIZONTE[i.id]===h);
  if (vis.length) renderHero(vis);
}

document.querySelectorAll('#tab-pesos .f-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tab-pesos .f-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    aplicarFiltro(btn.dataset.h);
  });
});

function renderCalcPesos(lista) {
  const sel = document.getElementById('calc-instrumento');
  sel.innerHTML = '';
  lista.forEach(inst => {
    const og = document.createElement('optgroup'); og.label = inst.nombre;
    const o0 = document.createElement('option'); o0.value = inst.tna;
    o0.textContent = `Mejor disponible (${inst.tna.toFixed(1)}% TNA)`; og.appendChild(o0);
    inst.top_opciones.forEach(op => {
      if (!op.tna || isNaN(op.tna)) return;
      const o = document.createElement('option'); o.value = op.tna;
      o.textContent = `${op.nombre} — ${op.tna.toFixed(1)}% TNA`; og.appendChild(o);
    });
    sel.appendChild(og);
  });
}

function calcularPesos() {
  const monto = parseFloat(document.getElementById('calc-monto').value)||0;
  const dias  = parseInt(document.getElementById('calc-dias').value)||0;
  const tna   = parseFloat(document.getElementById('calc-instrumento').value)||0;
  const el    = document.getElementById('calc-result');
  if (!monto||!dias||!tna) { el.innerHTML = '<div class="result-placeholder">Completá los datos</div>'; return; }
  const gan = monto*(tna/100)*(dias/365), tot = monto+gan;
  const tea = (Math.pow(1+tna/100/365,365)-1)*100;
  el.innerHTML = `
    <div class="result-row"><span class="result-label">Capital</span><span class="result-val">$${fmt$(monto)}</span></div>
    <div class="result-row"><span class="result-label">TNA / TEA</span><span class="result-val">${tna.toFixed(1)}% / ~${tea.toFixed(1)}%</span></div>
    <div class="result-row"><span class="result-label">Período</span><span class="result-val">${dias} días</span></div>
    <div class="result-row"><span class="result-label">Ganancia</span><span class="result-gain">+$${fmt$(gan,2)}</span></div>
    <div class="result-row"><span class="result-label">Total</span><span class="result-total">$${fmt$(tot,2)}</span></div>`;
}
document.getElementById('calc-monto').addEventListener('input', calcularPesos);
document.getElementById('calc-dias').addEventListener('input', calcularPesos);
document.getElementById('calc-instrumento').addEventListener('change', calcularPesos);

// ══════════════════════════════════════════════════════════════════
//  TAB 2: CRIPTO ARS
// ══════════════════════════════════════════════════════════════════
const CRIPTO_ARS_FALLBACK = [
  { nombre:'Fiwind',     apy:32.0, url:'https://www.fiwind.io',        nota:'Hasta $750.000', acreditacion:'Mensual',   logo:'🟢' },
  { nombre:'Lemon Cash', apy:25.0, url:'https://lemon.me',             nota:'FCI FIMA',       acreditacion:'Diaria',    logo:'🍋' },
];
const PAGO_INFO = [
  { platform:'Fiwind',       monedas:['ARS'],              freq:'Mensual (día 1)', tipo:'mensual',  apy:32.0, color:'#c4500a' },
  { platform:'Lemon Cash',   monedas:['ARS'],              freq:'Diaria',          tipo:'diaria',   apy:25.0, color:'#f0b429' },
  { platform:'Belo',         monedas:['USDT','USDC','ETH'],freq:'Tiempo real',     tipo:'continua', apy:4.25, color:'#333'    },
  { platform:'Satoshi Tango',monedas:['USDC','USDT','SOL'],freq:'Diaria',          tipo:'diaria',   apy:7.2,  color:'#e65c00' },
  { platform:'Buenbit',      monedas:['USDT','USDC','DAI'],freq:'Diaria',          tipo:'diaria',   apy:6.5,  color:'#1565c0' },
  { platform:'Ripio DeFi',   monedas:['USDT','USDC'],      freq:'Diaria',          tipo:'diaria',   apy:5.5,  color:'#6a0dad' },
  { platform:'Lemon Earn',   monedas:['USDC','USDT'],      freq:'Diaria',          tipo:'diaria',   apy:10.0, color:'#f0b429' },
];

async function cargarCriptoARS() {
  const grid = document.getElementById('cripto-grid');
  let datos = [];
  try {
    const res = await fetch(`${AD_BASE}/finanzas/rendimientos`);
    const raw = await res.json();
    if (Array.isArray(raw)) {
      raw.forEach(ent => {
        const enARS = ent.rendimientos?.find(r => /ars|pesos?/i.test(r.moneda));
        if (!enARS?.apy) return;
        const apy = enARS.apy > 1 ? enARS.apy : enARS.apy * 100;
        if (apy < 1 || apy > 500) return;
        datos.push({ nombre:ent.entidad, apy, nota:'APY reportado', url:null, acreditacion:'Variable', logo:'•' });
      });
    }
    document.getElementById('cripto-date').textContent = new Date().toLocaleDateString('es-AR');
  } catch(_) {
    document.getElementById('cripto-date').textContent = 'Datos curados · 2026-03-16';
  }
  CRIPTO_ARS_FALLBACK.forEach(c => {
    if (!datos.find(d => d.nombre.toLowerCase().includes(c.nombre.toLowerCase()))) datos.push(c);
  });
  datos = datos.filter(d => d.apy > 0).sort((a,b) => b.apy - a.apy);
  const maxAPY = Math.max(...datos.map(d => d.apy));
  grid.innerHTML = '';
  datos.forEach((d,i) => {
    const pct   = Math.round((d.apy/maxAPY)*100);
    const rkCls = i<3 ? `rank-${i+1}` : '';
    const card  = document.createElement('div'); card.className = 'rank-card';
    card.innerHTML = `
      <div class="card-row" onclick="toggleCard(this)">
        <div class="rank-num ${rkCls}">${i+1}</div>
        <div class="card-body">
          <div class="card-nr"><span class="card-name">${d.logo||''}  ${d.nombre}</span><span class="tag tag-cripto">Cripto ARS</span></div>
          <div class="card-sub">Acreditación: ${d.acreditacion} · ${d.nota}</div>
        </div>
        <div class="card-tna">
          <span class="tna-num">${d.apy.toFixed(1)}%</span>
          <span class="tna-lbl">APY <span class="chevron">▾</span></span>
        </div>
      </div>
      <div class="card-bar"><div class="bar-bg"><div class="bar-fill" data-pct="${pct}" style="background:var(--orange)"></div></div></div>
      <div class="card-detail">
        <div class="meta-chips">
          <span class="meta-chip"><b>APY</b> ${d.apy.toFixed(1)}%</span>
          <span class="meta-chip"><b>Acreditación</b> ${d.acreditacion}</span>
        </div>
        <div class="fuente-line">${d.url ? `<a href="${d.url}" target="_blank" rel="noopener">${d.url.replace('https://','')}</a>` : ''}</div>
      </div>`;
    grid.appendChild(card);
  });
  setTimeout(() => {
    document.querySelectorAll('#cripto-grid .bar-fill[data-pct]').forEach(el => el.style.width = el.dataset.pct+'%');
  }, 100);
  renderCalendario();
}

function renderCalendario() {
  const hoy = new Date(), dHoy = hoy.getDate(), diasMes = new Date(hoy.getFullYear(), hoy.getMonth()+1, 0).getDate();
  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = '';
  PAGO_INFO.forEach(p => {
    const card = document.createElement('div'); card.className = 'cal-card';
    const dias = p.tipo === 'mensual' ? [1] :
                 p.tipo === 'continua' ? [] :
                 Array.from({length:10}, (_,i) => Math.max(1, dHoy-3)+i).filter(d => d <= diasMes);
    const dots = dias.map(d => {
      const cls = d < dHoy ? 'paid' : d === dHoy ? 'today' : 'pending';
      return `<div class="cal-dot ${cls}" title="Día ${d}">${d}</div>`;
    }).join('');
    const mbadges = p.monedas.map(m => `<span class="cal-mbadge">${m}</span>`).join('');
    card.innerHTML = `
      <div class="cal-plat">${p.platform}</div>
      <div class="cal-badges">${mbadges}</div>
      <div class="cal-apy">${p.apy >= 10 ? p.apy.toFixed(0) : p.apy.toFixed(1)}% APY</div>
      <div class="cal-freq">${p.freq}</div>
      <div class="cal-dots">${dots || '<span style="font-size:.65rem;color:var(--ink-4)">Continuo</span>'}</div>
      <div class="cal-dot-key">
        <span class="dot-key-item"><span class="cal-dot today" style="width:8px;height:8px;font-size:0"></span> hoy</span>
        <span class="dot-key-item"><span class="cal-dot paid"  style="width:8px;height:8px;font-size:0"></span> acreditado</span>
        <span class="dot-key-item"><span class="cal-dot pending" style="width:8px;height:8px;font-size:0"></span> próximo</span>
      </div>`;
    grid.appendChild(card);
  });
}

// ══════════════════════════════════════════════════════════════════
//  TAB 3: DÓLARES DIGITALES
// ══════════════════════════════════════════════════════════════════
const USD_DATA = [
  { id:'lemon-earn', nombre:'Lemon Earn (Morpho)', monedas:['USDC','USDT'], apy:10.0, apyMax:15.0, liquidez:'Inmediata', riesgo:'Medio (DeFi)', desc:'Protocolo DeFi Morpho integrado en Lemon. Rendimiento diario en USDC/USDT. Tasa base ~5% + incentivo Morpho hasta 15%.', nota:'Tasa base ~5% garantizada; incentivo hasta 15% para primeros 1.000 USDC', acreditacion:'Diaria', logo:'🍋', url:'https://lemon.me', fuente:'lemon.me/blog', fuenteUrl:'https://lemon.me' },
  { id:'satoshi-usdc', nombre:'Satoshi Tango (USDC)', monedas:['USDC'], apy:7.2, apyMax:7.2, liquidez:'Inmediata', riesgo:'Medio (CeFi)', desc:'Exchange argentino. USDC al 7.2% anual, acreditación diaria en la misma moneda.', nota:'USDC: 7.2% · USDT: 4.5% · ETH: 2.1% · SOL: 4.3%', acreditacion:'Diaria', logo:'🔶', url:'https://satoshitango.com', fuente:'satoshitango.com', fuenteUrl:'https://www.satoshitango.com' },
  { id:'buenbit', nombre:'Buenbit', monedas:['USDT','USDC','DAI'], apy:6.5, apyMax:6.5, liquidez:'Inmediata', riesgo:'Medio (CeFi)', desc:'Exchange argentino. Rendimiento diario en USDT (6.5%) y USDC (3.5%). Acepta ingreso via Wise, Deel, PayPal.', nota:'USDT: 6.5% · USDC: 3.5%', acreditacion:'Diaria', logo:'💙', url:'https://buenbit.com', fuente:'buenbit.com', fuenteUrl:'https://buenbit.com' },
  { id:'ripio-defi', nombre:'Ripio DeFi', monedas:['USDT','USDC','ETH','BTC'], apy:5.0, apyMax:8.0, liquidez:'Inmediata', riesgo:'Alto (DeFi)', desc:'Acceso a protocolos DeFi (Aave, Compound) desde la app Ripio. Tasas variables según mercado, sin períodos de bloqueo.', nota:'Tasas variables ~5–8% USDC/USDT según condiciones de mercado', acreditacion:'Diaria', logo:'🟣', url:'https://ripio.com', fuente:'ripio.com', fuenteUrl:'https://www.ripio.com/es/individuos/rendimientos-defi' },
  { id:'belo', nombre:'Belo', monedas:['USDT','USDC','DAI'], apy:4.25, apyMax:4.25, liquidez:'Inmediata', riesgo:'Medio (CeFi)', desc:'Billetera argentina con tarjeta Mastercard. USDT/USDC al 4.25% anual, acreditación en tiempo real. Recibe fondos de Payoneer.', nota:'USDT/USDC: 4.25% · ETH: 1% · BTC: 0.1%', acreditacion:'Tiempo real', logo:'⚫', url:'https://belo.app', fuente:'help.belo.app', fuenteUrl:'https://help.belo.app' },
  { id:'satoshi-usdt', nombre:'Satoshi Tango (USDT)', monedas:['USDT'], apy:4.5, apyMax:4.5, liquidez:'Inmediata', riesgo:'Medio (CeFi)', desc:'USDT al 4.5% anual en Satoshi Tango. Acreditación diaria.', nota:'', acreditacion:'Diaria', logo:'🔶', url:'https://satoshitango.com', fuente:'satoshitango.com', fuenteUrl:'https://www.satoshitango.com' },
];

let filtroMoneda = 'todos';

function renderUSD() {
  const grid = document.getElementById('usd-grid');
  let datos = USD_DATA.filter(b => filtroMoneda === 'todos' || b.monedas.includes(filtroMoneda));
  datos = datos.sort((a,b) => b.apy - a.apy);
  const maxAPY = Math.max(...datos.map(d => d.apy));
  grid.innerHTML = '';
  datos.forEach((b,i) => {
    const pct   = Math.round((b.apy/maxAPY)*100);
    const rkCls = i<3 ? `rank-${i+1}` : '';
    const card  = document.createElement('div'); card.className = 'rank-card';
    const mbadges = b.monedas.map(m => `<span class="moneda-b">${m}</span>`).join(' ');
    const apyR = b.apyMax > b.apy ? `${b.apy}–${b.apyMax}%` : `${b.apy}%`;
    card.innerHTML = `
      <div class="card-row" onclick="toggleCard(this)">
        <div class="rank-num ${rkCls}">${i+1}</div>
        <div class="card-body">
          <div class="card-nr"><span class="card-name">${b.logo} ${b.nombre}</span><span class="tag tag-stable">Stablecoin</span></div>
          <div class="card-sub">${mbadges} · ${b.liquidez} · ${b.riesgo}</div>
        </div>
        <div class="card-tna">
          <span class="tna-num">${apyR}</span>
          <span class="tna-lbl">APY <span class="chevron">▾</span></span>
        </div>
      </div>
      <div class="card-bar"><div class="bar-bg"><div class="bar-fill" data-pct="${pct}" style="background:var(--teal)"></div></div></div>
      <div class="card-detail">
        <p class="detail-desc">${b.desc}</p>
        ${b.nota ? `<div class="meto-note">ℹ ${b.nota}</div>` : ''}
        <div class="meta-chips">
          <span class="meta-chip"><b>APY</b> ${apyR}</span>
          <span class="meta-chip"><b>Liquidez</b> ${b.liquidez}</span>
          <span class="meta-chip"><b>Riesgo</b> ${b.riesgo}</span>
          <span class="meta-chip"><b>Acreditación</b> ${b.acreditacion}</span>
        </div>
        <div class="fuente-line">Fuente: <a href="${b.fuenteUrl}" target="_blank" rel="noopener">${b.fuente}</a></div>
      </div>`;
    grid.appendChild(card);
  });
  setTimeout(() => {
    document.querySelectorAll('#usd-grid .bar-fill[data-pct]').forEach(el => el.style.width = el.dataset.pct+'%');
  }, 100);
  renderCalcUSD(datos);
  calcularUSD();
}

document.querySelectorAll('[data-moneda]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-moneda]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    filtroMoneda = btn.dataset.moneda;
    renderUSD();
  });
});

function renderCalcUSD(datos) {
  const sel = document.getElementById('calc-usd-instrumento');
  sel.innerHTML = '';
  datos.forEach(b => {
    const o = document.createElement('option'); o.value = b.apy;
    o.textContent = `${b.nombre} — ${b.apy}% APY`; sel.appendChild(o);
  });
}

function calcularUSD() {
  const monto = parseFloat(document.getElementById('calc-usd-monto').value)||0;
  const dias  = parseInt(document.getElementById('calc-usd-dias').value)||0;
  const apy   = parseFloat(document.getElementById('calc-usd-instrumento').value)||0;
  const el    = document.getElementById('calc-usd-result');
  if (!monto||!dias||!apy) { el.innerHTML = '<div class="result-placeholder">Completá los datos</div>'; return; }
  const gan = monto*(apy/100)*(dias/365), tot = monto+gan;
  el.innerHTML = `
    <div class="result-row"><span class="result-label">Capital</span><span class="result-val">U$S ${fmtU(monto)}</span></div>
    <div class="result-row"><span class="result-label">APY</span><span class="result-val">${apy}%</span></div>
    <div class="result-row"><span class="result-label">Período</span><span class="result-val">${dias} días</span></div>
    <div class="result-row"><span class="result-label">Ganancia</span><span class="result-gain">+U$S ${fmtU(gan)}</span></div>
    <div class="result-row"><span class="result-label">Total</span><span class="result-total">U$S ${fmtU(tot)}</span></div>`;
}
document.getElementById('calc-usd-monto').addEventListener('input', calcularUSD);
document.getElementById('calc-usd-dias').addEventListener('input', calcularUSD);
document.getElementById('calc-usd-instrumento').addEventListener('change', calcularUSD);

// ══════════════════════════════════════════════════════════════════
//  TAB 4: WATCHLIST + PORTFOLIO
//  (toda la lógica del watchlist.ar, adaptada al nuevo diseño)
// ══════════════════════════════════════════════════════════════════
const YH_SUFFIX   = { equity_us:'', equity_arg:'.BA', bond:'.BA', crypto:'' };
const TYPE_LABELS = { equity_us:'Acción US', equity_arg:'Cedear/ARG', bond:'Bono ARG', crypto:'Cripto' };
function toYh(t, tp) { return (t.includes('.')||t.includes('-')) ? t : t+(YH_SUFFIX[tp]||''); }

let wlList = [], wlCache = {}, ptList = [], ptCache = {};
let showARS = false;

const PRESETS = {
  techUS:    [{t:'AAPL',tp:'equity_us'},{t:'MSFT',tp:'equity_us'},{t:'NVDA',tp:'equity_us'},{t:'GOOGL',tp:'equity_us'},{t:'META',tp:'equity_us'},{t:'AMZN',tp:'equity_us'}],
  cedears:   [{t:'GGAL',tp:'equity_arg'},{t:'YPF',tp:'equity_arg'},{t:'PAM',tp:'equity_arg'},{t:'MELI',tp:'equity_arg'},{t:'BMA',tp:'equity_arg'},{t:'LOMA',tp:'equity_arg'}],
  bonosD:    [{t:'AL30',tp:'bond'},{t:'GD30',tp:'bond'},{t:'AL35',tp:'bond'},{t:'GD35',tp:'bond'},{t:'GD41',tp:'bond'}],
  crypto:    [{t:'BTC-USD',tp:'crypto'},{t:'ETH-USD',tp:'crypto'},{t:'SOL-USD',tp:'crypto'},{t:'BNB-USD',tp:'crypto'}],
  portfolio: [{t:'AAPL',tp:'equity_us'},{t:'NVDA',tp:'equity_us'},{t:'GGAL',tp:'equity_arg'},{t:'YPF',tp:'equity_arg'},{t:'MELI',tp:'equity_arg'},{t:'AL30',tp:'bond'},{t:'GD35',tp:'bond'},{t:'BTC-USD',tp:'crypto'}],
};

async function checkServer() {
  const dot = document.getElementById('srv-dot');
  const txt = document.getElementById('srv-txt');
  const badge = document.getElementById('srv-badge');
  try {
    const r = await fetch(`${WL_API}/chart/AAPL?interval=1d&range=5d`, {signal:AbortSignal.timeout(5000)});
    if (r.ok) {
      dot.className = 'dot ok'; txt.textContent = '✓ localhost:3000 — Yahoo Finance activo';
      badge.style.display = ''; return true;
    }
    throw new Error();
  } catch(_) {
    dot.className = 'dot err';
    txt.innerHTML = '✕ Servidor no encontrado. Ejecutá: <code>node server.js</code>';
    badge.style.display = 'none'; return false;
  }
}

async function yhFetch(ticker, interval, range) {
  const url = `${WL_API}/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`;
  const res = await fetch(url, {signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (j.chart?.error?.description) throw new Error(j.chart.error.description);
  if (!j.chart?.result?.[0])       throw new Error('Ticker no encontrado');
  return j.chart.result[0];
}

async function yhDividends(ticker) {
  const data   = await yhFetch(ticker, '1mo', '2y');
  const events = data.events?.dividends || {};
  return Object.values(events).map(d=>({amount:d.amount,date:new Date(d.date*1000),ts:d.date})).sort((a,b)=>a.ts-b.ts);
}

function clean(arr) { return (arr||[]).filter(v=>v!=null&&!isNaN(v)&&isFinite(v)); }
function calcEMAArr(data, period) {
  const k=2/(period+1); let e=data[0]; const out=[e];
  for(let i=1;i<data.length;i++){e=data[i]*k+e*(1-k);out.push(e);}
  return out;
}
function calcRSI(closes, period=14) {
  if(closes.length<period+2) return null;
  let ag=0,al=0;
  for(let i=1;i<=period;i++){const d=closes[i]-closes[i-1];if(d>0)ag+=d;else al+=-d;}
  ag/=period;al/=period;
  for(let i=period+1;i<closes.length;i++){const d=closes[i]-closes[i-1];ag=(ag*(period-1)+(d>0?d:0))/period;al=(al*(period-1)+(d<0?-d:0))/period;}
  return al===0?100:100-100/(1+ag/al);
}
function calcMACD(closes,fast=12,slow=26,signal=9) {
  if(closes.length<slow+signal+2) return null;
  const ef=calcEMAArr(closes,fast),es=calcEMAArr(closes,slow);
  const ml=ef.map((v,i)=>v-es[i]);
  const sg=calcEMAArr(ml.slice(slow-1),signal);
  const lm=ml[ml.length-1],ls=sg[sg.length-1];
  return {bull:lm>ls,hist:+(lm-ls).toFixed(4)};
}

async function fetchIndicators(ticker) {
  const daily  = await yhFetch(ticker,'1d','1mo');
  const meta   = daily.meta, dq = daily.indicators.quote[0];
  const dClose = clean(dq.close), dVol = clean(dq.volume);
  const price  = meta.regularMarketPrice??dClose.at(-1);
  const prevC  = meta.chartPreviousClose??meta.previousClose??dClose.at(-2)??price;
  const dayPct = prevC?((price-prevC)/prevC)*100:0;
  const vol20  = dVol.slice(-20), avgVol = vol20.length?vol20.reduce((a,b)=>a+b,0)/vol20.length:1;
  const volRatio = avgVol>0?(dVol.at(-1)||avgVol)/avgVol:1;
  const weekly = await yhFetch(ticker,'1wk','10y');
  const wClose = clean(weekly.indicators.quote[0].close);
  if(wClose.length<30) throw new Error('Historial insuficiente');
  const emaArr  = calcEMAArr(wClose,Math.min(200,wClose.length));
  const lastEMA = emaArr.at(-1);
  const emaDist = lastEMA>0?((wClose.at(-1)-lastEMA)/lastEMA)*100:0;
  const rsiVal  = calcRSI(wClose.slice(-80),14);
  const macdVal = calcMACD(wClose.slice(-120));
  return {
    name: meta.longName||meta.shortName||ticker,
    price, currency: meta.currency||'USD',
    dayPct:+dayPct.toFixed(2), emaDist:+emaDist.toFixed(2),
    rsi: rsiVal!=null?+rsiVal.toFixed(1):null,
    macdBull: macdVal?.bull??null, macdHist: macdVal?.hist??null,
    volRatio: +volRatio.toFixed(2),
  };
}

async function fetchDividendData(ticker) {
  const divs = await yhDividends(ticker);
  if(!divs.length) return {divPerShare:0,annualRate:0,payments:[]};
  const cutoff = Date.now()-2*365*24*3600*1000;
  const recent = divs.filter(d=>d.ts*1000>cutoff);
  const yr     = Date.now()-365*24*3600*1000;
  const annualRate = divs.filter(d=>d.ts*1000>yr).reduce((s,d)=>s+d.amount,0);
  return {divPerShare:divs.at(-1)?.amount||0,annualRate:+annualRate.toFixed(4),payments:recent};
}

function setCurrency(c) {
  showARS = (c==='ARS');
  document.getElementById('cur-usd').classList.toggle('active', !showARS);
  document.getElementById('cur-ars').classList.toggle('active', showARS);
  wlRender();
}

// ── Watchlist CRUD ────────────────────────────────────────────────
function wlAdd() {
  const t=document.getElementById('wl-ti').value.trim().toUpperCase();
  const tp=document.getElementById('wl-tp').value;
  if(!t){alert('Ingresá un ticker');return;}
  if(wlList.find(x=>x.t===t)){alert(`${t} ya está en la lista`);return;}
  document.getElementById('wl-ti').value='';
  wlList.push({t,tp}); dbSave(); wlRender(); wlLoadOne(t,tp);
}
function wlRemove(t)  {wlList=wlList.filter(x=>x.t!==t);delete wlCache[t];dbSave();wlRender();}
function wlClear()    {if(!confirm('¿Limpiar watchlist?'))return;wlList=[];wlCache={};dbSave();wlRender();}
function wlRefreshAll(){wlCache={};wlRender();wlList.forEach(x=>wlLoadOne(x.t,x.tp));}
function wlPreset(k)  {wlList=PRESETS[k].map(x=>({t:x.t,tp:x.tp}));wlCache={};dbSave();wlRender();wlList.forEach(x=>wlLoadOne(x.t,x.tp));}
function wlRefreshOne(t,tp){wlCache[t]={loading:true};wlRender();wlLoadOne(t,tp);}

async function wlLoadOne(t,tp) {
  wlCache[t]={loading:true};wlRender();
  try   {wlCache[t]=await fetchIndicators(toYh(t,tp));}
  catch(e){wlCache[t]={error:e.message};}
  wlRender(); stamp('wl-ts');
}

function wlRender() {
  const tb=document.getElementById('wl-tb');
  if(!wlList.length){tb.innerHTML='<tr class="row-empty"><td colspan="8">Usá un preset o agregá un ticker.</td></tr>';return;}
  tb.innerHTML=wlList.map(x=>{
    const d=wlCache[x.t];
    if(!d||d.loading) return `<tr><td><div class="tk">${x.t}</div><div class="tt">${TYPE_LABELS[x.tp]}</div></td><td colspan="6" style="padding-left:12px;color:var(--ink-4)"><span class="spin"></span>cargando…</td><td style="text-align:right"><button class="ab rm" onclick="wlRemove('${x.t}')">✕</button></td></tr>`;
    if(d.error) return `<tr><td><div class="tk">${x.t}</div><div class="tt">${TYPE_LABELS[x.tp]}</div></td><td colspan="6" style="color:var(--red);font-size:.75rem">⚠ ${d.error}</td><td style="text-align:right"><button class="ab" onclick="wlRefreshOne('${x.t}','${x.tp}')">↻</button><button class="ab rm" onclick="wlRemove('${x.t}')">✕</button></td></tr>`;
    const dc=d.dayPct>=0?'up':'dn', ds=(d.dayPct>=0?'+':'')+d.dayPct.toFixed(2)+'%';
    const ec=d.emaDist>=0?'bg':'br', es=(d.emaDist>=0?'+':'')+d.emaDist.toFixed(1)+'%';
    let rc='bn',rs='—';
    if(d.rsi!=null){rs=d.rsi.toFixed(1);if(d.rsi>70){rc='br';rs+=' OB';}else if(d.rsi<30){rc='bb';rs+=' OS';}else if(d.rsi>=50)rc='bg';}
    const mc=d.macdBull!=null?(d.macdBull?'bg':'br'):'bn';
    const ml=d.macdBull!=null?(d.macdBull?'▲ alcista':'▼ bajista'):'—';
    const vc=d.volRatio>1.8?'ba':d.volRatio<0.7?'bb':'bn';
    // Toggle ARS/USD para cedears
    let priceDisp = fmtP(d.price, d.currency);
    if(showARS && d.currency==='USD' && d.price) priceDisp = `~$${Math.round(d.price).toLocaleString('es-AR')} ARS`;
    return `<tr>
      <td><div class="tk">${x.t}</div><div class="tn">${d.name}</div><div class="tt">${TYPE_LABELS[x.tp]}</div></td>
      <td><div class="price">${priceDisp}</div><div class="cur">${showARS && d.currency==='USD' ? 'ARS (conv.)' : d.currency}</div></td>
      <td class="${dc}" style="font-size:.82rem;font-weight:500">${ds}</td>
      <td><span class="b ${ec}">${es}</span><div class="bsub">200W</div></td>
      <td><span class="b ${rc}">${rs}</span></td>
      <td><span class="b ${mc}">${ml}</span><div class="bsub">hist ${d.macdHist!=null?(d.macdHist>=0?'+':'')+d.macdHist.toFixed(3):'—'}</div></td>
      <td><span class="b ${vc}">${d.volRatio.toFixed(1)}x</span><div class="bsub">vs 20D</div></td>
      <td style="text-align:right"><button class="ab" onclick="wlRefreshOne('${x.t}','${x.tp}')">↻</button><button class="ab rm" onclick="wlRemove('${x.t}')">✕</button></td>
    </tr>`;
  }).join('');
}

// ── Portfolio CRUD ────────────────────────────────────────────────
function ptAdd() {
  const t=document.getElementById('pt-ti').value.trim().toUpperCase();
  const tp=document.getElementById('pt-tp').value;
  const qty=parseFloat(document.getElementById('pt-qty').value)||0;
  const cost=parseFloat(document.getElementById('pt-cost').value)||0;
  if(!t){alert('Ingresá un ticker');return;}
  if(ptList.find(x=>x.t===t)){alert(`${t} ya está en el portfolio`);return;}
  if(qty<=0){alert('Ingresá una cantidad mayor a 0');return;}
  document.getElementById('pt-ti').value=document.getElementById('pt-qty').value=document.getElementById('pt-cost').value='';
  ptList.push({t,tp,qty,cost}); dbSave(); ptRender(); ptLoadOne(t,tp);
}
function ptRemove(t)   {ptList=ptList.filter(x=>x.t!==t);delete ptCache[t];dbSave();ptRender();renderCalendar();}
function ptClear()     {if(!confirm('¿Limpiar portfolio?'))return;ptList=[];ptCache={};dbSave();ptRender();renderCalendar();}
function ptRefreshAll(){ptCache={};ptRender();ptList.forEach(x=>ptLoadOne(x.t,x.tp));}
function ptRefreshOne(t,tp){ptCache[t]={loading:true};ptRender();ptLoadOne(t,tp);}

async function ptLoadOne(t,tp) {
  ptCache[t]={loading:true};ptRender();
  try {
    const yh=[fetchIndicators(toYh(t,tp)),fetchDividendData(toYh(t,tp))];
    const [ind,divData]=await Promise.all(yh);
    ptCache[t]={...ind,...divData};
  } catch(e){ptCache[t]={error:e.message};}
  ptRender();renderCalendar();stamp('pt-ts');
}

function ptRender() {
  const tb=document.getElementById('pt-tb');
  if(!ptList.length){tb.innerHTML='<tr class="row-empty"><td colspan="9">Agregá activos para comenzar.</td></tr>';document.getElementById('pt-summary').style.display='none';return;}
  let totMkt=0,totCost=0,totDiv=0,anyUSD=false;
  tb.innerHTML=ptList.map(x=>{
    const d=ptCache[x.t];
    if(!d||d.loading)return`<tr><td><div class="tk">${x.t}</div><div class="tt">${TYPE_LABELS[x.tp]}</div></td><td colspan="7" style="padding-left:12px;color:var(--ink-4)"><span class="spin"></span>cargando…</td><td><button class="ab rm" onclick="ptRemove('${x.t}')">✕</button></td></tr>`;
    if(d.error)return`<tr><td><div class="tk">${x.t}</div></td><td colspan="7" style="color:var(--red);font-size:.75rem">⚠ ${d.error}</td><td><button class="ab" onclick="ptRefreshOne('${x.t}','${x.tp}')">↻</button><button class="ab rm" onclick="ptRemove('${x.t}')">✕</button></td></tr>`;
    const mktVal=d.price*x.qty, costVal=x.cost*x.qty, pnl=costVal>0?((mktVal-costVal)/costVal)*100:null, divTot=(d.annualRate||0)*x.qty;
    if(d.currency==='USD')anyUSD=true;
    totMkt+=mktVal;totCost+=costVal;totDiv+=divTot;
    const pnlH=pnl!=null?`<span class="${pnl>=0?'up':'dn'}">${pnl>=0?'+':''}${pnl.toFixed(1)}%</span>`:'—';
    return`<tr>
      <td><div class="tk">${x.t}</div><div class="tn">${d.name}</div><div class="tt">${TYPE_LABELS[x.tp]}</div></td>
      <td><div class="price">${fmtP(d.price,d.currency)}</div><div class="cur">${d.currency}</div></td>
      <td style="font-weight:500">${x.qty.toLocaleString('es-AR',{maximumFractionDigits:4})}</td>
      <td>${x.cost>0?fmtP(x.cost,d.currency):'—'}</td>
      <td style="font-weight:500">${fmtP(mktVal,d.currency)}</td>
      <td>${pnlH}</td>
      <td>${d.annualRate>0?`<span class="b bg" style="font-size:.65rem">▶ paga</span><div class="bsub">${fmtP(d.annualRate,d.currency)}/año</div>`:'<span class="b bn" style="font-size:.65rem">sin div.</span>'}</td>
      <td style="color:var(--accent);font-weight:500">${divTot>0?fmtP(divTot,d.currency):'—'}</td>
      <td><button class="ab" onclick="ptRefreshOne('${x.t}','${x.tp}')">↻</button><button class="ab rm" onclick="ptRemove('${x.t}')">✕</button></td>
    </tr>`;
  }).join('');
  const loaded=ptList.filter(x=>ptCache[x.t]&&!ptCache[x.t].loading&&!ptCache[x.t].error);
  if(loaded.length){
    document.getElementById('pt-summary').style.display='grid';
    const cur=anyUSD?'USD':'ARS', pnlT=totCost>0?((totMkt-totCost)/totCost)*100:null;
    document.getElementById('pt-mktval').textContent=fmtP(totMkt,cur);
    document.getElementById('pt-mktcur').textContent=cur+' · '+loaded.length+' posiciones';
    document.getElementById('pt-cost-total').textContent=totCost>0?fmtP(totCost,cur):'—';
    document.getElementById('pt-pnl').innerHTML=pnlT!=null?`<span class="${pnlT>=0?'up':'dn'}">${pnlT>=0?'+':''}${pnlT.toFixed(1)}%</span>`:'—';
    document.getElementById('pt-pnlpct').textContent=pnlT!=null?(pnlT>=0?'ganancia neta':'pérdida neta'):'sin precio promedio';
    document.getElementById('pt-divann').textContent=totDiv>0?fmtP(totDiv,anyUSD?'USD':'ARS'):'—';
  }else document.getElementById('pt-summary').style.display='none';
}

// ══════════════════════════════════════════════════════════════════
//  TAB 5: CASHFLOW — calendario portfolio + búsqueda independiente
// ══════════════════════════════════════════════════════════════════
const MONTHS_ES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
let calYear=new Date().getFullYear();
function calNav(dir){if(dir===0)calYear=new Date().getFullYear();else calYear+=dir;renderCalendar();renderDivCalendar();}

function renderCalendar() {
  const body=document.getElementById('cal-body');
  if(!body) return;
  document.getElementById('cal-title').textContent=`Calendario ${calYear}`;
  const loaded=ptList.filter(x=>ptCache[x.t]&&!ptCache[x.t].loading&&!ptCache[x.t].error);
  const withDiv=loaded.filter(x=>ptCache[x.t].annualRate>0);
  if(!ptList.length){if(body)body.innerHTML='<div class="cal-no-portfolio">Agregá activos a tu portfolio en la pestaña Watchlist.</div>';return;}
  // portafolio → usa divcal body si existem
}

// ── Búsqueda independiente de dividendos ──────────────────────────
let divList=[], divCalYear=new Date().getFullYear(), searchDebounce=null;
const TICKER_COLORS=['--green','--blue','--amb','#c084fc','#fb923c','#38bdf8','#f472b6','#a3e635'];
function tickerColor(t){let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))&0xffff;const v=TICKER_COLORS[h%TICKER_COLORS.length];return v.startsWith('--')?`var(${v})`:v;}

async function divSearch(q) {
  if(!q||q.length<2){hideSuggestions();return;}
  try {
    const r=await fetch(`${WL_API}/search?q=${encodeURIComponent(q)}`,{signal:AbortSignal.timeout(5000)});
    const j=await r.json();
    const TYPES=new Set(['EQUITY','ETF','MUTUALFUND','INDEX','CRYPTOCURRENCY','BOND']);
    showSuggestions((j.quotes||[]).filter(r=>TYPES.has(r.quoteType)).slice(0,6));
  } catch(_){hideSuggestions();}
}
function showSuggestions(hits) {
  const box=document.getElementById('div-suggestions');
  if(!hits.length){hideSuggestions();return;}
  box.innerHTML=hits.map(h=>`<div class="sug-item" onmousedown="divPickSuggestion('${h.symbol}','${(h.longname||h.shortname||h.symbol).replace(/'/g,"\\'")}')"><span class="sug-ticker">${h.symbol}</span><span class="sug-name">${h.longname||h.shortname||''}</span><span class="sug-exch">${h.exchDisp||''}</span></div>`).join('');
  box.style.display='block';
}
function hideSuggestions(){const b=document.getElementById('div-suggestions');if(b)b.style.display='none';}
function divPickSuggestion(symbol,name){document.getElementById('div-search-input').value=symbol;hideSuggestions();divAddByTicker(symbol,name);}
function divSearchInput(e){const q=e.target.value.trim();clearTimeout(searchDebounce);if(!q){hideSuggestions();return;}searchDebounce=setTimeout(()=>divSearch(q),280);}
function divSearchKeydown(e){if(e.key==='Enter'){hideSuggestions();const v=e.target.value.trim().toUpperCase();if(v)divAddByTicker(v);}if(e.key==='Escape')hideSuggestions();}

async function fetchQuoteDividend(ticker) {
  let quoteOk=false,currency='USD',name=ticker,exDateTs=null,rateAnnualQuote=0,yieldPctQuote=null;
  try {
    const r=await fetch(`${WL_API}/quote/${encodeURIComponent(ticker)}`,{signal:AbortSignal.timeout(10000)});
    if(r.ok){const j=await r.json();const q=j.quoteResponse?.result?.[0]||null;
      if(q){quoteOk=true;currency=q.currency||'USD';name=q.longName||q.shortName||ticker;
        rateAnnualQuote=+(q.trailingAnnualDividendRate||0);
        yieldPctQuote=q.trailingAnnualDividendYield!=null?+(q.trailingAnnualDividendYield*100).toFixed(4):null;
        if(q.exDividendDate)exDateTs=q.exDividendDate*1000;else if(q.dividendDate)exDateTs=q.dividendDate*1000;}}
  }catch(_){}
  let frequency=null,payMonth=exDateTs!=null?new Date(exDateTs).getMonth():null,rateAnnual=rateAnnualQuote,yieldPct=yieldPctQuote,historyOk=false;
  try {
    const chart=await yhFetch(ticker,'1mo','2y');const meta=chart.meta||{};
    const divEvents=Object.values(chart.events?.dividends||{}).sort((a,b)=>a.date-b.date);
    if(!quoteOk){name=meta.longName||meta.shortName||ticker;currency=meta.currency||'USD';}
    if(divEvents.length>=1){historyOk=true;
      const latest=divEvents[divEvents.length-1];if(payMonth===null)payMonth=new Date(latest.date*1000).getMonth();
      const cutoffSec=Date.now()/1000-365*24*3600,recent=divEvents.filter(d=>d.date>cutoffSec),n=recent.length;
      if(n>=10)frequency='mensual';else if(n>=3)frequency='trimestral';else if(n>=2)frequency='semestral';else frequency='anual';
      let histRate=recent.length>0?recent.reduce((s,d)=>s+d.amount,0):0;
      if(histRate===0&&divEvents.length>0){const avg=divEvents.reduce((s,d)=>s+d.amount,0)/divEvents.length;histRate=avg*(divEvents.length/2);}
      if(histRate>0)rateAnnual=+histRate.toFixed(4);
      if((yieldPct==null||yieldPct===0)&&rateAnnual>0){const price=meta.regularMarketPrice||0;if(price>0)yieldPct=+((rateAnnual/price)*100).toFixed(4);}
    }
  }catch(_){}
  if(!quoteOk&&!historyOk)throw new Error('Ticker no encontrado');
  if(payMonth===null&&rateAnnual>0)payMonth=0;
  if(frequency===null&&rateAnnual>0)frequency='anual';
  return{ticker,name,yieldPct,rateAnnual,currency,payMonth,exDateTs,frequency};
}

async function divAddByTicker(symbol,nameHint) {
  const t=symbol.trim().toUpperCase();if(!t)return;
  if(divList.find(x=>x.ticker===t)){alert(`${t} ya está en el calendario`);return;}
  divList.push({ticker:t,name:nameHint||t,loading:true});
  document.getElementById('div-search-input').value='';
  renderDivCalendar();
  try {
    const data=await fetchQuoteDividend(t);
    const idx=divList.findIndex(x=>x.ticker===t);if(idx!==-1)divList[idx]=data;
  }catch(e){const idx=divList.findIndex(x=>x.ticker===t);if(idx!==-1)divList[idx]={ticker:t,name:nameHint||t,error:e.message};}
  dbSave();renderDivCalendar();
}
function divRemove(ticker){divList=divList.filter(x=>x.ticker!==ticker);dbSave();renderDivCalendar();}
function divClear(){if(!confirm('¿Limpiar calendario?'))return;divList=[];dbSave();renderDivCalendar();}

function getPayMonths(x,year) {
  const rate=x.rateAnnual||0;if(rate<=0)return[];
  const anchor=(x.payMonth!=null&&!isNaN(x.payMonth))?x.payMonth:0;
  const freq=x.frequency;
  const exYear=x.exDateTs?new Date(x.exDateTs).getFullYear():null;
  const projected=(exYear!==year);
  let months=[];
  if(freq==='mensual'){for(let m=0;m<12;m++)months.push(m);}
  else if(freq==='trimestral'){for(let i=0;i<4;i++)months.push((anchor+i*3)%12);}
  else if(freq==='semestral'){months.push(anchor%12);months.push((anchor+6)%12);}
  else months.push(anchor%12);
  months=[...new Set(months)];
  return months.map(m=>({month:m,amountPerShare:+(rate/months.length).toFixed(4),projected}));
}

function renderDivCalendar() {
  const body=document.getElementById('divcal-body');
  const chips=document.getElementById('divcal-chips');
  const info=document.getElementById('cal-info');
  document.getElementById('cal-title').textContent=`Calendario ${calYear}`;
  if(!divList.length){
    chips.innerHTML='<span class="chip-hint">Buscá una empresa arriba para agregar</span>';
    if(body)body.innerHTML='<div class="cal-empty-msg">Buscá empresas por nombre y agregálas para ver sus dividendos.</div>';
    if(info)info.textContent=''; return;
  }
  chips.innerHTML=divList.map(x=>{
    const col=tickerColor(x.ticker);
    const label=x.loading?'…':(x.error?'⚠':(x.yieldPct>0?x.yieldPct.toFixed(2)+'% yield':(x.rateAnnual>0?'$'+x.rateAnnual.toFixed(2)+'/año':'sin div.')));
    return`<div class="div-chip" style="border-color:${col};color:${col}">
      <span class="div-chip-ticker">${x.ticker}</span>
      <span class="div-chip-yield">${label}</span>
      <button class="div-chip-rm" onclick="divRemove('${x.ticker}')">✕</button>
    </div>`;
  }).join('');
  const map={};for(let m=0;m<12;m++)map[m]=[];
  for(const x of divList){
    if(x.loading||x.error||x.rateAnnual<=0)continue;
    const col=tickerColor(x.ticker);
    for(const{month,amountPerShare,projected}of getPayMonths(x,calYear)){
      map[month].push({ticker:x.ticker,name:x.name,yieldPct:x.yieldPct,amount:amountPerShare,currency:x.currency,color:col,frequency:x.frequency,projected});
    }
  }
  const ready=divList.filter(x=>!x.loading&&!x.error);
  const withDiv=ready.filter(x=>x.rateAnnual>0);
  if(info)info.textContent=withDiv.length?`${withDiv.length} activo${withDiv.length>1?'s':''} · Yahoo Finance`:'';
  const now=new Date(),curM=now.getMonth(),curY=now.getFullYear();
  if(!body)return;
  body.innerHTML=`<div class="cal-grid">${Array.from({length:12},(_,m)=>{
    const events=map[m].sort((a,b)=>a.ticker.localeCompare(b.ticker));
    const isCur=m===curM&&calYear===curY,hasDiv=events.length>0;
    const evHtml=hasDiv?events.map(e=>`
      <div class="divcal-event">
        <div class="divcal-event-left">
          <div class="divcal-event-dot" style="background:${e.color}"></div>
          <div><div class="divcal-event-ticker" style="color:${e.color}">${e.ticker}</div><div class="divcal-event-name">${e.name.length>22?e.name.slice(0,22)+'…':e.name}</div></div>
        </div>
        <div class="divcal-event-right">
          <div class="divcal-event-yield${e.projected?' projected':''}">${e.yieldPct!=null?e.yieldPct.toFixed(2)+'%<span class="divcal-yield-label"> yield</span>':'$'+e.amount.toFixed(4)+'<span class="divcal-yield-label">/acc</span>'}</div>
          <div class="divcal-event-amount">${e.amount>0?'$'+e.amount.toFixed(4)+'/acc':''}${e.projected?' ~':''}</div>
        </div>
      </div>`).join(''):'<div class="cal-empty">Sin pagos</div>';
    const loadingHtml=divList.filter(x=>x.loading).map(x=>`<div class="divcal-event" style="opacity:.4"><div class="divcal-event-left"><div class="divcal-event-dot" style="background:var(--ink-4)"></div><div class="divcal-event-ticker" style="color:var(--ink-4)">${x.ticker}</div></div><div><span class="spin" style="margin:0"></span></div></div>`).join('');
    return`<div class="cal-month${isCur?' current-month':''}">
      <div class="cal-month-header">
        <div class="cal-month-name">${MONTHS_ES[m]}${isCur?' · hoy':''}</div>
        <div class="cal-month-total ${hasDiv?'has-div':'no-div'}">${hasDiv?events.length+' pago'+(events.length>1?'s':''):'—'}</div>
      </div>
      <div class="cal-events">${evHtml}${loadingHtml}</div>
    </div>`;
  }).join('')}</div>`;
}

// ══════════════════════════════════════════════════════════════════
//  DB — persistencia SQLite via /api/db
// ══════════════════════════════════════════════════════════════════
let _dbTimer=null;
function dbSave(){clearTimeout(_dbTimer);_dbTimer=setTimeout(_doDbSave,600);}
async function _doDbSave(){
  try{await fetch(`${WL_API}/db`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({watchlist:wlList,portfolio:ptList,divcal:divList}),signal:AbortSignal.timeout(5000)});}
  catch(e){console.warn('DB save falló:',e.message);}
}
async function dbLoad(){
  for(let i=0;i<4;i++){
    try{
      const r=await fetch(`${WL_API}/db`,{signal:AbortSignal.timeout(4000)});
      if(!r.ok)throw new Error();
      const d=await r.json();
      if(Array.isArray(d.watchlist))wlList=d.watchlist;
      if(Array.isArray(d.portfolio))ptList=d.portfolio;
      if(Array.isArray(d.divcal))divList=d.divcal.map(x=>{
        if(x.exDate&&!x.exDateTs){x.exDateTs=new Date(x.exDate).getTime()||null;delete x.exDate;}
        if((x.payMonth===null||x.payMonth===undefined)&&x.exDateTs)x.payMonth=new Date(x.exDateTs).getMonth();
        return x;
      });
      return true;
    }catch(_){if(i<3)await new Promise(r=>setTimeout(r,[300,600,1000][i]));}
  }
  return false;
}

function stamp(id){const el=document.getElementById(id);if(el)el.textContent='Act. '+new Date().toLocaleTimeString('es-AR');}

// ══════════════════════════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════════════════════════
(async()=>{
  // Cargar datos de pesos (siempre disponible)
  cargarTasas();
  cargarCriptoARS();
  renderUSD();

  // Cargar desde DB local (watchlist server)
  const loaded=await dbLoad();
  wlRender();ptRender();renderCalendar();renderDivCalendar();
  if(loaded){
    wlList.forEach(x=>wlLoadOne(x.t,x.tp));
    ptList.forEach(x=>ptLoadOne(x.t,x.tp));
    checkServer();
  } else {
    // servidor no disponible — mostrar aviso en watchlist
    const dot=document.getElementById('srv-dot');
    const txt=document.getElementById('srv-txt');
    if(dot)dot.className='dot err';
    if(txt)txt.innerHTML='✕ Servidor no encontrado. Ejecutá: <code>node server.js</code>';
  }

  // Auto-refresh cada 10 min
  setInterval(cargarTasas,    10*60*1000);
  setInterval(cargarCriptoARS,10*60*1000);
})();
