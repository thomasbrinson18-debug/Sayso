/* Sayso front end. Talks to Supabase; crowd numbers only ever come from the
   server functions search_places / place_crowd / place_notes, which apply the
   privacy rules. Sample mode runs the same rules on invented data in the browser. */

const SB_URL = "https://tmlkgledgnrziirgdcib.supabase.co";
const SB_KEY = "sb_publishable_0kxJs3lZuRqdQZP-c2Lpaw_RgYk9_yP"; // publishable: safe in the browser
const sb = window.supabase.createClient(SB_URL, SB_KEY);

const K = 5, MAX_FILTERS = 3;
const DIMS = {
  age_band:  { label: "Age",       opts: ["18-24","25-34","35-44","45-54","55-64","65+"] },
  gender:    { label: "Gender",    opts: ["Woman","Man","Non-binary"] },
  education: { label: "Education", opts: ["High school","Some college","Bachelor's","Graduate"] },
};
const DK = Object.keys(DIMS);
const FK = ["age_band", "gender"];   // traits you can filter by; education is only a profile question now
const CATS = ["Bar","Restaurant","Coffee shop","Yoga studio","Gym","Club","Salon","Other"];
const FREQ = { first: "First visit", few: "A few times", regular: "Regular" };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm = s => String(s || "").trim().toLowerCase();
const r5 = x => Math.round(x * 20) / 20;

/* ---------------- Sample data (invented, never stored) ---------------- */
function rng(seed){ return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function pick(r, opts, w){ const tot = w.reduce((a, b) => a + b, 0); let x = r() * tot; for (let i = 0; i < opts.length; i++){ x -= w[i]; if (x <= 0) return opts[i]; } return opts[opts.length - 1]; }
const BASE = { age_band:[12,20,18,16,16,14], gender:[50,48,2], politics:[30,32,25,5,8], religion:[38,18,3,2,2,2,9,26], education:[24,24,32,20], income:[28,36,26,10] };
const SCHOOLS = { Austin:["UT Austin","Texas A&M","Texas State","Baylor","Rice"], Chicago:["Northwestern","UChicago","UIUC","Loyola","DePaul"], Nashville:["Vanderbilt","Belmont","Lipscomb","UT Knoxville","MTSU"] };
const SAMPLE_PLACES = [
  ["Austin","The Low Tide","Bar","East 6th",4.1,{age_band:{"18-24":5,"25-34":3,"45-54":.3,"55-64":.15,"65+":.05},politics:{Liberal:1.8},school:"UT Austin"}],
  ["Austin","Rusty Spur Saloon","Bar","North Loop",3.9,{age_band:{"35-44":2,"45-54":2.5,"55-64":2,"18-24":.5},gender:{Man:1.8},politics:{Conservative:2.6,Liberal:.5},school:"Texas A&M"}],
  ["Austin","Velvet Hour","Bar","Rainey St",4.4,{age_band:{"25-34":3,"35-44":2.2,"65+":.2},income:{"$100-200k":2.5,"$200k+":3,"Under $50k":.4},education:{"Graduate":1.8,"Bachelor's":1.5}}],
  ["Austin","Sunrise Flow Yoga","Yoga studio","Zilker",4.6,{gender:{Woman:6},religion:{Spiritual:3,Buddhist:2},politics:{Liberal:2}}],
  ["Austin","Iron Republic","Gym","Mueller",4.2,{gender:{Man:2.5},age_band:{"25-34":2.5,"18-24":1.8,"55-64":.4,"65+":.2}}],
  ["Austin","Cedar & Clay Coffee","Coffee shop","South Congress",4.3,{age_band:{"25-34":1.5},education:{"Bachelor's":1.4}}],
  ["Austin","Pho Lucky","Restaurant","North Lamar",4.5,{}],
  ["Chicago","Wicker Social","Bar","Wicker Park",4.0,{age_band:{"25-34":4,"18-24":2,"55-64":.3,"65+":.1},politics:{Liberal:1.6},school:"Northwestern"}],
  ["Chicago","Old Union Tap","Bar","Bridgeport",4.2,{age_band:{"45-54":2.5,"55-64":3,"65+":2,"18-24":.4},religion:{Catholic:3},gender:{Man:1.5},school:"Loyola"}],
  ["Chicago","Lakeview Hot Yoga","Yoga studio","Lakeview",4.4,{gender:{Woman:4},age_band:{"25-34":2,"35-44":1.6}}],
  ["Chicago","Northside Barbell","Gym","Ravenswood",4.5,{gender:{Man:1.6},age_band:{"25-34":2,"35-44":1.8}}],
  ["Chicago","Loop Espresso Bar","Coffee shop","The Loop",3.8,{income:{"$100-200k":2.5,"$200k+":2},education:{Graduate:2}}],
  ["Chicago","Gemma's Trattoria","Restaurant","Little Italy",4.6,{age_band:{"45-54":2,"55-64":2.5,"65+":2.5},religion:{Catholic:2}}],
  ["Nashville","Honky Neon","Bar","Lower Broadway",3.6,{age_band:{"25-34":3,"18-24":2.5},gender:{Woman:1.4}}],
  ["Nashville","Back Porch Tavern","Bar","Germantown",4.3,{politics:{Conservative:2.8,Liberal:.5},religion:{Christian:2},age_band:{"35-44":1.8,"45-54":1.8}}],
  ["Nashville","Still Water Yoga","Yoga studio","12 South",4.5,{gender:{Woman:5},religion:{Christian:1.6,Spiritual:2}}],
  ["Nashville","Music Row CrossFit","Gym","Music Row",4.1,{age_band:{"25-34":2.2,"35-44":2},gender:{Man:1.4}}],
  ["Nashville","Hymn & Bean","Coffee shop","Belmont",4.4,{religion:{Christian:3},age_band:{"18-24":3,"25-34":1.5},school:"Belmont"}],
  ["Nashville","Cinder Hot Chicken","Restaurant","The Gulch",4.3,{}],
];
const SAMPLE_CITY = { Austin: "Austin, TX", Chicago: "Chicago, IL", Nashville: "Nashville, TN" };
const SAMPLE = (() => {
  const r = rng(20261125), places = [], reviews = [];
  SAMPLE_PLACES.forEach(([city, name, category, neighborhood, q, bias], i) => {
    const id = "s" + i; places.push({ id, city: SAMPLE_CITY[city], name, category, neighborhood });
    const n = 28 + Math.floor(r() * 60);
    for (let j = 0; j < n; j++){
      const rv = { place_id: id }; let fit = 0;
      for (const d of DK){
        const opts = DIMS[d].opts, b = bias[d] || {};
        const v = r() < .05 ? null : pick(r, opts, BASE[d].map((w, k) => w * (b[opts[k]] ?? 1)));
        rv[d] = v; if (v && (b[v] ?? 1) > 1) fit++;
      }
      const sl = SCHOOLS[city];
      rv.school = r() < .8 ? pick(r, sl, sl.map((s, k) => bias.school === s ? 9 : [5,3,2,2,1][k])) : null;
      rv.stars = Math.max(.5, Math.min(5, Math.round((q - .2 + (r() - .5) * 1.6 + Math.min(fit, 3) * .18) * 2) / 2));
      reviews.push(rv);
    }
  });
  return { places, reviews };
})();
// sample schools: use official names (so logos show), only for Bachelor's/Graduate, plus a grad school for some Graduates
const OFFICIAL = {
  "UT Austin": "The University of Texas at Austin", "Texas A&M": "Texas A&M University-College Station", "Texas State": "Texas State University",
  "Baylor": "Baylor University", "Rice": "Rice University", "Northwestern": "Northwestern University", "UChicago": "University of Chicago",
  "UIUC": "University of Illinois Urbana-Champaign", "Loyola": "Loyola University Chicago", "DePaul": "DePaul University",
  "Vanderbilt": "Vanderbilt University", "Belmont": "Belmont University", "Lipscomb": "Lipscomb University",
  "UT Knoxville": "The University of Tennessee-Knoxville", "MTSU": "Middle Tennessee State University",
};
(() => {
  const r = rng(777), cityOf = Object.fromEntries(SAMPLE_PLACES.map(([city], i) => ["s" + i, city]));
  for (const rv of SAMPLE.reviews){
    const deg = rv.education === "Bachelor's" || rv.education === "Graduate";
    rv.school = deg && rv.school ? OFFICIAL[rv.school] : null;
    rv.grad_school = null;
    if (rv.education === "Graduate" && r() < .7){
      const g = OFFICIAL[pick(r, SCHOOLS[cityOf[rv.place_id]], [3, 3, 2, 2, 1])];
      if (g !== rv.school) rv.grad_school = g;
    }
  }
})();
// sample dishes for the sample restaurants (own random stream so other sample numbers don't change)
const SAMPLE_MENUS = {
  "Pho Lucky": ["Pho tai", "Bún bò Huế", "Spring rolls", "Lemongrass chicken banh mi", "Vietnamese iced coffee"],
  "Gemma's Trattoria": ["Cacio e pepe", "Lasagna bolognese", "Chicken parm", "Burrata", "Tiramisu"],
  "Cinder Hot Chicken": ["Hot chicken sandwich", "Tenders, extra hot", "Mac and cheese", "Banana pudding"],
};
(() => {
  const r = rng(4242);
  for (const p of SAMPLE.places){
    const menu = SAMPLE_MENUS[p.name]; if (!menu) continue;
    const bonus = menu.map(() => (r() - .5) * 1.6);
    for (const rv of SAMPLE.reviews.filter(x => x.place_id === p.id)){
      if (r() < .3) continue;
      const names = new Set([pick(r, menu, menu.map((_, i) => menu.length - i))]);
      if (r() < .4) names.add(pick(r, menu, menu.map(() => 1)));
      rv.items = [...names].map(name => ({ name, stars: Math.max(1, Math.min(5, Math.round(rv.stars + bonus[menu.indexOf(name)] + (r() - .5)))) }));
    }
  }
})();
function sampleMatches(rv, f){
  for (const [d, vals] of Object.entries(f)){
    if (!vals.length) continue;
    if (d === "school"){ if (!vals.some(v => norm(v) === norm(rv.school) || norm(v) === norm(rv.grad_school))) return false; }
    else if (!vals.includes(rv[d])) return false;
  }
  return true;
}
const avg = a => a.length ? Math.round(a.reduce((s, r) => s + r.stars, 0) / a.length * 10) / 10 : null;

/* ---------------- Data layer: same shapes for sample and live ---------------- */
const api = {
  async cities(){
    if (S.source === "sample") return [...new Set(SAMPLE.places.map(p => p.city))].sort();
    return liveCities();
  },
  async search(city, category, filters, query){
    if (S.source === "live" && S.near && !query){
      const { data, error } = await sb.rpc("nearby_places", { p_lat: S.near.lat, p_lng: S.near.lng, p_category: category, p_filters: filters, p_limit: 60 });
      if (error) throw error;
      return data;
    }
    if (S.source === "live"){
      const { data, error } = await sb.rpc("search_places", { p_city: city, p_category: category, p_filters: filters, p_query: query || null, p_limit: 60 });
      if (error) throw error;
      return data;
    }
    const nf = Object.values(filters).filter(v => v.length).length;
    return SAMPLE.places.filter(p => p.city === city && (!category || p.category === category) && (!query || norm(p.name).includes(norm(query)))).map(p => {
      const rs = SAMPLE.reviews.filter(r => r.place_id === p.id), ms = rs.filter(r => sampleMatches(r, filters));
      const n = rs.length, m = ms.length;
      const status = !nf ? "none" : n < K ? "insufficient" : m === 0 ? "zero" : m < K ? "few" : "ok";
      return { place_id: p.id, name: p.name, category: p.category, neighborhood: p.neighborhood, ratings: n, avg_stars: avg(rs),
        match_status: status, match_share: (status === "ok" || status === "zero") ? r5(m / n) : null,
        match_count: status === "ok" ? Math.round(m / 5) * 5 : null, crowd_avg_stars: status === "ok" ? avg(ms) : null };
    });
  },
  async crowd(placeId){
    if (S.source === "live"){
      const { data, error } = await sb.rpc("place_crowd", { p_place_id: placeId });
      if (error) throw error;
      return data;
    }
    const rs = SAMPLE.reviews.filter(r => r.place_id === placeId), n = rs.length;
    if (n < K) return { ratings: n, hidden: true };
    const dims = {};
    for (const d of FK){
      const counts = {};
      for (const r of rs){ const v = r[d] ?? "Not shared"; counts[v] = (counts[v] || 0) + 1; }
      const merged = {};
      for (const [v, c] of Object.entries(counts)){ const l = v === "Not shared" ? v : c < K ? "Smaller groups" : v; merged[l] = (merged[l] || 0) + c; }
      dims[d] = Object.entries(merged).map(([label, c]) => ({ label, share: r5(c / n) }));
    }
    // colleges: one full vote per distinct school a rater lists (undergrad and grad both count)
    const cc = {};
    for (const r of rs) for (const s of new Set([r.school, r.grad_school].filter(Boolean))) cc[s] = (cc[s] || 0) + 1;
    dims.college = Object.entries(cc).filter(([, c]) => c >= K).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, c]) => ({ label, share: r5(c / n) }));
    return { ratings: n, hidden: false, dims };
  },
  async chart(placeId, filters){
    if (S.source === "live"){
      const { data, error } = await sb.rpc("place_rating_chart", { p_place_id: placeId, p_filters: filters });
      if (error) throw error;
      return data;
    }
    const rs = SAMPLE.reviews.filter(r => r.place_id === placeId), n = rs.length;
    const count = list => list.reduce((d, r) => (d[r.stars] = (d[r.stars] || 0) + 1, d), {});
    const nf = Object.values(filters).filter(v => v.length).length;
    const ms = nf ? rs.filter(r => sampleMatches(r, filters)) : [];
    let crowd = null;
    if (nf && n >= K && ms.length >= K){
      crowd = { avg: avg(ms), dist: Object.fromEntries(Object.entries(count(ms)).map(([s, c]) => [s, r5(c / ms.length)])) };
    }
    return { ratings: n, avg: avg(rs), dist: count(rs), crowd };
  },
  async posts(placeId){
    if (S.source === "sample") return [];
    const { data, error } = await sb.rpc("place_posts", { p_place_id: placeId, p_limit: 6 });
    if (error) throw error;
    return data;
  },
  async dishes(placeId){
    if (S.source === "live"){
      const { data, error } = await sb.rpc("place_dishes", { p_place_id: placeId, p_limit: 8 });
      if (error) throw error;
      return data;
    }
    const agg = {};
    for (const rv of SAMPLE.reviews) if (rv.place_id === placeId) for (const it of rv.items || []){
      const k = norm(it.name); (agg[k] ||= { dish: it.name, orders: 0, sum: 0 }); agg[k].orders++; agg[k].sum += it.stars;
    }
    return Object.values(agg).map(a => ({ dish: a.dish, orders: a.orders, avg_stars: Math.round(a.sum / a.orders * 10) / 10 }))
      .sort((a, b) => b.orders - a.orders || b.avg_stars - a.avg_stars).slice(0, 8);
  },
};
const ORDER_CATS = ["Restaurant"];   // categories that get "What did you order?"
const MAX_PHOTOS = 4;
const photoUrl = path => `${SB_URL}/storage/v1/object/public/review-photos/${encodeURIComponent(path)}`;
async function toJpeg(file){
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  // re-encoding through a canvas drops EXIF data, including GPS location
  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("Couldn't process that photo")), "image/jpeg", 0.82));
}

let liveCityCache = null;
const cityCoords = {};
async function liveCities(){
  if (liveCityCache) return liveCityCache;
  const { data, error } = await sb.from("cities").select("name,lat,lng").eq("active", true).order("name");
  if (error) throw error;
  data.forEach(c => { cityCoords[c.name] = c; });
  return (liveCityCache = data.map(c => c.name));
}

/* ---------------- Near me ----------------
   Uses the browser's location (rounded to about 100 m) only to find the nearest places; nothing is saved. */
const geoPref = {
  get(){ try { return localStorage.getItem("sayso.geo"); } catch { return null; } },
  set(v){ try { localStorage.setItem("sayso.geo", v); } catch {} },
};
function kmBetween(a, b){
  const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
function nearestCity(pt){
  let best = null, km = Infinity;
  for (const [name, c] of Object.entries(cityCoords)){ if (c.lat == null) continue; const d = kmBetween(pt, c); if (d < km){ km = d; best = name; } }
  return { name: best, km };
}
function fmtDist(m){ const mi = m / 1609.34; return mi < 0.1 ? "under 0.1 mi" : mi < 10 ? mi.toFixed(1) + " mi" : Math.round(mi) + " mi"; }
function useMyLocation(auto){
  if (!navigator.geolocation){ if (!auto){ S.note = "Your browser can't share its location. Pick a city instead."; renderFilters(); renderList(); } return; }
  if (!auto){ S.note = "Finding places near you…"; renderList(); }
  navigator.geolocation.getCurrentPosition(async pos => {
    geoPref.set("on");
    const pt = { lat: Math.round(pos.coords.latitude * 1000) / 1000, lng: Math.round(pos.coords.longitude * 1000) / 1000 };
    await liveCities().catch(() => {});
    const nc = nearestCity(pt);
    if (!nc.name || nc.km > 60){
      S.near = null; S.note = "Sayso isn't in your area yet. Pick one of our cities to explore."; renderFilters(); renderList(); return;
    }
    S.near = pt; S.source = "live"; S.city = nc.name; S.query = ""; $("q").value = ""; S.sort = "near"; S.note = ""; S.open.clear();
    render(); runSearch();
  }, err => {
    if (err.code === 1) geoPref.set("off");   // they said no: don't ask again on every visit
    if (!auto){ S.note = err.code === 1 ? "Location is blocked for saysoplaces.com. Allow it in your browser's site settings, or pick a city." : "Couldn't get your location. Pick a city instead."; renderFilters(); renderList(); }
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 });
}

/* ---------------- State ---------------- */
const S = {
  tab: "explore", source: "sample", sourceChosen: false,
  cities: [], city: null, cat: "All", sel: Object.fromEntries(DK.map(d => [d, new Set()])), school: false,
  college: "", grad: "", // profile form: picked college and grad school names
  authMode: "signin", afterAuth: null, authWay: null, phoneStep: "number", phone: "", // sign-in page: "signin" | "signup" | "reset"
  sort: "match", open: new Set(), alum: new Set(), query: "", near: null, // near = {lat,lng} when Near me is on
  rows: [], crowd: {}, posts: {}, dishes: {}, charts: {}, mine: {}, cardMsg: {}, sorted: false, openDim: null, myList: null, mySort: "new", myConfirm: null, myLoading: false, myError: "", exploreStale: false, // mine = your own stars by place loading: false, error: "", note: "",
  items: [], photos: [], removedPhotos: [], // rating form: dishes [{name,stars}], photos [{path}|{file,url}]
  user: null, profile: null, stars: 0,
  rateCities: [], rateCity: null, rateResults: [], ratePick: null, // ratePick: {id,name,category,neighborhood} or "new"
};
let searchSeq = 0;

function currentFilters(){
  const f = {};
  for (const d of FK) if (S.sel[d].size) f[d] = [...S.sel[d]];
  if (S.school && mySchools().length) f.school = mySchools();   // matches either of your schools
  return f;
}
const filterCount = () => Object.keys(currentFilters()).length;

/* ---------------- Explore ---------------- */
async function loadCities(){
  try { S.cities = await api.cities(); } catch (e){ S.cities = []; S.error = "Couldn't load cities. Check your connection."; }
  if (!S.cities.includes(S.city)){
    const home = S.cities.find(c => norm(c) === norm(S.profile?.home_city));
    S.city = home || (S.cities.includes("Baton Rouge, LA") ? "Baton Rouge, LA" : S.cities[0] || null);
  }
}
// your own ratings for the places on screen (you can only ever read your own)
async function loadMine(ids){
  if (S.source !== "live" || !S.user || !ids.length) return;
  try {
    const { data } = await sb.from("reviews").select("place_id,stars").eq("user_id", S.user.id).in("place_id", ids);
    (data || []).forEach(r => { S.mine[r.place_id] = +r.stars; });
  } catch {}
}
async function loadChart(placeId){
  try { S.charts[placeId] = await api.chart(placeId, currentFilters()); } catch {}
}
async function runSearch(){
  const seq = ++searchSeq;
  S.loading = true; S.error = ""; renderList();
  if (!S.city){ S.rows = []; S.loading = false; renderList(); return; }
  try {
    const rows = await api.search(S.city, S.cat === "All" ? null : S.cat, currentFilters(), S.query.trim());
    if (seq !== searchSeq) return;
    S.rows = rows; S.loading = false; S.sorted = false; S.charts = {};
    renderFilters(); renderList();
    await Promise.all([
      ...rows.filter(r => r.ratings >= K && !S.crowd[r.place_id]).map(async r => {
        try { S.crowd[r.place_id] = await api.crowd(r.place_id); } catch {}
      }),
      loadMine(rows.map(r => r.place_id)),
      ...rows.filter(r => S.open.has(r.place_id)).map(r => loadChart(r.place_id)),
    ]);
    if (seq === searchSeq) renderList();
  } catch (e){
    if (seq !== searchSeq) return;
    S.loading = false; S.error = e?.message || "Couldn't load places."; renderList();
  }
}

/* ---------------- Share to see ----------------
   You can only filter by, and see breakdowns for, traits you've answered in your profile.
   The database enforces this too; sample mode (invented data) stays fully open. */
const canSee = d => S.source === "sample" || (d === "school" ? mySchools().length > 0 : d === "age_band" ? !!(S.profile?.birth_date || S.profile?.age_band) : !!S.profile?.[d]);
const LOCK = `<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style="flex:none"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Z"/></svg>`;
function unlockLink(text){ return `<button type="button" class="linkish" data-go="${S.user ? "profile" : "signin"}">${esc(text)}</button>`; }
const CARD_DIMS = ["age_band", "gender", "school"];
function lockedSummary(){
  const locked = CARD_DIMS.filter(d => !canSee(d)).map(d => d === "school" ? "college" : DIMS[d].label.toLowerCase());
  if (!locked.length || locked.length === CARD_DIMS.length) return "";
  return `<p class="locked-note">${LOCK}<span>Hidden because you haven't shared them: ${esc(locked.join(", "))}. ${unlockLink("Add them to your profile")} to see them.</span></p>`;
}
const CAT_LABEL = { All: "All", Bar: "Bars", Restaurant: "Restaurants", "Coffee shop": "Coffee", "Yoga studio": "Yoga", Gym: "Gyms", Club: "Clubs", Salon: "Salons", Other: "Other" };
function renderFilters(){
  // city picker lives in the search bar: "Near me" first, then Sayso's cities
  const nearOpt = S.source === "live" ? `<option value="__near"${S.near ? " selected" : ""}>Near me</option>` : "";
  $("city").innerHTML = S.cities.length
    ? nearOpt + S.cities.map(c => `<option${!S.near && c === S.city ? " selected" : ""}>${esc(c)}</option>`).join("")
    : `<option>No places yet</option>`;
  $("city").disabled = !S.cities.length;
  $("cats").innerHTML = ["All", ...CATS].map(c => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${c === S.cat}">${esc(CAT_LABEL[c] || c)}</button>`).join("");

  // who goes there: one button per trait; the open one shows its choices underneath
  for (const d of FK) if (!canSee(d)) S.sel[d].clear();   // a trait you stopped sharing can't stay filtered
  const schools = mySchools();
  if (!schools.length) S.school = false;
  if (schools.length && !collegeData) loadColleges().then(renderFilters).catch(() => {});
  const filt = filterCount() > 0;
  const dimBtn = d => {
    const sel = [...S.sel[d]], open = S.openDim === d;
    return `<button type="button" class="fbtn${sel.length ? " on" : ""}" data-fopen="${d}" aria-expanded="${open}">${canSee(d) ? "" : LOCK}<span>${DIMS[d].label}${sel.length ? ": " + esc(sel.join(", ")) : ""}</span><span class="caret" aria-hidden="true">${open ? "▴" : "▾"}</span></button>`;
  };
  const schoolBtn = schools.length
    ? `<button type="button" class="fbtn${S.school ? " on" : ""}" data-ftoggle="school" aria-pressed="${S.school}">${schools.map(s => logoHtml(collegeByName(s) || { name: s }, 18)).join("")}<span>My school: ${schools.map(s => esc(shortCollege(s))).join(" or ")}</span></button>`
    : `<button type="button" class="fbtn" data-fopen="school" aria-expanded="${S.openDim === "school"}">${LOCK}<span>My school</span></button>`;
  $("dimBtns").innerHTML = FK.map(dimBtn).join("") + schoolBtn
    + `<button type="button" class="fbtn alt" id="matchMe">People like me</button>`
    + (filt ? `<button type="button" class="btn ghost" id="clear">Clear</button>` : "");
  const od = S.openDim, panel = $("dimPanel");
  panel.hidden = !od;
  if (od === "school") panel.innerHTML = `<p class="locked-note">${LOCK}<span>${unlockLink(S.user ? "Add your college in your profile" : "Sign in and add your college")} to see where your fellow alumni go.</span></p>`;
  else if (od) panel.innerHTML = canSee(od)
    ? `<div class="chips">${DIMS[od].opts.map(o => `<button type="button" class="chip" data-dim="${od}" data-val="${esc(o)}" aria-pressed="${S.sel[od].has(o)}">${esc(o)}</button>`).join("")}</div><p class="hint">Pick one or more. You can combine up to ${MAX_FILTERS} filters.</p>`
    : `<p class="locked-note">${LOCK}<span>${unlockLink(S.user ? "Share your " + DIMS[od].label.toLowerCase() : "Sign in and share yours")} to filter by it. You see the traits you share.</span></p>`;

  // crowd chart + sort
  const before = S.sort;
  if (!S.near && S.sort === "near") S.sort = "count";
  if (!filt && (S.sort === "match" || S.sort === "crowd")) S.sort = S.near && S.source === "live" ? "near" : "count";
  if (S.sort !== before) S.sorted = false;
  const sorts = [...(S.near && S.source === "live" ? [["near", "Nearest"]] : []), ...(filt ? [["match", "Best crowd match"], ["crowd", "Top rated by this crowd"]] : []), ["rating", "Top rated"], ["count", "Most rated"]];
  $("sort").innerHTML = sorts.map(([v, l]) => `<option value="${v}"${v === S.sort ? " selected" : ""}>${l}</option>`).join("");
}

// Home page: your latest ratings, with a way to all of them
function renderMineStrip(){
  const el = $("mineStrip");
  const show = S.tab === "explore" && S.source === "live" && !!S.user && S.myList != null;
  el.hidden = !show;
  if (!show) return;
  const n = S.myList.length, recent = [...S.myList].sort((x, y) => y.when.localeCompare(x.when)).slice(0, 4);
  el.innerHTML = n
    ? `<div class="strip-head"><h2>Your recent ratings</h2><button type="button" class="linkish" data-go="mine">See all ${n} →</button></div>
       <div class="strip-tiles">${recent.map(x => `<button type="button" class="tile" data-go="mine"><b>${esc(x.name)}</b><span class="t-stars">★ ${x.stars.toFixed(1)}</span><small>${esc([x.category, x.city].filter(Boolean).join(" · "))}</small></button>`).join("")}</div>`
    : `<div class="strip-head"><h2>Your ratings</h2></div><p class="hint">You haven't rated anything yet. Tap a star on any place below and it will show up here.</p>`;
}

/* ---------------- Stars: square boxes, left half of a box = half star ---------------- */
function squareStars(value, attr, extra = ""){
  return `<span class="qstars" role="group" aria-label="Rating, half stars allowed">${[1, 2, 3, 4, 5].map(i => {
    const f = value >= i ? 1 : value >= i - .5 ? .5 : 0;
    return `<button type="button" class="qstar${f ? " lit" : ""}" ${attr}="${i}" ${extra} style="--f:${f}" aria-label="${i} star${i > 1 ? "s" : ""}" aria-pressed="${value === i || value === i - .5}">★</button>`;
  }).join("")}</span>`;
}
function starFromClick(e, btn, current){
  const i = +(btn.dataset.qstar || btn.dataset.fstar), box = btn.getBoundingClientRect();
  if (e.detail > 0 && box.width > 0) return (e.clientX - box.left) < box.width / 2 ? i - .5 : i;   // mouse or touch
  return current === i ? i - .5 : i;                                                             // keyboard: press again for a half
}
function rateRowHtml(r){
  const mine = S.mine[r.place_id] || 0, msg = S.cardMsg[r.place_id];
  return `<div class="rate-row"><span class="strip-label">Your rating</span>${squareStars(mine, "data-qstar", `data-place="${esc(r.place_id)}"`)}
    <span class="mine-val">${mine ? mine.toFixed(1) : "Tap to rate · left side of a star = half"}</span>${msg ? `<span class="rate-msg ${msg.kind || ""}">${msg.html}</span>` : ""}</div>`;
}
// One tap saves the rating. Notes, dishes and photos stay untouched; they live in the full form.
async function quickRate(placeId, stars){
  if (!S.user){ S.tab = "signin"; S.authMode = "signin"; render(); setAuthMsg("Sign in to save your rating."); return; }
  const row = S.rows.find(x => x.place_id === placeId), prev = S.mine[placeId] ?? null;
  const item = S.myList?.find(x => x.place_id === placeId);
  if (prev === stars) return;
  const before = row ? { ratings: row.ratings, avg_stars: row.avg_stars } : null;
  S.mine[placeId] = stars; S.cardMsg[placeId] = { html: "Saving…" };
  if (item) item.stars = stars;
  if (row){                                  // show the new numbers right away
    const n = row.ratings || 0, avgNow = +row.avg_stars || 0;
    if (prev == null){ row.ratings = n + 1; row.avg_stars = Math.round((avgNow * n + stars) / (n + 1) * 10) / 10; }
    else if (n > 0) row.avg_stars = Math.round((avgNow * n - prev + stars) / n * 10) / 10;
  }
  renderActive();
  const { error } = await sb.from("reviews").upsert({ place_id: placeId, stars }, { onConflict: "place_id,user_id" });
  if (error){
    if (prev == null) delete S.mine[placeId]; else S.mine[placeId] = prev;
    if (item && prev != null) item.stars = prev;
    if (row && before) Object.assign(row, before);
    S.cardMsg[placeId] = { kind: "err", html: "Couldn't save. Try again." };
    renderActive(); return;
  }
  if (S.tab === "mine") S.exploreStale = true;
  if (S.myList){                                   // keep the home strip and Your ratings in step
    const now = new Date().toISOString();
    if (item) item.when = now;
    else if (row) S.myList.unshift({ place_id: placeId, stars, freq: null, note: "", items: [], photos: [], when: now, name: row.name, category: row.category || "", city: row.city || S.city || "", neighborhood: row.neighborhood || "" });
    renderMineStrip();
  }
  S.cardMsg[placeId] = { kind: "ok", html: profileLine() ? "Saved" : `Saved. <button type="button" class="linkish" data-go="profile">Add your profile</button> so it counts toward crowds.` };
  renderActive();
  // a new rating can unlock the crowd (5 ratings) and changes the chart
  try { S.crowd[placeId] = await api.crowd(placeId); } catch {}
  if (S.open.has(placeId)) await loadChart(placeId);
  renderActive();
}

/* ---------------- Your ratings: a private list of everything you've rated ---------------- */
async function loadMyList(){
  if (!S.user){ S.myList = null; renderMine(); renderMineStrip(); return; }
  S.myLoading = true; renderMine();
  const { data, error } = await sb.from("reviews")
    .select("place_id,stars,freq,note,items,photos,created_at,updated_at,places(name,category,city,neighborhood)")
    .eq("user_id", S.user.id).order("updated_at", { ascending: false }).limit(1000);
  S.myLoading = false;
  if (error){ S.myError = "Couldn't load your ratings. Check your connection and try again."; S.myList = S.myList || []; renderMine(); return; }
  S.myError = "";
  S.myList = (data || []).map(r => ({
    place_id: r.place_id, stars: +r.stars, freq: r.freq, note: r.note || "", items: r.items || [], photos: r.photos || [], when: r.updated_at || r.created_at || "",
    name: r.places?.name || "A place that was removed", category: r.places?.category || "", city: r.places?.city || "", neighborhood: r.places?.neighborhood || "",
  }));
  S.myList.forEach(x => { S.mine[x.place_id] = x.stars; });
  sortMine(); renderMine(); renderMineStrip();
}
function sortMine(){
  const byName = (x, y) => x.name.localeCompare(y.name);
  const by = { new: (x, y) => y.when.localeCompare(x.when), high: (x, y) => y.stars - x.stars || byName(x, y), low: (x, y) => x.stars - y.stars || byName(x, y), name: byName }[S.mySort];
  S.myList?.sort(by);
}
function renderMine(){
  const box = $("mineBody");
  if (!S.user){
    box.innerHTML = `<div class="empty"><h3>Sign in to see your ratings</h3><p>Your ratings are private. Only you can see this list.</p><button type="button" class="btn primary" data-go="signin">Sign in →</button></div>`;
    return;
  }
  if (S.myList == null){ box.innerHTML = `<div class="empty"><p>Loading your ratings…</p></div>`; return; }
  const list = S.myList, n = list.length;
  if (!n){
    box.innerHTML = S.myError ? `<div class="empty"><h3>Something went wrong</h3><p>${esc(S.myError)}</p></div>`
      : `<div class="empty"><h3>No ratings yet</h3><p>Tap a star on any place in Explore and it will show up here.</p><button type="button" class="btn primary" data-go="explore">Explore places →</button></div>`;
    return;
  }
  const mean = list.reduce((s, x) => s + x.stars, 0) / n;
  const dist = list.reduce((d, x) => (d[x.stars] = (d[x.stars] || 0) + 1, d), {});
  const cats = Object.entries(list.reduce((d, x) => { const c = x.category || "Other"; d[c] = (d[c] || 0) + 1; return d; }, {})).sort((x, y) => y[1] - x[1]);
  const sorts = [["new", "Newest first"], ["high", "Highest rated"], ["low", "Lowest rated"], ["name", "Name"]];
  const head = `<div class="form">
      <div><h2>Your ratings</h2><p class="who">Only you can see this list.</p></div>
      <div class="mine-stats">
        <div><div class="mine-big">${n}</div><div class="mono mine-cap">place${n === 1 ? "" : "s"} rated</div></div>
        <div class="hist-block"><div class="hist-head"><b>Your stars</b><span>★ ${mean.toFixed(1)} average</span></div>${histBars(dist, "", v => `${v} rating${v === 1 ? "" : "s"}`)}</div>
      </div>
      <div class="chips">${cats.map(([c, k]) => `<span class="tagchip">${esc(c)} · ${k}</span>`).join("")}</div>
      <div class="controls"><label for="mineSort">Sort<select id="mineSort">${sorts.map(([v, l]) => `<option value="${v}"${v === S.mySort ? " selected" : ""}>${l}</option>`).join("")}</select></label></div>
      ${S.myError ? `<p class="msg err">${esc(S.myError)}</p>` : ""}
    </div>`;
  const cards = list.map(x => {
    const when = x.when ? new Date(x.when).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
    const where = [x.category, x.neighborhood, x.city].filter(Boolean).join(" · ");
    const confirm = S.myConfirm === x.place_id;
    return `<article class="card">
      <div class="card-head">
        <div style="min-width:0"><h3>${esc(x.name)}</h3><div class="meta">${esc(where)}</div></div>
        <div class="mono mine-date">${esc(when)}</div>
      </div>
      ${rateRowHtml(x)}
      ${x.note ? `<p class="mine-note">${esc(x.note)}</p>` : ""}
      ${x.items.length ? `<div class="post-dishes">${x.items.map(it => `<span>${esc(it.name)} ★${+it.stars}</span>`).join("")}</div>` : ""}
      ${x.photos.length ? `<div class="post-photos">${x.photos.filter(p => /^[0-9a-f-]{36}\.jpg$/.test(p)).map(p => `<a href="${photoUrl(p)}" target="_blank" rel="noopener"><img src="${photoUrl(p)}" alt="Your photo" loading="lazy"></a>`).join("")}</div>` : ""}
      <div class="card-foot">${confirm
        ? `<span class="rate-msg">Remove your rating${x.note || x.items.length || x.photos.length ? ", note, dishes and photos" : ""} for this place?</span>
           <span><button type="button" class="btn danger-btn" data-myremove-yes="${esc(x.place_id)}">Yes, remove</button> <button type="button" class="btn ghost" data-mykeep="1">Keep it</button></span>`
        : `<button type="button" class="btn ghost" data-myedit="${esc(x.place_id)}">Add note, dishes or photos →</button>
           <button type="button" class="btn ghost" data-myremove="${esc(x.place_id)}">Remove</button>`}</div>
    </article>`;
  }).join("");
  box.innerHTML = head + `<div class="list">${cards}</div>`;
}
async function removeMyRating(placeId){
  const item = S.myList?.find(x => x.place_id === placeId);
  if (!item || !S.user) return;
  S.cardMsg[placeId] = { html: "Removing…" }; renderMine();
  const { error } = await sb.from("reviews").delete().eq("place_id", placeId).eq("user_id", S.user.id);
  S.myConfirm = null;
  if (error){ S.cardMsg[placeId] = { kind: "err", html: "Couldn't remove it. Try again." }; renderMine(); return; }
  if (item.photos.length) sb.storage.from("review-photos").remove(item.photos).catch(() => {});   // delete its photos too
  S.myList = S.myList.filter(x => x.place_id !== placeId);
  delete S.mine[placeId]; delete S.cardMsg[placeId]; S.exploreStale = true;
  renderMine();
}

/* ---------------- Rating chart: how ratings spread from ½ to 5 stars ---------------- */
const STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
function histBars(dist, cls, describe){
  const d = {}; for (const [k, v] of Object.entries(dist || {})) d[Number(k)] = +v;
  const vals = STEPS.map(s => d[s] || 0), max = Math.max(...vals, 1e-9);
  const label = STEPS.map((s, i) => vals[i] ? `${s} stars: ${describe(vals[i])}` : "").filter(Boolean).join(", ");
  return `<div class="hist ${cls}" role="img" aria-label="${esc(label)}">${
    vals.map((v, i) => `<span class="${v ? "" : "zero"}" style="height:${v ? Math.max(8, Math.round(v / max * 100)) : 3}%" title="${STEPS[i]} ★ · ${esc(describe(v))}"></span>`).join("")}</div>
    <div class="hist-axis"><span>½</span><span>★★★★★</span></div>`;
}
function chartHtml(placeId){
  const c = S.charts[placeId];
  if (!c || !c.ratings) return "";
  const n = c.ratings, filt = filterCount() > 0;
  const everyone = `<div class="hist-block"><div class="hist-head"><b>Everyone</b><span>★ ${(+c.avg).toFixed(1)} · ${n} rating${n === 1 ? "" : "s"}</span></div>${histBars(c.dist, "", v => `${v} rating${v === 1 ? "" : "s"} (${Math.round(v / n * 100)}%)`)}</div>`;
  const crowd = !filt ? "" : c.crowd
    ? `<div class="hist-block"><div class="hist-head"><b>Your crowd</b><span>★ ${(+c.crowd.avg).toFixed(1)}</span></div>${histBars(c.crowd.dist, "crowd", v => `about ${Math.round(v * 100)}%`)}</div>`
    : `<div class="hist-block"><div class="hist-head"><b>Your crowd</b><span>too few ratings to chart</span></div></div>`;
  return `<div class="notes"><span class="strip-label">Ratings</span><div class="hist-row">${everyone}${crowd}</div></div>`;
}

/* ---------------- Place card pieces ---------------- */
// Image slot: a letter tile for now (a real photo can replace it later)
const TILE = { Bar: "t-blue", Restaurant: "t-red", "Coffee shop": "t-yellow", "Yoga studio": "t-green", Gym: "t-navy", Club: "t-blue2", Salon: "t-red2" };
function tileHtml(r){
  const letter = (r.name || "?").replace(/^the\s+/i, "").trim().charAt(0).toUpperCase() || "?";
  return `<span class="ptile ${TILE[r.category] || "t-grey"}" aria-hidden="true">${esc(letter)}</span>`;
}
// Rating line: the number, gold stars filled to the average, and how many ratings it rests on
function scoreHtml(avgStars, n){
  if (avgStars == null || !n) return `<div class="score none"><span class="starbar" style="--pct:0%" aria-hidden="true">★★★★★</span><span class="score-count">No ratings yet</span></div>`;
  const v = +avgStars, word = `${n} rating${n === 1 ? "" : "s"}`;
  return `<div class="score" role="img" aria-label="${v.toFixed(1)} out of 5 stars from ${word}"><span class="score-num">${v.toFixed(1)}</span><span class="starbar" style="--pct:${Math.round(v / 5 * 100)}%">★★★★★</span><span class="score-count">${word}</span></div>`;
}
// With a crowd filter on: what your crowd thinks of this place
function crowdPill(r){
  const st = r.match_status;
  if (st === "none" || st === "insufficient") return "";
  if (st === "ok") return `<div class="crowd-pill ok"><b>★ ${(+r.crowd_avg_stars).toFixed(1)}</b> from your crowd · ~${Math.round((r.match_share || 0) * 100)}% of raters</div>`;
  return `<div class="crowd-pill">${st === "few" ? `Fewer than ${K} raters from your crowd` : "Nobody from your crowd has rated this yet"}</div>`;
}
// Who goes there, on the card: an age bar graph, a pink and blue gender bar, and an "Alumni here" list that opens
const pctOf = s => Math.round(s * 100);
// Alumni rows read better with the short name (LSU) and logo, which need the college list: fetch it once, then redraw
let collegeAsked = false;
function wantColleges(){ if (collegeData || collegeAsked) return; collegeAsked = true; loadColleges().then(renderList).catch(() => {}); }

// Age: one bar per age group, tallest = biggest group. Groups under the privacy minimum show as an empty stub.
function ageHtml(c){
  const parts = c.dims?.age_band || [], sel = S.sel.age_band, opts = DIMS.age_band.opts;
  const share = l => +(parts.find(p => p.label === l)?.share || 0);
  const max = Math.max(...opts.map(l => share(l)));
  if (!max) return `<div class="gbox"><span class="strip-label">Age</span><p class="glance-note">Too few in any one age group to show</p></div>`;
  const said = opts.filter(l => share(l)).map(l => `${l} about ${pctOf(share(l))}%`).join(", ");
  return `<div class="gbox"><span class="strip-label">Age</span>
    <div class="agebars${sel.size ? " dim" : ""}" role="img" aria-label="Age of raters: ${esc(said)}">${opts.map(l => {
      const s = share(l);
      return `<span class="agecol${sel.has(l) ? " on" : ""}${s ? "" : " none"}" title="${esc(l)}${s ? " · about " + pctOf(s) + "%" : " · too few to show"}"><em>${s ? "~" + pctOf(s) + "%" : ""}</em><i style="height:${s ? Math.max(4, Math.round(s / max * 46)) : 2}px"></i></span>`;
    }).join("")}</div>
    <div class="agelabs" aria-hidden="true">${opts.map(l => `<small class="${sel.has(l) ? "on" : ""}">${esc(l)}</small>`).join("")}</div></div>`;
}
// Gender: one bar split pink (women) and blue (men); anything else or not shared stays grey
function genderHtml(c){
  const parts = c.dims?.gender || [], sel = S.sel.gender;
  const share = l => +(parts.find(p => p.label === l)?.share || 0);
  const w = share("Woman"), m = share("Man"), nb = share("Non-binary"), rest = Math.max(0, 1 - w - m);
  if (!w && !m) return `<div class="gbox gender"><span class="strip-label">Gender</span><p class="glance-note">Too few to show</p></div>`;
  const seg = (cls, s, l) => s ? `<span class="${cls}${sel.has(l) ? " on" : ""}" style="flex:${Math.round(s * 100)}"></span>` : "";
  const leg = (cls, word, s, l) => `<li class="${sel.has(l) ? "on" : ""}"><i class="${cls}"></i>${word} <b>${s ? "~" + pctOf(s) + "%" : "too few"}</b></li>`;
  return `<div class="gbox gender"><span class="strip-label">Gender</span>
    <div class="genbar${sel.size ? " dim" : ""}" role="img" aria-label="Gender of raters: women ${w ? "about " + pctOf(w) + "%" : "too few to show"}, men ${m ? "about " + pctOf(m) + "%" : "too few to show"}">${seg("g-w", w, "Woman")}${seg("g-m", m, "Man")}${rest > 0.004 ? `<span class="g-o" style="flex:${Math.round(rest * 100)}"></span>` : ""}</div>
    <ul class="genlegend">${leg("g-w", "Women", w, "Woman")}${leg("g-m", "Men", m, "Man")}${nb ? leg("g-o", "Non-binary", nb, "Non-binary") : ""}</ul></div>`;
}
// Alumni here: closed, it names the top school (or yours when "My school" is on); tap to open the full list
function alumniHtml(r, c){
  const cols = c.dims?.college || [], id = r.place_id;
  if (!cols.length) return `<div class="alum"><div class="alum-head"><span class="strip-label">Alumni here</span><span class="alum-sum muted">No school has ${K} raters here yet</span></div></div>`;
  wantColleges();
  const open = S.alum.has(id), mine = S.school ? mySchools() : [];
  const one = x => `${logoHtml(collegeByName(x.label) || { name: x.label }, 20)}<b title="${esc(x.label)}">${esc(shortCollege(x.label))}</b><span class="apct">~${pctOf(x.share)}%</span>`;
  let sum, shown = 1;
  if (mine.length){
    const hit = cols.filter(x => mine.some(s => norm(s) === norm(x.label)));
    shown = hit.length;
    sum = hit.length ? hit.map(one).join("") : `<b>${esc(mine.map(shortCollege).join(" or "))}</b><span class="apct">too few to show</span>`;
  } else sum = one(cols[0]);
  const more = cols.length - shown;
  return `<div class="alum">
    <button type="button" class="alum-head${mine.length ? " on" : ""}" data-alum="${esc(id)}" aria-expanded="${open}">
      <span class="strip-label">Alumni here</span>
      <span class="alum-sum">${sum}${more > 0 ? `<small>+${more} more</small>` : ""}</span>
      <span class="caret" aria-hidden="true">${open ? "▴" : "▾"}</span>
    </button>
    ${open ? `<div class="alum-body"><ol class="college-list">${cols.map(x => {
      const pct = pctOf(x.share), info = collegeByName(x.label) || { name: x.label };
      return `<li>${logoHtml(info, 22)}<span class="cl-name" title="${esc(x.label)}">${esc(shortCollege(x.label))}</span><span class="cl-bar"><i style="width:${Math.min(100, pct)}%"></i></span><span class="pct">~${pct}%</span></li>`;
    }).join("")}</ol><p class="hint">Share of raters who went to each school. Only schools with ${K} or more raters are listed. Grad degrees count for both schools, so this can add up to more than 100%.</p></div>` : ""}</div>`;
}
function glanceHtml(r){
  const age = canSee("age_band"), gen = canSee("gender"), alum = canSee("school");
  if (!age && !gen && !alum) return "";
  if (!r.ratings) return "";
  if (r.ratings < K) return `<p class="glance-note">Needs ${K} ratings to show who goes there. It has ${r.ratings}.</p>`;
  const c = S.crowd[r.place_id];
  if (!c) return `<p class="glance-note">Loading who goes there…</p>`;
  if (c.hidden) return `<p class="glance-note">Needs ${K} ratings to show who goes there.</p>`;
  return `<div class="glance"><span class="strip-label">Who goes there</span>
    ${age || gen ? `<div class="glance-grid${age && gen ? "" : " one"}">${age ? ageHtml(c) : ""}${gen ? genderHtml(c) : ""}</div>` : ""}
    ${alum ? alumniHtml(r, c) : ""}</div>`;
}

function renderList(){
  const filt = filterCount() > 0;
  const catWord = S.cat === "All" ? "places" : (S.cat === "Coffee shop" ? "coffee shops" : S.cat.toLowerCase() + "s");
  const key = { near: r => -(r.distance_m ?? 1e12), match: r => filt ? (r.match_share ?? -1) : r.ratings, crowd: r => r.crowd_avg_stars ?? (filt ? -1 : r.avg_stars ?? -1), rating: r => r.avg_stars ?? -1, count: r => r.ratings }[S.sort];
  // sort once per search or sort change, so a card doesn't jump when you rate it
  if (!S.sorted){ S.rows.sort((a, b) => key(b) - key(a) || b.ratings - a.ratings || a.name.localeCompare(b.name)); S.sorted = true; }
  const rows = S.rows;
  const word = rows.length === 1 ? catWord.replace(/s$/, "") : catWord;
  $("rTitle").textContent = !S.city ? "Places"
    : S.query.trim() ? `${rows.length}${rows.length === 60 ? "+" : ""} ${rows.length === 1 ? "match" : "matches"} in ${S.city}`
    : S.near && S.source === "live" ? `${rows.length} ${word} near you`
    : S.source === "live" ? `${rows.length} rated ${word} in ${S.city}` : `${rows.length} ${word} in ${S.city}`;
  const f = currentFilters();
  const active = Object.entries(f).flatMap(([d, v]) => d === "school" ? [v.map(shortCollege).join(" or ") + " alumni"] : v);
  $("summary").textContent = S.note || (active.length ? `Who goes there: ${active.join(" · ")}` : "Everyone. Use “Who goes there” to see where your crowd goes.");

  if (S.error){ $("list").innerHTML = `<div class="empty"><h3>Something went wrong</h3><p>${esc(S.error)}</p></div>`; return; }
  if (S.loading && !rows.length){ $("list").innerHTML = `<div class="empty"><p>Loading…</p></div>`; return; }
  if (!S.city){
    $("list").innerHTML = `<div class="empty"><h3>No places yet</h3><p>${S.source === "live" ? "Be the first: rate a place you know and it will show up here." : ""}</p>${S.source === "live" ? `<button type="button" class="btn primary" data-go="rate">Rate a place →</button>` : ""}</div>`;
    return;
  }
  if (!rows.length && S.near && S.source === "live" && !S.query.trim()){
    $("list").innerHTML = `<div class="empty"><h3>Nothing listed near you yet</h3><p>Sayso covers Baton Rouge, New Orleans, St. Petersburg, Tampa and New York. Pick a city, or rate a place near you to add it.</p><button type="button" class="btn primary" data-go="rate">Rate a place →</button></div>`;
    return;
  }
  if (!rows.length){
    $("list").innerHTML = S.query.trim()
      ? `<div class="empty"><h3>No matches</h3><p>Nothing called “${esc(S.query.trim())}” in ${esc(S.city)}${S.cat === "All" ? "" : " under " + esc(catWord)}.</p></div>`
      : S.source === "live"
        ? `<div class="empty"><h3>No ratings in ${esc(S.city)} yet</h3><p>Search for any ${S.cat === "All" ? "business" : esc(S.cat.toLowerCase())} with “Find a place,” or be the first to rate one.</p><button type="button" class="btn primary" data-go="rate">Rate a place →</button></div>`
        : `<div class="empty"><h3>Nothing here yet</h3><p>No ${esc(catWord)} in ${esc(S.city)} so far.</p></div>`;
    return;
  }

  const notice = CARD_DIMS.some(canSee) ? "" : `<div class="notice">${LOCK}<span>${unlockLink(S.user ? "Answer a few profile questions" : "Sign in and answer a few questions")} to see who goes to each place. You see the traits you share.</span></div>`;
  $("list").innerHTML = notice + rows.map(r => {
    const open = S.open.has(r.place_id);
    const posts = S.posts[r.place_id] || [], dishes = S.dishes[r.place_id] || [];
    const where = [r.category, r.neighborhood, r.distance_m != null ? fmtDist(r.distance_m) : ""].filter(Boolean).join(" · ");
    return `<article class="card">
      <div class="card-head">
        ${tileHtml(r)}
        <div class="card-main">
          <div class="meta">${esc(where)}</div>
          <h3>${esc(r.name)}</h3>
          ${scoreHtml(r.avg_stars, r.ratings)}
          ${crowdPill(r)}
        </div>
      </div>
      ${glanceHtml(r)}
      ${S.source === "live" ? rateRowHtml(r) : ""}
      ${open ? `<div class="detail">${chartHtml(r.place_id)}
        ${lockedSummary()}
        ${dishes.length ? `<div class="notes"><span class="strip-label">Top dishes</span><ol class="top-dishes">${dishes.map((d, i) => `<li><span class="rk">${i + 1}</span><span><b>${esc(d.dish)}</b> <span class="st">★ ${(+d.avg_stars).toFixed(1)}</span></span><small>${d.orders} order${d.orders === 1 ? "" : "s"}</small></li>`).join("")}</ol></div>` : ""}
        ${posts.length ? `<div class="notes"><span class="strip-label">Recent posts</span>${posts.map(x => `<div class="post">
            <div><span class="nst">★ ${+x.stars}</span><small class="meta">${esc(FREQ[x.freq] || "")}${x.posted_on ? " · " + esc(x.posted_on) : ""}</small></div>
            ${x.note ? `<p>${esc(x.note)}</p>` : ""}
            ${(x.items || []).length ? `<div class="post-dishes">${x.items.map(it => `<span>${esc(it.name)} ★${+it.stars}</span>`).join("")}</div>` : ""}
            ${(x.photos || []).length ? `<div class="post-photos">${x.photos.filter(p => /^[0-9a-f-]{36}\.jpg$/.test(p)).map(p => `<a href="${photoUrl(p)}" target="_blank" rel="noopener"><img src="${photoUrl(p)}" alt="Photo from a rating" loading="lazy"></a>`).join("")}</div>` : ""}
          </div>`).join("")}</div>` : ""}</div>` : ""}
      <div class="card-foot"><button type="button" class="btn ghost" data-open="${esc(r.place_id)}" aria-expanded="${open}">${open ? "Hide details" : "See details →"}</button>
        ${S.source === "live" ? `<button type="button" class="btn" data-rate="${esc(r.place_id)}">Add note, dishes or photos</button>` : ""}</div>
    </article>`;
  }).join("");
}

function renderChrome(){
  for (const t of ["explore","rate","mine","profile","about","signin"]){
    $("view-" + t).hidden = S.tab !== t;
    document.querySelectorAll(`[data-tab="${t}"]`).forEach(tb => tb.setAttribute("aria-selected", S.tab === t));
  }
  $("hero").hidden = !!S.user || S.tab !== "explore";          // the pitch is for visitors; members go straight to places
  const b = $("banner");
  b.hidden = S.source !== "sample" || S.tab !== "explore";
  b.innerHTML = `<span class="tag mono">Demo</span><span>Invented places and people, with every filter unlocked so you can try them.</span> <button type="button" data-src="live">Back to real places</button>`;
  $("authBtn").textContent = S.user ? "Sign out" : "Sign in";
  // Sample data switch on the Places page: filled when the demo is on
  const demo = $("demoToggle");
  demo.dataset.src = S.source === "sample" ? "live" : "sample";
  demo.setAttribute("aria-pressed", String(S.source === "sample"));
  if (S.tab === "signin") renderAuth();
  renderMineStrip();
}

/* ---------------- Rate ---------------- */
let placeTimer, qTimer, rateSeq = 0;
async function prepareRate(){
  try { S.rateCities = await liveCities(); } catch { S.rateCities = []; }
  if (!S.rateCities.includes(S.rateCity)){
    const home = S.rateCities.find(c => c === S.profile?.home_city);
    S.rateCity = (S.source === "live" && S.rateCities.includes(S.city)) ? S.city : home || S.rateCities[0] || null;
  }
  renderRate();
}
async function searchRatePlaces(){
  const q = $("rSearch").value.trim(), seq = ++rateSeq;
  if (!S.rateCity || q.length < 2){ S.rateResults = []; renderRate(); return; }
  const { data } = await sb.from("places").select("id,name,category,neighborhood,address")
    .eq("city", S.rateCity).eq("status", "open").ilike("name", `%${q}%`).order("name").limit(20);
  if (seq === rateSeq){ S.rateResults = data || []; renderRate(); }
}
function profileLine(){ const p = S.profile || {}; return [ageBandOf(p.birth_date) || p.age_band, p.gender, p.education].filter(Boolean).join(" · "); }
function renderDishes(){
  $("dishRows").innerHTML = S.items.map((it, i) => `<div class="dish">
      <input type="text" list="dishList" maxlength="80" placeholder="e.g. Shrimp po-boy" data-dish-name="${i}" value="${esc(it.name)}" aria-label="Dish ${i + 1}">
      <div class="mini-stars" role="group" aria-label="Stars for dish ${i + 1}">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-dish-star="${i}" data-v="${v}" class="${v <= it.stars ? "lit" : ""}" aria-label="${v} star${v > 1 ? "s" : ""}" aria-pressed="${v === it.stars}">★</button>`).join("")}</div>
      <button type="button" class="x" data-dish-remove="${i}" aria-label="Remove dish ${i + 1}">✕</button>
    </div>`).join("");
  $("addDish").hidden = S.items.length >= 10;
}
function renderPhotos(){
  $("photoRow").innerHTML = S.photos.map((p, i) => `<div class="thumb"><img src="${p.path ? photoUrl(p.path) : p.url}" alt="Your photo ${i + 1}"><button type="button" class="x" data-photo-remove="${i}" aria-label="Remove photo ${i + 1}">✕</button></div>`).join("")
    + (S.photos.length < MAX_PHOTOS ? `<button type="button" class="add-photo" id="addPhoto">+ Add photo</button>` : "");
}
function resetRateExtras(){
  S.photos.forEach(p => p.url && URL.revokeObjectURL(p.url));
  S.items = []; S.photos = []; S.removedPhotos = []; S.stars = 0;
  $("rNote").value = ""; $("rFreq").value = ""; $("rateMsg").textContent = ""; $("dishList").innerHTML = "";
}
// If you've rated this place before, load that rating so posting again edits it.
async function loadMyReview(placeId){
  resetRateExtras(); renderRate();
  if (!placeId) return;
  if (ORDER_CATS.includes(S.ratePick?.category)){
    sb.rpc("place_dishes", { p_place_id: placeId, p_limit: 20 }).then(({ data }) => {
      $("dishList").innerHTML = (data || []).map(d => `<option value="${esc(d.dish)}">`).join("");
    });
  }
  if (!S.user) return;
  const { data } = await sb.from("reviews").select("stars,freq,note,items,photos").eq("place_id", placeId).eq("user_id", S.user.id).maybeSingle();
  if (!data || S.ratePick?.id !== placeId) return;
  S.stars = +data.stars;
  $("rFreq").value = data.freq || ""; $("rNote").value = data.note || "";
  S.items = (data.items || []).map(i => ({ name: i.name, stars: i.stars }));
  S.photos = (data.photos || []).map(path => ({ path }));
  $("rateMsg").className = "msg"; $("rateMsg").textContent = "You've rated this place before. Posting again updates that rating.";
  renderRate();
}
function renderRate(){
  $("rCity").innerHTML = S.rateCities.map(c => `<option${c === S.rateCity ? " selected" : ""}>${esc(c)}</option>`).join("");
  const pick = S.ratePick, q = $("rSearch").value.trim();
  $("rPicked").hidden = !pick;
  if (pick) $("rPicked").innerHTML = (pick === "new"
      ? `<div><b>New place</b><small>Fill in the details below</small></div>`
      : `<div><b>${esc(pick.name)}</b><small>${esc(pick.category)}${pick.neighborhood ? " · " + esc(pick.neighborhood) : ""}</small></div>`)
    + `<button type="button" class="btn ghost" id="rChange">Change</button>`;
  $("rSearch").disabled = !!pick;
  $("rResults").hidden = !!pick || q.length < 2;
  if (!$("rResults").hidden){
    $("rResults").innerHTML = S.rateResults.map(p => `<button type="button" data-pick="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(p.category)}${p.neighborhood ? " · " + esc(p.neighborhood) : ""}${p.address ? " · " + esc(p.address) : ""}</small></button>`).join("")
      + (S.rateResults.length ? "" : `<p>No match in ${esc(S.rateCity || "this city")} yet.</p>`)
      + `<button type="button" class="add" data-pick="__new">+ Can't find it? Add “${esc(q)}”</button>`;
  }
  $("newPlace").hidden = pick !== "new";
  const cat = pick === "new" ? $("npCat").value : pick?.category;
  $("orderBox").hidden = !ORDER_CATS.includes(cat);
  if (!$("orderBox").hidden) renderDishes();
  renderPhotos();
  $("stars").innerHTML = squareStars(S.stars || 0, "data-fstar") + `<span class="mine-val">${S.stars ? S.stars.toFixed(1) : "Left side of a star = half"}</span>`;
  const line = profileLine();
  $("snap").innerHTML = !S.user ? `You need to sign in to post. <button type="button" class="btn ghost" data-go="signin" style="padding:0">Sign in →</button>`
    : line ? `This rating will count toward crowds as: <b>${esc(line)}</b>. <button type="button" class="btn ghost" data-go="profile" style="padding:0">Edit →</button>`
    : `You haven't filled in your profile, so this rating will show as “Not shared” everywhere. <button type="button" class="btn ghost" data-go="profile" style="padding:0">Fill it in →</button>`;
  $("rSubmit").disabled = !S.user;
}

/* ---------------- Profile ---------------- */
/* ---------------- 60-day answer lock (the database enforces this too) ----------------
   Setting or changing an answer locks it for 60 days. Removing is always allowed,
   but a removed answer can't be added back for 60 days. */
const LOCK_DAYS = 60;
const TRAIT_KEY = { college: "school", grad: "grad_school" };
const TRAIT_LABEL = { birth_date: "Birthday", gender: "Gender", education: "Education", school: "College", grad_school: "Grad school", home_city: "Where you live", born_city: "Where you were born" };
const PROFILE_FIELDS = ["birth_date", "gender", "education", "school", "grad_school", "home_city", "born_city"];
const ELSEWHERE = "Somewhere else";
const isoDate = d => d.toISOString().slice(0, 10);
const yearsSince = iso => { const b = new Date(iso + "T00:00:00"), n = new Date(); let y = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) y--; return y; };
function ageBandOf(iso){ if (!iso) return null; const y = yearsSince(iso); return y < 25 ? "18-24" : y < 35 ? "25-34" : y < 45 ? "35-44" : y < 55 ? "45-54" : y < 65 ? "55-64" : "65+"; }
// a dropdown that respects the 60-day lock: locked answers can be kept or removed; removed ones wait
function lockedSelect(field, id, label, options, value, emptyLabel = "Prefer not to say"){
  const until = lockUntil(field);
  let opts, note = "", disabled = false;
  if (until && value){ opts = `<option value="">${esc(emptyLabel)} (remove)</option><option selected>${esc(value)}</option>`; note = `Locked until ${fmtDate(until)}. You can still remove it.`; }
  else if (until){ opts = `<option value="">${esc(emptyLabel)}</option>`; disabled = true; note = `You can add this again on ${fmtDate(until)}.`; }
  else opts = `<option value="">${esc(emptyLabel)}</option>` + options.map(o => `<option${value === o ? " selected" : ""}>${esc(o)}</option>`).join("");
  return `<label class="field"><span>${esc(label)}</span><select id="${id}"${disabled ? " disabled" : ""}>${opts}</select>${note ? `<small class="lock-note">${LOCK}<span>${esc(note)}</span></small>` : ""}</label>`;
}
function birthdayField(p){
  const v = p.birth_date || "", until = lockUntil("birth_date");
  const max = isoDate(new Date(new Date().setFullYear(new Date().getFullYear() - 18)));
  let control, note;
  if (S.removeBirthday){ control = `<input type="date" id="p_birth" value="" disabled>`; note = `Your birthday will be removed when you save. <button type="button" class="linkish" data-birthday="undo">Undo</button>`; }
  else if (until && v){ control = `<input type="date" id="p_birth" value="${esc(v)}" disabled>`; note = `${LOCK} Locked until ${esc(fmtDate(until))}. <button type="button" class="linkish" data-birthday="remove">Remove</button>`; }
  else if (until){ control = `<input type="date" id="p_birth" value="" disabled>`; note = `${LOCK} You can add your birthday again on ${esc(fmtDate(until))}.`; }
  else {
    control = `<input type="date" id="p_birth" value="${esc(v)}" min="1900-01-01" max="${max}">`;
    note = v ? `Others only see your age range (${esc(ageBandOf(v))}).` : p.age_band ? `Add your birthday so your age range (${esc(p.age_band)}) stays up to date.` : "Others only ever see an age range, never your birthday.";
  }
  return `<div class="field"><label for="p_birth">Birthday</label>${control}<small class="lock-note"><span>${note}</span></small></div>`;
}
function lockUntil(field){
  const t = S.profile?.trait_changed_at?.[field]; if (!t) return null;
  const until = new Date(new Date(t).getTime() + LOCK_DAYS * 864e5);
  return until > new Date() ? until : null;
}
const fmtDate = d => d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
// pop-up warning before answers lock; "Lock and save" re-submits the profile with the lock confirmed
function openLockDialog(fields, next){
  const d = $("lockDialog");
  $("lockUntilDate").textContent = fmtDate(new Date(Date.now() + LOCK_DAYS * 864e5));
  $("lockList").innerHTML = fields.map(f => {
    const v = next[f], shown = (f === "school" || f === "grad_school") ? shortCollege(v) : f === "birth_date" ? fmtDate(new Date(v + "T00:00:00")) : v;
    return `<li><b>${esc(shown)}</b><span>${esc(TRAIT_LABEL[f])}</span></li>`;
  }).join("");
  if (typeof d.showModal !== "function"){            // very old browsers
    if (window.confirm(`These answers will lock for ${LOCK_DAYS} days. Save?`)){ S.lockConfirmed = true; $("profileForm").requestSubmit(); }
    return;
  }
  d.returnValue = "";
  d.showModal();
  $("lockConfirmBtn").focus();
}
$("lockDialog").addEventListener("close", () => {
  if ($("lockDialog").returnValue === "confirm"){ S.lockConfirmed = true; $("profileForm").requestSubmit(); }
});
function fillProfileForm(){
  const p = S.profile || {};
  $("pFields").innerHTML = birthdayField(p)
    + lockedSelect("gender", "p_gender", "Gender", DIMS.gender.opts, p.gender || "")
    + lockedSelect("education", "p_education", "Education", DIMS.education.opts, p.education || "");
  const places = [...(liveCityCache || []), ELSEWHERE];
  const withSaved = v => (v && !places.includes(v) ? [...places, v] : places);
  $("pPlaces").innerHTML = lockedSelect("home_city", "pCity", "Where you live now", withSaved(p.home_city), p.home_city || "")
    + lockedSelect("born_city", "pBorn", "Where you were born", withSaved(p.born_city), p.born_city || "");
  S.college = p.school || ""; S.grad = p.grad_school || ""; $("pCollegeSearch").value = ""; $("pGradSearch").value = "";
  renderCollege();
  if ((S.college || S.grad) && !collegeData) loadColleges().then(renderCollege).catch(() => {});
}

/* ---------------- Colleges (U.S. Dept. of Education list, loaded on demand) ---------------- */
let collegeData = null, collegePromise = null;
function loadColleges(){
  return collegePromise ||= fetch("data/colleges.json?v=2024.4").then(r => { if (!r.ok) throw new Error("college list"); return r.json(); })
    .then(d => (collegeData = d.rows.map(([name, city, st, domain, aka, size, logo]) => {
      const key = norm(name + " " + aka);
      // initials of the main name, e.g. "University of North Carolina at Chapel Hill" -> "unc"
      const acr = name.split(/ at |-| \(/)[0].split(/\s+/).filter(w => w && !/^(of|and|the|at|in|for|&)$/i.test(w)).map(w => w[0]).join("").toLowerCase();
      const words = key.split(/[\s\-·,()&/.]+/).filter(Boolean);
      if (acr.length >= 2) words.push(acr);
      return { name, city, st, domain, aka, size: size || 0, logo: logo || 0, key, words, acr,
               akas: norm(aka).split(" · ").map(a => a.trim()).filter(Boolean) };
    })))
    .catch(e => { collegePromise = null; throw e; });
}
const exactCollege = name => collegeData?.find(c => c.name === name) || null;
// "LSU", "ole miss", "unc" -> the real college (biggest school with that nickname or initials)
function resolveNickname(name){
  if (!name || !collegeData) return null;
  const n = norm(name);
  const hits = collegeData.filter(c => norm(c.name) === n || c.akas.includes(n) || c.acr === n);
  return hits.length ? hits.sort((a, b) => b.size - a.size)[0] : null;
}
function collegeByName(name){ return exactCollege(name) || resolveNickname(name); }
const officialCollege = name => collegeByName(name)?.name || name;   // what gets saved
// short nickname to show next to a college, e.g. "LSU" or "Ole Miss"
function nickname(c){
  const parts = (c?.aka || "").split(" · ").map(a => a.trim()).filter(a => a && a.length <= 14 && a !== c.name);
  return parts.find(a => /^[A-Z&]{2,6}$/.test(a)) || parts.sort((a, b) => a.length - b.length)[0] || "";
}
function shortCollege(name){ const c = collegeByName(name); return (c && nickname(c)) || name; }
function logoHtml(c, size = 28){
  const initials = (c?.name || "?").replace(/\(.*\)/, "").split(/[\s-]+/).filter(w => /^[A-Z]/.test(w)).map(w => w[0]).join("").slice(0, 3) || "?";
  // sharp logo hosted on saysoplaces.com when we have one; otherwise the school's small icon via DuckDuckGo
  const src = c?.logo ? `logos/${encodeURIComponent(c.domain)}.png` : c?.domain ? `https://icons.duckduckgo.com/ip3/${encodeURIComponent(c.domain)}.ico` : "";
  return src
    ? `<span class="logo${c.logo ? " hosted" : ""}${c.logo === 2 ? " on-dark" : ""}" style="--s:${size}px"><img src="${src}" alt="" loading="lazy" data-initials="${esc(initials)}"></span>`
    : `<span class="logo" style="--s:${size}px"><b>${esc(initials)}</b></span>`;
}
// small icons (like LSU's 16x16) would blur if stretched, so show those at their real size
document.addEventListener("load", e => {
  const img = e.target;
  if (img?.tagName !== "IMG" || !img.closest?.(".logo")) return;
  const box = img.closest(".logo").clientWidth * 0.72 * (window.devicePixelRatio || 1);
  img.classList.toggle("native", img.naturalWidth > 0 && img.naturalWidth < box);
}, true);
// a logo that fails to load turns into the school's initials
document.addEventListener("error", e => {
  const img = e.target;
  if (img?.tagName === "IMG" && img.dataset.initials !== undefined){ const b = document.createElement("b"); b.textContent = img.dataset.initials; img.replaceWith(b); }
}, true);
function searchColleges(q){
  const n = norm(q); if (n.length < 2 || !collegeData) return [];
  const words = n.split(/[\s\-·,()&/.]+/).filter(Boolean), out = [];
  const score = (c, s) => out.push([s + c.size * 6 - norm(c.name).length / 200, c]);   // bigger schools first on ties
  for (const c of collegeData){
    // every typed word must start a word in the name or nicknames ("unc" shouldn't match "acupuncture")
    if (!words.every(w => c.words.some(cw => cw.startsWith(w)))) continue;
    const nm = norm(c.name);
    let s = 0;
    if (c.akas.includes(n)) s += 100;                                    // exact nickname, e.g. "lsu", "ole miss"
    else if (c.acr === n) s += 60;                                       // exact initials, e.g. "unc"
    if (nm.startsWith(n)) s += 10;
    if (c.akas.some(a => a.startsWith(n))) s += 5;
    score(c, s);
  }
  if (!out.length) for (const c of collegeData) if (c.key.includes(n)) score(c, 0);   // fall back to "contains"
  return out.sort((a, b) => b[0] - a[0]).slice(0, 12).map(x => x[1]);
}
// two school pickers: College (Bachelor's or Graduate) and Grad school (Graduate only)
const PICKERS = { college: { pre: "pCollege", key: "college" }, grad: { pre: "pGrad", key: "grad" } };
const eduValue = () => $("p_education")?.value || "";
function renderSchoolsVisibility(){
  const e = eduValue();
  $("schoolsWrap").hidden = !(e === "Bachelor's" || e === "Graduate");
  $("gradWrap").hidden = e !== "Graduate";
}
function renderPicker(which){
  const { pre, key } = PICKERS[which], val = S[key];
  const c = val ? (collegeByName(val) || { name: val }) : null;
  $(pre + "Picked").hidden = !c;
  const field = TRAIT_KEY[which], until = lockUntil(field), saved = S.profile?.[field] || "";
  if (c) $(pre + "Picked").innerHTML = `<div class="college-row">${logoHtml(c, 36)}<div><b>${esc(c.name)}</b><small>${c.city ? esc(c.city + ", " + c.st) : "Not on the U.S. college list"}${until ? ` · locked until ${esc(fmtDate(until))}` : ""}</small></div></div><button type="button" class="btn ghost" data-clear="${which}">${until ? "Remove" : "Change"}</button>`;
  $(pre + "Search").hidden = !!c;
  // locked: either it was just removed here (offer Undo) or it was removed earlier (can't add back yet)
  const lockedEmpty = !c && until;
  $(pre + "Search").disabled = !!lockedEmpty;
  if (lockedEmpty){
    $(pre + "Search").placeholder = saved ? "Removed. Save to confirm." : `You can add this again on ${fmtDate(until)}`;
    $(pre + "Results").hidden = false;
    $(pre + "Results").innerHTML = saved
      ? `<p>${LOCK} Removing it means you can't add a ${esc(TRAIT_LABEL[field].toLowerCase())} again for ${LOCK_DAYS} days. <button type="button" class="linkish" data-undo="${which}">Undo</button></p>`
      : `<p>${LOCK} You removed this recently, so you can add it again on ${esc(fmtDate(until))}.</p>`;
    return;
  }
  $(pre + "Search").placeholder = which === "grad" ? "Search U.S. schools, e.g. Tulane or LSU Law" : "Search U.S. colleges, e.g. LSU or Tulane";
  const q = $(pre + "Search").value, show = !c && norm(q).length >= 2;
  $(pre + "Results").hidden = !show;
  $(pre + "Search").setAttribute("aria-expanded", String(show));
  if (!show) return;
  if (!collegeData){ $(pre + "Results").innerHTML = `<p>Loading colleges…</p>`; return; }
  const res = searchColleges(q);
  $(pre + "Results").innerHTML = res.map(c => `<button type="button" role="option" data-picker="${which}" data-college="${esc(c.name)}"><span class="college-row">${logoHtml(c)}<span><b>${esc(c.name)}</b><small>${esc(c.city)}, ${esc(c.st)}${nickname(c) ? " · " + esc(nickname(c)) : ""}</small></span></span></button>`).join("")
    + (res.length ? "" : `<p>No U.S. school matches “${esc(q.trim())}”.</p>`)
    + `<button type="button" class="add" data-picker="${which}" data-college="__typed">Not listed? Use “${esc(q.trim())}” as typed (no logo)</button>`;
}
function renderCollege(){ renderPicker("college"); renderPicker("grad"); renderSchoolsVisibility(); }
const mySchools = () => [S.profile?.school, S.profile?.grad_school].filter(Boolean);
function renderProfile(){
  $("pSave").disabled = !S.user;
  if (!S.user){ $("pMsg").className = "msg"; $("pMsg").innerHTML = `Sign in to save your profile. <button type="button" class="btn ghost" data-go="signin" style="padding:0">Sign in →</button>`; }
  $("deleteBox").hidden = !S.user;
  $("pWho").hidden = !S.user;
  if (S.user) $("pWho").textContent = S.user.email ? `Signed in as ${S.user.email}` : S.user.phone ? `Signed in with the mobile number ending in ${String(S.user.phone).slice(-4)}` : "Signed in";
}
async function loadProfile(){
  if (!S.user){ S.profile = null; fillProfileForm(); return; }
  const { data } = await sb.from("profiles").select("*").eq("user_id", S.user.id).maybeSingle();
  S.profile = data || null; fillProfileForm();
}

/* ---------------- Render + events ---------------- */
function render(){
  renderChrome();
  if (S.tab === "explore"){ renderFilters(); renderList(); }
  if (S.tab === "rate") renderRate();
  if (S.tab === "profile") renderProfile();
  if (S.tab === "mine") renderMine();
}
const renderActive = () => { if (S.tab === "mine") renderMine(); else renderList(); };
async function refreshExplore(){ S.crowd = {}; S.posts = {}; S.dishes = {}; await loadCities(); renderFilters(); await runSearch(); }

document.addEventListener("click", async e => {
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.qstar){ quickRate(t.dataset.place, starFromClick(e, t, S.mine[t.dataset.place] || 0)); return; }
  if (t.dataset.fstar){ S.stars = starFromClick(e, t, S.stars); renderRate(); return; }
  if (t.dataset.myedit){
    const it = S.myList?.find(x => x.place_id === t.dataset.myedit);
    if (it){ S.tab = "rate"; S.rateCity = it.city; S.ratePick = { id: it.place_id, name: it.name, category: it.category, neighborhood: it.neighborhood }; render(); prepareRate(); loadMyReview(it.place_id); }
    return;
  }
  if (t.dataset.myremove){ S.myConfirm = t.dataset.myremove; renderMine(); return; }
  if (t.dataset.mykeep){ S.myConfirm = null; renderMine(); return; }
  if (t.dataset.myremoveYes){ removeMyRating(t.dataset.myremoveYes); return; }
  if (t.dataset.tab || t.dataset.go){
    S.tab = t.dataset.tab || t.dataset.go;
    if (t.dataset.authmode) S.authMode = t.dataset.authmode;
    if (t.dataset.home && S.query){ S.query = ""; $("q").value = ""; S.exploreStale = true; }   // logo = start over
    render(); window.scrollTo?.(0, 0);
    if (S.tab === "rate") prepareRate();
    if (S.tab === "mine") loadMyList();
    if (S.tab === "explore" && S.exploreStale){ S.exploreStale = false; S.crowd = {}; runSearch(); }   // ratings changed on another page
    return;
  }
  if (t.dataset.pick){
    if (t.dataset.pick === "__new"){ S.ratePick = "new"; $("npName").value = $("rSearch").value.trim(); renderRate(); }
    else { const p = S.rateResults.find(x => x.id === t.dataset.pick); if (p){ S.ratePick = p; loadMyReview(p.id); } }
    return;
  }
  if (t.id === "rChange"){ S.ratePick = null; resetRateExtras(); renderRate(); $("rSearch").focus(); return; }
  if (t.dataset.dishStar !== undefined){ S.items[+t.dataset.dishStar].stars = +t.dataset.v; renderDishes(); return; }
  if (t.dataset.dishRemove !== undefined){ S.items.splice(+t.dataset.dishRemove, 1); renderDishes(); return; }
  if (t.id === "addDish"){
    S.items.push({ name: "", stars: 0 }); renderDishes();
    $("dishRows").querySelector(`[data-dish-name="${S.items.length - 1}"]`)?.focus(); return;
  }
  if (t.id === "addPhoto"){ $("photoInput").click(); return; }
  if (t.dataset.photoRemove !== undefined){
    const [p] = S.photos.splice(+t.dataset.photoRemove, 1);
    if (p?.path && !p.file) S.removedPhotos.push(p.path);
    if (p?.url) URL.revokeObjectURL(p.url);
    renderPhotos(); return;
  }
  if (t.dataset.src || t.id === "srcSample" || t.id === "srcLive"){
    S.source = t.dataset.src || (t.id === "srcLive" ? "live" : "sample"); S.sourceChosen = true; S.open.clear(); S.tab = "explore";
    if (S.source === "sample") S.near = null;
    render(); refreshExplore();
    if (S.source === "live" && !S.near && geoPref.get() !== "off") useMyLocation(true);
    return;
  }
  if (t.id === "authBtn"){
    if (S.user){ await sb.auth.signOut(); } else { S.tab = "signin"; S.authMode = "signin"; render(); focusAuth(); }
    return;
  }
  if (t.dataset.mode){ S.authMode = t.dataset.mode; setAuthMsg(""); renderAuth(); $("email").focus(); return; }
  if (t.dataset.cat){ S.cat = t.dataset.cat; S.note = ""; renderFilters(); runSearch(); return; }
  if (t.dataset.fopen){ S.openDim = S.openDim === t.dataset.fopen ? null : t.dataset.fopen; renderFilters(); return; }
  if (t.dataset.ftoggle === "school"){
    if (!S.school && filterCount() >= MAX_FILTERS){ S.note = `You can combine up to ${MAX_FILTERS} filters. Remove one to add another.`; renderList(); return; }
    S.school = !S.school; S.note = ""; S.openDim = null;
    if (S.school && !S.near) S.sort = "match";
    renderFilters(); runSearch(); return;
  }
  if (t.dataset.dim){
    const d = t.dataset.dim, s = S.sel[d], v = t.dataset.val, hadFilter = filterCount() > 0;
    if (!s.has(v) && !s.size && filterCount() >= MAX_FILTERS){ S.note = `You can combine up to ${MAX_FILTERS} filters. Remove one to add another.`; renderList(); return; }
    S.note = ""; s.has(v) ? s.delete(v) : s.add(v);
    if (!hadFilter && filterCount() > 0 && !S.near) S.sort = "match";    // first filter: rank by how well places match
    renderFilters(); runSearch(); return;
  }
  if (t.dataset.alum){
    const id = t.dataset.alum;
    if (S.alum.has(id)) S.alum.delete(id); else S.alum.add(id);
    renderList(); return;
  }
  if (t.dataset.open){
    const id = t.dataset.open;
    if (S.open.has(id)) S.open.delete(id); else {
      S.open.add(id);
      const row = S.rows.find(x => x.place_id === id);
      if (!S.posts[id]) api.posts(id).then(n => { S.posts[id] = n; renderList(); }).catch(() => {});
      if (!S.charts[id]) loadChart(id).then(renderList);
      if (!S.dishes[id] && ORDER_CATS.includes(row?.category)) api.dishes(id).then(d => { S.dishes[id] = d; renderList(); }).catch(() => {});
    }
    renderList(); return;
  }
  if (t.dataset.rate){
    const r = S.rows.find(x => x.place_id === t.dataset.rate);
    S.tab = "rate"; S.rateCity = r?.city || S.city;
    S.ratePick = r ? { id: r.place_id, name: r.name, category: r.category, neighborhood: r.neighborhood } : null;
    render(); prepareRate(); if (r) loadMyReview(r.place_id);
    return;
  }
  if (t.id === "matchMe"){
    if (!S.profile || !(S.profile.birth_date || S.profile.age_band || S.profile.gender)){
      S.tab = S.user ? "profile" : "signin"; render();
      if (S.user){ $("pMsg").className = "msg"; $("pMsg").textContent = "Add your birthday or gender so “People like me” knows what to match."; }
      return;
    }
    for (const d of DK) S.sel[d].clear();
    S.school = false;
    const myAge = ageBandOf(S.profile.birth_date) || S.profile.age_band;
    if (myAge) S.sel.age_band.add(myAge);
    if (S.profile.gender) S.sel.gender.add(S.profile.gender);
    S.note = ""; S.openDim = null;
    if (!S.near) S.sort = "match";
    renderFilters(); runSearch(); return;
  }
  if (t.id === "clear"){ DK.forEach(d => S.sel[d].clear()); S.school = false; S.note = ""; S.openDim = null; renderFilters(); runSearch(); return; }
  if (t.dataset.college){
    const which = t.dataset.picker || "college", { pre, key } = PICKERS[which];
    S[key] = t.dataset.college === "__typed" ? officialCollege($(pre + "Search").value.trim().slice(0, 160)) : t.dataset.college;
    $(pre + "Search").value = ""; renderPicker(which); return;
  }
  if (t.dataset.clear){ const which = t.dataset.clear, { pre, key } = PICKERS[which]; S[key] = ""; renderPicker(which); $(pre + "Search").focus(); return; }
  if (t.dataset.birthday){
    S.removeBirthday = t.dataset.birthday === "remove";
    const first = $("pFields").firstElementChild; if (first) first.outerHTML = birthdayField(S.profile || {});
    return;
  }
  if (t.dataset.undo){ const which = t.dataset.undo, { key } = PICKERS[which]; S[key] = S.profile?.[TRAIT_KEY[which]] || ""; renderPicker(which); return; }
});
$("pFields").addEventListener("change", e => { if (e.target.id === "p_education") renderSchoolsVisibility(); });
for (const [which, { pre }] of Object.entries(PICKERS)){
  $(pre + "Search").addEventListener("input", () => { renderPicker(which); if (!collegeData) loadColleges().then(() => renderPicker(which)).catch(() => { $(pre + "Results").innerHTML = `<p>Couldn't load the college list. Check your connection.</p>`; }); });
  $(pre + "Search").addEventListener("focus", () => { loadColleges().catch(() => {}); });
  $(pre + "Search").addEventListener("keydown", e => {
    if (e.key === "Enter"){ e.preventDefault(); $(pre + "Results").querySelector("button")?.click(); }
    if (e.key === "ArrowDown"){ e.preventDefault(); $(pre + "Results").querySelector("button")?.focus(); }
  });
  $(pre + "Results").addEventListener("keydown", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (e.key === "ArrowDown"){ e.preventDefault(); b.nextElementSibling?.focus?.(); }
    if (e.key === "ArrowUp"){ e.preventDefault(); (b.previousElementSibling?.tagName === "BUTTON" ? b.previousElementSibling : $(pre + "Search")).focus(); }
  });
}
const showPlaces = () => { if (S.tab !== "explore"){ S.tab = "explore"; render(); } };
$("city").addEventListener("change", e => {
  S.open.clear(); S.note = ""; showPlaces();
  if (e.target.value === "__near"){ useMyLocation(false); return; }
  S.city = e.target.value; S.near = null; renderFilters(); runSearch();
});
$("searchForm").addEventListener("submit", e => { e.preventDefault(); clearTimeout(qTimer); S.query = $("q").value; showPlaces(); runSearch(); });
$("sort").addEventListener("change", e => { S.sort = e.target.value; S.sorted = false; renderList(); });
$("mineBody").addEventListener("change", e => { if (e.target.id === "mineSort"){ S.mySort = e.target.value; sortMine(); renderMine(); } });
$("rCity").addEventListener("change", e => { S.rateCity = e.target.value; S.ratePick = null; S.rateResults = []; $("rSearch").value = ""; renderRate(); });
$("dishRows").addEventListener("input", e => { const i = e.target.dataset.dishName; if (i !== undefined && S.items[+i]) S.items[+i].name = e.target.value; });
$("photoInput").addEventListener("change", e => {
  for (const f of [...e.target.files]){
    if (S.photos.length >= MAX_PHOTOS) break;
    if (f.type && !f.type.startsWith("image/")) continue;
    S.photos.push({ file: f, url: URL.createObjectURL(f) });
  }
  e.target.value = ""; renderPhotos();
});
$("npCat").addEventListener("change", () => renderRate());
$("rSearch").addEventListener("input", () => { clearTimeout(placeTimer); placeTimer = setTimeout(searchRatePlaces, 250); renderRate(); });
$("q").addEventListener("input", e => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.query = e.target.value; showPlaces(); runSearch(); }, 300); });
$("npCat").innerHTML = CATS.map(c => `<option>${c}</option>`).join("");
$("kText").textContent = K;

/* ---------------- Accounts: email + password, Google, reset ---------------- */
const HERE = () => location.origin + location.pathname;
const MIN_PW = 8;
let authSettings = null;     // what's switched on in Supabase (phone sign-in, email confirmation)
fetch(`${SB_URL}/auth/v1/settings`, { headers: { apikey: SB_KEY } }).then(r => r.ok ? r.json() : null)
  .then(s => { authSettings = s; renderAuth(); }).catch(() => {});
function setAuthMsg(text, kind = ""){ for (const id of ["sMsg", "phMsg"]){ const m = $(id); m.className = "msg" + (kind ? " " + kind : ""); m.textContent = text; } }
function renderAuth(){
  const m = S.authMode, way = authWay(), code = S.phoneStep === "code";
  $("phoneForm").hidden = m === "reset" || way !== "phone";
  $("signinForm").hidden = m === "reset" || way !== "email";
  $("resetForm").hidden = m !== "reset";
  // phone: step 1 asks for the number, step 2 for the texted code
  $("phStepNumber").hidden = code; $("phStepCode").hidden = !code; $("phFine").hidden = code;
  $("phSubmit").textContent = code ? "Verify →" : "Text me a code →";
  $("phResend").hidden = !code; $("phChange").hidden = !code;
  $("phSentTo").textContent = code ? `Enter the 6-digit code we texted to ${prettyPhone(S.phone)}.` : "";
  $("usePhone").hidden = !phoneOn();
  $("modeSignin").setAttribute("aria-selected", String(m === "signin"));
  $("modeSignup").setAttribute("aria-selected", String(m === "signup"));
  $("authTitle").textContent = m === "signup" ? "Create your account" : "Sign in";
  $("password").setAttribute("autocomplete", m === "signup" ? "new-password" : "current-password");
  $("pwHint").hidden = m !== "signup";
  $("sSubmit").textContent = m === "signup" ? "Create account →" : "Sign in →";
  $("forgotBtn").hidden = m === "signup";
}
function friendlyAuthError(err){
  const t = String(err?.message || err || "");
  if (/token has expired|otp.*(expired|invalid)|invalid.*(otp|token)/i.test(t)) return "That code didn't work or has expired. Check it, or send a new one.";
  if (/security purposes|only request this after/i.test(t)) return "You just asked for a code. Wait a minute, then try again.";
  if (/invalid.*phone|phone.*(invalid|format)/i.test(t)) return "That doesn't look like a mobile number we can text. Check it and try again.";
  if (/phone (logins|signups|provider)|unsupported phone|sms provider|error sending/i.test(t)) return "We couldn't send a text right now. Try again in a minute, or use email instead.";
  if (/invalid login credentials/i.test(t)) return "That email and password don't match. Try again, or use “Forgot password?”.";
  if (/email not confirmed/i.test(t)) return "Confirm your email first: check your inbox for the link we sent.";
  if (/already registered|already been registered/i.test(t)) return "There's already an account with that email. Sign in instead.";
  if (/rate limit/i.test(t)) return "Too many tries. Wait a minute and try again.";
  if (/password/i.test(t) && /(short|weak|characters)/i.test(t)) return `Pick a password with at least ${MIN_PW} characters.`;
  return t || "Something went wrong. Check your connection and try again.";
}
const validEmail = s => /^\S+@\S+\.\S+$/.test(s);

/* ---------------- Phone sign-in ----------------
   Mobile number -> texted 6-digit code -> signed in. A new number creates the account, so there is no separate sign-up,
   no password and no username. Shown only once phone sign-in is switched on in Supabase; email stays as the backup. */
const phoneOn = () => !!authSettings?.external?.phone;
const authWay = () => (S.authWay === "email" || !phoneOn()) ? "email" : "phone";
function focusAuth(){ (authWay() === "phone" ? $(S.phoneStep === "code" ? "phCode" : "phone") : $("email")).focus(); }
// US mobile numbers, typed any way people type them -> +1XXXXXXXXXX ("" when it isn't a real US number)
function usPhone(raw){
  const d = String(raw || "").replace(/\D/g, "");
  const ten = d.length === 11 && d[0] === "1" ? d.slice(1) : d;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? "+1" + ten : "";
}
const prettyPhone = p => { const d = String(p || "").replace(/\D/g, "").slice(-10); return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`; };
let phoneBusy = false;
async function sendPhoneCode(){
  const again = S.phoneStep === "code";
  const phone = again ? S.phone : usPhone($("phone").value);
  if (!phone){ setAuthMsg("Enter your 10-digit US mobile number.", "err"); $("phone").focus(); return; }
  if (phoneBusy) return;
  phoneBusy = true; $("phSubmit").disabled = true; setAuthMsg("Texting your code…");
  const { error } = await sb.auth.signInWithOtp({ phone });
  phoneBusy = false; $("phSubmit").disabled = false;
  if (error){ setAuthMsg(friendlyAuthError(error), "err"); return; }
  S.phone = phone; S.phoneStep = "code"; $("phCode").value = ""; renderAuth();
  setAuthMsg(again ? "New code sent." : "Code sent. It can take a few seconds to arrive.", "ok"); $("phCode").focus();
}
async function verifyPhoneCode(){
  const token = $("phCode").value.replace(/\D/g, "");
  if (token.length !== 6){ setAuthMsg("Enter the 6-digit code from the text.", "err"); $("phCode").focus(); return; }
  if (phoneBusy) return;
  phoneBusy = true; $("phSubmit").disabled = true; setAuthMsg("Checking…");
  const { error } = await sb.auth.verifyOtp({ phone: S.phone, token, type: "sms" });
  phoneBusy = false; $("phSubmit").disabled = false;
  if (error){ setAuthMsg(friendlyAuthError(error), "err"); $("phCode").focus(); return; }
  S.phoneStep = "number"; S.phone = ""; $("phone").value = ""; $("phCode").value = ""; setAuthMsg("");   // signed in: the account listener takes it from here
}
$("phoneForm").addEventListener("submit", e => { e.preventDefault(); if (S.phoneStep === "code") verifyPhoneCode(); else sendPhoneCode(); });
// typing or pasting the sixth digit checks the code straight away
$("phCode").addEventListener("input", () => { const v = $("phCode").value.replace(/\D/g, "").slice(0, 6); $("phCode").value = v; if (v.length === 6) verifyPhoneCode(); });
$("phResend").addEventListener("click", sendPhoneCode);
$("phChange").addEventListener("click", () => { S.phoneStep = "number"; S.phone = ""; setAuthMsg(""); renderAuth(); $("phone").focus(); });
$("useEmail").addEventListener("click", () => { S.authWay = "email"; setAuthMsg(""); renderAuth(); $("email").focus(); });
$("usePhone").addEventListener("click", () => { S.authWay = "phone"; setAuthMsg(""); renderAuth(); focusAuth(); });

$("signinForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("email").value.trim(), password = $("password").value, signup = S.authMode === "signup";
  if (!validEmail(email)){ setAuthMsg("Enter a valid email address.", "err"); $("email").focus(); return; }
  if (signup && password.length < MIN_PW){ setAuthMsg(`Pick a password with at least ${MIN_PW} characters.`, "err"); $("password").focus(); return; }
  if (!signup && !password){ setAuthMsg("Enter your password.", "err"); $("password").focus(); return; }
  $("sSubmit").disabled = true; setAuthMsg(signup ? "Creating your account…" : "Signing in…");
  try {
    if (signup){
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: HERE() } });
      if (error) throw error;
      if (data.session){ S.afterAuth = "profile"; setAuthMsg(""); }                       // signed straight in
      else if (data.user && (data.user.identities || []).length === 0) setAuthMsg("There's already an account with that email. Sign in instead.", "err");
      else setAuthMsg("Almost done: check your email and click the link to confirm your account.", "ok");
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setAuthMsg("");
    }
  } catch (err){ setAuthMsg(friendlyAuthError(err), "err"); }
  $("sSubmit").disabled = false;
});
$("pwToggle").addEventListener("click", () => {
  const show = $("password").type === "password";
  $("password").type = show ? "text" : "password"; $("pwToggle").textContent = show ? "Hide" : "Show";
});
$("forgotBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  if (!validEmail(email)){ setAuthMsg("Type your email above, then tap “Forgot password?” again.", "err"); $("email").focus(); return; }
  setAuthMsg("Sending…");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: HERE() });
  if (error) setAuthMsg(friendlyAuthError(error), "err");
  else setAuthMsg("If there's an account for that email, a reset link is on its way.", "ok");
});
$("linkBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  if (!validEmail(email)){ setAuthMsg("Type your email above first.", "err"); $("email").focus(); return; }
  setAuthMsg("Sending…");
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: HERE(), shouldCreateUser: S.authMode === "signup" } });
  if (error) setAuthMsg(friendlyAuthError(error), "err");
  else setAuthMsg("Check your email for a sign-in link. You can close this tab.", "ok");
});
$("resetForm").addEventListener("submit", async e => {
  e.preventDefault();
  const pw = $("newPassword").value, m = $("resetMsg");
  if (pw.length < MIN_PW){ m.className = "msg err"; m.textContent = `Pick a password with at least ${MIN_PW} characters.`; return; }
  $("resetSubmit").disabled = true; m.className = "msg"; m.textContent = "Saving…";
  const { error } = await sb.auth.updateUser({ password: pw });
  $("resetSubmit").disabled = false;
  if (error){ m.className = "msg err"; m.textContent = friendlyAuthError(error); return; }
  $("newPassword").value = ""; m.textContent = "";
  S.authMode = "signin"; S.tab = "explore"; render();
});

$("profileForm").addEventListener("submit", async e => {
  e.preventDefault(); if (!S.user) return;
  const msg = $("pMsg");
  const next = { user_id: S.user.id };
  next.birth_date = S.removeBirthday ? null : ($("p_birth").value || null);
  if (next.birth_date){
    if (next.birth_date < "1900-01-01" || next.birth_date > isoDate(new Date())){ msg.className = "msg err"; msg.textContent = "Please check your birthday."; return; }
    if (yearsSince(next.birth_date) < 18){ msg.className = "msg err"; msg.textContent = "Sayso is for people 18 and older."; return; }
  }
  next.gender = $("p_gender").value || null;
  next.education = $("p_education").value || null;
  next.home_city = $("pCity").value || null;
  next.born_city = $("pBorn").value || null;
  // college only applies to Bachelor's or Graduate; grad school only to Graduate
  next.school = (next.education === "Bachelor's" || next.education === "Graduate") ? (officialCollege(S.college.trim()).slice(0, 160) || null) : null;
  next.grad_school = next.education === "Graduate" ? (officialCollege(S.grad.trim()).slice(0, 160) || null) : null;
  // a locked "LSU" that only differs by spelling from the official name isn't a real change; keep the saved value
  for (const f of ["school", "grad_school"]){
    const old = S.profile?.[f];
    if (old && next[f] && old !== next[f] && lockUntil(f) && officialCollege(old) === next[f]) next[f] = old;
  }
  // anything being set or changed locks for 60 days, so ask first
  const locking = PROFILE_FIELDS.filter(f => next[f] && next[f] !== (S.profile?.[f] || null));
  if (locking.length && !S.lockConfirmed){ msg.textContent = ""; openLockDialog(locking, next); return; }
  S.lockConfirmed = false;
  $("pSave").disabled = true; msg.className = "msg"; msg.textContent = "Saving…";
  const { data, error } = await sb.from("profiles").upsert(next).select().single();
  $("pSave").disabled = false;
  if (error){
    msg.className = "msg err";
    msg.textContent = /again on/.test(error.message || "") ? error.message + "." : "Couldn't save: " + error.message;
    return;
  }
  S.profile = data; S.removeBirthday = false; fillProfileForm(); msg.className = "msg ok"; msg.textContent = "Saved. Only you can see this.";
  S.crowd = {}; if (S.source === "live") runSearch();   // what you can see depends on what you share
  renderChrome();
});

/* ---------------- Delete my account ---------------- */
function resetDeleteBox(){
  $("delConfirmBox").hidden = true; $("delOpen").hidden = false;
  $("delConfirm").value = ""; $("delGo").disabled = true; $("delMsg").textContent = "";
}
$("delOpen").addEventListener("click", () => { $("delConfirmBox").hidden = false; $("delOpen").hidden = true; $("delConfirm").value = ""; $("delGo").disabled = true; $("delConfirm").focus(); });
$("delCancel").addEventListener("click", resetDeleteBox);
$("delConfirm").addEventListener("input", () => { $("delGo").disabled = $("delConfirm").value.trim() !== "DELETE"; });
$("delGo").addEventListener("click", async () => {
  if (!S.user || $("delConfirm").value.trim() !== "DELETE") return;
  const msg = $("delMsg"); msg.className = "msg"; $("delGo").disabled = true; $("delCancel").disabled = true;
  try {
    // 1. photos: everything this account uploaded, attached to a rating or not.
    //    Storage only lets you see and delete your own files.
    msg.textContent = "Deleting your photos…";
    const paths = new Set();
    const { data: mine } = await sb.from("reviews").select("photos").eq("user_id", S.user.id);
    (mine || []).forEach(r => (r.photos || []).forEach(p => paths.add(p)));
    for (let offset = 0; ; offset += 1000){
      const { data: objs, error } = await sb.storage.from("review-photos").list("", { limit: 1000, offset });
      if (error) throw error;
      (objs || []).forEach(o => o.name && paths.add(o.name));
      if (!objs || objs.length < 1000) break;
    }
    const all = [...paths];
    for (let i = 0; i < all.length; i += 100){
      const { error } = await sb.storage.from("review-photos").remove(all.slice(i, i + 100));
      if (error) throw error;
    }
    // 2. ratings, profile and sign-in
    msg.textContent = "Deleting your account…";
    const { error } = await sb.rpc("delete_my_account");
    if (error) throw error;
    await sb.auth.signOut({ scope: "local" }).catch(() => {});
    S.user = null; S.profile = null; S.tab = "explore";
    S.note = "Your account has been deleted, along with your profile, ratings and photos.";
    resetDeleteBox(); fillProfileForm(); render(); refreshExplore();
  } catch (err){
    msg.className = "msg err";
    msg.textContent = "Your account wasn't fully deleted (" + (err?.message || "connection problem") + "). Try again, or email privacy@saysoplaces.com and we'll finish it.";
    $("delGo").disabled = false; $("delCancel").disabled = false;
  }
});

$("rateForm").addEventListener("submit", async e => {
  e.preventDefault(); if (!S.user) return;
  const msg = $("rateMsg"); msg.className = "msg err";
  const city = S.rateCity;
  if (!city){ msg.textContent = "Pick a city."; return; }
  if (!S.ratePick){ msg.textContent = "Search for the place and pick it from the list."; return; }
  if (!S.stars){ msg.textContent = "Pick a star rating."; return; }
  const newName = $("npName").value.trim();
  if (S.ratePick === "new" && !newName){ msg.textContent = "Enter the place's name."; return; }
  const showOrder = ORDER_CATS.includes(S.ratePick === "new" ? $("npCat").value : S.ratePick.category);
  const items = showOrder ? S.items.filter(i => i.name.trim()) : [];
  if (items.some(i => !i.stars)){ msg.textContent = "Give each dish 1 to 5 stars, or remove it."; return; }
  let placeId = S.ratePick === "new" ? null : S.ratePick.id;
  $("rSubmit").disabled = true; msg.className = "msg"; msg.textContent = "Posting…";
  try {
    if (!placeId){
      const { data: same } = await sb.from("places").select("id").eq("city", city).ilike("name", newName.replace(/[%_]/g, "")).limit(1);
      if (same?.length) placeId = same[0].id;
      else {
        const { data, error } = await sb.from("places").insert({ name: newName.slice(0, 120), category: $("npCat").value, city, neighborhood: $("npHood").value.trim().slice(0, 60) || null }).select("id").single();
        if (error) throw error; placeId = data.id;
      }
    }
    const paths = [];
    for (const p of S.photos){
      if (!p.file){ paths.push(p.path); continue; }
      if (!p.path){
        msg.textContent = `Uploading photo ${paths.length + 1} of ${S.photos.length}…`;
        let blob;
        try { blob = await toJpeg(p.file); } catch { throw new Error("couldn't read one of the photos. Try a JPEG or PNG."); }
        const path = crypto.randomUUID() + ".jpg";
        const { error: upErr } = await sb.storage.from("review-photos").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
        if (upErr) throw upErr;
        p.path = path;          // a retry won't upload it twice
      }
      paths.push(p.path);
    }
    msg.textContent = "Posting…";
    const { error } = await sb.from("reviews").upsert({
      place_id: placeId, stars: S.stars, freq: $("rFreq").value || null, note: $("rNote").value.trim().slice(0, 280) || null,
      items: items.map(i => ({ name: i.name.trim().slice(0, 80), stars: i.stars })), photos: paths,
    }, { onConflict: "place_id,user_id" });
    if (error) throw error;
    if (S.removedPhotos.length) sb.storage.from("review-photos").remove(S.removedPhotos).catch(() => {});
    resetRateExtras(); $("npName").value = ""; $("npHood").value = "";
    msg.textContent = "";
    S.ratePick = null; S.rateResults = []; $("rSearch").value = "";
    S.source = "live"; S.sourceChosen = true; S.city = city; S.cat = "All"; S.query = ""; $("q").value = "";
    S.open = new Set([placeId]); S.tab = "explore";
    render(); await refreshExplore();
  } catch (err){
    msg.className = "msg err"; msg.textContent = "Couldn't post: " + (err?.message || "check your connection and try again.");
  }
  $("rSubmit").disabled = !S.user;
});

/* ---------------- Start ---------------- */
sb.auth.onAuthStateChange((event, session) => {
  const was = S.user?.id;
  S.user = session?.user || null;
  if (event === "PASSWORD_RECOVERY"){ S.tab = "signin"; S.authMode = "reset"; }    // arrived from a reset-password email
  if (S.user?.id !== was || event === "PASSWORD_RECOVERY"){
    loadProfile().then(() => {
      const justSignedIn = S.user && (S.tab === "signin" || event === "SIGNED_IN") && S.authMode !== "reset";
      if (justSignedIn){
        // new accounts (no profile yet) go set one up; everyone else goes back to exploring
        const next = S.afterAuth || (S.profile ? (S.tab === "signin" ? "explore" : S.tab) : "profile");
        S.tab = next; S.afterAuth = null; S.authMode = "signin";
        if (next === "profile" && !S.profile){ $("pMsg").className = "msg ok"; $("pMsg").textContent = "Welcome to Sayso! Add whatever you're comfortable sharing, then save. You'll see crowd data for the traits you share."; }
      }
      S.crowd = {}; S.mine = {}; S.cardMsg = {}; S.myList = null; S.myConfirm = null;
      loadMyList();
      if (S.source === "live" && S.city) runSearch();   // crowd visibility and your own ratings follow the account
      render();
    });
  }
});
(async () => {
  render();
  liveCities().then(() => { if (!document.activeElement?.closest?.("#profileForm")) fillProfileForm(); }).catch(() => {});
  // Start on live data if there's anything there; otherwise show the sample.
  try {
    const { count } = await sb.from("places").select("id", { count: "exact", head: true });
    if (!S.sourceChosen && count > 0) S.source = "live";
  } catch {}
  render(); refreshExplore();
  // live ratings: show what's near you (asks for location once; a "no" is remembered)
  if (S.source === "live" && geoPref.get() !== "off") useMyLocation(true);
})();
