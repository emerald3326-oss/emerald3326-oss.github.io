/**
 * 내 주식 노트 — Google Apps Script 서버 코드
 * 설정 방법은 README.md 참고. 웹 앱은 반드시 "액세스 권한: 나만"으로 배포하세요.
 */

const MODEL = 'claude-opus-5-6';
const MARKETS = ['KRX', 'KOSDAQ', 'NASDAQ', 'NYSE', 'NYSEARCA'];
const SHEETS = {
  holdings: ['id', '종목명', '시장', '종목코드', '보유수', '구매가', '자동시세', '직접입력가'],
  news: ['수집시각', '종목명', '제목', '언론사', '링크', '게시시각'],
  reports: ['id', '작성시각', '기업명', '본문']
};
const NEWS_KEEP_DAYS = 14;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('내 주식 노트')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 처음 한 번 편집기에서 실행: 시트 생성 + 매일 아침 8시 뉴스 수집 예약 */
function setup() {
  Object.keys(SHEETS).forEach(sheet_);
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'collectNews')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('collectNews').timeBased().everyDays(1).atHour(8).create();
  Logger.log('설정 완료. 데이터 시트: ' + book_().getUrl());
}

/* ---------- 저장소 ---------- */

function book_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create('내 주식 노트 데이터');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function sheet_(key) {
  const ss = book_();
  let sh = ss.getSheetByName(key);
  if (!sh) {
    sh = ss.insertSheet(key);
    sh.appendRow(SHEETS[key]);
    sh.setFrozenRows(1);
    if (key === 'holdings') sh.getRange('D:D').setNumberFormat('@'); // 앞자리 0 유지
  }
  return sh;
}

function rows_(key) {
  const sh = sheet_(key);
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, sh.getLastColumn()).getValues() : [];
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// 시트에서 수식으로 해석되지 않도록 앞의 = + - @ 제거
function text_(v, max) {
  return String(v || '').replace(/^[\s=+\-@]+/, '').trim().slice(0, max);
}

/* ---------- 보유주식 ---------- */

function getHoldings() {
  SpreadsheetApp.flush();
  return rows_('holdings').map(r => {
    const qty = Number(r[4]), buy = Number(r[5]);
    const manual = Number(r[7]) > 0;
    const price = manual ? Number(r[7]) : (Number(r[6]) > 0 ? Number(r[6]) : null);
    return {
      id: String(r[0]), name: String(r[1]), market: String(r[2]), code: String(r[3]),
      qty: qty, buy: buy, price: price, manual: manual,
      currency: (r[2] === 'KRX' || r[2] === 'KOSDAQ') ? 'KRW' : 'USD',
      profit: price === null ? null : (price - buy) * qty,
      rate: price === null ? null : (price / buy - 1) * 100
    };
  });
}

function saveHolding(h) {
  const name = text_(h.name, 40);
  const market = String(h.market);
  const code = String(h.code || '').trim().toUpperCase();
  const qty = Number(h.qty), buy = Number(h.buy), manual = Number(h.manual) || '';
  if (!name) throw new Error('종목명을 입력하세요.');
  if (MARKETS.indexOf(market) < 0) throw new Error('시장을 선택하세요.');
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(code)) throw new Error('종목코드를 확인하세요.');
  if (!(qty > 0) || !(buy > 0)) throw new Error('보유수와 구매가는 0보다 커야 합니다.');
  if (manual !== '' && !(manual > 0)) throw new Error('현재가는 0보다 커야 합니다.');

  withLock_(() => {
    const sh = sheet_('holdings');
    const i = rows_('holdings').findIndex(r => String(r[0]) === String(h.id));
    const row = i >= 0 ? i + 2 : sh.getLastRow() + 1;
    const id = i >= 0 ? String(h.id) : Utilities.getUuid();
    sh.getRange(row, 4).setNumberFormat('@');
    sh.getRange(row, 1, 1, 8).setValues([[id, name, market, code, qty, buy, '', manual]]);
    sh.getRange(row, 7).setFormula('=IFERROR(GOOGLEFINANCE("' + market + ':' + code + '","price"),"")');
  });
  return getHoldings();
}

function deleteHolding(id) {
  withLock_(() => {
    const i = rows_('holdings').findIndex(r => String(r[0]) === String(id));
    if (i >= 0) sheet_('holdings').deleteRow(i + 2);
  });
  return getHoldings();
}

/* ---------- 뉴스 ---------- */

/** 매일 트리거 + "지금 새로고침" 버튼 */
function collectNews() {
  const names = [...new Set(rows_('holdings').map(r => String(r[1])))];
  const now = new Date();
  const found = [], failed = [];
  names.forEach(name => {
    try {
      const url = 'https://news.google.com/rss/search?hl=ko&gl=KR&ceid=KR:ko&q=' +
        encodeURIComponent('"' + name + '" when:2d');
      const xml = UrlFetchApp.fetch(url).getContentText();
      XmlService.parse(xml).getRootElement().getChild('channel').getChildren('item')
        .map(it => ({
          title: it.getChildText('title'), link: it.getChildText('link'),
          source: it.getChildText('source') || '', date: new Date(it.getChildText('pubDate'))
        }))
        .sort((a, b) => b.date - a.date)
        .slice(0, 8)
        .forEach(n => found.push([now, name, text_(n.title, 300), text_(n.source, 60), n.link, n.date]));
    } catch (e) {
      failed.push(name);
      console.warn(name + ': ' + e);
    }
  });

  withLock_(() => {
    const sh = sheet_('news');
    const limit = now.getTime() - NEWS_KEEP_DAYS * 86400000;
    const old = rows_('news').filter(r => new Date(r[5]).getTime() > limit);
    const seen = new Set(old.map(r => r[1] + '|' + r[4]));
    const all = old.concat(found.filter(r => !seen.has(r[1] + '|' + r[4])));
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    if (all.length) sh.getRange(2, 1, all.length, 6).setValues(all);
  });
  PropertiesService.getScriptProperties().setProperty('NEWS_AT', String(now.getTime()));
  return Object.assign(getNews(), { failed: failed });
}

// 현재 보유 중인 종목의 뉴스만 보여 줌
function getNews() {
  const held = new Set(rows_('holdings').map(r => String(r[1])));
  const at = Number(PropertiesService.getScriptProperties().getProperty('NEWS_AT')) || null;
  const items = rows_('news')
    .filter(r => held.has(String(r[1])))
    .map(r => ({ name: String(r[1]), title: String(r[2]), source: String(r[3]), link: String(r[4]), date: new Date(r[5]).getTime() }))
    .sort((a, b) => b.date - a.date);
  return { at: at, items: items };
}

/* ---------- 기업분석 (내 스킬 + Claude API) ---------- */

function getReports() {
  return rows_('reports').reverse().slice(0, 30)
    .map(r => ({ id: String(r[0]), date: new Date(r[1]).getTime(), company: String(r[2]) }));
}

function getReport(id) {
  const r = rows_('reports').find(x => String(x[0]) === String(id));
  if (!r) throw new Error('보고서를 찾을 수 없습니다.');
  return r.slice(3).join('');
}

function analyze(company, level, question) {
  company = text_(company, 60);
  if (!company) throw new Error('기업명 또는 종목코드를 입력하세요.');
  const key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('API 키가 없습니다. 스크립트 속성에 ANTHROPIC_API_KEY를 추가하거나 "Claude 앱에서 분석" 버튼을 쓰세요.');
  if (typeof SKILL_PROMPT === 'undefined') throw new Error('Skill.gs 파일이 없습니다. README의 3단계를 확인하세요.');

  const today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  let ask = '기업 분석해줘: ' + company + '\n분석 기준일: ' + today + '\n투자 지식 수준: ' + text_(level, 4);
  if (question) ask += '\n특히 궁금한 점: ' + text_(question, 500);
  const messages = [{ role: 'user', content: ask }];
  let content = [], res;

  // 서버 검색이 길어지면 pause_turn 으로 끊기므로 이어서 요청
  for (let turn = 0; turn < 3; turn++) {
    res = callClaude_(key, messages);
    content = content.concat(res.content);
    if (res.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: res.content });
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude가 이 요청에는 답할 수 없다고 응답했습니다.');

  const sources = {};
  let body = '';
  content.filter(b => b.type === 'text').forEach(b => {
    body += b.text;
    (b.citations || []).forEach(c => { if (c.url) sources[c.url] = c.title || c.url; });
  });
  if (!body) throw new Error('분석 결과가 비어 있습니다. 다시 시도하세요.');
  if (res.stop_reason !== 'end_turn') body += '\n\n> ⚠ 분석이 끝까지 작성되지 않았습니다 (' + res.stop_reason + ').';
  const links = Object.keys(sources);
  if (links.length) body += '\n\n## 검색 출처\n' + links.map(u => '- [' + sources[u].replace(/[\[\]]/g, '') + '](' + u + ')').join('\n');

  // 셀 글자 수 제한(5만 자) 때문에 나눠서 저장
  const chunks = body.match(/[\s\S]{1,45000}/g).map(c => "'" + c);
  withLock_(() => sheet_('reports').appendRow([Utilities.getUuid(), new Date(), company].concat(chunks)));
  return body;
}

function callClaude_(key, messages) {
  const r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01'
    },
    payload: JSON.stringify({
      model: MODEL,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      fallbacks: 'default',
      system: SKILL_PROMPT,
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
      messages: messages
    })
  });
  const data = JSON.parse(r.getContentText());
  if (r.getResponseCode() !== 200) {
    throw new Error('Claude API 오류 ' + r.getResponseCode() + ': ' + (data.error && data.error.message));
  }
  return data;
}
