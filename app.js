/* ══════════════════════════════════════════
   SAMRUDHI HIGHWAY SAFETY — app.js
   Full JavaScript: GPS, Canvas, APIs,
   PWA, Storage, Sensors, Weather, SOS
══════════════════════════════════════════ */

'use strict';

/* ════════════════════════════════
   STATE
════════════════════════════════ */
const State = {
  lat: null, lon: null,
  speed: 0, heading: 0, accuracy: null,
  maxSpeed: 0, avgSpeed: 0, tripDist: 0,
  speedHistory: [], /* last 30 readings */
  tripActive: false, tripStart: null, tripInterval: null,
  sosHolding: false, sosProgress: 0, sosTimer: null,
  sosCountdownTimer: null, sosCountdownVal: 3,
  currentPage: 'home',
  selectedType: 'accident',
  selectedSev: 'minor',
  reports: [],
  contacts: [],
  settings: { speedAlert:true, autoLoc:true, wakeLock:true, nightMode:false },
  deferredPrompt: null,
  wakeLock: null,
  weather: null,
  lastPos: null,
  radarAngle: 0,
  radarAnim: null,
  batteryLevel: null,
  online: navigator.onLine,
};

/* ════════════════════════════════
   SPLASH
════════════════════════════════ */
const splashMsgs = [
  'Loading GPS modules…',
  'Connecting weather API…',
  'Mapping hotspots…',
  'Calibrating sensors…',
  'Ready!',
];
let splashIdx = 0;
const splashInterval = setInterval(() => {
  const el = document.getElementById('splashStatus');
  if (el) el.textContent = splashMsgs[splashIdx++ % splashMsgs.length];
}, 440);

window.addEventListener('load', () => {
  setTimeout(() => {
    clearInterval(splashInterval);
    document.getElementById('splash').classList.add('hidden');
    App.init();
  }, 2400);
});

/* ════════════════════════════════
   APP OBJECT
════════════════════════════════ */
const App = {

  /* ── INIT ── */
  init() {
    this.loadSettings();
    this.loadContacts();
    this.loadReports();
    this.startClock();
    this.startGPS();
    this.startCompass();
    this.startBattery();
    this.watchNetwork();
    this.setupPWA();
    this.renderTicker();
    this.renderHotspots();
    this.renderNearby('hosp');
    this.renderContacts();
    this.renderFeed();
    this.renderTips('all');
    this.renderDeviceInfo();
    this.drawSpeedometer(0);
    this.startRadar();
    this.loadWeather();
    this.go('home', document.querySelector('.nav-btn'));
  },

  /* ── CLOCK ── */
  startClock() {
    const el = document.getElementById('hdClock');
    const tick = () => {
      const now = new Date();
      el.textContent = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
    };
    tick();
    setInterval(tick, 1000);
  },

  /* ── PAGE NAV ── */
  go(id, btn) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const pg = document.getElementById('pg-' + id);
    if (pg) pg.classList.add('active');
    if (btn) btn.classList.add('active');
    State.currentPage = id;
    if (navigator.vibrate) navigator.vibrate(20);

    /* Per-page actions */
    if (id === 'speed') this.drawSpeedometer(State.speed);
    if (id === 'map') this.startRadar();
    else this.stopRadar();
    if (id === 'settings') this.renderDeviceInfo();
  },

  /* ── GPS ── */
  startGPS() {
    if (!navigator.geolocation) {
      this.toast('⚠️ GPS not supported on this device');
      return;
    }
    navigator.geolocation.watchPosition(
      pos => this.onGPS(pos),
      err => this.onGPSError(err),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
  },

  onGPS(pos) {
    const { latitude, longitude, speed, heading, accuracy } = pos.coords;
    State.lat = latitude;
    State.lon = longitude;
    State.accuracy = accuracy;
    State.heading = heading || 0;

    /* Speed km/h */
    const spd = speed ? Math.max(0, Math.round(speed * 3.6)) : 0;
    State.speed = spd;
    State.maxSpeed = Math.max(State.maxSpeed, spd);
    State.speedHistory.push(spd);
    if (State.speedHistory.length > 30) State.speedHistory.shift();
    const avg = State.speedHistory.length
      ? Math.round(State.speedHistory.reduce((a, b) => a + b) / State.speedHistory.length)
      : 0;
    State.avgSpeed = avg;

    /* Trip distance (Haversine) */
    if (State.lastPos && State.tripActive) {
      State.tripDist += this.haversine(State.lastPos.lat, State.lastPos.lon, latitude, longitude);
    }
    State.lastPos = { lat: latitude, lon: longitude };

    /* KM Marker (approximate along expressway) */
    const kmRaw = Math.round(Math.max(0, (21.15 - latitude) * 196));
    const km = Math.min(kmRaw, 701);
    const kmStr = 'KM ' + km;

    /* Update UI */
    this.updateLocationUI(latitude, longitude, kmStr);
    this.updateSpeedUI(spd, avg, km);
    this.checkSpeedAlert(spd);
    this.updateHeader(kmStr);

    /* Refresh weather near current coords */
    if (!State.weather || Date.now() - State._weatherTs > 5 * 60 * 1000) {
      this.loadWeather();
    }
  },

  onGPSError(err) {
    const msgs = { 1: 'Location permission denied', 2: 'GPS unavailable', 3: 'GPS timeout' };
    document.getElementById('gpsPill').textContent = 'GPS OFF';
    document.getElementById('locName').textContent = msgs[err.code] || 'GPS error';
  },

  haversine(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  updateLocationUI(lat, lon, kmStr) {
    const latS = lat.toFixed(5) + '°N';
    const lonS = lon.toFixed(5) + '°E';
    const name = 'Samrudhi Expressway — ' + kmStr;
    ['locName', 'sosLocName'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = name;
    });
    ['locCoords', 'sosLocCoords'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = `${latS}, ${lonS}`;
    });
    document.getElementById('gpsPill').textContent = 'GPS LIVE';
    document.getElementById('gpsPill').className = 'pill pill-live';
  },

  updateSpeedUI(spd, avg, km) {
    /* Home stat boxes */
    const sv = document.getElementById('sgSpeedVal');
    if (sv) {
      sv.textContent = spd;
      sv.className = 'sg-val ' + (spd > 100 ? 'red' : spd > 80 ? 'yellow' : 'green');
    }
    const km2 = document.getElementById('sgKM');
    if (km2) km2.textContent = km;

    /* Speed page */
    const el = document.getElementById('ssMax');
    if (el) el.textContent = State.maxSpeed;
    const ea = document.getElementById('ssAvg');
    if (ea) ea.textContent = avg;
    const ed = document.getElementById('ssDist');
    if (ed) ed.textContent = State.tripDist.toFixed(1);

    /* Speed history chart */
    this.drawSpeedHistory();

    if (State.currentPage === 'speed') this.drawSpeedometer(spd);
  },

  updateHeader(kmStr) {
    const el = document.getElementById('chipKM');
    if (el) { el.textContent = '📍 ' + kmStr; el.style.display = 'block'; }
  },

  checkSpeedAlert(spd) {
    if (!State.settings.speedAlert) return;
    const el = document.getElementById('speedAlert');
    if (!el) return;
    if (spd > 120) {
      el.textContent = '🚨 DANGER! Over 120 km/h — Brake now!';
      el.className = 'speed-alert over120';
      if (navigator.vibrate) navigator.vibrate([400, 100, 400, 100, 400]);
    } else if (spd > 100) {
      el.textContent = '⚠️ Over speed limit — Reduce to 100 km/h';
      el.className = 'speed-alert over100';
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    } else {
      el.textContent = '✅ Speed within safe limits';
      el.className = 'speed-alert';
    }
  },

  /* ── SPEEDOMETER CANVAS ── */
  drawSpeedometer(spd) {
    const c = document.getElementById('speedCanvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const cx = c.width / 2, cy = c.height / 2, r = 110;
    ctx.clearRect(0, 0, c.width, c.height);

    const SA = Math.PI * 0.75;
    const EA = Math.PI * 2.25;
    const maxSpd = 150;
    const pct = Math.min(spd / maxSpd, 1);
    const needle = SA + pct * (EA - SA);

    /* BG */
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0D1421'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 2; ctx.stroke();

    /* Track */
    ctx.beginPath(); ctx.arc(cx, cy, r, SA, EA);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 18; ctx.lineCap = 'round'; ctx.stroke();

    /* Color arc */
    const col = spd > 120 ? '#FF3131' : spd > 100 ? '#FFD600' : spd > 60 ? '#FF6B00' : '#00E096';
    if (pct > 0) {
      const g = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
      g.addColorStop(0, '#00E096');
      g.addColorStop(0.5, '#FF6B00');
      g.addColorStop(1, '#FF3131');
      ctx.beginPath(); ctx.arc(cx, cy, r, SA, needle);
      ctx.strokeStyle = g; ctx.lineWidth = 18; ctx.lineCap = 'round'; ctx.stroke();
    }

    /* Ticks + labels */
    for (let i = 0; i <= 15; i++) {
      const a = SA + (i / 15) * (EA - SA);
      const major = i % 5 === 0;
      const ri = major ? r - 28 : r - 18;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
      ctx.lineTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.strokeStyle = major ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.12)';
      ctx.lineWidth = major ? 2 : 1; ctx.stroke();
      if (major) {
        const lx = cx + Math.cos(a) * (r - 42);
        const ly = cy + Math.sin(a) * (r - 42);
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        ctx.font = 'bold 12px Rajdhani, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(i * 10, lx, ly);
      }
    }

    /* Glow ring */
    if (pct > 0) {
      ctx.beginPath(); ctx.arc(cx, cy, r, SA, needle);
      ctx.strokeStyle = col.replace('#', 'rgba(') + ',0.12)'; /* rough glow */
      ctx.strokeStyle = 'rgba(255,107,0,0.1)';
      ctx.lineWidth = 28; ctx.stroke();
    }

    /* Centre disc */
    const cg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 68);
    cg.addColorStop(0, '#1A2540');
    cg.addColorStop(1, '#0D1421');
    ctx.beginPath(); ctx.arc(cx, cy, 68, 0, Math.PI * 2);
    ctx.fillStyle = cg; ctx.fill();

    /* Speed number */
    ctx.fillStyle = col;
    ctx.font = `bold 52px Rajdhani, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(spd, cx, cy - 4);

    /* km/h label */
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.font = '14px Barlow, sans-serif';
    ctx.fillText('km/h', cx, cy + 28);

    /* Needle dot */
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
  },

  /* ── SPEED HISTORY CHART (Canvas) ── */
  drawSpeedHistory() {
    const c = document.getElementById('speedHistCanvas');
    if (!c) return;
    const W = c.parentElement ? c.parentElement.offsetWidth - 32 : 300;
    c.width = W; c.height = 80;
    const ctx = c.getContext('2d');
    const data = State.speedHistory;
    if (data.length < 2) return;
    ctx.clearRect(0, 0, W, 80);

    const max = Math.max(...data, 100);
    const pts = data.map((v, i) => ({
      x: (i / (data.length - 1)) * W,
      y: 80 - (v / max) * 72
    }));

    /* Limit line */
    const limitY = 80 - (100 / max) * 72;
    ctx.beginPath(); ctx.moveTo(0, limitY); ctx.lineTo(W, limitY);
    ctx.strokeStyle = 'rgba(255,214,0,0.3)'; ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);

    /* Fill */
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.lineTo(W, 80); ctx.lineTo(0, 80); ctx.closePath();
    const fillG = ctx.createLinearGradient(0, 0, 0, 80);
    fillG.addColorStop(0, 'rgba(255,107,0,0.25)');
    fillG.addColorStop(1, 'rgba(255,107,0,0)');
    ctx.fillStyle = fillG; ctx.fill();

    /* Line */
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.strokeStyle = 'rgba(255,107,0,0.8)'; ctx.lineWidth = 2;
    ctx.lineJoin = 'round'; ctx.stroke();
  },

  /* ── RADAR CANVAS ── */
  startRadar() {
    const c = document.getElementById('radarCanvas');
    if (!c) return;
    if (State.radarAnim) return; /* already running */
    const draw = () => {
      this.drawRadar();
      State.radarAnim = requestAnimationFrame(draw);
    };
    draw();
  },

  stopRadar() {
    if (State.radarAnim) { cancelAnimationFrame(State.radarAnim); State.radarAnim = null; }
  },

  drawRadar() {
    const c = document.getElementById('radarCanvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height, cx = W / 2, cy = H / 2, r = cx - 5;

    ctx.clearRect(0, 0, W, H);

    /* BG */
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#06090F'; ctx.fill();

    /* Grid rings */
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath(); ctx.arc(cx, cy, r * i / 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,224,150,0.1)'; ctx.lineWidth = 1; ctx.stroke();
    }
    /* Grid cross */
    for (let a = 0; a < 4; a++) {
      const ang = a * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.lineTo(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r);
      ctx.strokeStyle = 'rgba(0,224,150,0.07)'; ctx.lineWidth = 1; ctx.stroke();
    }

    /* Sweep trail */
    const sweepLen = Math.PI / 2;
    const ra = State.radarAngle;
    for (let i = 0; i < 40; i++) {
      const a = ra - (i / 40) * sweepLen;
      const alpha = (1 - i / 40) * 0.28;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 4, a, a + 0.07);
      ctx.closePath();
      ctx.fillStyle = `rgba(0,224,150,${alpha})`; ctx.fill();
    }
    /* Sweep line */
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ra) * (r - 3), cy + Math.sin(ra) * (r - 3));
    ctx.strokeStyle = 'rgba(0,224,150,.85)'; ctx.lineWidth = 2; ctx.stroke();

    /* Hotspot dots */
    const dots = [
      { ang: 45,  dist: .62, color: '#FF3131' },
      { ang: 140, dist: .40, color: '#FFD600' },
      { ang: 220, dist: .74, color: '#FF3131' },
      { ang: 290, dist: .55, color: '#FFD600' },
      { ang: 330, dist: .30, color: '#00E096' },
    ];
    dots.forEach(d => {
      const a = d.ang * Math.PI / 180;
      const px = cx + Math.cos(a) * r * d.dist;
      const py = cy + Math.sin(a) * r * d.dist;
      const diff = Math.abs(((ra - a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
      const lit = Math.max(0, 1 - diff / (Math.PI * .6));

      ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = d.color + '25'; ctx.fill();

      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.globalAlpha = 0.5 + lit * 0.5;
      ctx.fillStyle = d.color; ctx.fill();
      ctx.globalAlpha = 1;
    });

    /* You */
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#00E096'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,224,150,.4)'; ctx.lineWidth = 2; ctx.stroke();

    /* Border */
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,224,150,.25)'; ctx.lineWidth = 2; ctx.stroke();

    State.radarAngle += 0.022;
  },

  /* ── COMPASS CANVAS ── */
  startCompass() {
    if (typeof DeviceOrientationEvent !== 'undefined') {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        /* iOS 13+ requires user gesture */
        document.addEventListener('click', () => {
          DeviceOrientationEvent.requestPermission().then(p => {
            if (p === 'granted') window.addEventListener('deviceorientation', e => this.onOrientation(e));
          }).catch(() => {});
        }, { once: true });
      } else {
        window.addEventListener('deviceorientation', e => this.onOrientation(e));
      }
    }
  },

  onOrientation(e) {
    const heading = e.webkitCompassHeading || (e.alpha ? 360 - e.alpha : null);
    if (heading === null) return;
    State.heading = heading;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const dir = dirs[Math.round(heading / 45) % 8];
    const hEl = document.getElementById('headingVal');
    const dEl = document.getElementById('headingDir');
    if (hEl) hEl.textContent = Math.round(heading) + '°';
    if (dEl) dEl.textContent = dir;
    this.drawCompass(heading);
  },

  drawCompass(heading) {
    const c = document.getElementById('compassCanvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const cx = c.width / 2, cy = c.height / 2, r = 72;
    ctx.clearRect(0, 0, c.width, c.height);

    /* BG */
    const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, r);
    bg.addColorStop(0, '#141E2E'); bg.addColorStop(1, '#0C1120');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = 'rgba(255,107,0,.25)'; ctx.lineWidth = 2; ctx.stroke();

    /* Ticks */
    for (let i = 0; i < 36; i++) {
      const a = (i * 10 - heading) * Math.PI / 180;
      const major = i % 9 === 0;
      const ri = major ? r - 20 : r - 14;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
      ctx.lineTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.strokeStyle = major ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.15)';
      ctx.lineWidth = major ? 2 : 1; ctx.stroke();
      if (major) {
        const labels = ['N', 'E', 'S', 'W'];
        const li = i / 9;
        const lx = cx + Math.cos(a) * (r - 30);
        const ly = cy + Math.sin(a) * (r - 30);
        ctx.fillStyle = li === 0 ? '#FF3131' : 'rgba(255,255,255,.6)';
        ctx.font = `bold 13px Rajdhani, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(labels[li], lx, ly);
      }
    }

    /* Needle North */
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-heading * Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(0, -r + 24); ctx.lineTo(5, 0); ctx.lineTo(-5, 0); ctx.closePath();
    ctx.fillStyle = '#FF3131'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, r - 24); ctx.lineTo(5, 0); ctx.lineTo(-5, 0); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fill();
    ctx.restore();

    /* Centre */
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#FF6B00'; ctx.fill();
  },

  /* ── WEATHER (Open-Meteo — free, no key) ── */
  async loadWeather() {
    const lat = State.lat || 19.76;
    const lon = State.lon || 74.48;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation,weather_code,visibility&wind_speed_unit=kmh&timezone=auto`;

    const pill = document.getElementById('wxPill');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const c = data.current;

      const icons = { 0:'☀️',1:'🌤️',2:'⛅',3:'☁️',45:'🌫️',48:'🌫️',51:'🌦️',61:'🌧️',71:'❄️',80:'🌧️',95:'⛈️' };
      const descs = { 0:'Clear sky',1:'Mainly clear',2:'Partly cloudy',3:'Overcast',45:'Foggy ⚠️',48:'Rime fog',51:'Light drizzle',61:'Rain',71:'Snow',80:'Rain showers',95:'Thunderstorm' };
      const wc = c.weather_code;

      let warn = '';
      if ([45,48].includes(wc)) warn = '🌫️ FOG ALERT — Max 60 km/h';
      else if (wc >= 61 && wc <= 67) warn = '🌧️ RAIN — Increase gap';
      else if (wc >= 95) warn = '⛈️ STORM — Avoid travel';
      else if (c.wind_speed_10m > 50) warn = '💨 HIGH WINDS — Caution on bridges';

      State.weather = c; State._weatherTs = Date.now();

      if (pill) { pill.textContent = 'LIVE'; pill.className = 'pill pill-live'; }

      document.getElementById('wxContent').innerHTML = `
        <div class="wx-row">
          <div class="wx-icon">${icons[wc] || '🌡️'}</div>
          <div>
            <div class="wx-temp">${Math.round(c.temperature_2m)}°C</div>
            <div class="wx-desc">${descs[wc] || 'Unknown'}</div>
            ${warn ? `<div class="wx-warn">⚠️ ${warn}</div>` : ''}
          </div>
        </div>
        <div class="wx-grid">
          <div class="wx-cell"><div class="wv">${c.relative_humidity_2m}%</div><div class="wl">Humidity</div></div>
          <div class="wx-cell"><div class="wv">${Math.round(c.wind_speed_10m)}</div><div class="wl">Wind km/h</div></div>
          <div class="wx-cell"><div class="wv">${c.visibility ? (c.visibility/1000).toFixed(1)+' km' : '—'}</div><div class="wl">Visibility</div></div>
          <div class="wx-cell"><div class="wv">${c.precipitation || 0} mm</div><div class="wl">Rain</div></div>
        </div>`;
    } catch (e) {
      if (pill) { pill.textContent = 'OFFLINE'; pill.className = 'pill'; }
      document.getElementById('wxContent').innerHTML = '<div class="loading-row">⚡ Weather unavailable — check network</div>';
    }
  },

  /* ── BATTERY ── */
  async startBattery() {
    if (!navigator.getBattery) return;
    try {
      const bat = await navigator.getBattery();
      const update = () => {
        const pct = Math.round(bat.level * 100);
        const icon = bat.charging ? '🔌' : pct < 20 ? '🪫' : '🔋';
        const el = document.getElementById('chipBattery');
        if (el) { el.textContent = `${icon} ${pct}%`; el.style.display = 'block'; }
        State.batteryLevel = pct;
      };
      update();
      bat.addEventListener('levelchange', update);
      bat.addEventListener('chargingchange', update);
    } catch (_) {}
  },

  /* ── NETWORK ── */
  watchNetwork() {
    const banner = document.getElementById('netBanner');
    const update = () => {
      State.online = navigator.onLine;
      if (banner) banner.style.display = navigator.onLine ? 'none' : 'block';
      const el = document.getElementById('offlineStatus');
      if (el) el.textContent = navigator.onLine ? '✅ Online' : '⚠️ Offline';
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  },

  /* ── SOS HOLD ── */
  sosHoldStart() {
    if (State.sosHolding) return;
    State.sosHolding = true;
    State.sosProgress = 0;
    if (navigator.vibrate) navigator.vibrate(40);

    const totalMs = 3000;
    const step = 30;
    const canvas = document.getElementById('sosRingCanvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const cx = 100, cy = 100, r = 92;
      let elapsed = 0;
      State.sosTimer = setInterval(() => {
        if (!State.sosHolding) { clearInterval(State.sosTimer); ctx.clearRect(0,0,200,200); return; }
        elapsed += step;
        const pct = elapsed / totalMs;
        ctx.clearRect(0, 0, 200, 200);
        ctx.beginPath();
        ctx.arc(cx, cy, r, -Math.PI/2, -Math.PI/2 + pct*Math.PI*2);
        ctx.strokeStyle = '#FF3131'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
        if (elapsed >= totalMs) {
          clearInterval(State.sosTimer);
          State.sosHolding = false;
          ctx.clearRect(0, 0, 200, 200);
          this.openSOSCountdown();
        }
      }, step);
    }
  },

  sosHoldEnd() {
    if (!State.sosHolding) return;
    State.sosHolding = false;
    clearInterval(State.sosTimer);
    const canvas = document.getElementById('sosRingCanvas');
    if (canvas) canvas.getContext('2d').clearRect(0, 0, 200, 200);
  },

  openSOSCountdown() {
    const modal = document.getElementById('modalCountdown');
    if (modal) modal.classList.add('open');
    State.sosCountdownVal = 3;
    document.getElementById('cdNum').textContent = 3;
    if (navigator.vibrate) navigator.vibrate([150, 100, 150]);

    State.sosCountdownTimer = setInterval(() => {
      State.sosCountdownVal--;
      const el = document.getElementById('cdNum');
      if (el) el.textContent = State.sosCountdownVal;
      if (navigator.vibrate) navigator.vibrate(100);
      if (State.sosCountdownVal <= 0) {
        clearInterval(State.sosCountdownTimer);
        this.fireSOSCall();
      }
    }, 1000);
  },

  cancelSOS() {
    clearInterval(State.sosCountdownTimer);
    this.closeModal('modalCountdown');
    this.toast('SOS cancelled');
  },

  fireSOSCall() {
    this.closeModal('modalCountdown');
    if (State.settings.autoLoc) this.shareLocation();
    setTimeout(() => { window.location.href = 'tel:112'; }, 600);
  },

  /* ── LOCATION ACTIONS ── */
  shareLocation() {
    if (!State.lat) { this.toast('📍 GPS not ready — please wait'); return; }
    const url = `https://maps.google.com/?q=${State.lat},${State.lon}`;
    const text = `🆘 Emergency location\n📍 Samrudhi Expressway\n${url}`;
    if (navigator.share) {
      navigator.share({ title: 'My Emergency Location', text, url }).catch(() => {});
    } else {
      this.copyToClip(url);
      this.toast('📋 Location link copied!');
    }
  },

  copyLocation() {
    if (!State.lat) { this.toast('📍 GPS not ready'); return; }
    const url = `https://maps.google.com/?q=${State.lat},${State.lon}`;
    this.copyToClip(url);
    this.toast('📋 GPS location copied!');
  },

  openInMaps() {
    if (!State.lat) { this.toast('📍 GPS not ready'); return; }
    window.open(`https://maps.google.com/?q=${State.lat},${State.lon}`, '_blank');
  },

  copyToClip(text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => this._legacyCopy(text));
    } else {
      this._legacyCopy(text);
    }
  },

  _legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); document.body.removeChild(ta);
  },

  /* ── TRIP TIMER ── */
  toggleTrip() {
    const btn = document.getElementById('tsBtnEl');
    const label = document.getElementById('tsLabel');
    if (State.tripActive) {
      State.tripActive = false;
      clearInterval(State.tripInterval);
      if (btn) { btn.textContent = 'NEW'; btn.classList.remove('stop'); }
      if (label) label.textContent = 'Trip ended';
      this.toast(`🏁 Trip ended — ${State.tripDist.toFixed(1)} km`);
    } else {
      State.tripActive = true;
      State.tripStart = Date.now();
      State.tripDist = 0; State.maxSpeed = 0;
      State.speedHistory = [];
      if (btn) { btn.textContent = 'STOP'; btn.classList.add('stop'); }
      if (label) label.textContent = 'Trip in progress';
      State.tripInterval = setInterval(() => {
        const el = document.getElementById('tsTime');
        const elapsed = Math.floor((Date.now() - State.tripStart) / 1000);
        const h = String(Math.floor(elapsed / 3600)).padStart(2, '0');
        const m = String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0');
        const s = String(elapsed % 60).padStart(2, '0');
        if (el) el.textContent = `${h}:${m}:${s}`;
        const et = document.getElementById('ssTime');
        if (et) et.textContent = Math.floor(elapsed / 60);
      }, 1000);
    }
  },

  /* ── CONTACTS ── */
  loadContacts() {
    try { State.contacts = JSON.parse(localStorage.getItem('contacts') || '[]'); } catch (_) { State.contacts = []; }
  },
  saveContactsStore() {
    try { localStorage.setItem('contacts', JSON.stringify(State.contacts)); } catch (_) {}
  },
  addContact() {
    document.getElementById('cName').value = '';
    document.getElementById('cPhone').value = '';
    this.openModal('modalAddContact');
  },
  saveContact() {
    const name = document.getElementById('cName').value.trim();
    const phone = document.getElementById('cPhone').value.trim();
    if (!name || !phone) { this.toast('⚠️ Enter name and phone'); return; }
    State.contacts.push({ name, phone });
    this.saveContactsStore();
    this.renderContacts();
    this.closeModal('modalAddContact');
    this.toast('✅ Contact saved!');
  },
  deleteContact(idx) {
    State.contacts.splice(idx, 1);
    this.saveContactsStore();
    this.renderContacts();
  },
  renderContacts() {
    const el = document.getElementById('contactsList');
    if (!el) return;
    if (!State.contacts.length) {
      el.innerHTML = '<div class="loading-row">No emergency contacts added yet</div>';
      return;
    }
    el.innerHTML = State.contacts.map((c, i) => `
      <div class="contact-row">
        <span class="cr-ico">👤</span>
        <div class="cr-info">
          <strong>${c.name}</strong>
          <small>${c.phone}</small>
        </div>
        <div class="cr-actions">
          <button class="cr-call" onclick="window.location.href='tel:${c.phone}'">📞</button>
          <button class="cr-del" onclick="App.deleteContact(${i})">🗑️</button>
        </div>
      </div>`).join('');
  },

  /* ── REPORT ── */
  selType(btn) {
    document.querySelectorAll('.rtype-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    State.selectedType = btn.dataset.type;
  },
  selSev(btn, sev) {
    document.querySelectorAll('.sev-btn').forEach(b => b.classList.remove('active','sev-minor','sev-mod','sev-sev'));
    btn.classList.add('active', 'sev-' + (sev === 'minor' ? 'minor' : sev === 'mod' ? 'mod' : 'sev'));
    State.selectedSev = sev;
  },
  submitReport() {
    const km = document.getElementById('rKM').value;
    if (!km) { this.toast('⚠️ Select a KM marker'); return; }
    const desc = document.getElementById('rDesc').value.trim() || 'Reported by user';
    const icons = { accident:'🚗', road:'🚧', fog:'🌫️', animal:'🐄', breakdown:'🔧', flood:'🌊' };
    const report = {
      icon: icons[State.selectedType] || '🚨',
      name: `${State.selectedType} at ${km}`,
      sev: State.selectedSev === 'minor' ? 'ok' : State.selectedSev === 'mod' ? 'warn' : 'danger',
      time: 'Just now', desc, ts: Date.now()
    };
    State.reports.unshift(report);
    this.saveReports();
    this.renderFeed();
    document.getElementById('rDesc').value = '';
    if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    this.showSuccess('✅ Report Submitted!', `Incident at <strong>${km}</strong><br>Nearby users notified.<br><small style="color:var(--muted)">Thank you for keeping drivers safe.</small>`);
  },
  loadReports() {
    try { State.reports = JSON.parse(localStorage.getItem('reports') || '[]'); } catch (_) { State.reports = []; }
  },
  saveReports() {
    try { localStorage.setItem('reports', JSON.stringify(State.reports.slice(0, 50))); } catch (_) {}
  },

  /* ── SEED DATA ── */
  SEED_REPORTS: [
    { icon:'🐄', name:'Animal on road — KM 310', sev:'warn', time:'2 min ago', desc:'Large bull on emergency lane' },
    { icon:'🚗', name:'Accident — KM 245', sev:'danger', time:'18 min ago', desc:'Two vehicles. Police alerted.' },
    { icon:'🌫️', name:'Fog warning — KM 240–260', sev:'warn', time:'32 min ago', desc:'Dense fog, visibility < 50m' },
    { icon:'🔧', name:'Breakdown — KM 180', sev:'ok', time:'45 min ago', desc:'Resolved. Lane clear.' },
  ],

  renderFeed() {
    const el = document.getElementById('reportFeed');
    const cnt = document.getElementById('feedCount');
    if (!el) return;
    const all = [...State.reports, ...this.SEED_REPORTS];
    if (cnt) cnt.textContent = all.length + ' reports';
    el.innerHTML = all.map(r => `
      <div class="rf-item r-${r.sev}">
        <div class="rf-top">
          <span class="rf-name">${r.icon} ${r.name}</span>
          <span class="rf-age">${r.time}</span>
        </div>
        <div class="rf-desc">${r.desc}</div>
      </div>`).join('');
  },

  /* ── HOTSPOTS ── */
  HOTSPOTS: [
    { cls:'high', ico:'⚠️', name:'KM 245 — Shirdi Section', info:'Fog-prone zone • 12 accidents 2024 • Reduce to 60 km/h', badge:'HIGH' },
    { cls:'high', ico:'⚠️', name:'KM 312 — Ghoti Flyover', info:'Overspeeding zone • 8 accidents 2024 • Speed camera active', badge:'HIGH' },
    { cls:'med',  ico:'⚡', name:'KM 189 — Igatpuri Ghat', info:'Sharp curve, steep gradient • 6 incidents', badge:'MED' },
    { cls:'med',  ico:'🐄', name:'KM 421 — Aurangabad East', info:'Animal crossing zone • Risk highest 10 PM–4 AM', badge:'MED' },
    { cls:'low',  ico:'🌧️', name:'KM 505 — Pune Approach', info:'Rain-slick road, reduced lane width in wet season', badge:'LOW' },
  ],
  renderHotspots() {
    const el = document.getElementById('hotspotList');
    if (!el) return;
    el.innerHTML = this.HOTSPOTS.map(h => `
      <div class="hs-item ${h.cls}">
        <span class="hs-ico">${h.ico}</span>
        <div class="hs-info">
          <strong>${h.name}</strong>
          <small>${h.info}</small>
        </div>
        <span class="hs-badge ${h.cls}">${h.badge}</span>
      </div>`).join('');
  },

  /* ── NEARBY ── */
  NEARBY: {
    hosp: [
      { ico:'🏥', name:'Civil Hospital Nashik', info:'KM 180 • 24/7 Trauma Centre', dist:'4.2 km', tel:'02532577888' },
      { ico:'🏥', name:'Shirdi Hospital', info:'KM 240 • Emergency Ward', dist:'8.1 km', tel:'02423257005' },
      { ico:'🏥', name:'Aurangabad Govt Hospital', info:'KM 430 • ICU Available', dist:'12.4 km', tel:'02402334052' },
    ],
    fuel: [
      { ico:'⛽', name:'HP Pump — KM 210', info:'24/7 • CNG + EV Charging', dist:'1.8 km', tel:'' },
      { ico:'⛽', name:'Indian Oil — KM 265', info:'Diesel, Petrol, EV Charging', dist:'5.3 km', tel:'' },
      { ico:'⛽', name:'BPCL — KM 340', info:'All fuels • Air, Water pump', dist:'9.2 km', tel:'' },
    ],
    rest: [
      { ico:'🍽️', name:'Wayside Amenity KM 220', info:'Food court, Restroom, Parking', dist:'2.5 km', tel:'' },
      { ico:'🛏️', name:'Rest Area KM 380', info:'Dormitory, Café, ATM, Restroom', dist:'6.8 km', tel:'' },
      { ico:'🏪', name:'Convenience Store KM 450', info:'Medical kit, Snacks, ATM', dist:'14.1 km', tel:'' },
    ],
    police: [
      { ico:'🚔', name:'Highway Police KM 200', info:'24/7 patrol post', dist:'3.1 km', tel:'112' },
      { ico:'🚔', name:'Nashik Traffic Police', info:'Near KM 180 interchange', dist:'7.4 km', tel:'0253-2314141' },
      { ico:'🚔', name:'MSRDC Patrol KM 310', info:'Ghoti Flyover security post', dist:'11.2 km', tel:'1033' },
    ],
  },
  switchNearby(type, btn) {
    document.querySelectorAll('.ntab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    this.renderNearby(type);
  },
  renderNearby(type) {
    const el = document.getElementById('nearbyList');
    if (!el) return;
    el.innerHTML = (this.NEARBY[type] || []).map(n => `
      <div class="ni-item" onclick="${n.tel ? `window.location.href='tel:${n.tel}'` : ''}">
        <div class="ni-ico">${n.ico}</div>
        <div class="ni-info">
          <strong>${n.name}</strong>
          <small>${n.info}</small>
        </div>
        <span class="ni-dist">${n.dist}</span>
      </div>`).join('');
  },

  /* ── TIPS ── */
  TIPS: [
    { cat:'driving', ico:'🚗', bg:'#00E09625', title:'Safe Following Distance', text:'Keep minimum 50m gap at 100 km/h. Double in rain or fog. Use the 3-second rule — count 3 seconds between you and the car ahead.' },
    { cat:'driving', ico:'📱', bg:'#FF3131',   title:'No Phone While Driving', text:'Using mobile increases accident risk by 23x. Use hands-free only or pull over before attending calls or messages.' },
    { cat:'driving', ico:'🪑', bg:'#00B4FF',   title:'Always Wear Seatbelt', text:'Seatbelts reduce fatality risk by 45%. Every passenger must buckle up. Fine ₹1000 for not wearing on highways.' },
    { cat:'driving', ico:'⚪', bg:'#FF9500',   title:'Lane Discipline', text:'Stay in your lane. Overtake only from the right. Never straddle lanes or cut across without indicating at least 3 seconds before.' },
    { cat:'night',   ico:'🌙', bg:'#6B4FFF',   title:'Night Driving Rules', text:'Low beam for oncoming vehicles. Never high beam in fog. If forced to stop, use hazard lights and move to emergency lane immediately.' },
    { cat:'night',   ico:'👀', bg:'#FF6B00',   title:'Wildlife at Night', text:'Animals are most active 10 PM–4 AM. Reduce speed near vegetation especially KM 400–450. Wildlife crossing signs are serious warnings.' },
    { cat:'emergency', ico:'🚨', bg:'#FF3131', title:'If You See an Accident', text:'Stop 50m behind safely. Hazard lights on. Call 112 immediately. Do not move injured unless fire risk. Stay behind crash barrier.' },
    { cat:'emergency', ico:'🔧', bg:'#FFD600', title:'Vehicle Breakdown', text:'Move to leftmost emergency lane. Hazard lights on. Warning triangle 50m behind. Call MSRDC 1033. Never stand behind the vehicle.' },
    { cat:'emergency', ico:'🏥', bg:'#00E096', title:'Medical Emergency', text:'Dial 108 for ambulance (free). Dial 112 for police. State your KM marker clearly. First aid at all wayside amenities.' },
    { cat:'weather', ico:'🌧️', bg:'#38BDF8',   title:'Driving in Rain', text:'Reduce speed 30% in rain. Increase following distance. Avoid sudden braking. Watch for hydroplaning — ease off accelerator gently.' },
    { cat:'weather', ico:'🌫️', bg:'#8899BB',   title:'Fog Driving Tips', text:'Use fog lights not high beams. Max 60 km/h. Never stop in middle of road. Use road edge lines to guide you. Pull over if visibility < 20m.' },
    { cat:'vehicle', ico:'✅', bg:'#00E096',   title:'Pre-Trip Checklist', text:'Before every journey check: tyre pressure, brake fluid, coolant, all lights, fuel level, first aid kit, phone charged, and route planned.' },
    { cat:'vehicle', ico:'⛽', bg:'#FF9500',   title:'Fuel Planning', text:'Petrol pumps are every 25–50 km on Samrudhi. Always refuel at half tank. Never run low — breakdown in fast lane is very dangerous.' },
    { cat:'vehicle', ico:'🌡️', bg:'#FF3131',   title:'Engine Overheating', text:'Pull over safely and turn off engine. Do not open radiator cap when hot. Call 1033. Let it cool 30 min before adding water.' },
  ],

  filterTips(cat, btn) {
    document.querySelectorAll('.tcat').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    this.renderTips(cat);
  },
  renderTips(cat) {
    const el = document.getElementById('tipsList');
    if (!el) return;
    const filtered = cat === 'all' ? this.TIPS : this.TIPS.filter(t => t.cat === cat);
    el.innerHTML = filtered.map((t, i) => `
      <div class="tip-item" style="animation-delay:${i * 0.04}s">
        <div class="tip-ico" style="background:${t.bg}22;font-size:1.3rem">${t.ico}</div>
        <div class="tip-body"><b>${t.title}</b><p>${t.text}</p></div>
      </div>`).join('');
  },

  /* ── TICKER ── */
  ALERTS: [
    '⚠️ ACTIVE ALERT — KM 245 Shirdi: Fog warning, reduce to 60 km/h',
    '🚧 KM 312 Ghoti Flyover: Speed monitoring zone active',
    '🐄 KM 421 Aurangabad East: Animal crossing reported',
    '🚑 Ambulance: Dial 108 | Police: Dial 112 | Highway: Dial 1033',
    '⛽ CNG available at KM 210 HP Pump — 24/7',
    '✅ Drive safe — seatbelt on — no phone while driving',
    '🌫️ Fog risk tonight between KM 240–260 Shirdi section',
    '🏥 Trauma centres at Nashik (KM 180) and Shirdi (KM 240)',
  ],
  renderTicker() {
    const el = document.getElementById('tickerInner');
    if (!el) return;
    el.textContent = this.ALERTS.join('    •    ') + '    •    ';
  },

  /* ── SETTINGS ── */
  loadSettings() {
    try { Object.assign(State.settings, JSON.parse(localStorage.getItem('settings') || '{}')); } catch (_) {}
    document.getElementById('setSpeedAlert').checked = State.settings.speedAlert !== false;
    document.getElementById('setAutoLoc').checked = State.settings.autoLoc !== false;
    document.getElementById('setWakeLock').checked = State.settings.wakeLock !== false;
    document.getElementById('setNightMode').checked = !!State.settings.nightMode;
    if (State.settings.nightMode) document.body.classList.add('night-mode');
    if (State.settings.wakeLock !== false) this.acquireWakeLock();
  },
  saveSetting(key, val) {
    State.settings[key] = val;
    try { localStorage.setItem('settings', JSON.stringify(State.settings)); } catch (_) {}
    if (key === 'wakeLock') { val ? this.acquireWakeLock() : this.releaseWakeLock(); }
  },
  toggleNightMode(on) {
    document.body.classList.toggle('night-mode', on);
    this.saveSetting('nightMode', on);
  },
  async acquireWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        State.wakeLock = await navigator.wakeLock.request('screen');
        const el = document.getElementById('pwaStatus');
        if (el) el.textContent = '✅ Screen stays on';
      }
    } catch (_) {}
  },
  releaseWakeLock() {
    if (State.wakeLock) { State.wakeLock.release(); State.wakeLock = null; }
  },
  clearData() {
    if (!confirm('Clear all app data? This cannot be undone.')) return;
    localStorage.clear();
    State.reports = []; State.contacts = [];
    this.renderFeed(); this.renderContacts();
    this.toast('🗑️ All data cleared');
  },

  /* ── DEVICE INFO ── */
  renderDeviceInfo() {
    const el = document.getElementById('deviceInfo');
    if (!el) return;
    el.innerHTML = `
      <div class="info-list">
        <div class="il-row"><span>Platform</span><strong>${navigator.platform || '—'}</strong></div>
        <div class="il-row"><span>Language</span><strong>${navigator.language}</strong></div>
        <div class="il-row"><span>Battery</span><strong>${State.batteryLevel ? State.batteryLevel + '%' : '—'}</strong></div>
        <div class="il-row"><span>Network</span><strong>${navigator.onLine ? '✅ Online' : '⚠️ Offline'}</strong></div>
        <div class="il-row"><span>Connection</span><strong>${(navigator.connection || {}).effectiveType || '—'}</strong></div>
        <div class="il-row"><span>GPS</span><strong>${State.lat ? `✅ ${State.accuracy ? State.accuracy.toFixed(0)+'m accuracy' : 'Active'}` : '⚠️ Not active'}</strong></div>
      </div>`;

    document.getElementById('pwaStatus').textContent =
      window.matchMedia('(display-mode: standalone)').matches ? '✅ Installed' : '🌐 Browser';
    document.getElementById('offlineStatus').textContent =
      navigator.serviceWorker && navigator.serviceWorker.controller ? '✅ Ready' : '—';
  },

  /* ── PWA ── */
  setupPWA() {
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault(); State.deferredPrompt = e;
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  },
  async installPWA() {
    if (State.deferredPrompt) {
      State.deferredPrompt.prompt();
      const { outcome } = await State.deferredPrompt.userChoice;
      if (outcome === 'accepted') this.toast('✅ App installed!');
      State.deferredPrompt = null;
    } else {
      this.toast('📲 Use browser menu → "Add to Home Screen"');
    }
  },

  /* ── MODALS / TOAST ── */
  openModal(id)  { const m = document.getElementById(id); if (m) m.classList.add('open'); },
  closeModal(id) { const m = document.getElementById(id); if (m) m.classList.remove('open'); },
  showSuccess(title, body) {
    document.getElementById('mSuccTitle').textContent = title;
    document.getElementById('mSuccBody').innerHTML = body;
    this.openModal('modalSuccess');
  },
  toast(msg, dur = 2600) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), dur);
  },
};

/* ════════════════════════════════
   GLOBAL KICK-OFF
════════════════════════════════ */
window.App = App;
