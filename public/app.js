const AUTO_REFRESH_MS = 60 * 1000;
let refreshFollowupTimer = null;
const PAGE_SIZE = 50;
const headerDateEl = document.getElementById('header-date');
const headerTimeEl = document.getElementById('header-time');
function renderHeaderClock() {
  const now = new Date();
  if (headerDateEl) {
    const label = now.toLocaleDateString('it-IT', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    headerDateEl.textContent = label.charAt(0).toLocaleUpperCase('it-IT') + label.slice(1);
  }
  if (headerTimeEl) {
    headerTimeEl.textContent = now.toLocaleTimeString('it-IT', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false });
  }
}
renderHeaderClock();
setInterval(renderHeaderClock, 1000);
const state = { editorial: null, news: [], newsErrors: [], activeCategory: 'TUTTE', activeKeyword: '', trendTopics: [], googleTrendTopics: [], currentPage: 1, podcast: null, media: null, coverage: null, featured: null, highlights: {} };
const editorialHero = document.getElementById('editorial-hero');
const trendEl = { list: document.getElementById('trends-list'), updated: document.getElementById('trends-updated') };
const el = {
  search: document.getElementById('search'),
  refreshBtn: document.getElementById('refresh-btn'),
  status: document.getElementById('status'),
  newsErrorsDetails: document.getElementById('news-errors-details'),
  newsErrorsList: document.getElementById('news-errors-list'),
  articles: document.getElementById('articles'),
  emptyState: document.getElementById('empty-state'),
  pagination: document.getElementById('pagination'),
};
// Statistiche facoltative: vengono attivate solo dopo una scelta esplicita.
const ANALYTICS_CONSENT_KEY = 'breaking-analytics-consent';
let analyticsConsent = (() => { try { return localStorage.getItem(ANALYTICS_CONSENT_KEY) || ''; } catch { return ''; } })();
let insightSessionId = '';
let insightAudience = 'pubblico';
let insightHeartbeat = null;
function getInsightSessionId() {
  return window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return (c==='x'?r:(r&3|8)).toString(16);});
}
function sendInsight(event) {
  if (analyticsConsent !== 'accepted' || !insightSessionId) return;
  fetch('/api/insight/collect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:insightSessionId,event,audience:insightAudience}),keepalive:true}).catch(()=>{});
}
function startInsightTracking() {
  if (analyticsConsent !== 'accepted' || insightSessionId) return;
  insightSessionId = getInsightSessionId();
  try {
    const today = new Date().toLocaleDateString('en-CA');
    if (sessionStorage.getItem('breaking-insight-visit-day') !== today) {
      sendInsight('visit');
      sessionStorage.setItem('breaking-insight-visit-day',today);
    }
  } catch { sendInsight('visit'); }
  const heartbeat = () => sendInsight('heartbeat');
  heartbeat();
  insightHeartbeat = setInterval(heartbeat,30000);
}
function stopInsightTracking() {
  if (insightHeartbeat) clearInterval(insightHeartbeat);
  insightHeartbeat = null;
  insightSessionId = '';
}
const cookieNotice = document.getElementById('cookie-notice');
function renderCookieNotice() { if (cookieNotice) cookieNotice.hidden = Boolean(analyticsConsent); }
function saveAnalyticsChoice(choice) {
  analyticsConsent = choice;
  try { localStorage.setItem(ANALYTICS_CONSENT_KEY,choice); } catch {}
  if (choice === 'accepted') startInsightTracking(); else stopInsightTracking();
  renderCookieNotice();
}
document.getElementById('cookie-accept')?.addEventListener('click',()=>saveAnalyticsChoice('accepted'));
document.getElementById('cookie-reject')?.addEventListener('click',()=>saveAnalyticsChoice('rejected'));
document.getElementById('cookie-settings-link')?.addEventListener('click',event=>{
  event.preventDefault();
  analyticsConsent = '';
  try { localStorage.removeItem(ANALYTICS_CONSENT_KEY); } catch {}
  stopInsightTracking();
  renderCookieNotice();
});
renderCookieNotice();
if (analyticsConsent === 'accepted') startInsightTracking();

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function isFutureDated(item) {
  const timestamp = Date.parse(item.pubDate || '');
  // Tolleranza di due ore per piccoli disallineamenti tra server e feed RSS.
  return Number.isFinite(timestamp) && timestamp > Date.now() + 2 * 60 * 60 * 1000;
}

function tm(value) {
  if (!value) return 'Orario n.d.';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Orario n.d.';
  return date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })
    + ' · ' + date.toLocaleTimeString('it-IT', {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
}

// Classificazione editoriale della singola notizia: prima il contenuto, poi la categoria RSS come ripiego.
function newsCategory(item) {
  if (item.isEditorial) return 'FOCUS';
  if (/il riformista/i.test(String(item.source || ''))) return 'IL RIFORMISTA';
  // Le fonti istituzionali ufficiali prevalgono sulla classificazione tematica del titolo.
  if (/camera dei deputati|senato -|governo italiano|quirinale|corte costituzionale|commissione europea|presscorner|consiglio dell.?unione europea|consilium|banca centrale europea|corte di giustizia ue|curia|parlamento europeo|european parliament|gazzetta ufficiale|eur-lex/i.test(String(item.source || ''))) return 'ISTITUZIONI';
  // Le testate e i feed esclusivamente sportivi hanno una categoria editoriale certa.
  if (/sport/i.test(String(item.category || '')) || /gazzetta dello sport|corriere dello sport|tuttosport|sky sport|ansa - sport|repubblica - sport/i.test(String(item.source || ''))) return 'SPORT';
  const text = (String(item.title || '') + ' ' + String(item.summary || '')).toLocaleLowerCase('it');
  // Eventi finanziari e protagonisti dei mercati non devono finire in CRONACA solo perché il titolo usa "morto".
  if (/\\b(warren buffett|buffett|berkshire hathaway|oracolo di omaha|investitore|wall street|mercati finanziari)\\b/.test(text)) return 'FINANZA';
  const rules = [
    ['GEOPOLITICA', /\b(guerra|attacco|missil|truppe|esercito|kiev|ucrain|russia|mosca|putin|israel|gaza|iran|medio oriente|nato|cremlino|trump|dazi|diplomaz|vertice internazionale|sanzion|allarme bomba|bomba nei cieli|ordigno)\b/],
    ['POLITICA', /\b(governo|parlamento|premier|ministro|ministra|meloni|salvini|schlein|opposizione|maggioranza|partito|elezioni|voto|decreto|riforma|senato|camera|quirinale|sindaco|regione)\b/],
    ['CRONACA', /\b(omicid|uccis|morto|morta|morti|morte|ferit|incidente|tragedia|arrest|rapina|furto|indagine|inchiesta|polizia|carabinieri|procura|violenza|neonat|intossicat|scompar|maltempo|alluvion|terremoto)\b/],
    ['LAVORO E SOCIETÀ', /\b(sciopero|sindacat|lavorator|salari|stipendi|pension|precari|contratto|licenzi|occupazione|carovita|protest|manifestaz|diritti|scuola|universit|docenti)\b/],
    ['FINANZA', /\b(borsa|borsa valori|azioni|titoli|spread|obbligazioni|banca|banche|tassi|borsistico|ftse|nasdaq|wall street|utili|bilancio|quotazioni|investiment)\b/],
    ['ECONOMIA', /\b(economia|economico|economica|aziend|industria|mercato|prezzi|inflazione|pil|consumi|imprese|auto|automotive|dazi|export|import|fisco|tasse|accise|rimborso|carburant|energia)\b/],
    ['SALUTE', /\b(salute|sanità|sanitario|ospedale|medic|medicina|malattia|virus|epidemia|vaccin|tumore|medici|pazienti|farmac)\b/],
    ['SPORT', /\b(calcio|serie a|champions league|juventus|inter milan|ac milan|napoli calcio|ss lazio|tennis|formula 1|motogp|olimpiad|campionato|allenatore|atleta|sport|partita|gol|marcatore|classifica|scudetto|coppa italia|pallavolo|basket|rugby|ciclismo|sci alpino)\b/],
    ['SPETTACOLO', /\b(cinema|film|attore|attrice|cantante|concerto|musica|festival|sanremo|teatro|televisione|tv|fedez|vip|celebrity|serie tv|streaming)\b/],
    ['TECNOLOGIA', /\b(tecnologia|intelligenza artificiale|\bai\b|digitale|internet|cyber|hacker|smartphone|apple|google|microsoft|software|social network)\b/],
    ['AMBIENTE', /\b(ambiente|clima|climatico|ambientale|emissioni|inquinamento|green|rinnovabili|siccità|biodiversità|energia)\b/],
    ['CULTURA', /\b(libro|libri|scrittore|scrittura|mostra|museo|arte|cultura|letteratura|premio letterario|archeologia|storia)\b/],
  ];
  for (const [label, pattern] of rules) if (pattern.test(text)) return label;
  const sourceCategory = String(item.category || '').toLocaleLowerCase('it');
  const fallback = {
    'mondo': 'MONDO', 'europa': 'EUROPA', 'economia': 'ECONOMIA',
    'finanza': 'FINANZA', 'sport': 'SPORT', 'tecnologia': 'TECNOLOGIA',
    'scienza': 'SCIENZA', 'ambiente': 'AMBIENTE', 'chiesa': 'CHIESA',
    'istituzioni': 'ISTITUZIONI', 'italia': 'ATTUALITÀ',
  };
  return fallback[sourceCategory] || 'ATTUALITÀ';
}

// La priorità viene assegnata solo quando il titolo contiene un'indicazione esplicita.
function urgency(item) {
  const title = String(item.title || '').toLocaleLowerCase('it');
  if (/\b(ultim['’ ]ora|breaking|flash news|notizia urgente)\b/.test(title)) return 'urgent';
  if (/\b(in aggiornamento|aggiornamento|diretta|live|sviluppi)\b/.test(title)) return 'developing';
  return 'normal';
}



const TREND_STOPWORDS = new Set((`
  oggi ieri domani adesso ancora anche altro altri altra altre dopo prima
  secondo seconda mentre quando come dove perché quindi dunque sulla sulle
  sullo nella nelle nello dagli delle della dello degli dei del dal dalla
  dall dalle all alla alle allo agli nel nei con per tra fra senza contro
  sono era essere avere hanno ha più meno tutto tutta tutti tutte questo
  questa questi queste quello quella quelli quelle loro suo sua suoi sue
  nostro nostra nostri nostre governo paese mondo italia italiano italiana
  italiani italiane europa europeo europea europei americani americana
  presidente premier ministro ministri una uno un il lo la i gli le e o ma
  se che di a da in su non si è ed al ai questo questa questi quelle come
  parte nuovo nuova nuovi nuove torna news notizie notizia aggiornamento
  aggiornamenti diretta live stati uniti
`).trim().split(/\s+/));

// Espressioni geografiche o istituzionali troppo ampie per essere un trend autonomo.
// Il box deve indicare un fatto, un protagonista o una vicenda, non un'area generica.
const TREND_GENERIC_PHRASES = new Set([
  'stati uniti',
  'unione europea',
  'medio oriente',
  'mercati finanziari',
  'forze armate',
  'comunita internazionale',
  'paesi europei'
]);
const TREND_HARD_NEWS_WEIGHT = { POLITICA:1.18, GEOPOLITICA:1.2, ECONOMIA:1.12, CRONACA:1.08, ISTITUZIONI:1.12, EUROPA:1.08, TECNOLOGIA:1.02, AMBIENTE:1, SCIENZA:1, CHIESA:0.96 };
function normalizeForMatch(value) {
  return String(value || '').toLocaleLowerCase('it').normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
}
function trendTokens(value) {
  // Mantiene le parole nella loro sequenza originale: non si devono creare
  // accostamenti artificiali eliminando le parole di raccordo.
  return normalizeForMatch(value).split(' ');
}
function isUsefulTrendPhrase(words) {
  const phrase = words.join(' ');
  return words.length >= 2 && words.length <= 3 &&
    !TREND_GENERIC_PHRASES.has(phrase) &&
    words.every(word => word.length >= 4 && !TREND_STOPWORDS.has(word) && !/^\d+$/.test(word));
}
function trendCategoryWeight(item) {
  const category = newsCategory(item);
  return category === 'SPORT' ? 0 : (TREND_HARD_NEWS_WEIGHT[category] || 1);
}
function buildTrends(items) {
  const now = Date.now();
  const eligible = items.filter(item => !item.isEditorial && trendCategoryWeight(item) > 0);
  const candidates = new Map();
  eligible.forEach(item => {
    const words = trendTokens(item.title || '');
    const phrases = new Set();
    for (let i=0;i<words.length;i++) {
      const pair = words.slice(i,i+2);
      const triple = words.slice(i,i+3);
      if (isUsefulTrendPhrase(pair)) phrases.add(pair.join(' '));
      if (isUsefulTrendPhrase(triple)) phrases.add(triple.join(' '));
    }
    phrases.forEach(phrase => {
      if (!candidates.has(phrase)) candidates.set(phrase,[]);
      candidates.get(phrase).push(item);
    });
  });
  const ranked = [];
  candidates.forEach((seedItems,key) => {
    const seedUnique = [...new Map(seedItems.map(item => [item.link || item.title,item])).values()];
    if (seedUnique.length < 3 || new Set(seedUnique.map(item=>item.source).filter(Boolean)).size < 2) return;
    const phrase = key.split(' ');
    const matches = eligible.filter(item => {
      const title = ' ' + normalizeForMatch(item.title || '') + ' ';
      const body = ' ' + normalizeForMatch(item.summary || '') + ' ';
      return title.includes(' ' + key + ' ') || body.includes(' ' + key + ' ');
    });
    const uniqueMatches = [...new Map(matches.map(item => [item.link || item.title,item])).values()];
    const sources = new Set(uniqueMatches.map(item=>item.source).filter(Boolean)).size;
    if (uniqueMatches.length < 3 || sources < 2) return;
    const recent = uniqueMatches.filter(item => { const age=now-Date.parse(item.pubDate||''); return Number.isFinite(age)&&age>=0&&age<=6*60*60*1000; }).length;
    const previous = uniqueMatches.filter(item => { const age=now-Date.parse(item.pubDate||''); return Number.isFinite(age)&&age>6*60*60*1000&&age<=12*60*60*1000; }).length;
    const growth = recent-previous;
    const weight = uniqueMatches.reduce((sum,item)=>sum+trendCategoryWeight(item),0)/uniqueMatches.length;
    const score = (recent*2 + uniqueMatches.length + sources*2 + Math.max(0,growth)*1.5)*weight;
    // Premia le espressioni di due/tre parole: i trend devono essere temi,
    // non parole isolate o frammenti casuali dei titoli.
    const phraseBonus = phrase.length === 3 ? 1.12 : 1;
    const label = phrase.map(word=>word.charAt(0).toLocaleUpperCase('it')+word.slice(1)).join(' ');
    ranked.push({key,label,matches:uniqueMatches,sources,recent,previous,growth,score:score*phraseBonus,links:uniqueMatches.map(item=>item.link).filter(Boolean)});
  });
  ranked.sort((a,b)=>b.score-a.score||b.sources-a.sources||b.matches.length-a.matches.length);
  const selected=[];
  for (const topic of ranked) {
    const overlaps = selected.some(existing => {
      const known=new Set(existing.links), shared=topic.links.filter(link=>known.has(link)).length;
      return shared/Math.max(1,Math.min(existing.links.length,topic.links.length))>.72;
    });
    if (!overlaps) selected.push(topic);
    if (selected.length===4) break;
  }
  return selected;
}
function renderTrends() {
  if (!trendEl.list) return;
  const localTrends = buildTrends(state.news.filter(item => !isFutureDated(item)));
  const googleLabels = new Set(state.googleTrendTopics.map(topic => String(topic.label||'').toLocaleLowerCase('it')));
  const trends = state.googleTrendTopics.length
    ? [...state.googleTrendTopics, ...localTrends.filter(topic => !googleLabels.has(String(topic.label||'').toLocaleLowerCase('it')))].slice(0,4)
    : localTrends.slice(0,4);
  state.trendTopics = trends;
  trendEl.updated.textContent = state.googleTrendTopics.length ? 'Google News · confronto con le fonti BreakingNEWS' : 'Confronto locale in attesa di Google News';
  if (!trends.length) {
    trendEl.list.innerHTML = '<p class="trends-empty">I quattro temi saranno mostrati quando Google News e le fonti BreakingNEWS avranno dati confrontabili.</p>';
    return;
  }
  trendEl.list.innerHTML = trends.slice(0,4).map((topic,index) => {
    const active = state.activeKeyword === topic.label;
    const localRecords = Array.isArray(topic.matches) ? topic.matches.length : Number(topic.localRecords || 0);
    const countLabel = topic.googleRecords != null ? 'Google News ' + Number(topic.googleRecords) + ' · ' + localRecords + ' record · ' + Number(topic.sources || 0) + ' fonti' : localRecords + ' record · ' + Number(topic.sources || 0) + ' fonti';
    return '<button type="button" class="keyword-card'+(index===0?' keyword-card-lead':'')+(active?' is-active':'')+'" data-keyword="'+esc(topic.label)+'" aria-pressed="'+active+'"><span class="keyword-number">0'+(index+1)+'</span><span class="keyword-content"><strong class="keyword-tag">'+esc(topic.label)+'</strong><span class="keyword-count">'+countLabel+'</span></span></button>';
  }).join('');
}

// Riconoscimento automatico delle ultim'ora: promuove soltanto notizie recenti
// corroborate da almeno due editori realmente distinti. Le altre restano cronologiche.
const BREAKING_STOPWORDS = new Set((`
  ultimora breaking flash news notizia notizie oggi ieri domani adesso
  dopo prima durante sulla sulle nella nelle dello della delle degli
  questo questa quello quella anche come dove quando perche mentre
  ancora nuovo nuova nuovi nuove governo presidente premier ministro
  ministri paese paesi mondo italia europa internazionale ultime
  diretta aggiornamento aggiornamenti live cosa tutte tutti degli alle
  dalla con per tra fra sono era essere avere hanno ha piu meno tutto
  tutta contro operazione esercito uomo uomini donna donne arresti
  morto morta morti morte ucciso uccisa uccisi uccise
`).trim().split(/\\s+/));
const BREAKING_CATEGORIES = new Set([
  'GEOPOLITICA','POLITICA','ECONOMIA','FINANZA','CRONACA','SALUTE',
  'ISTITUZIONI','TECNOLOGIA','AMBIENTE','MONDO','EUROPA','SCIENZA'
]);
function breakingTokens(item) {
  return new Set(trendTokens(item.title || '').filter(token =>
    token.length >= 3 && !BREAKING_STOPWORDS.has(token) && !/^\\d+$/.test(token)
  ));
}
function breakingSourceIdentity(item) {
  const source = String(item.source || '').toLocaleLowerCase('it');
  const known = [
    ['ansa','ansa'],['agi','agi'],['adnkronos','adnkronos'],['rai news','rai news'],
    ['corriere','corriere'],['repubblica','repubblica'],['avvenire','avvenire'],
    ['sky tg24','sky tg24'],['il fatto quotidiano','il fatto quotidiano'],
    ['il sole 24 ore','il sole 24 ore'],['il foglio','il foglio'],['bbc','bbc'],
    ['associated press','associated press'],['the guardian','the guardian']
  ];
  for (const [needle,key] of known) if (source.includes(needle)) return key;
  try {
    const host = new URL(item.link || '').hostname.toLowerCase().replace(/^www\\./,'');
    if (host && host !== 'news.google.com') return host;
  } catch {}
  return source.replace(/\\s+-\\s+via google news/g,'').replace(/\\s+/g,' ').trim() || 'fonte-sconosciuta';
}
function rankFrontPageHardNews(items) {
  const chronological = [...items].sort((a,b) => Date.parse(b.pubDate || 0) - Date.parse(a.pubDate || 0));
  for (const item of chronological) item.autoBreaking = false;
  const now = Date.now();
  const candidates = chronological.filter(item => {
    const age = now - Date.parse(item.pubDate || '');
    return !item.isEditorial && BREAKING_CATEGORIES.has(newsCategory(item)) &&
      Number.isFinite(age) && age >= -5 * 60 * 1000 && age <= 120 * 60 * 1000;
  });
  const tokenMap = candidates.map(item => ({ item, tokens:breakingTokens(item), source:breakingSourceIdentity(item) }));
  const promoted = [];
  for (const entry of tokenMap) {
    const corroborating = new Set();
    let strongestOverlap = 0;
    for (const other of tokenMap) {
      if (other.item === entry.item || other.source === entry.source) continue;
      const overlap = [...entry.tokens].filter(token => other.tokens.has(token)).length;
      const denominator = Math.max(1, Math.min(entry.tokens.size, other.tokens.size));
      if (overlap >= 2 && overlap / denominator >= 0.28) {
        corroborating.add(other.source);
        strongestOverlap = Math.max(strongestOverlap, overlap);
      }
    }
    const sourceCount = corroborating.size + 1;
    const age = Math.max(0, now - Date.parse(entry.item.pubDate || ''));
    const freshness = Math.max(0, 1 - age / (120 * 60 * 1000));
    const explicit = /\\b(ultim['’ ]ora|breaking|flash news|notizia urgente)\\b/i.test(String(entry.item.title || ''));
    const score = sourceCount * 2 + freshness * 1.5 + Math.min(2, strongestOverlap * 0.25) + (explicit ? 3 : 0);
    if (sourceCount >= 2 && score >= 5.2) promoted.push({item:entry.item,score,sourceCount});
  }
  promoted.sort((a,b) => b.score-a.score || Date.parse(b.item.pubDate || 0)-Date.parse(a.item.pubDate || 0));
  const selected = promoted.slice(0,5).map(entry => entry.item);
  selected.forEach(item => { item.autoBreaking = true; });
  const selectedLinks = new Set(selected.map(item => item.link));
  return [...selected, ...chronological.filter(item => !selectedLinks.has(item.link))];
}

function render() {
  const query = el.search.value.trim().toLocaleLowerCase('it');
  const eligible = state.news.filter(item => !isFutureDated(item));
  const byDate = (a,b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0);
  // Le tre posizioni manuali precedono il flusso RSS, che resta ordinato cronologicamente.
  const highlightSlots = ['featured','urgent','developing'];
  const highlightedItems = highlightSlots.map(slot => {
    const saved = state.highlights[slot];
    if (!saved) return null;
    const publishedAt = Date.parse(saved.pubDate || '');
    // Filtro di sicurezza lato homepage: un pin RSS più vecchio di 36 ore
    // non deve riapparire neppure se il servizio archivio è temporaneamente irraggiungibile.
    if (!Number.isFinite(publishedAt) || Date.now() - publishedAt > 36 * 60 * 60 * 1000 || publishedAt > Date.now() + 5 * 60 * 1000) return null;
    return eligible.find(item => item.link === saved.link) || saved;
  }).filter(Boolean);
  const highlightedLinks = new Set(highlightedItems.map(item => item.link));
  // Il flusso RSS resta cronologico; i contenuti social vengono inseriti
  // manualmente dalla Redazione tramite la scheda dedicata.
  const chronologicalRows = rankFrontPageHardNews(
    eligible.filter(item => !highlightedLinks.has(item.link))
  );

  // Dopo le priorità manuali e le ultim'ora corroborate, tutte le notizie
  // seguono la cronologia: nessuna categoria viene spostata in coda.
  const orderedRows = [...highlightedItems, ...chronologicalRows];
  const rows = orderedRows
    .filter(item => state.activeCategory === 'TUTTE' || newsCategory(item) === state.activeCategory)
    .filter(item => !state.activeKeyword || (state.trendTopics.find(topic => topic.label === state.activeKeyword)?.links || []).includes(item.link))
    .filter(item => !query || (
      String(item.title || '') + ' ' + String(item.source || '') + ' ' + String(item.summary || '')
    ).toLocaleLowerCase('it').includes(query));

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  state.currentPage = Math.min(state.currentPage, pageCount);
  const visibleRows = rows.slice((state.currentPage - 1) * PAGE_SIZE, state.currentPage * PAGE_SIZE);
  const podcastCard = state.podcast && state.podcast.enabled && state.podcast.url
    ? '<aside class="feed-special-card feed-podcast-card"><a href="' + esc(state.podcast.url) + '" target="_blank" rel="noopener noreferrer"><span class="feed-special-kicker">PODCAST</span><strong>' + esc(state.podcast.title || 'Il Podcast') + '</strong>' + (state.podcast.description ? '<span class="feed-special-description">' + esc(state.podcast.description) + '</span>' : '') + '<span class="feed-special-action">ASCOLTA ORA ↗</span></a></aside>' : '';
  const memeCard = state.media && state.media.enabled && state.media.postUrl
    ? '<aside class="feed-special-card feed-meme-card"><a href="' + esc(state.media.postUrl) + '" target="_blank" rel="noopener noreferrer"><span class="feed-special-kicker">SOCIAL</span><strong>' + esc(state.media.title || 'Il Meme') + '</strong>' + (state.media.caption ? '<span class="feed-special-description">' + esc(state.media.caption) + '</span>' : '') + '<span class="feed-special-action">GUARDA ↗</span></a></aside>' : '';
  const coverageScreens = state.coverage && Array.isArray(state.coverage.screens) ? state.coverage.screens.slice(0,3) : [];
  const coverageCard = state.coverage && state.coverage.enabled && coverageScreens.length
    ? '<aside class="feed-special-card feed-coverage-card"><div class="coverage-heading"><span class="feed-special-kicker">COVERAGE</span><strong>' + esc(state.coverage.title || 'COVERAGE') + '</strong>' + (state.coverage.description ? '<span class="feed-special-description">' + esc(state.coverage.description) + '</span>' : '') + '</div><div class="coverage-video-grid">' + coverageScreens.map((screen,index) => {
        const videoId = /^[A-Za-z0-9_-]{11}$/.test(String(screen.videoId || '')) ? String(screen.videoId) : '';
        if (!videoId) return '';
        return '<article class="coverage-video-card"><button type="button" class="coverage-video-preview" data-coverage-video="' + videoId + '" aria-label="Avvia: ' + esc(screen.title || ('Video ' + (index+1))) + '" style="background-image:linear-gradient(0deg,rgba(8,18,30,.38),rgba(8,18,30,.06)),url(https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg)"><span class="coverage-play-icon" aria-hidden="true"></span><span class="coverage-live-label">GUARDA</span></button><div class="coverage-video-meta"><strong>' + esc(screen.title || 'Diretta YouTube') + '</strong><span>' + esc(screen.channel || 'YouTube') + '</span></div></article>';
      }).join('') + '</div></aside>' : '';
  el.articles.innerHTML = visibleRows.map((item, index) => {
    const link = esc(item.link || '#');
    const category = newsCategory(item);
    const highlightTypes = [
      { slot:'featured', label:'IN PRIMO PIANO', action:'METTI IN PRIMO PIANO', className:'highlight-featured' },
      { slot:'urgent', label:'ULTIM’ORA', action:'METTI ULTIM’ORA', className:'highlight-urgent' },
      { slot:'developing', label:'IN AGGIORNAMENTO', action:'METTI IN AGGIORNAMENTO', className:'highlight-developing' }
    ];
    const activeHighlight = highlightTypes.find(type => state.highlights[type.slot]?.link === item.link);
    const featureLabel = activeHighlight
      ? '<span class="featured-news-label ' + activeHighlight.className + '">' + activeHighlight.label + '</span>'
      : item.autoBreaking ? '<span class="featured-news-label highlight-urgent">ULTIM’ORA · RISCONTRATA SU PIÙ FONTI</span>' : '';
    const featureAction = redazione.auth && !item.isEditorial
      ? '<div class="news-highlight-actions">' + highlightTypes.map(type => {
          const active = state.highlights[type.slot]?.link === item.link;
          return '<button type="button" class="news-feature-toggle ' + type.className + (active ? ' is-featured' : '') + '" data-highlight-slot="' + type.slot + '" data-highlight-url="' + esc(item.link || '') + '">' + (active ? 'RIMUOVI' : type.action) + '</button>';
        }).join('') + '</div>'
      : '';
    return '<article class="news-item' + (activeHighlight ? ' is-featured' : '') + '">'
      + '<time class="news-time">' + tm(item.pubDate) + '</time>'
      + '<button type="button" class="news-category news-category-tag' + (category === 'FOCUS' ? ' news-category-redazione' : category === 'IL RIFORMISTA' ? ' news-category-riformista' : category === '@giutrapani' ? ' news-category-x' : category === 'ISTITUZIONI' ? ' news-category-istituzioni' : category === 'RICERCHE' ? ' news-category-ricerche' : '') + (state.activeCategory === category ? ' is-active' : '') + '" data-category="' + esc(category) + '" aria-pressed="' + (state.activeCategory === category ? 'true' : 'false') + '" title="Filtra per ' + esc(category) + '">' + esc(category) + '</button>'
      + '<div class="news-main">' + featureLabel
      + '<h2 class="news-title"><a href="' + link + '" ' + (item.isEditorial ? '' : 'target="_blank" rel="noopener"') + '>'
      + esc(item.title || 'Senza titolo') + '</a></h2></div>'
      + '<div class="news-source">' + esc(item.source || '') + '</div>'
      + (item.isEditorial ? '<a class="news-link" href="' + link + '" aria-label="Apri approfondimento">APRI ↗</a>' : '<a class="news-link" href="' + link + '" target="_blank" rel="noopener" aria-label="Leggi la notizia">LEGGI ↗</a>')
      + (redazione.auth ? '<button type="button" class="redazione-open" data-title="' + esc(item.title || '') + '" data-source="' + esc(item.source || '') + '" data-url="' + link + '">REDAZIONE</button>' : '')
      + featureAction
      + '</article>'
      + (((state.currentPage - 1) * PAGE_SIZE + index + 1) === 5 ? podcastCard : '')
      + (((state.currentPage - 1) * PAGE_SIZE + index + 1) === 10 ? memeCard : '')
      + (((state.currentPage - 1) * PAGE_SIZE + index + 1) === Number(state.coverage && state.coverage.afterPosts || 5) ? coverageCard : '');
  }).join('');

  el.emptyState.hidden = rows.length > 0;
  el.articles.querySelectorAll('[data-coverage-video]').forEach(button => button.addEventListener('click', () => {
    const videoId = button.dataset.coverageVideo || '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
    const iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(videoId) + '?autoplay=1&rel=0';
    iframe.title = button.getAttribute('aria-label') || 'Video YouTube';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allowFullscreen = true;
    const wrap = document.createElement('div');
    wrap.className = 'coverage-video-frame';
    wrap.appendChild(iframe);
    button.replaceWith(wrap);
    sendInsight('live_open');
  }));
  el.pagination.innerHTML = rows.length > 0
    ? '<div class="pagination-info">Pagina ' + state.currentPage + ' di ' + pageCount + ' · visualizzati ' + ((state.currentPage - 1) * PAGE_SIZE + 1) + '–' + Math.min(state.currentPage * PAGE_SIZE, rows.length) + ' di ' + rows.length + '</div>'
      + '<div class="pagination-controls">'
      + '<button type="button" data-page="prev" ' + (state.currentPage === 1 ? 'disabled' : '') + '>← PRECEDENTE</button>'
      + '<button type="button" data-page="next" ' + (state.currentPage === pageCount ? 'disabled' : '') + '>SUCCESSIVA →</button>'
      + '</div><button type="button" id="login-redazione" class="footer-redazione-button">LOGIN REDAZIONE</button>'
    : '<button type="button" id="login-redazione" class="footer-redazione-button">LOGIN REDAZIONE</button>';
  el.emptyState.textContent = query
    ? 'Nessuna notizia corrisponde alla ricerca.'
    : 'Nessuna notizia disponibile al momento.';
}

function renderErrors() {
  el.newsErrorsList.innerHTML = state.newsErrors.map(error =>
    '<li>' + esc(error.source) + ': ' + esc(error.message) + '</li>').join('');
  el.newsErrorsDetails.hidden = state.newsErrors.length === 0;
}

function renderEditorialHero(){
  if(!editorialHero)return;
  const n=state.editorial;
  if(!n){editorialHero.hidden=true;editorialHero.innerHTML='';return;}
  const href='/redazione.html?id='+encodeURIComponent(n.id);
  editorialHero.innerHTML='<a class="editorial-hero-link" href="'+href+'">'+(n.image_url?'<img class="editorial-hero-image" src="'+esc(n.image_url)+'" alt="">':'')+'<span class="editorial-hero-shade"></span><span class="editorial-hero-copy"><span class="editorial-hero-kicker">EDITORIALE · REDAZIONE</span><strong>'+esc(n.title)+'</strong><span class="editorial-hero-action">LEGGI L’EDITORIALE ↗</span></span></a>';
  editorialHero.hidden=false;
}

async function load(force = false) {
  el.status.textContent = 'Aggiornamento delle fonti…';
  el.refreshBtn.disabled = true;
  try {
    const response = await fetch(force ? '/api/feeds?force=1' : '/api/feeds');
    if (!response.ok) throw new Error('News HTTP ' + response.status);
    const data = await response.json();
    const [editorialResponse, highlightsResponse] = await Promise.all([
      fetch('/api/redazione/published'),
      fetch('/api/highlights')
    ]);
    const editorialData = editorialResponse.ok ? await editorialResponse.json() : { notes:[] };
    const highlightsData = highlightsResponse.ok ? await highlightsResponse.json() : { highlights:{} };
    state.highlights = highlightsData.highlights || {};
    state.featured = state.highlights.featured || null;
    state.editorial = (editorialData.notes || []).find(note => note.title && note.notes) || null;
    renderEditorialHero();
    state.news = [...(data.articles || [])];
    state.newsErrors = data.errors || [];
    if (state.activeCategory !== 'TUTTE' && !state.news.some(item => newsCategory(item) === state.activeCategory)) state.activeCategory = 'TUTTE';
    render();
    renderTrends();
    renderErrors();
    el.status.textContent = data.refreshing
      ? (state.news.length
          ? state.news.length + ' notizie · aggiornamento fonti in corso'
          : 'Primo caricamento delle fonti in corso…')
      : state.news.length + ' notizie · aggiornato ' + new Date().toLocaleTimeString('it-IT');
    if (refreshFollowupTimer) clearTimeout(refreshFollowupTimer);
    refreshFollowupTimer = null;
    // Se il server sta aggiornando in background, ricontrolla in breve:
    // evita di mostrare la raccolta precedente per altri cinque minuti.
    if (data.refreshing) refreshFollowupTimer = setTimeout(() => load(false), 15000);
  } catch (error) {
    el.status.textContent = 'Servizio momentaneamente non raggiungibile.';
    console.error(error);
  } finally {
    el.refreshBtn.disabled = false;
  }
}

el.search.addEventListener('input', () => { state.currentPage = 1; render(); });

document.addEventListener('click',event=>{
  const target=event.target;
  if (target.closest('.feed-special-card a,#podcast-card-link')) sendInsight('podcast_open');
  else if (target.closest('.feed-meme-card a,#media-card-link')) sendInsight('social_open');
  else if (target.closest('.news-title a,.news-link')) sendInsight('article_open');
  else if (target.closest('button[data-keyword]')) sendInsight('trend_filter');
  else if (target.closest('button[data-category]')) sendInsight('category_filter');
});

trendEl.list.addEventListener('click', event => {
  const button = event.target.closest('button[data-keyword]');
  if (!button) return;
  state.activeKeyword = state.activeKeyword === button.dataset.keyword ? '' : button.dataset.keyword;
  state.activeCategory = 'TUTTE';
  state.currentPage = 1;
  renderTrends();
  render();
  el.articles.scrollIntoView({ behavior:'smooth', block:'start' });
});
el.articles.addEventListener('click', async event => {
  const highlightButton = event.target.closest('button[data-highlight-slot]');
  if (highlightButton) {
    if (!redazione.auth) return;
    const slot = highlightButton.dataset.highlightSlot;
    const link = highlightButton.dataset.highlightUrl;
    const removing = Boolean(state.highlights[slot] && state.highlights[slot].link === link);
    highlightButton.disabled = true;
    try {
      const response = removing
        ? await redRequest('/api/redazione/highlights/' + slot, { method:'DELETE' })
        : await redRequest('/api/redazione/highlights/' + slot, {
            method:'POST',
            body:JSON.stringify({ article:state.news.find(item => item.link === link) })
          });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { alert(data.error || 'Operazione non riuscita.'); return; }
      if (removing) delete state.highlights[slot];
      else {
        for (const key of Object.keys(state.highlights)) {
          if (state.highlights[key]?.link === link) delete state.highlights[key];
        }
        state.highlights[slot] = data.article;
      }
      state.featured = state.highlights.featured || null;
      state.currentPage = 1;
      render();
    } catch { alert('Errore di connessione durante l’aggiornamento della notizia.'); }
    return;
  }
  const button = event.target.closest('button[data-category]');
  if (!button) return;
  const selected = button.dataset.category;
  state.activeCategory = state.activeCategory === selected ? 'TUTTE' : selected;
  state.currentPage = 1;
  render();
});

el.refreshBtn.addEventListener('click', () => { sendInsight('manual_refresh'); load(true); });
load();
loadLivePublic();
loadCoveragePublic();
loadGoogleTrends();
setInterval(loadCoveragePublic,120000);
setInterval(loadGoogleTrends,10 * 60 * 1000);
loadPodcastPublic();
loadMediaPublic();
setInterval(load, AUTO_REFRESH_MS);
setInterval(loadLivePublic, 120000);
setInterval(loadPodcastPublic, 120000);
setInterval(loadMediaPublic, 120000);



const pollSection=document.getElementById('poll-section');
const pollContent=document.getElementById('poll-content');
const pollStatus=document.getElementById('poll-status');
let pollSelected=-1;
function getPollVoterId(){
  try{
    let id=sessionStorage.getItem('breaking-poll-voter');
    if(!id){id=crypto.randomUUID();sessionStorage.setItem('breaking-poll-voter',id);}
    return id;
  }catch{return crypto.randomUUID();}
}
const pollVoterId=getPollVoterId();
function renderPublicPoll(data){
  if(!data || !data.visible){pollSection.hidden=true;return;}
  pollSection.hidden=false;
  pollStatus.textContent=data.status==='active'?'APERTO': 'CHIUSO';
  const showResults=data.status==='closed'||data.alreadyVoted;
  const total=Number(data.total||0);
  let html='<h2 class="poll-question">'+esc(data.question)+'</h2>';
  if(showResults){
    html+=(data.options||[]).map(option=>{
      const percent=total?Math.round(option.votes/total*100):0;
      return '<div class="poll-result"><div class="poll-result-head"><span>'+esc(option.label)+'</span><strong>'+percent+'%</strong></div><div class="poll-result-track"><div class="poll-result-fill" style="width:'+percent+'%"></div></div><span class="poll-result-count">'+Number(option.votes).toLocaleString('it-IT')+' voti</span></div>';
    }).join('');
    html+='<div class="poll-footnote">'+total.toLocaleString('it-IT')+' voti totali · '+(data.status==='closed'?'Risultati definitivi':'Risultati aggiornati in tempo reale')+'</div>';
  }else{
    html+='<div class="poll-choices">'+(data.options||[]).map((option,index)=>'<button type="button" class="poll-choice'+(pollSelected===index?' is-selected':'')+'" data-poll-option="'+index+'" aria-pressed="'+(pollSelected===index)+'">'+esc(option.label)+'</button>').join('')+'</div>';
    html+='<button type="button" class="poll-vote-button" id="poll-vote-submit" '+(pollSelected<0?'disabled':'')+'>VOTA</button><div id="poll-vote-message" class="poll-vote-message">Seleziona una risposta per partecipare.</div>';
  }
  pollContent.innerHTML=html;
}
async function loadPollPublic(){
  try{
    const response=await fetch('/api/poll?voterId='+encodeURIComponent(pollVoterId));
    if(response.ok)renderPublicPoll(await response.json());
  }catch(error){console.warn('Sondaggio non disponibile',error);}
}
pollContent.addEventListener('click',async event=>{
  const choice=event.target.closest('[data-poll-option]');
  if(choice){pollSelected=Number(choice.dataset.pollOption);await loadPollPublic();return;}
  if(event.target.closest('#poll-vote-submit')){
    const button=document.getElementById('poll-vote-submit');
    const message=document.getElementById('poll-vote-message');
    if(pollSelected<0||!button)return;
    button.disabled=true;if(message)message.textContent='Registrazione del voto…';
    try{
      const response=await fetch('/api/poll/vote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({voterId:pollVoterId,optionIndex:pollSelected})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok){if(message)message.textContent=result.error||'Voto non registrato.';await loadPollPublic();return;}
      pollSelected=-1;await loadPollPublic();
    }catch{if(message)message.textContent='Connessione non disponibile. Riprova.';button.disabled=false;}
  }
});

// Area privata: la sessione resta attiva nella scheda del browser anche dopo un refresh.
const redazione = { auth: '', notes: [] };
const REDAZIONE_SESSION_KEY = 'breaking-redazione-session';
try { redazione.auth = sessionStorage.getItem(REDAZIONE_SESSION_KEY) || ''; } catch { redazione.auth = ''; }
const loginDialog = document.getElementById('redazione-login');
const loginForm = document.getElementById('redazione-login-form');
const loginMessage = document.getElementById('redazione-login-message');
let pendingRedazioneItem = {};
function showRedazioneLogin(item = {}) { pendingRedazioneItem = item || {}; loginMessage.textContent = ''; loginForm.reset(); loginDialog.hidden = false; loginDialog.setAttribute('aria-hidden','false'); document.body.classList.add('redazione-lock'); setTimeout(() => document.getElementById('redazione-username').focus(), 0); }
function hideRedazioneLogin() { loginDialog.hidden = true; loginDialog.setAttribute('aria-hidden','true'); document.body.classList.remove('redazione-lock'); }
loginDialog.querySelectorAll('[data-login-close]').forEach(node => node.addEventListener('click', hideRedazioneLogin));
const redPanel = document.getElementById('redazione-panel');
const redForm = document.getElementById('redazione-form');
const redMessage = document.getElementById('redazione-message');
const redList = document.getElementById('redazione-notes-list');
const insightEls = {
  active:document.getElementById('insight-active'),
  editorial:document.getElementById('insight-editorial'),
  visits:document.getElementById('insight-visits'),
  articles:document.getElementById('insight-articles'),
  interactions:document.getElementById('insight-interactions'),
  days:document.getElementById('insight-days'),
  breakdown:document.getElementById('insight-breakdown'),
  message:document.getElementById('insight-message')
};
const insightLabels = {
  article_open:'Aperture articoli',
  podcast_open:'Aperture Podcast',
  social_open:'Aperture Social',
  trend_filter:'Filtri Trend',
  category_filter:'Filtri categoria',
  manual_refresh:'Aggiornamenti manuali'
};
function renderInsights(data) {
  const today = data.today || {};
  const interactions = Object.entries(today).filter(([key])=>key!=='visit').reduce((sum,[,value])=>sum+Number(value||0),0);
  insightEls.active.textContent = Number(data.activeSessions||0).toLocaleString('it-IT');
  insightEls.editorial.textContent = Number(data.editorialSessions||0).toLocaleString('it-IT');
  insightEls.visits.textContent = Number(today.visit||0).toLocaleString('it-IT');
  insightEls.articles.textContent = Number(today.article_open||0).toLocaleString('it-IT');
  insightEls.interactions.textContent = interactions.toLocaleString('it-IT');
  const days = data.days || [];
  const max = Math.max(1,...days.map(day=>Number(day.visits||0)));
  insightEls.days.innerHTML = days.map(day=>{
    const date = new Date(day.day+'T12:00:00');
    const label = date.toLocaleDateString('it-IT',{weekday:'short'}).replace('.','');
    const value = Number(day.visits||0);
    const height = Math.max(3,Math.round(value/max*64));
    return '<div class="insight-day"><strong>'+value+'</strong><span class="insight-day-bar" style="height:'+height+'px"></span><small>'+esc(label)+'</small></div>';
  }).join('') || '<span>Nessun dato disponibile.</span>';
  const events = (data.events||[]).filter(row=>row.event!=='visit' && insightLabels[row.event]).sort((a,b)=>b.count-a.count);
  insightEls.breakdown.innerHTML = events.length ? events.map(row=>'<div class="insight-breakdown-row"><span>'+esc(insightLabels[row.event])+'</span><strong>'+Number(row.count).toLocaleString('it-IT')+'</strong></div>').join('') : 'Nessuna interazione registrata oggi.';
  insightEls.message.textContent = 'Aggiornato alle '+new Date(data.refreshedAt||Date.now()).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'});
}
async function loadInsightsAdmin() {
  try {
    const response = await redRequest('/api/redazione/insights');
    const data = await response.json().catch(()=>({}));
    if (!response.ok) { insightEls.message.textContent = data.error || 'Statistiche non disponibili.'; return; }
    renderInsights(data);
  } catch { insightEls.message.textContent = 'Impossibile caricare gli Insight.'; }
}
document.getElementById('insight-refresh').addEventListener('click',loadInsightsAdmin);
setInterval(()=>{if(redazione.auth && redPanel.classList.contains('is-open')) loadInsightsAdmin();},30000);
const rf = {
  id: document.getElementById('redazione-id'),
  title: document.getElementById('redazione-title'),
  source: document.getElementById('redazione-source'),
  url: document.getElementById('redazione-url'),
  image: document.getElementById('redazione-image'),
  notes: document.getElementById('redazione-notes'),
};

const pollAdmin={
 question:document.getElementById('poll-admin-question'),
 options:[0,1,2,3].map(index=>document.getElementById('poll-admin-option-'+index)),
 start:document.getElementById('poll-admin-start'),
 end:document.getElementById('poll-admin-end'),
 message:document.getElementById('poll-admin-message'),
 results:document.getElementById('poll-admin-results')
};
function toLocalDateTime(value){
 if(!value)return '';
 const date=new Date(value),offset=date.getTimezoneOffset()*60000;
 return new Date(date.getTime()-offset).toISOString().slice(0,16);
}
async function loadPollAdmin(){
 try{
  const response=await redRequest('/api/redazione/poll');
  const data=await response.json().catch(()=>({}));
  if(!response.ok){pollAdmin.message.textContent=data.error||'Impostazioni sondaggio non disponibili.';return;}
  pollAdmin.question.value=data.question||'';
  pollAdmin.options.forEach((input,index)=>input.value=data.options?.[index]?.label||'');
  pollAdmin.start.value=toLocalDateTime(data.startsAt);
  pollAdmin.end.value=toLocalDateTime(data.endsAt);
  pollAdmin.message.textContent=data.visible===false && data.question?'Sondaggio ritirato dalla homepage.':data.status==='active'?'Sondaggio attualmente aperto.':data.status==='scheduled'?'Sondaggio programmato.':data.status==='closed'?'Ultimo sondaggio chiuso.':'Nessun sondaggio configurato.';
  pollAdmin.results.textContent='Partecipazioni registrate: '+Number(data.total||0).toLocaleString('it-IT');
 }catch{pollAdmin.message.textContent='Impossibile caricare il sondaggio.';}
}
document.getElementById('poll-save').addEventListener('click',async()=>{
 const options=pollAdmin.options.map(input=>input.value.trim()).filter(Boolean);
 const payload={question:pollAdmin.question.value.trim(),options,startsAt:pollAdmin.start.value?new Date(pollAdmin.start.value).toISOString():'',endsAt:pollAdmin.end.value?new Date(pollAdmin.end.value).toISOString():'',enabled:true};
 pollAdmin.message.textContent='Salvataggio in corso…';
 try{
  const response=await redRequest('/api/redazione/poll',{method:'PUT',body:JSON.stringify(payload)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){pollAdmin.message.textContent=data.error||'Salvataggio non riuscito.';return;}
  pollAdmin.message.textContent=data.status==='active'?'Sondaggio pubblicato e attivo.':data.status==='scheduled'?'Sondaggio salvato e programmato.':'Sondaggio salvato: controlla il periodo impostato.';
  await loadPollAdmin();await loadPollPublic();
 }catch{pollAdmin.message.textContent='Errore di connessione durante il salvataggio.';}
});
document.getElementById('poll-close').addEventListener('click',async()=>{
 if(!confirm('Vuoi chiudere il sondaggio e mostrare i risultati definitivi?'))return;
 pollAdmin.message.textContent='Chiusura in corso…';
 try{
  const response=await redRequest('/api/redazione/poll/close',{method:'POST'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){pollAdmin.message.textContent=data.error||'Chiusura non riuscita.';return;}
  pollAdmin.message.textContent='Sondaggio chiuso. I risultati restano visibili.';
  await loadPollAdmin();await loadPollPublic();
 }catch{pollAdmin.message.textContent='Errore durante la chiusura.';}
});

document.getElementById('poll-hide').addEventListener('click',async()=>{
  if(!confirm('Ritirare il sondaggio dalla homepage? Le risposte raccolte saranno conservate.'))return;
  pollAdmin.message.textContent='Ritiro in corso…';
  try{
    const response=await redRequest('/api/redazione/poll/hide',{method:'POST'});
    const data=await response.json().catch(()=>({}));
    if(!response.ok){pollAdmin.message.textContent=data.error||'Ritiro non riuscito.';return;}
    pollAdmin.message.textContent='Sondaggio ritirato dalla homepage. Le risposte sono conservate.';
    pollSection.hidden=true;
    await loadPollAdmin();await loadPollPublic();
  }catch{pollAdmin.message.textContent='Errore di connessione durante il ritiro.';}
});

const imagePreview = document.getElementById('redazione-image-preview');
const imagePreviewImg = document.getElementById('redazione-image-preview-img');
function updateRedazioneImagePreview() {
  const value = rf.image.value.trim();
  imagePreview.hidden = !value;
  if (value) imagePreviewImg.src = value;
  else imagePreviewImg.removeAttribute('src');
}
rf.image.addEventListener('input', updateRedazioneImagePreview);
imagePreviewImg.addEventListener('error', () => { imagePreview.hidden = true; });
imagePreviewImg.addEventListener('load', () => { imagePreview.hidden = false; });
async function redRequest(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (redazione.auth) headers.Authorization = redazione.auth;
  if (options.body) headers['Content-Type'] = 'application/json';
  return fetch(url, { ...options, headers });
}
async function redLogin(user, pass) {
  const candidate = 'Basic ' + btoa(unescape(encodeURIComponent(user + ':' + pass)));
  const response = await fetch('/api/redazione/notes', { headers:{ Authorization:candidate } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 || response.status === 403) { loginMessage.textContent = 'Credenziali non corrette. Controlla nome utente e password.'; return false; }
  if (!response.ok) { loginMessage.textContent = data.error || 'Area redazionale temporaneamente non disponibile.'; return false; }
  redazione.auth = candidate;
  try { sessionStorage.setItem(REDAZIONE_SESSION_KEY, candidate); } catch {}
  redazione.notes = data.notes || [];
  insightAudience = 'redazione';
  sendInsight('heartbeat');
  hideRedazioneLogin();
  openRedPanel(pendingRedazioneItem, true);
  renderRedArchive();
  await loadLiveAdmin(); await loadCoverageAdmin(); await loadPodcastAdmin(); await loadMediaAdmin(); await loadPollAdmin(); await loadInsightsAdmin(); render();
  return true;
}
async function restoreRedazioneSession() {
  if (!redazione.auth) return;
  try {
    const response = await fetch('/api/redazione/notes', { headers:{ Authorization:redazione.auth } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      redazione.auth = '';
      try { sessionStorage.removeItem(REDAZIONE_SESSION_KEY); } catch {}
      if (response.status !== 401 && response.status !== 403) console.warn('Sessione redazione non verificabile:', data.error || response.status);
      return;
    }
    redazione.notes = data.notes || [];
    insightAudience = 'redazione';
    renderRedArchive();
    render();
    await loadLiveAdmin(); await loadCoverageAdmin(); await loadPodcastAdmin(); await loadMediaAdmin(); await loadPollAdmin(); await loadInsightsAdmin();
  } catch (error) {
    console.warn('Ripristino sessione redazione non riuscito:', error);
  }
}
restoreRedazioneSession();

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = document.getElementById('redazione-login-submit');
  submit.disabled = true; loginMessage.textContent = 'Verifica delle credenziali…';
  try { await redLogin(document.getElementById('redazione-username').value.trim(), document.getElementById('redazione-password').value); }
  catch { loginMessage.textContent = 'Errore di connessione. Riprova.'; }
  finally { submit.disabled = false; }
});
function renderRedArchive() {
  if (!redazione.notes.length) { redList.textContent = 'Nessuna nota salvata.'; return; }
  redList.innerHTML = redazione.notes.map(note =>
    '<article class="redazione-note"><button type="button" class="redazione-note-title" data-edit-note="' + note.id + '">' + esc(note.title || 'Senza titolo') + '</button><span>' + (note.published_at ? 'PUBBLICATO' : 'BOZZA') + '</span><div class="redazione-note-tools"><button type="button" class="redazione-edit" data-edit-note="' + note.id + '">MODIFICA</button>' + (note.published_at ? '<button type="button" data-unpublish-note="' + note.id + '">RITIRA</button>' : '<button type="button" data-publish-note="' + note.id + '">PUBBLICA</button>') + '<button type="button" class="redazione-delete" data-delete-note="' + note.id + '">ELIMINA</button></div></article>'
  ).join('');
}
async function refreshRedArchive() {
  const response = await redRequest('/api/redazione/notes');
  if (response.ok) { redazione.notes = (await response.json()).notes || []; renderRedArchive(); load(); }
}
function openRedPanel(item, authenticated = false) {
  if (!redazione.auth && !authenticated) { showRedazioneLogin(item); return; }
  redPanel.classList.add('is-open'); redPanel.setAttribute('aria-hidden','false');
  document.body.classList.add('redazione-lock'); redForm.reset(); rf.id.value = '';
  rf.title.value = item.title || ''; rf.source.value = item.source || ''; rf.url.value = item.url || ''; rf.image.value = ''; updateRedazioneImagePreview();
  redMessage.textContent = '';
}
function closeRedPanel() {
  redPanel.classList.remove('is-open'); redPanel.setAttribute('aria-hidden','true');
  document.body.classList.remove('redazione-lock');
}
// L'accesso alla redazione è disponibile dal footer del flusso.
el.pagination.addEventListener('click', event => {
  const pageButton = event.target.closest('[data-page]');
  if (pageButton) {
    state.currentPage += pageButton.dataset.page === 'next' ? 1 : -1;
    render();
    document.getElementById('articles').scrollIntoView({ behavior:'smooth', block:'start' });
    return;
  }
  if (event.target.closest('#login-redazione')) showRedazioneLogin({});
});
document.addEventListener('click', async event => {
  const open = event.target.closest('.redazione-open');
  if (open) openRedPanel({ title:open.dataset.title, source:open.dataset.source, url:open.dataset.url });
  if (event.target.closest('[data-redazione-close]')) closeRedPanel();
  const edit = event.target.closest('[data-edit-note]');
  if (edit) {
    const note = redazione.notes.find(item => String(item.id) === edit.dataset.editNote);
    if (!note) return;
    rf.id.value = note.id; rf.title.value = note.title || ''; rf.source.value = ''; rf.url.value = '';
    rf.url.value = ''; rf.image.value = note.image_url || ''; updateRedazioneImagePreview(); rf.notes.value = note.notes || '';
    redForm.querySelector('button[type="submit"]').textContent = 'SALVA MODIFICHE';
    redMessage.textContent = 'Stai modificando un editoriale esistente. Le modifiche aggiorneranno la stessa pagina.';
    document.querySelector('.redazione-content').scrollTop = 0;
  }
  const publish = event.target.closest('[data-publish-note]');
  const unpublish = event.target.closest('[data-unpublish-note]');
  if (publish || unpublish) {
    const id = (publish || unpublish).dataset[publish ? 'publishNote' : 'unpublishNote'];
    const action = publish ? 'publish' : 'unpublish';
    const response = await redRequest('/api/redazione/notes/' + id + '/' + action, { method:'POST' });
    if (response.ok) { redMessage.textContent = publish ? 'Editoriale pubblicato in cima alla homepage.' : 'Editoriale ritirato dalla homepage.'; await refreshRedArchive(); }
    else redMessage.textContent = 'Operazione non riuscita.';
  }
  const del = event.target.closest('[data-delete-note]');
  if (del && confirm('Vuoi eliminare definitivamente questa nota?')) {
    const response = await redRequest('/api/redazione/notes/' + del.dataset.deleteNote, { method:'DELETE' });
    if (response.ok) refreshRedArchive();
  }
});
document.getElementById('redazione-new').addEventListener('click', () => {
  redForm.reset(); rf.id.value = ''; redForm.querySelector('button[type="submit"]').textContent = 'SALVA EDITORIALE'; updateRedazioneImagePreview(); redMessage.textContent = 'Nuovo editoriale pronto.';
});
redForm.addEventListener('submit', async event => {
  event.preventDefault();
  const payload = { title:rf.title.value.trim(), source:'', original_url:'', image_url:rf.image.value.trim(), notes:rf.notes.value, extra_links:'' };
  const id = rf.id.value;
  const response = await redRequest('/api/redazione/notes' + (id ? '/' + id : ''), { method:id ? 'PUT' : 'POST', body:JSON.stringify(payload) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { redMessage.textContent = data.error || 'Salvataggio non riuscito.'; return; }
  redMessage.textContent = id ? 'Modifiche all’editoriale salvate.' : 'Editoriale salvato in archivio: puoi pubblicarlo dall’archivio.'; rf.id.value = ''; redForm.querySelector('button[type="submit"]').textContent = 'SALVA NELL’ARCHIVIO'; await refreshRedArchive();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeRedPanel(); });


const liveEls = {
  section: document.getElementById('live-section'), grid:document.getElementById('live-screen-grid'),
  countLabel:document.getElementById('live-screen-count-label'), title:document.getElementById('live-title'),
  description:document.getElementById('live-description'), screenCount:document.getElementById('live-screen-count'),
  screenFields:document.getElementById('live-screen-fields'), adminTitle:document.getElementById('live-admin-title'),
  adminDescription:document.getElementById('live-admin-description'), message:document.getElementById('live-admin-message')
};
const coverageEls = {
  enabled:document.getElementById('coverage-enabled'), afterPosts:document.getElementById('coverage-after-posts'),
  title:document.getElementById('coverage-admin-title'), description:document.getElementById('coverage-admin-description'),
  screenCount:document.getElementById('coverage-screen-count'), screenFields:document.getElementById('coverage-screen-fields'),
  message:document.getElementById('coverage-admin-message')
};
const podcastEls = {
  section: document.getElementById('podcast-section'), player: document.getElementById('podcast-player'),
  title: document.getElementById('podcast-title'), description: document.getElementById('podcast-description'),
  url: document.getElementById('podcast-url'), adminTitle: document.getElementById('podcast-admin-title'),
  adminDescription: document.getElementById('podcast-admin-description'), message: document.getElementById('podcast-admin-message')
};
function renderPodcast(data) {
  state.podcast = data || null;
  const enabled = Boolean(data && data.enabled && data.url);
  podcastEls.section.hidden = !enabled;
  if (!enabled) { podcastEls.player && (podcastEls.player.src = ''); return; }
  podcastEls.section.querySelector('#podcast-card-link').href = data.url;
  podcastEls.title.textContent = data.title || 'Il Podcast';
  podcastEls.description.textContent = data.description || '';
  podcastEls.description.hidden = !data.description;
  render();
}
async function loadPodcastPublic() {
  try { const response = await fetch('/api/podcast'); if (response.ok) renderPodcast(await response.json()); }
  catch (error) { console.warn('Podcast non disponibile', error); }
}
async function loadPodcastAdmin() {
  try {
    const response = await redRequest('/api/redazione/podcast');
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { podcastEls.message.textContent = data.error || 'Impostazioni podcast non disponibili.'; return; }
    podcastEls.url.value = data.url || ''; podcastEls.adminTitle.value = data.title || '';
    podcastEls.adminDescription.value = data.description || '';
    podcastEls.message.textContent = data.enabled ? 'Podcast attualmente pubblicato.' : 'Nessun podcast pubblicato.';
  } catch { podcastEls.message.textContent = 'Impossibile caricare le impostazioni del podcast.'; }
}
document.getElementById('podcast-save').addEventListener('click', async () => {
  const payload = { url:podcastEls.url.value.trim(), title:podcastEls.adminTitle.value.trim(), description:podcastEls.adminDescription.value.trim(), enabled:true };
  podcastEls.message.textContent = 'Pubblicazione in corso…';
  try {
    const response = await redRequest('/api/redazione/podcast', { method:'PUT', body:JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { podcastEls.message.textContent = data.error || 'Pubblicazione non riuscita.'; return; }
    podcastEls.message.textContent = 'Podcast pubblicato nella homepage.'; renderPodcast(data);
  } catch { podcastEls.message.textContent = 'Errore di connessione durante la pubblicazione.'; }
});
document.getElementById('podcast-disable').addEventListener('click', async () => {
  podcastEls.message.textContent = 'Ritiro in corso…';
  try {
    const response = await redRequest('/api/redazione/podcast', { method:'PUT', body:JSON.stringify({ enabled:false }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { podcastEls.message.textContent = data.error || 'Ritiro non riuscito.'; return; }
    podcastEls.message.textContent = 'Podcast ritirato dalla homepage.'; renderPodcast(data);
  } catch { podcastEls.message.textContent = 'Errore di connessione durante il ritiro.'; }
});

const mediaEls = {
  section:document.getElementById('media-section'), embed:document.getElementById('media-embed'),
  title:document.getElementById('media-title'), caption:document.getElementById('media-caption'),
  url:document.getElementById('media-url'), adminTitle:document.getElementById('media-admin-title'),
  adminCaption:document.getElementById('media-admin-caption'), message:document.getElementById('media-admin-message')
};
let xWidgetsLoading = null;
function loadXWidgets() {
  if (window.twttr && window.twttr.widgets) return Promise.resolve(window.twttr);
  if (xWidgetsLoading) return xWidgetsLoading;
  xWidgetsLoading = new Promise((resolve,reject) => {
    let script = document.querySelector('script[data-breaking-x-widgets]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://platform.twitter.com/widgets.js';
      script.async = true;
      script.charset = 'utf-8';
      script.dataset.breakingXWidgets = 'true';
      document.body.appendChild(script);
    }
    script.addEventListener('load', () => resolve(window.twttr), { once:true });
    script.addEventListener('error', reject, { once:true });
    if (window.twttr && window.twttr.ready) window.twttr.ready(() => resolve(window.twttr));
  });
  return xWidgetsLoading;
}
function renderMedia(data) {
  state.media = data || null;
  const enabled = Boolean(data && data.enabled && data.postUrl);
  mediaEls.section.hidden = !enabled;
  if (!enabled) {
    render();
    return;
  }
  mediaEls.section.querySelector('#media-card-link').href = data.postUrl;
  mediaEls.title.textContent = data.title || 'Il meme';
  mediaEls.caption.textContent = data.caption || '';
  mediaEls.caption.hidden = !data.caption;
  render();
}
async function loadMediaPublic() {
  try { const response = await fetch('/api/media'); if (response.ok) renderMedia(await response.json()); }
  catch (error) { console.warn('Media non disponibile', error); }
}
async function loadMediaAdmin() {
  try {
    const response = await redRequest('/api/redazione/media');
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { mediaEls.message.textContent = data.error || 'Impostazioni media non disponibili.'; return; }
    mediaEls.url.value = data.url || ''; mediaEls.adminTitle.value = data.title || '';
    mediaEls.adminCaption.value = data.caption || '';
    mediaEls.message.textContent = data.enabled ? 'Contenuto attualmente pubblicato.' : 'Nessun contenuto media pubblicato.';
  } catch { mediaEls.message.textContent = 'Impossibile caricare le impostazioni media.'; }
}
document.getElementById('media-save').addEventListener('click', async () => {
  const payload = { url:mediaEls.url.value.trim(), title:mediaEls.adminTitle.value.trim(), caption:mediaEls.adminCaption.value.trim(), enabled:true };
  mediaEls.message.textContent = 'Pubblicazione in corso…';
  try {
    const response = await redRequest('/api/redazione/media', { method:'PUT', body:JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { mediaEls.message.textContent = data.error || 'Pubblicazione non riuscita.'; return; }
    mediaEls.message.textContent = 'Contenuto pubblicato nella homepage.'; renderMedia(data);
  } catch { mediaEls.message.textContent = 'Errore di connessione durante la pubblicazione.'; }
});
document.getElementById('media-disable').addEventListener('click', async () => {
  mediaEls.message.textContent = 'Ritiro in corso…';
  try {
    const response = await redRequest('/api/redazione/media', { method:'PUT', body:JSON.stringify({ enabled:false }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { mediaEls.message.textContent = data.error || 'Ritiro non riuscito.'; return; }
    mediaEls.message.textContent = 'Contenuto ritirato dalla homepage.'; renderMedia(data);
  } catch { mediaEls.message.textContent = 'Errore di connessione durante il ritiro.'; }
});

function youtubeWatchUrl(videoId) { return 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoId); }
function renderLive(data) {
  const screens=(Array.isArray(data&&data.screens)&&data.screens.length?data.screens.filter(x=>x&&x.videoId):(data&&data.videoId?[{videoId:data.videoId,label:''}]:[])).slice(0,1);
  const enabled=Boolean(data&&data.enabled&&screens.length);
  liveEls.section.hidden=!enabled;liveEls.grid.replaceChildren();
  if(!enabled)return;
  const count=Math.min(4,screens.length);liveEls.grid.dataset.count=String(count);
  liveEls.countLabel.textContent='';liveEls.countLabel.hidden=true;
  liveEls.title.textContent=data.title||'Dirette in tempo reale';liveEls.title.hidden=!data.title;
  liveEls.description.textContent=data.description||'';liveEls.description.hidden=!data.description;
  screens.slice(0,4).forEach((screen,index)=>{
    const videoId=String(screen.videoId||'');if(!/^[A-Za-z0-9_-]{11}$/.test(videoId))return;
    const card=document.createElement('article');card.className='live-screen-card';
    if(screen.label){const label=document.createElement('h3');label.className='live-screen-label';label.textContent=screen.label;card.appendChild(label);}
    const wrap=document.createElement('div');wrap.className='live-player-wrap live-screen-player';
    const button=document.createElement('button');button.type='button';button.className='live-load-button';button.setAttribute('aria-label','Avvia la diretta YouTube '+(index+1));
    button.style.backgroundImage='linear-gradient(0deg,rgba(8,18,30,.48),rgba(8,18,30,.12)),url("https://i.ytimg.com/vi/'+encodeURIComponent(videoId)+'/hqdefault.jpg")';
    const icon=document.createElement('span');icon.className='live-play-icon';icon.setAttribute('aria-hidden','true');
    const textLabel=document.createElement('span');textLabel.className='live-load-label';textLabel.textContent='AVVIA DIRETTA '+(index+1);button.append(icon,textLabel);
    const iframe=document.createElement('iframe');iframe.hidden=true;iframe.title=screen.label||('Diretta YouTube '+(index+1));iframe.src='';
    iframe.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';iframe.referrerPolicy='strict-origin-when-cross-origin';iframe.allowFullscreen=true;
    button.addEventListener('click',()=>{iframe.src='https://www.youtube-nocookie.com/embed/'+encodeURIComponent(videoId)+'?autoplay=1&rel=0';iframe.hidden=false;button.hidden=true;sendInsight('live_open');});
    wrap.append(button,iframe);card.appendChild(wrap);liveEls.grid.appendChild(card);
  });
}
async function loadLivePublic(){try{const r=await fetch('/api/live');if(r.ok)renderLive(await r.json());}catch(e){console.warn('Stato LIVE non disponibile',e);}}
function renderCoverage(data){state.coverage=data||null;render();}
async function loadCoveragePublic(){try{const r=await fetch('/api/coverage');if(r.ok)renderCoverage(await r.json());}catch(e){console.warn('COVERAGE non disponibile',e);}}
async function loadGoogleTrends(){
  try{const response=await fetch('/api/trends');if(!response.ok)throw new Error('Trend HTTP '+response.status);const data=await response.json();state.googleTrendTopics=Array.isArray(data.topics)?data.topics:[];renderTrends();}
  catch(error){console.warn('Trend Google News non disponibili:',error.message);}
}
async function loadCoverageAdmin(){
  try{
    const r=await redRequest('/api/redazione/coverage'),data=await r.json().catch(()=>({}));
    if(!r.ok){coverageEls.message.textContent=data.error||'Impostazioni COVERAGE non disponibili.';return;}
    coverageEls.enabled.value=String(data.enabled===true);
    coverageEls.afterPosts.value=String(data.afterPosts||5);
    coverageEls.title.value=data.title||'COVERAGE';
    coverageEls.description.value=data.description||'';
    const screens=Array.isArray(data.screens)?data.screens:[];
    const count=Math.max(1,Math.min(3,screens.length||1));
    coverageEls.screenCount.value=String(count);
    coverageEls.screenFields.querySelectorAll('[data-coverage-screen]').forEach(field=>{
      const i=Number(field.dataset.coverageScreen)-1,screen=screens[i]||{};
      field.querySelector('input[type="url"]').value=screen.videoId?youtubeWatchUrl(screen.videoId):'';
      field.querySelector('input[id$="-title"]').value=screen.title||'';
      field.querySelector('input[id$="-channel"]').value=screen.channel||'';
      field.hidden=i>=count;
    });
    syncCoverageFields();
    coverageEls.message.textContent=data.enabled?'COVERAGE pubblicato dopo '+data.afterPosts+' articoli.':'COVERAGE non pubblicato. Le impostazioni possono essere preparate e salvate.';
  }catch{coverageEls.message.textContent='Impossibile caricare le impostazioni COVERAGE.';}
}
function syncCoverageFields(){
  const count=Math.max(1,Math.min(3,Number(coverageEls.screenCount.value)||1));
  coverageEls.screenFields.querySelectorAll('[data-coverage-screen]').forEach(field=>{field.hidden=Number(field.dataset.coverageScreen)>count;});
}
coverageEls.screenCount.addEventListener('change',syncCoverageFields);
async function saveCoverage(enabled){
  const count=Number(coverageEls.screenCount.value),screens=[];
  for(let i=1;i<=count;i++){
    const field=coverageEls.screenFields.querySelector('[data-coverage-screen="'+i+'"]');
    screens.push({url:field.querySelector('input[type="url"]').value.trim(),title:field.querySelector('input[id$="-title"]').value.trim(),channel:field.querySelector('input[id$="-channel"]').value.trim()});
  }
  const payload={enabled,afterPosts:Number(coverageEls.afterPosts.value||5),title:coverageEls.title.value.trim(),description:coverageEls.description.value.trim(),screens};
  coverageEls.message.textContent=enabled?'Pubblicazione di COVERAGE in corso…':'Ritiro di COVERAGE in corso…';
  try{
    const r=await redRequest('/api/redazione/coverage',{method:'PUT',body:JSON.stringify(payload)}),data=await r.json().catch(()=>({}));
    if(!r.ok){coverageEls.message.textContent=data.error||'Operazione non riuscita.';return;}
    coverageEls.message.textContent=enabled?'COVERAGE pubblicato dopo '+data.afterPosts+' articoli.':'COVERAGE ritirato dalla homepage. Le impostazioni restano disponibili.';
    renderCoverage(data);
  }catch{coverageEls.message.textContent='Errore di connessione durante il salvataggio di COVERAGE.';}
}
document.getElementById('coverage-save').addEventListener('click',()=>saveCoverage(coverageEls.enabled.value==='true'));
document.getElementById('coverage-disable').addEventListener('click',()=>{coverageEls.enabled.value='false';saveCoverage(false);});

async function loadLiveAdmin(){
  try{
    const r=await redRequest('/api/redazione/live'),data=await r.json().catch(()=>({}));
    if(!r.ok){liveEls.message.textContent=data.error||'Impostazioni LIVE non disponibili.';return;}
    const screen=(Array.isArray(data.screens)&&data.screens[0])||(data.videoId?{videoId:data.videoId,label:''}:{});
    const field=liveEls.screenFields.querySelector('[data-screen="1"]');
    field.querySelector('input[type="url"]').value=screen.videoId?youtubeWatchUrl(screen.videoId):'';
    const labelInput=field.querySelector('input[type="text"]');if(labelInput)labelInput.value=screen.label||'';
    liveEls.adminTitle.value=data.title||'';liveEls.adminDescription.value=data.description||'';
    liveEls.message.textContent=data.enabled?'LIVE pubblicata.':'LIVE non pubblicata. Puoi preparare una diretta.';
  }catch{liveEls.message.textContent='Impossibile caricare le impostazioni LIVE.';}
}

document.getElementById('live-save').addEventListener('click',async()=>{
  const field=liveEls.screenFields.querySelector('[data-screen="1"]');
  const screens=[{url:field.querySelector('input[type="url"]').value.trim(),label:field.querySelector('input[type="text"]').value.trim()}];
  const payload={screens,screenCount:1,title:liveEls.adminTitle.value.trim(),description:liveEls.adminDescription.value.trim(),enabled:true};
  liveEls.message.textContent='Pubblicazione della diretta in corso…';
  try{const r=await redRequest('/api/redazione/live',{method:'PUT',body:JSON.stringify(payload)}),data=await r.json().catch(()=>({}));
    if(!r.ok){liveEls.message.textContent=data.error||'Pubblicazione non riuscita.';return;}
    liveEls.message.textContent='LIVE pubblicata nella homepage.';renderLive(data);
  }catch{liveEls.message.textContent='Errore di connessione durante la pubblicazione.';}
});
document.getElementById('live-disable').addEventListener('click',async()=>{
  liveEls.message.textContent='Ritiro della LIVE in corso…';
  try{const r=await redRequest('/api/redazione/live',{method:'PUT',body:JSON.stringify({enabled:false})}),data=await r.json().catch(()=>({}));
    if(!r.ok){liveEls.message.textContent=data.error||'Ritiro non riuscito.';return;}
    liveEls.message.textContent='LIVE ritirata dalla homepage. Il link resta salvato in Redazione.';renderLive(data);
  }catch{liveEls.message.textContent='Errore di connessione durante il ritiro.';}
});

loadPollPublic();
setInterval(loadPollPublic,10000);
