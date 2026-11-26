'use strict';
/* 보험청구 마감 도우미 — 모든 데이터는 이 브라우저(localStorage)에만 저장해요. */

const STORE_KEY = 'silson-helper-v1';
const YEARS = 3;                       // 청구 마감 = 진료일 + 3년
const RED_DAYS = 90;                   // ★ 임박
const ORANGE_DAYS = 182;               // ☆ 주의
const SOON_DAYS = 30;                  // 앱 열 때 알림
const DOCS = { 병원: '진료비 영수증 · 진료비 세부내역서', 약국: '약제비 영수증' };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uniq = (a) => [...new Set(a)];
const pad = (n) => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

/* ---------- 날짜 (한국 시간 기준) ---------- */
function seoulToday() {
  const q = new URLSearchParams(location.search).get('today'); // 테스트용: ?today=2026-11-27
  if (isDate(q)) return q;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
let TODAY = seoulToday();
const toMs = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / 86400000);
const dot = (s) => (s || '').replaceAll('-', '.');
function addYears(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(Date.UTC(y + n, m, 0)).getUTCDate(); // 2/29 → 2/28
  return `${y + n}-${pad(m)}-${pad(Math.min(d, last))}`;
}
function shiftDays(s, n) { return new Date(toMs(s) + n * 86400000).toISOString().slice(0, 10); }

/* ---------- 저장 ---------- */
function blank() { return { version: 1, people: [], places: [], records: [], settings: { hideDx: false }, demo: false }; }
function normalize(d) {
  const s = blank();
  if (!d || typeof d !== 'object') return s;
  s.people = (d.people || []).map((p) => typeof p === 'string'
    ? { name: p.trim(), insurer: '', lastClaimDate: '' }
    : { name: String(p.name || '').trim(), insurer: p.insurer || '', lastClaimDate: isDate(p.lastClaimDate) ? p.lastClaimDate : '' })
    .filter((p) => p.name);
  s.places = (d.places || []).map((p) => ({
    name: String(p.name || '').trim(), type: p.type === '약국' ? '약국' : '병원',
    phone: p.phone || '', address: p.address || '', contactNeedsCheck: !!p.contactNeedsCheck,
  })).filter((p) => p.name);
  s.records = (d.records || []).filter((r) => r && r.person && r.place && isDate(r.visitDate)).map((r) => ({
    id: r.id || uid(), person: String(r.person).trim(), place: String(r.place).trim(),
    type: r.type === '약국' ? '약국' : '병원', dept: r.dept || '', visitDate: r.visitDate,
    diagnosis: r.diagnosis || '', nameNeedsCheck: !!r.nameNeedsCheck,
    docsAt: r.docsAt || '', claimedAt: r.claimedAt || '', memo: r.memo || '',
  }));
  s.settings = { hideDx: !!(d.settings && d.settings.hideDx) };
  s.demo = !!d.demo;
  for (const r of s.records) {
    if (!s.people.some((p) => p.name === r.person)) s.people.push({ name: r.person, insurer: '', lastClaimDate: '' });
    if (!s.places.some((p) => p.name === r.place)) s.places.push({ name: r.place, type: r.type, phone: '', address: '', contactNeedsCheck: true });
  }
  return s;
}
function load() {
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) return normalize(JSON.parse(raw)); } catch (e) { /* 저장소 사용 불가 */ }
  return blank();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch (e) {
    toast('⚠ 저장이 안 됐어요. 비공개(시크릿) 창이면 일반 창으로 열어 주세요.'); return false;
  }
}

let state = load();
const ui = { tab: 'home', person: '전체', review: null, reviewPerson: '', editId: null };

/* ---------- 계산 ---------- */
const personBy = (n) => state.people.find((p) => p.name === n);
const placeBy = (n) => state.places.find((p) => p.name === n);
function info(r) {
  const deadline = addYears(r.visitDate, YEARS);
  const days = daysBetween(TODAY, deadline);
  const level = days < 0 ? 'past' : days <= RED_DAYS ? 'red' : days <= ORANGE_DAYS ? 'orange' : 'ok';
  const p = personBy(r.person);
  const maybe = !r.claimedAt && !!(p && p.lastClaimDate) && r.visitDate <= p.lastClaimDate;
  return { deadline, days, level, maybe, done: !!r.claimedAt };
}
const withInfo = (rs) => rs.map((r) => ({ r, i: info(r) }));
const byDays = (a, b) => a.i.days - b.i.days || a.r.person.localeCompare(b.r.person, 'ko') || a.r.visitDate.localeCompare(b.r.visitDate);
const inFilter = (r) => ui.person === '전체' || r.person === ui.person;
const ddayText = (d) => (d > 0 ? `D-${d}` : d === 0 ? 'D-day' : `${-d}일 지남`);
const mark = (lv) => ({ red: '★', orange: '☆', past: '·', ok: '' }[lv]);
const lvName = (lv) => ({ red: '★ 임박', orange: '☆ 주의', past: '지남(참고용)', ok: '여유' }[lv]);
const countWord = (n) => ({ 2: '두 분', 3: '세 분', 4: '네 분', 5: '다섯 분' }[n] || `${n}분`);

function groupByPlace(items) {
  const m = new Map();
  for (const x of items) {
    if (!m.has(x.r.place)) m.set(x.r.place, { place: x.r.place, items: [] });
    m.get(x.r.place).items.push(x);
  }
  const gs = [...m.values()];
  for (const g of gs) { g.items.sort(byDays); g.min = g.items[0].i.days; }
  return gs.sort((a, b) => a.min - b.min || a.place.localeCompare(b.place, 'ko'));
}
function placeType(name, fallback) { const p = placeBy(name); return p ? p.type : (fallback || '병원'); }

function sentences(items, type) {
  const by = new Map();
  for (const { r } of items) { if (!by.has(r.person)) by.set(r.person, new Set()); by.get(r.person).add(r.visitDate); }
  return [...by.entries()].map(([p, set]) => {
    const d = [...set].sort();
    const when = d.length >= 4 ? `${dot(d[0])} ~ ${dot(d[d.length - 1])} 기간` : d.map(dot).join(', ');
    return type === '약국'
      ? `${p} ${when} 약 지은 것 약제비 영수증 주세요.`
      : `${p} ${when} 진료 영수증이랑 세부내역서 주세요.`;
  });
}

/* ---------- 공통 조각 ---------- */
function personFilter() {
  const names = ['전체', ...state.people.map((p) => p.name)];
  return `<div class="chips" role="group" aria-label="사람 고르기">${names.map((n) =>
    `<button class="chip ${ui.person === n ? 'on' : ''}" data-act="person" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`;
}
function dxText(r) { return state.settings.hideDx ? '●●●' : esc(r.diagnosis || '-'); }
function contactHTML(pl) {
  const tel = pl.phone ? `<a class="tel" href="tel:${esc(pl.phone.replace(/[^0-9+]/g, ''))}">📞 ${esc(pl.phone)}</a>` : '<span class="need">연락처 확인 필요</span>';
  const chk = pl.phone && pl.contactNeedsCheck ? ' <span class="need">확인 필요</span>' : '';
  return `<div class="contact">${tel}${chk}${pl.address ? `<span class="addr">📍 ${esc(pl.address)}</span>` : ''}
    <span class="contact-btns"><button class="link" data-act="editPlace" data-v="${esc(pl.name)}">${pl.phone ? '연락처 고치기' : '연락처 넣기'}</button>
    <a class="link" target="_blank" rel="noopener noreferrer" href="https://map.naver.com/p/search/${encodeURIComponent(pl.name)}">지도에서 찾기 ↗</a></span></div>`;
}
function rowHTML({ r, i }, opt = {}) {
  return `<li class="row lv-${i.level} ${i.done ? 'done' : ''}">
    <div class="row-main"><b>${esc(r.person)}</b> · 진료 ${dot(r.visitDate)}${opt.place ? ` · <b>${esc(r.place)}</b>` : ''}${r.dept ? ` · ${esc(r.dept)}` : ''}${r.diagnosis ? ` · <span class="dx">${dxText(r)}</span>` : ''}${r.nameNeedsCheck ? ' <span class="warn">⚠ 이름 확인</span>' : ''}</div>
    <div class="row-sub">마감 ${dot(i.deadline)} <span class="dday dd-${i.level}">${i.done ? '✔ 청구 완료' : `${mark(i.level)} ${ddayText(i.days)}`}</span>${i.maybe ? ' <span class="maybe">❓ 청구했는지 확인</span>' : ''}${r.memo ? ` <span class="memo">📝 ${esc(r.memo)}</span>` : ''}</div>
    <div class="row-btns">
      <button class="st ${r.docsAt ? 'on' : ''}" data-act="docs" data-id="${r.id}">${r.docsAt ? `✔ 서류 받음 <small>${dot(r.docsAt).slice(5)}</small>` : '서류 받음'}</button>
      <button class="st ${r.claimedAt ? 'on' : ''}" data-act="claim" data-id="${r.id}">${r.claimedAt ? `✔ 청구 완료 <small>${dot(r.claimedAt).slice(5)}</small>` : '청구 완료'}</button>
      <button class="st ghost" data-act="memo" data-id="${r.id}">메모</button>
      ${opt.edit ? `<button class="st ghost" data-act="edit" data-id="${r.id}">고치기</button><button class="st ghost danger" data-act="del" data-id="${r.id}">삭제</button>` : ''}
    </div></li>`;
}
function docsLine(type) {
  return `<p class="docs">요청 서류: <mark>${DOCS[type]}</mark>${type === '병원' ? ' <small>(진단서·소견서는 보험사가 달라고 할 때만)</small>' : ''}</p>`;
}
function sayBox(items, type, small) {
  return `<div class="say ${small ? 'small' : ''}"><b>🗣 ${type === '약국' ? '약국' : '병원'}에서 이렇게 말하세요</b>${sentences(items, type).map((s) =>
    `<p>"${esc(s)}" <button class="link" data-act="copy" data-v="${esc(s)}">복사</button></p>`).join('')}</div>`;
}
function placeCard(g) {
  const pl = placeBy(g.place) || { name: g.place, type: g.items[0].r.type, phone: '', address: '' };
  const type = pl.type;
  const lvl = g.items.some((x) => x.i.level === 'red') ? 'red' : 'orange';
  const persons = uniq(g.items.map((x) => x.r.person));
  const extra = withInfo(state.records.filter((r) => r.place === g.place && inFilter(r))).filter((x) => !x.i.done && x.i.level === 'ok').sort(byDays);
  return `<article class="card lvl-${lvl}">
    <div class="card-head"><h3><span class="lvbadge lb-${lvl}">${lvName(lvl)}</span> ${esc(pl.name)} <span class="tag">${type}</span></h3>${contactHTML(pl)}</div>
    ${docsLine(type)}
    ${persons.length > 1 ? `<p class="together">👨‍👩‍👧 ${countWord(persons.length)} 서류를 같이 요청하세요</p>` : ''}
    <ul class="rows">${g.items.map((x) => rowHTML(x)).join('')}</ul>
    ${sayBox(g.items, type)}
    ${extra.length ? `<details class="extra"><summary>간 김에 같이 요청하면 좋아요 (${extra.length}건)</summary>
      <ul class="rows">${extra.map((x) => rowHTML(x)).join('')}</ul>${sayBox(extra, type, true)}</details>` : ''}
  </article>`;
}

/* ---------- 화면: 마감 임박 ---------- */
function viewHome() {
  if (!state.records.length) {
    return `<section class="empty"><h2>아직 기록이 없어요</h2>
      <p>심평원 진료내역 캡처를 올리거나, 직접 입력해서 시작해요.</p>
      <div class="btnrow"><button class="big" data-act="tab" data-v="add">➕ 기록 넣기</button>
      <button class="big ghost" data-act="demo">👀 예시로 먼저 보기</button></div></section>`;
  }
  const all = withInfo(state.records.filter(inFilter));
  const urgent = all.filter((x) => !x.i.done && (x.i.level === 'red' || x.i.level === 'orange'));
  const groups = groupByPlace(urgent);
  const red = urgent.filter((x) => x.i.level === 'red');
  const soon = urgent.filter((x) => x.i.days <= SOON_DAYS);
  const unknown = all.filter((x) => x.i.maybe && x.i.level !== 'past').length;

  let topNum = '없음', topSub = '급한 기록이 없어요 👍';
  if (urgent.length) {
    const min = urgent[0] && Math.min(...urgent.map((x) => x.i.days));
    const tops = urgent.filter((x) => x.i.days === min);
    topNum = ddayText(min);
    topSub = `${dot(tops[0].i.deadline)} 마감<br>${esc(uniq(tops.map((x) => x.r.person)).join(', '))} · ${esc(uniq(tops.map((x) => x.r.place)).join(' + '))}`;
  }
  return `
    ${state.demo ? '<p class="demo-note">👀 지금은 <b>예시 데이터</b>예요. [가족·설정]에서 지우고 내 기록을 넣으세요.</p>' : ''}
    ${soon.length ? `<p class="alert">⏰ <b>30일 안에 마감되는 기록이 ${soon.length}건</b> 있어요. 서둘러 주세요!</p>` : ''}
    ${personFilter()}
    <section class="stats">
      <div class="stat s-red"><span class="n">${topNum}</span><span class="l">제일 급한 마감</span><span class="sub">${topSub}</span></div>
      <div class="stat"><span class="n">${groups.length}<small>곳</small></span><span class="l">가야 할 병원·약국</span><span class="sub">★ 임박 ${uniq(red.map((x) => x.r.place)).length}곳</span></div>
      <div class="stat"><span class="n">${urgent.length}<small>건</small></span><span class="l">요청할 진료</span><span class="sub">★ 임박 ${red.length}건 · ☆ 주의 ${urgent.length - red.length}건</span></div>
    </section>
    ${unknown ? `<p class="hint">❓ 표시 ${unknown}건은 마지막 청구일 이전 진료예요. 보험사 앱에서 청구했는지 확인해 주세요.</p>` : ''}
    <p class="hint">마감은 <b>진료일 + 3년</b>으로 계산해요. 보험사·가입 시기에 따라 다를 수 있어요. · 오늘 ${dot(TODAY)}</p>
    ${groups.length ? groups.map(placeCard).join('') : '<section class="empty"><h2>🎉 6개월 안에 마감되는 기록이 없어요</h2><p>[전체 기록]에서 다른 기록을 볼 수 있어요.</p></section>'}`;
}

/* ---------- 화면: 전체 기록 ---------- */
function viewRecords() {
  const all = withInfo(state.records.filter(inFilter));
  const live = all.filter((x) => !x.i.done && x.i.level !== 'past').sort(byDays);
  const done = all.filter((x) => x.i.done).sort((a, b) => b.r.visitDate.localeCompare(a.r.visitDate));
  const past = all.filter((x) => !x.i.done && x.i.level === 'past').sort((a, b) => b.r.visitDate.localeCompare(a.r.visitDate));
  const list = (xs) => `<ul class="rows">${xs.map((x) => rowHTML(x, { place: true, edit: true })).join('')}</ul>`;
  return `${personFilter()}
    <h2>아직 청구 안 함 <small>(${live.length}건, 마감 급한 순)</small></h2>${live.length ? list(live) : '<p class="hint">없어요.</p>'}
    <details ${done.length ? '' : 'hidden'}><summary><h2 class="inline">✔ 청구 완료 <small>(${done.length}건)</small></h2></summary>${list(done)}</details>
    <details ${past.length ? '' : 'hidden'}><summary><h2 class="inline">마감 지남 · 참고용 <small>(${past.length}건)</small></h2></summary>${list(past)}</details>`;
}

/* ---------- 화면: 기록 넣기 ---------- */
function datalists() {
  return `<datalist id="dlPeople">${state.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
    <datalist id="dlPlaces">${state.places.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>`;
}
function viewAdd() {
  const e = ui.editId ? state.records.find((r) => r.id === ui.editId) : null;
  const v = e || { person: ui.person !== '전체' ? ui.person : '', visitDate: '', place: '', type: '병원', dept: '', diagnosis: '', memo: '' };
  return `${datalists()}
    <section class="panel">
      <h2>📷 심평원 캡처·PDF로 넣기</h2>
      <p>심평원 <b>"내가 받은 진료정보"</b> 화면을 캡처하거나 PDF로 저장해서 올려 주세요. 여러 장도 돼요.</p>
      <p class="hint">🔒 글자 읽기는 이 기기 안에서 해요. 사진은 밖으로 나가지 않아요. (처음 한 번은 글자 읽기 도구를 내려받느라 1분쯤 걸려요)</p>
      <label class="big file">사진·PDF 고르기<input type="file" accept="image/*,application/pdf" multiple data-act="upload" hidden></label>
      <p id="ocrStatus" class="status"></p>
      <details><summary>글자로 붙여넣기 (PDF 글자를 복사했을 때)</summary>
        <textarea id="pasteText" rows="6" placeholder="예) 2024-03-02 OO정형외과의원 정형외과 요통"></textarea>
        <button class="big ghost" data-act="parsePaste">글자에서 기록 찾기</button></details>
    </section>
    ${ui.review ? reviewHTML() : ''}
    <section class="panel">
      <h2>${e ? '✏️ 기록 고치기' : '✍️ 직접 입력하기'}</h2>
      <form id="recForm" class="form">
        <label>누구 <input name="person" list="dlPeople" required value="${esc(v.person)}" placeholder="이름"></label>
        <label>진료일 <input name="visitDate" type="date" required value="${esc(v.visitDate)}" max="${TODAY}"></label>
        <label>병원·약국 이름 <input name="place" list="dlPlaces" required value="${esc(v.place)}" placeholder="예) 햇살정형외과의원"></label>
        <label>종류 <select name="type"><option ${v.type === '병원' ? 'selected' : ''}>병원</option><option ${v.type === '약국' ? 'selected' : ''}>약국</option></select></label>
        <label>진료과 <input name="dept" value="${esc(v.dept)}" placeholder="예) 정형외과 (약국은 비워도 돼요)"></label>
        <label>병명 <input name="diagnosis" value="${esc(v.diagnosis)}" placeholder="몰라도 돼요"></label>
        <label>메모 <input name="memo" value="${esc(v.memo)}" placeholder="예) 영수증은 서랍에 있음"></label>
        <div class="btnrow"><button class="big" type="submit">${e ? '고친 내용 저장' : '추가하기'}</button>
        ${e ? '<button class="big ghost" type="button" data-act="cancelEdit">취소</button>' : ''}</div>
      </form>
    </section>`;
}
function reviewHTML() {
  const rows = ui.review;
  return `<section class="panel review">
    <h2>🔎 읽은 내용 확인하기 (${rows.length}건)</h2>
    <p>글자를 잘못 읽었을 수 있어요. <b>틀린 곳을 고치고</b>, 필요 없는 줄은 체크를 빼 주세요. <span class="warn">⚠</span> 표시는 꼭 확인해 주세요.</p>
    <label class="who">누구 기록인가요? <input id="rvPerson" list="dlPeople" value="${esc(ui.reviewPerson)}" placeholder="이름" data-act="rvPerson"></label>
    <div class="rv-list">${rows.map((r, k) => `
      <div class="rv ${r.warn ? 'rv-warn' : ''}">
        <label class="rv-chk"><input type="checkbox" data-rv="${k}" data-f="use" ${r.use ? 'checked' : ''}> 넣기</label>
        <input type="date" data-rv="${k}" data-f="visitDate" value="${esc(r.visitDate)}" aria-label="진료일">
        <input data-rv="${k}" data-f="place" value="${esc(r.place)}" placeholder="병원·약국 이름" list="dlPlaces" aria-label="병원·약국 이름">
        <select data-rv="${k}" data-f="type" aria-label="종류"><option ${r.type === '병원' ? 'selected' : ''}>병원</option><option ${r.type === '약국' ? 'selected' : ''}>약국</option></select>
        <input data-rv="${k}" data-f="dept" value="${esc(r.dept)}" placeholder="진료과" aria-label="진료과">
        <input data-rv="${k}" data-f="diagnosis" value="${esc(r.diagnosis)}" placeholder="병명" aria-label="병명">
        ${r.warn ? '<span class="warn">⚠ 확인</span>' : ''}
      </div>`).join('')}</div>
    <div class="btnrow"><button class="big" data-act="rvSave">체크한 기록 넣기</button><button class="big ghost" data-act="rvCancel">취소</button></div>
  </section>`;
}

/* ---------- 화면: 인쇄 ---------- */
function printUrgent() {
  const urgent = withInfo(state.records).filter((x) => !x.i.done && (x.i.level === 'red' || x.i.level === 'orange'));
  const gs = groupByPlace(urgent);
  return `<div class="p-page"><h1>마감 임박 서류 목록 <small>${dot(TODAY)} 기준</small></h1>
    <p class="p-note">★ 임박(90일 이하) ☆ 주의(182일 이하) · 마감 = 진료일 + 3년 (보험사마다 다를 수 있어요)</p>
    ${gs.length ? gs.map((g) => printCard(g.place, g.items)).join('') : '<p>급한 기록이 없어요.</p>'}</div>`;
}
function printPerson() {
  return state.people.map((p) => {
    const xs = withInfo(state.records.filter((r) => r.person === p.name));
    const gs = groupByPlace(xs.filter((x) => !x.i.done && x.i.level !== 'past'));
    const rest = xs.filter((x) => x.i.done || x.i.level === 'past').sort((a, b) => a.r.visitDate.localeCompare(b.r.visitDate));
    return `<div class="p-page"><h1>${esc(p.name)} 진료 기록 <small>${dot(TODAY)} 기준</small></h1>
      <p class="p-note">${p.insurer ? `보험사: ${esc(p.insurer)} · ` : ''}${p.lastClaimDate ? `마지막 청구일: ${dot(p.lastClaimDate)}` : ''}</p>
      ${gs.length ? gs.map((g) => printCard(g.place, g.items)).join('') : '<p>청구할 기록이 없어요.</p>'}
      ${rest.length ? `<h2>청구 완료 · 마감 지남 (참고용)</h2>${printTable(rest)}` : ''}</div>`;
  }).join('') || '<p>가족이 없어요.</p>';
}
function printAll() {
  const gs = groupByPlace(withInfo(state.records));
  return `<div class="p-page"><h1>가족 전체 병원별 기록 <small>${dot(TODAY)} 기준</small></h1>
    ${gs.map((g) => printCard(g.place, g.items, true)).join('')}</div>`;
}
function printTable(items) {
  return `<table class="p-table"><thead><tr><th>사람</th><th>진료일</th><th>진료과</th><th>병명</th><th>마감일</th><th>남은 기간</th><th>서류</th><th>청구</th></tr></thead><tbody>
    ${items.map(({ r, i }) => `<tr class="pl-${i.level}"><td>${esc(r.person)}</td><td>${dot(r.visitDate)}</td><td>${esc(r.dept || '-')}</td><td>${dxText(r)}</td><td>${dot(i.deadline)}</td>
      <td>${i.done ? '완료' : `${mark(i.level)} ${ddayText(i.days)}`}${i.maybe ? ' ❓' : ''}</td><td>${r.docsAt ? '✔' : '□'}</td><td>${r.claimedAt ? '✔' : '□'}</td></tr>`).join('')}
    </tbody></table>`;
}
function printCard(place, items, showAll) {
  const pl = placeBy(place) || { name: place, type: items[0].r.type, phone: '', address: '' };
  const live = items.filter((x) => !x.i.done && x.i.level !== 'past');
  return `<section class="p-card"><h2>${esc(pl.name)} <small>${pl.type}</small></h2>
    <p>${pl.phone ? `☎ ${esc(pl.phone)}` : '☎ 연락처 확인 필요'}${pl.address ? ` · ${esc(pl.address)}` : ''}</p>
    ${docsLine(pl.type)}
    ${printTable(items)}
    ${(showAll ? live : items).length ? `<p class="p-say">🗣 ${sentences(showAll ? live : items, pl.type).map(esc).join('<br>🗣 ')}</p>` : ''}</section>`;
}
const PRINTS = { urgent: ['마감 임박만 (병원별)', printUrgent], person: ['사람별 (한 사람당 한 페이지)', printPerson], all: ['가족 전체 병원별', printAll] };
function viewPrint() {
  ui.printMode = ui.printMode || 'urgent';
  return `<section class="panel"><h2>🖨 인쇄하기 (A4)</h2>
    <div class="chips">${Object.entries(PRINTS).map(([k, [t]]) => `<button class="chip ${ui.printMode === k ? 'on' : ''}" data-act="printMode" data-v="${k}">${t}</button>`).join('')}</div>
    <p class="hint">병원에 가져가려면 위 [병명 가리기]를 켜고 인쇄하세요. 요청 서류는 <mark>노란 형광펜</mark>으로 나와요.</p>
    <button class="big" data-act="doPrint">인쇄하기</button></section>
    <div class="preview">${PRINTS[ui.printMode][1]()}</div>`;
}

/* ---------- 화면: 가족·설정 ---------- */
function viewSettings() {
  return `<section class="panel"><h2>👨‍👩‍👧 가족</h2>
    <p class="hint">보험사 앱에서 <b>마지막 청구일</b>을 확인해 넣으면, 그 이전 진료는 ❓"청구했는지 확인", 이후는 "아직 안 냄"으로 나눠 보여 줘요.</p>
    ${state.people.map((p, k) => `<div class="person">
      <h3>${esc(p.name)} <small>기록 ${state.records.filter((r) => r.person === p.name).length}건</small></h3>
      <label>보험사 <input data-pf="insurer" data-k="${k}" value="${esc(p.insurer)}" placeholder="예) OO손해보험"></label>
      <label>마지막 청구일 <input type="date" data-pf="lastClaimDate" data-k="${k}" value="${esc(p.lastClaimDate)}" max="${TODAY}"></label>
      <div class="btnrow">${p.lastClaimDate ? `<button class="st ghost" data-act="bulkClaim" data-k="${k}">${dot(p.lastClaimDate)} 이전 진료를 모두 '청구 완료'로</button>` : ''}
      <button class="st ghost" data-act="renamePerson" data-k="${k}">이름 바꾸기</button>
      <button class="st ghost danger" data-act="delPerson" data-k="${k}">삭제</button></div></div>`).join('') || '<p>아직 없어요.</p>'}
    <form id="personForm" class="inline-form"><input name="name" placeholder="새 가족 이름" required><button class="big" type="submit">가족 추가</button></form>
  </section>
  <section class="panel"><h2>🏥 병원·약국 연락처</h2>
    <ul class="places">${state.places.slice().sort((a, b) => (a.phone ? 1 : 0) - (b.phone ? 1 : 0) || a.name.localeCompare(b.name, 'ko')).map((pl) =>
      `<li><b>${esc(pl.name)}</b> <span class="tag">${pl.type}</span>${contactHTML(pl)}</li>`).join('') || '<li>아직 없어요.</li>'}</ul>
  </section>
  <section class="panel"><h2>💾 백업 (내 기기에만 저장돼요)</h2>
    <p class="hint">휴대폰을 바꾸거나 브라우저 기록을 지우면 데이터가 사라질 수 있어요. 가끔 파일로 내보내 두세요.</p>
    <div class="btnrow"><button class="big" data-act="export">데이터 내보내기</button>
    <label class="big ghost file">불러오기 (JSON 파일)<input type="file" accept=".json,application/json" data-act="import" hidden></label></div>
    <div class="btnrow">${state.demo ? '<button class="big ghost danger" data-act="wipe">예시 데이터 지우기</button>' : '<button class="big ghost" data-act="demo">예시 데이터 보기</button>'}
    <button class="big ghost danger" data-act="wipeAll">모든 데이터 지우기</button></div>
  </section>`;
}

/* ---------- 화면: 도움말 ---------- */
function viewHelp() {
  return `<section class="panel help">
    <h2>📌 이렇게 쓰세요</h2>
    <ol><li>[기록 넣기]에서 심평원 진료내역 캡처를 올리거나 직접 입력해요.</li>
      <li>[가족·설정]에서 사람별 <b>마지막 청구일</b>을 넣어요.</li>
      <li>[마감 임박]에서 급한 병원부터 서류를 떼요. 받으면 <b>서류 받음</b>, 보험사에 내면 <b>청구 완료</b>를 눌러요.</li></ol>
    <h2>🔍 진료 기록 찾는 곳</h2>
    <p>건강보험심사평가원(심평원) 홈페이지·앱의 <b>"내가 받은 진료정보"</b>에서 본인인증 후 볼 수 있어요. 국민건강보험공단 앱에서도 진료 내역을 볼 수 있어요.</p>
    <h2>📮 실손24 (종이 없이 청구)</h2>
    <p>보험개발원의 <b>실손24</b> 앱·홈페이지에서는 병원 서류를 종이로 떼지 않고 보험사로 바로 보낼 수 있어요. 다만 <b>아직 참여하지 않은 병원·약국도 있어요.</b> 가기 전에 실손24에서 그 병원이 되는지 먼저 확인해 보세요.</p>
    <h2>👜 가족 서류를 대신 뗄 때</h2>
    <ul><li>본인이 서명한 <mark>위임장</mark></li><li>본인 <mark>신분증 사본</mark></li><li>가는 사람 <mark>신분증</mark></li><li>병원에 따라 <mark>가족관계증명서</mark></li></ul>
    <p class="hint">병원마다 다를 수 있으니 전화로 먼저 물어보면 좋아요.</p>
    <h2>⏳ 마감 기준</h2>
    <p>이 앱은 <b>진료일 + 3년</b>을 마감으로 계산해요. ★ 임박 = 90일 이하, ☆ 주의 = 182일 이하. 보험사나 가입 시기에 따라 다를 수 있어요.</p>
    <h2>🔒 개인정보</h2>
    <p>기록은 이 기기의 브라우저에만 저장되고 어디에도 보내지 않아요. [지도에서 찾기]를 누를 때만 병원 이름이 지도 사이트로 전달돼요.</p>
    <h2>📱 홈 화면에 추가</h2>
    <p>아이폰: 사파리 공유 버튼 → "홈 화면에 추가" · 안드로이드: 크롬 메뉴(⋮) → "홈 화면에 추가"</p>
  </section>`;
}

const VIEWS = { home: viewHome, records: viewRecords, add: viewAdd, print: viewPrint, settings: viewSettings, help: viewHelp };
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  $('#hideDx').checked = state.settings.hideDx;
  $('#view').innerHTML = VIEWS[ui.tab]();
}
function go(tab) { ui.tab = tab; render(); window.scrollTo(0, 0); }

/* ---------- 작은 도구 ---------- */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }
function dialog(html, onOk) {
  const d = $('#dlg'), f = $('#dlgForm');
  f.innerHTML = `${html}<div class="btnrow"><button class="big" value="ok">저장</button><button class="big ghost" value="cancel" formnovalidate>취소</button></div>`;
  d.onclose = () => { if (d.returnValue === 'ok') onOk(new FormData(f)); };
  d.returnValue = '';
  d.showModal();
}
function ensurePerson(name) { if (!personBy(name)) state.people.push({ name, insurer: '', lastClaimDate: '' }); }
function ensurePlace(name, type) { if (!placeBy(name)) state.places.push({ name, type, phone: '', address: '', contactNeedsCheck: true }); }
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function loadScript(src) {
  return new Promise((ok, fail) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'));
    document.head.appendChild(s);
  });
}

/* ---------- 캡처·PDF 글자 읽기 (기기 안에서) ---------- */
async function readImage(file, setStatus) {
  await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
  const worker = await Tesseract.createWorker('kor+eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') setStatus(`글자 읽는 중… ${Math.round(m.progress * 100)}%`); },
  });
  try { const { data } = await worker.recognize(file); return data.text; } finally { await worker.terminate(); }
}
async function readPdf(file, setStatus) {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  await loadScript(base + 'pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    setStatus(`PDF 읽는 중… ${n}/${pdf.numPages}쪽`);
    const tc = await (await pdf.getPage(n)).getTextContent();
    const lines = new Map();
    for (const it of tc.items) {
      const y = Math.round(it.transform[5] / 3);
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push([it.transform[4], it.str]);
    }
    [...lines.entries()].sort((a, b) => b[0] - a[0]).forEach(([, its]) => out.push(its.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(' ')));
  }
  return out.join('\n');
}
const DATE_RE = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?:\s*일)?/;
const PLACE_RE = /([가-힣A-Za-z0-9()]{2,}?(?:대학교병원|병원|의원|약국|한의원|치과|클리닉|보건소|센터))(?![가-힣])/;
const DEPT_RE = /(?:^|\s)([가-힣]{1,8}과)(?=\s|$)/;
function parseText(text) {
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const dm = line.match(DATE_RE);
    if (!dm) continue;
    const date = `${dm[1]}-${pad(dm[2])}-${pad(dm[3])}`;
    if (!isDate(date) || isNaN(toMs(date)) || date > TODAY) continue;
    let rest = line.replace(dm[0], ' ');
    const pm = rest.match(PLACE_RE);
    const place = pm ? pm[1] : '';
    if (pm) rest = rest.replace(pm[1], ' ');
    const dpm = rest.match(DEPT_RE);
    const dept = dpm ? dpm[1] : '';
    if (dpm) rest = rest.replace(dpm[1], ' ');
    const diagnosis = rest.replace(/[0-9,.\-/:원]+/g, ' ').replace(/[|_[\]{}<>*#=~]/g, ' ').replace(/\s+/g, ' ').trim();
    const type = /약국/.test(place) ? '약국' : '병원';
    rows.push({ use: true, visitDate: date, place, type, dept: type === '약국' ? '' : dept, diagnosis, warn: !place });
  }
  const seen = new Set();
  return rows.filter((r) => { const k = r.visitDate + r.place; if (seen.has(k)) return false; seen.add(k); return true; });
}
function addReview(rows) {
  if (!rows.length) { toast('날짜가 있는 줄을 못 찾았어요. 더 선명한 캡처를 올리거나 직접 입력해 주세요.'); return; }
  ui.review = (ui.review || []).concat(rows);
  if (!ui.reviewPerson && ui.person !== '전체') ui.reviewPerson = ui.person;
  render();
  toast(`${rows.length}건을 찾았어요. 맞는지 확인해 주세요.`);
}
async function handleUpload(files) {
  const st = (m) => { const el = $('#ocrStatus'); if (el) el.textContent = m; };
  let all = [];
  for (const f of files) {
    try {
      st(`${f.name} 여는 중…`);
      const text = f.type === 'application/pdf' ? await readPdf(f, st) : await readImage(f, st);
      all = all.concat(parseText(text));
    } catch (e) { st(`⚠ ${f.name}: ${e.message || '읽지 못했어요.'}`); return; }
  }
  st('');
  addReview(all);
}

/* ---------- 예시 데이터 (가짜) ---------- */
function demoData() {
  const base = shiftDays(addYears(TODAY, -YEARS), 0); // 오늘 마감되는 진료일
  const d = (n) => shiftDays(base, n);                // n일 뒤 마감
  const P = [['김하늘', '예시손해보험'], ['김바다', '예시화재'], ['이수정', '예시생명'], ['김별', '예시손해보험']];
  const places = [
    ['새봄정형외과의원', '병원', '02-000-1111', '예시구 봄길 12'],
    ['햇살약국', '약국', '02-000-2222', '예시구 봄길 14'],
    ['푸른치과의원', '병원', '', '예시구 바다로 3'],
    ['온누리소아청소년과의원', '병원', '02-000-3333', '예시구 별빛로 7'],
    ['미소약국', '약국', '', ''],
    ['한빛대학교병원', '병원', '02-000-4444', '예시구 대학로 1'],
  ];
  const R = [
    ['김하늘', '새봄정형외과의원', '정형외과', 11, '어깨 통증'], ['김하늘', '햇살약국', '', 11, ''],
    ['김하늘', '새봄정형외과의원', '정형외과', 40, '어깨 통증'], ['김하늘', '햇살약국', '', 40, ''],
    ['김바다', '새봄정형외과의원', '정형외과', 70, '허리 통증'], ['김하늘', '새봄정형외과의원', '정형외과', 300, '어깨 통증'],
    ['이수정', '푸른치과의원', '치과', 25, '치아우식'], ['이수정', '푸른치과의원', '치과', 32, '치아우식'],
    ['김별', '온누리소아청소년과의원', '소아청소년과', 85, '감기'], ['김별', '미소약국', '', 85, ''],
    ['김별', '온누리소아청소년과의원', '소아청소년과', 150, '장염'], ['김별', '미소약국', '', 150, ''],
    ['김바다', '한빛대학교병원', '내과', 130, '위염'], ['김바다', '한빛대학교병원', '내과', 175, '위염'],
    ['김바다', '한빛대학교병원', '내과', 600, '위염'], ['이수정', '햇살약국', '', 160, ''],
    ['김하늘', '한빛대학교병원', '피부과', -40, '두드러기'], ['김별', '온누리소아청소년과의원', '소아청소년과', 400, '중이염'],
  ];
  return normalize({
    demo: true,
    people: P.map(([name, insurer]) => ({ name, insurer, lastClaimDate: name === '김바다' ? d(100) : '' })),
    places: places.map(([name, type, phone, address]) => ({ name, type, phone, address })),
    records: R.map(([person, place, dept, n, diagnosis]) => ({
      person, place, type: /약국/.test(place) ? '약국' : '병원', dept, visitDate: d(n), diagnosis,
      nameNeedsCheck: place === '미소약국',
    })),
  });
}

/* ---------- 이벤트 ---------- */
document.addEventListener('click', (ev) => {
  const tabBtn = ev.target.closest('#tabs button');
  if (tabBtn) { if (tabBtn.dataset.tab !== 'add') ui.editId = null; go(tabBtn.dataset.tab); return; }
  const b = ev.target.closest('[data-act]');
  if (!b || b.tagName === 'INPUT') return;
  const act = b.dataset.act, id = b.dataset.id, v = b.dataset.v, k = +b.dataset.k;
  const rec = id && state.records.find((r) => r.id === id);
  switch (act) {
    case 'tab': go(v); break;
    case 'person': ui.person = v; render(); break;
    case 'docs': rec.docsAt = rec.docsAt ? '' : TODAY; save(); render(); toast(rec.docsAt ? '✔ 서류 받음으로 표시했어요' : '표시를 뺐어요'); break;
    case 'claim':
      rec.claimedAt = rec.claimedAt ? '' : TODAY;
      if (rec.claimedAt && !rec.docsAt) rec.docsAt = TODAY;
      save(); render(); toast(rec.claimedAt ? '✔ 청구 완료! 임박 목록에서 빠졌어요' : '청구 완료 표시를 뺐어요'); break;
    case 'memo':
      dialog(`<h2>메모</h2><p>${esc(rec.person)} · ${esc(rec.place)} · ${dot(rec.visitDate)}</p><textarea name="memo" rows="4">${esc(rec.memo)}</textarea>`,
        (fd) => { rec.memo = String(fd.get('memo') || '').trim(); save(); render(); }); break;
    case 'edit': ui.editId = id; go('add'); break;
    case 'cancelEdit': ui.editId = null; render(); break;
    case 'del':
      if (confirm(`${rec.person} ${dot(rec.visitDate)} ${rec.place} 기록을 지울까요?`)) { state.records = state.records.filter((r) => r.id !== id); save(); render(); } break;
    case 'editPlace': {
      const pl = placeBy(v);
      dialog(`<h2>${esc(pl.name)}</h2>
        <label>종류 <select name="type"><option ${pl.type === '병원' ? 'selected' : ''}>병원</option><option ${pl.type === '약국' ? 'selected' : ''}>약국</option></select></label>
        <label>전화번호 <input name="phone" inputmode="tel" value="${esc(pl.phone)}" placeholder="예) 02-123-4567"></label>
        <label>주소 <input name="address" value="${esc(pl.address)}"></label>
        <p class="hint">[지도에서 찾기]로 전화번호를 확인할 수 있어요.</p>`,
      (fd) => {
        pl.type = fd.get('type') === '약국' ? '약국' : '병원';
        pl.phone = String(fd.get('phone') || '').trim(); pl.address = String(fd.get('address') || '').trim();
        pl.contactNeedsCheck = !pl.phone;
        state.records.forEach((r) => { if (r.place === pl.name) r.type = pl.type; });
        save(); render(); toast('연락처를 저장했어요');
      });
      break;
    }
    case 'copy':
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast('복사했어요'), () => toast('복사가 안 돼요. 길게 눌러 복사해 주세요.')); break;
    case 'parsePaste': addReview(parseText($('#pasteText').value)); break;
    case 'rvCancel': ui.review = null; render(); break;
    case 'rvSave': {
      const person = ($('#rvPerson').value || '').trim();
      if (!person) { toast('누구 기록인지 이름을 넣어 주세요'); $('#rvPerson').focus(); return; }
      const rows = ui.review.filter((r) => r.use);
      const bad = rows.filter((r) => !isDate(r.visitDate) || !r.place.trim());
      if (bad.length) { toast(`날짜나 병원 이름이 빈 줄이 ${bad.length}개 있어요`); return; }
      ensurePerson(person);
      let added = 0, dup = 0;
      for (const r of rows) {
        const place = r.place.trim();
        if (state.records.some((x) => x.person === person && x.place === place && x.visitDate === r.visitDate)) { dup++; continue; }
        ensurePlace(place, r.type);
        state.records.push({ id: uid(), person, place, type: placeType(place, r.type), dept: r.dept.trim(), visitDate: r.visitDate, diagnosis: r.diagnosis.trim(), nameNeedsCheck: !!r.warn, docsAt: '', claimedAt: '', memo: '' });
        added++;
      }
      state.demo = false;
      ui.review = null; ui.reviewPerson = '';
      save(); render(); toast(`${added}건 넣었어요${dup ? ` (이미 있는 ${dup}건은 건너뜀)` : ''}`);
      break;
    }
    case 'printMode': ui.printMode = v; render(); break;
    case 'doPrint': $('#printArea').innerHTML = PRINTS[ui.printMode][1](); window.print(); break;
    case 'bulkClaim': {
      const p = state.people[k];
      const xs = state.records.filter((r) => r.person === p.name && !r.claimedAt && r.visitDate <= p.lastClaimDate);
      if (!xs.length) { toast('바꿀 기록이 없어요'); break; }
      if (confirm(`${p.name}님의 ${dot(p.lastClaimDate)} 이전 진료 ${xs.length}건을 '청구 완료'로 바꿀까요?\n(빠뜨린 영수증이 있을 수 있으니 확실할 때만 눌러 주세요)`)) {
        xs.forEach((r) => { r.claimedAt = p.lastClaimDate; r.docsAt = r.docsAt || p.lastClaimDate; }); save(); render(); toast(`${xs.length}건 바꿨어요`);
      }
      break;
    }
    case 'renamePerson': {
      const p = state.people[k];
      const nn = (prompt('새 이름', p.name) || '').trim();
      if (!nn || nn === p.name) break;
      if (personBy(nn)) { toast('같은 이름이 이미 있어요'); break; }
      state.records.forEach((r) => { if (r.person === p.name) r.person = nn; });
      if (ui.person === p.name) ui.person = nn;
      p.name = nn; save(); render(); break;
    }
    case 'delPerson': {
      const p = state.people[k];
      const n = state.records.filter((r) => r.person === p.name).length;
      if (confirm(`${p.name}님을 지울까요?${n ? `\n기록 ${n}건도 같이 지워져요.` : ''}`)) {
        state.people.splice(k, 1); state.records = state.records.filter((r) => r.person !== p.name);
        if (ui.person === p.name) ui.person = '전체';
        save(); render();
      }
      break;
    }
    case 'export': download(`보험청구_백업_${TODAY}.json`, JSON.stringify(state, null, 2)); toast('파일로 내보냈어요. 안전한 곳에 보관하세요'); break;
    case 'demo':
      if (state.records.length && !state.demo && !confirm('지금 기록이 지워지고 예시로 바뀌어요. 계속할까요?')) break;
      state = demoData(); ui.person = '전체'; save(); go('home'); break;
    case 'wipe': state = blank(); ui.person = '전체'; save(); go('home'); break;
    case 'wipeAll':
      if (confirm('모든 기록을 지울까요? 되돌릴 수 없어요.\n(먼저 [데이터 내보내기]로 백업해 두는 걸 추천해요)')) { state = blank(); ui.person = '전체'; save(); go('home'); }
      break;
  }
});

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.id === 'hideDx') { state.settings.hideDx = t.checked; save(); render(); return; }
  if (t.dataset.act === 'upload' && t.files.length) { await handleUpload([...t.files]); t.value = ''; return; }
  if (t.dataset.act === 'import' && t.files[0]) {
    try {
      const data = normalize(JSON.parse(await t.files[0].text()));
      if (!data.records.length && !data.people.length) throw new Error();
      if (confirm(`기록 ${data.records.length}건, 가족 ${data.people.length}명을 불러올까요?\n지금 데이터는 이걸로 바뀌어요.`)) { data.demo = false; state = data; ui.person = '전체'; save(); go('home'); }
    } catch (e) { toast('⚠ 이 파일은 읽을 수 없어요'); }
    t.value = ''; return;
  }
  if (t.dataset.pf) {
    const p = state.people[+t.dataset.k];
    p[t.dataset.pf] = t.dataset.pf === 'lastClaimDate' ? (isDate(t.value) ? t.value : '') : t.value.trim();
    save(); render(); toast('저장했어요'); return;
  }
  if (t.dataset.rv !== undefined) {
    const r = ui.review[+t.dataset.rv];
    r[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.f === 'place' && /약국/.test(t.value)) r.type = '약국';
  }
});
document.addEventListener('input', (ev) => { if (ev.target.id === 'rvPerson') ui.reviewPerson = ev.target.value; });

document.addEventListener('submit', (ev) => {
  const f = ev.target;
  if (f.id === 'recForm') {
    ev.preventDefault();
    const fd = new FormData(f), g = (n) => String(fd.get(n) || '').trim();
    const rec = { person: g('person'), visitDate: g('visitDate'), place: g('place'), type: g('type') === '약국' ? '약국' : '병원', dept: g('dept'), diagnosis: g('diagnosis'), memo: g('memo') };
    if (!rec.person || !isDate(rec.visitDate) || !rec.place) { toast('누구, 진료일, 병원 이름은 꼭 넣어 주세요'); return; }
    ensurePerson(rec.person); ensurePlace(rec.place, rec.type);
    placeBy(rec.place).type = rec.type;
    if (ui.editId) {
      Object.assign(state.records.find((r) => r.id === ui.editId), rec);
      ui.editId = null; save(); toast('고친 내용을 저장했어요'); go('records');
    } else {
      state.records.push({ id: uid(), ...rec, nameNeedsCheck: false, docsAt: '', claimedAt: '', memo: rec.memo });
      state.demo = false; save(); render(); toast(`추가했어요 · 마감 ${dot(addYears(rec.visitDate, YEARS))}`);
    }
  }
  if (f.id === 'personForm') {
    ev.preventDefault();
    const name = String(new FormData(f).get('name') || '').trim();
    if (!name) return;
    if (personBy(name)) { toast('같은 이름이 이미 있어요'); return; }
    ensurePerson(name); save(); render(); toast(`${name}님을 추가했어요`);
  }
});

// 앱을 다시 열 때마다 오늘 날짜로 다시 계산
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { const t = seoulToday(); if (t !== TODAY) { TODAY = t; render(); } }
});
window.addEventListener('afterprint', () => { $('#printArea').innerHTML = ''; });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render();
