// 설명회 신청 — 강연자 찾기(상품 → 학년 → 고민·키워드 → 강력 추천순 → 선택, 최대 MAX_PICKS명) → 「신청하기」
//   (담을 때 설명회까지 함께 정함 — 자세히 보기에서 바꿈) → 날짜 하나·시작 시간·요청사항 → 신청 정보 → 완료
// 신청하면 담은 강연자께 일정이 되는지 먼저 확인하고, 가능한 강연자와 조율한 뒤 본사 담당자가 원장님께 직접 연락함
(function () {
  "use strict";

  var C = window.APP_CONFIG || {};
  var DEMO = !C.APPS_SCRIPT_URL || C.SIGNUP_OPEN === false;   // 신청 페이지는 정식 오픈 전까지 시험 모드
  var DOW = "일월화수목금토";
  var HOURS = C.RESPONSE_HOURS || 24;
  var MAX_PICKS = C.MAX_PICKS || 3;
  var OVERLAP = (C.OVERLAP_HOURS || 3) * 60;   // 분

  var S = {
    coaches: [],
    blocked: [],          // { coach, date, time } — time이 비어 있으면 그날 하루 전체
    ptype: "edu",         // 상품: edu 학부모·학생 / biz 기업·기관
    grades: [],           // 고른 학년 (필수 — 없으면 추천하지 않음)
    q: "",                // 고민·키워드
    mode: "",             // 지난 추천 결과: all(검색어 없음) / match / none(맞는 사람 없음)
    picked: [],           // 담은 강연자 이름 (누른 순서)
    product: {},          // 소장님 이름 → 고른 설명회 이름
    date: "",
    time: "",
    month: null,
    kind: ((C.KINDS || [])[0] || {}).id,
    step: 1,
    sending: false
  };

  var $ = function (id) { return document.getElementById(id); };
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function list(v) {
    if (Array.isArray(v)) return v.filter(Boolean);
    return String(v || "").split(/[\n,]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  // 경력처럼 한 줄 안에 쉼표가 들어가는 글은 줄 단위로만 나눔
  function lines(v) {
    if (Array.isArray(v)) return v.filter(Boolean);
    return String(v || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
  }
  // 영역이 비즈니스 교육(biz)이면 이 페이지에는 보이지 않음
  function areaPage(name) {
    var a = (C.AREAS || []).filter(function (x) { return x.name === name; })[0];
    return a ? a.page : "edu";
  }

  /* ---------- 날짜 ---------- */
  function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function parse(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function krDate(s) { var d = parse(s); return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일 (" + DOW[d.getDay()] + ")"; }
  function krTime(t) {
    if (!t) return "";
    var p = t.split(":"), h = +p[0], m = +p[1];
    return (h < 12 ? "오전 " : "오후 ") + (h % 12 || 12) + "시" + (m ? " " + m + "분" : "");
  }
  function hhmm(d) { return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function krDue(d) { return (d.getMonth() + 1) + "월 " + d.getDate() + "일 (" + DOW[d.getDay()] + ") " + krTime(hhmm(d)); }
  function mins(t) { var p = String(t).split(":"); return +p[0] * 60 + +p[1]; }
  function daysFromToday(s) { return Math.round((parse(s) - today()) / 864e5); }
  // 맞춤 설명회를 하나라도 고르면 준비 기간 때문에 더 늦은 날짜부터
  var CUSTOM = C.CUSTOM_NAME || "우리 학원 맞춤 설명회";
  var CUSTOM_DAYS = C.CUSTOM_MIN_DAYS || 21;
  function hasCustom() { return S.picked.some(function (n) { return S.product[n] === CUSTOM; }); }
  function minDays() { return hasCustom() ? CUSTOM_DAYS : (C.MIN_DAYS || 14); }
  function minDate() { return addDays(today(), minDays()); }

  /* ---------- 가격 ---------- */
  function man(n) { return n % 10000 === 0 ? (n / 10000).toLocaleString("ko-KR") : (n / 10000).toFixed(1); }
  function kindOf(id) { return (C.KINDS || []).filter(function (k) { return k.id === id; })[0]; }
  var DURS = C.DURATIONS || [];
  function durOf(id) { return DURS.filter(function (d) { return d.id === id; })[0]; }
  // 금액 목록 → "60만원" 또는 "60~90만원"
  function rangeText(vals) {
    vals = vals.filter(Boolean);
    if (!vals.length) return "별도 안내";
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    return lo === hi ? man(lo) + "만원" : man(lo) + "~" + man(hi) + "만원";
  }

  /* ---------- 공통 UI ---------- */
  var toastTimer;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2400);
  }
  function avatar(c, size) {
    var cls = "avatar" + (size ? " " + size : "");
    var f = (C.PHOTO_FOCUS || {})[c.photo];
    if (c.photo && f) return '<div class="' + cls + ' focus"><img src="' + esc(c.photo) + '" alt="" style="width:' + (f.zoom || 1) * 100 + '%;transform:translate(-' + f.x + '%,-' + f.y + '%)"></div>';
    if (c.photo) return '<div class="' + cls + '"><img src="' + esc(c.photo) + '" alt=""></div>';
    return '<div class="' + cls + '">' + esc(c.name.replace(/^예시\s*강연자\s*/, "").charAt(0)) + "</div>";
  }

  /* ---------- 데이터 ---------- */
  // 시험 모드라도 PREVIEW_REAL_DATA면 시트의 실제 강연자를 불러옴 (읽기만 — 신청은 저장하지 않음). 못 불러오면 예시 데이터
  var REAL = !!(C.APPS_SCRIPT_URL && (!DEMO || C.PREVIEW_REAL_DATA));
  function load() {
    if (!REAL) return Promise.resolve(window.LOCAL_DATA || window.SAMPLE_DATA);
    return fetch(C.APPS_SCRIPT_URL).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) throw new Error(d.error);
      return d;
    }).catch(function (e) {
      if (DEMO) return window.LOCAL_DATA || window.SAMPLE_DATA;
      throw e;
    });
  }
  function useData(d) {
    S.coaches = (d.coaches || []).filter(function (c) {
      return !/^(아니오|아니요|n|no)$/i.test(String(c.verified || "").trim());   // 소장 확인 「아니오」는 노출 보류
    }).map(function (c) {
      var all = (c.topics || []).filter(function (t) { return t.name; });
      var edu = all.filter(function (t) { return areaPage(t.area) !== "biz"; });
      var biz = all.filter(function (t) { return areaPage(t.area) === "biz"; });
      var links = (c.links || []).filter(function (l) { return l && l.url; });
      var co = {
        name: c.name, photo: (C.PHOTO_OVERRIDE || {})[c.name] || c.photo || "", slogan: lines(c.slogan),
        history: lines(c.title).concat(lines(c.history), lines(c.extra), lines(c.works)),   // 클럽하와이 직함은 경력 맨 위
        links: links, photos: list(c.photos),
        edu: edu, biz: biz, topics: edu,
        // 키워드 칸(시트 「강연자」)이 비어 있으면 설명회 내용으로 대신함
        grades: list(c.grades).length ? list(c.grades) : guessGrades(edu),
        bizTargets: GRADES.biz.filter(function (x) { return biz.some(function (t) { return list(t.targets).indexOf(x) >= 0; }); }),
        mainGrade: String(c.mainGrade || "").trim(), core: list(c.core), keywords: list(c.keywords), schools: list(c.schools),
        mainTitle: String(c.mainTitle || "").trim(),
        region: String(c.region || "").trim(),   // 출발 지역 — 출장비 계산용
        video: links.some(function (l) { return youtubeId(l.url); })
      };
      // 검색용 글: 주력(설명회 이름·카테고리·주력 키워드·주력 제목) / 일반(일반 키워드·소개·핵심 내용·슬로건·경력)
      co.coreText = norm([co.mainTitle].concat(co.core, all.map(function (t) { return t.name; }), all.map(function (t) { return list(t.cats || t.cat).join("|"); })).join("|"));
      co.genText = norm(co.keywords.concat(all.map(function (t) { return t.intro + "|" + lines(t.points).join("|"); }), co.slogan, co.history).join("|"));
      co.schoolText = norm(co.schools.join("|"));
      return co;
    }).sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    useTopics();
    S.blocked = (d.blocked || []).map(function (b) { return { coach: b.coach, date: b.date, time: b.time || "" }; });
    // 저장해 둔 선택 중 지금 없는 소장님·설명회는 정리
    S.picked = S.picked.filter(findCoach);
    Object.keys(S.product).forEach(function (n) {
      var c = findCoach(n);
      if (!c || S.picked.indexOf(n) < 0 || (S.product[n] !== CUSTOM && !c.topics.some(function (t) { return t.name === S.product[n]; }))) delete S.product[n];
    });
  }

  /* ---------- 일정 겹침 ---------- */
  // 그 날짜·시간에 이미 확정된 일정이 있으면 그 일정을 돌려줌 (시간이 없는 일정 = 그날 하루 전체)
  function clashOf(name, date, time) {
    if (!date) return null;
    return S.blocked.filter(function (b) {
      if (b.coach !== name || b.date !== date) return false;
      if (!b.time || !time) return !b.time;
      return Math.abs(mins(b.time) - mins(time)) < OVERLAP;
    })[0] || null;
  }
  function dayOff(name, date) { return S.blocked.some(function (b) { return b.coach === name && b.date === date && !b.time; }); }
  function clashed() { return S.picked.filter(function (n) { return clashOf(n, S.date, S.time); }); }

  /* ---------- 회원 혜택 · 금액표 (4단계) ---------- */
  function renderPerk() {
    var save = DURS.map(function (d) { return d.nonmember - d.member; });
    $("perk").innerHTML =
      '<div class="perk-top"><strong class="perk-mark">CLUB HAWAII<br>MEMBERSHIP</strong><span class="perk-chip" aria-hidden="true"></span></div>' +
      '<span class="perk-tag">MEMBER EXCLUSIVE PRICE</span>' +
      '<p><em>클럽하와이 구독 회원 학원</em>은 설명회 1회당 <em>' + rangeText(save).replace(/만원$/, "만 원") + " 할인</em>된 회원 특별가로 신청할 수 있습니다.</p>";
  }
  function renderPriceTable() {
    var dur = fv("duration"), m = memberVal();
    function cell(d, key, label) {
      return "<td" + (d.id === dur && m === label ? ' class="on"' : "") + ">" + man(d[key]) + "만원</td>";
    }
    $("priceTable").innerHTML = "<thead><tr><th>강연 시간</th><th>회원</th><th>비회원</th></tr></thead><tbody>" +
      DURS.map(function (d) {
        return "<tr" + (d.id === dur ? ' class="on"' : "") + "><th>" + esc(d.label) + "</th>" + cell(d, "member", "회원") + cell(d, "nonmember", "비회원") + "</tr>";
      }).join("") + "</tbody>";
  }

  /* ---------- 1단계: 강연자 찾기 ---------- */
  function findCoach(name) { return S.coaches.filter(function (c) { return c.name === name; })[0]; }
  var GRADES = { edu: (C.GRADES || {}).edu || [], biz: (C.GRADES || {}).biz || [] };
  function gradeList() { return GRADES[S.ptype] || []; }
  // 「대상 학년」 칸이 빈 소장님 — 설명회 대상(초등 학부모 등)으로 학년을 짐작
  function guessGrades(topics) {
    var tg = C.TARGET_GRADES || {}, got = [];
    topics.forEach(function (t) { list(t.targets).forEach(function (x) { got = got.concat(tg[x] || []); }); });
    return GRADES.edu.filter(function (g) { return got.indexOf(g) >= 0; });
  }
  // 상품에 맞는 설명회만 2단계에 보임
  function useTopics() { S.coaches.forEach(function (c) { c.topics = S.ptype === "biz" ? c.biz : c.edu; }); }

  // 검색용 글자 다듬기 — 띄어쓰기·가운뎃점·괄호를 지우고 소문자로 (「특목·자사」 = 「특목 자사」 = 「특목자사」)
  function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/[\s·・,.\/()「」『』"'\-~!?]/g, ""); }
  function hasAny(text, terms) { return terms.some(function (t) { return text.indexOf(t) >= 0; }); }

  // 키워드 사전(keywords.js) — 표준 키워드 + 비슷한 말을 한꺼번에 검사
  var DICT = (window.KEYWORDS || []).map(function (e) {
    return { k: e.k, c: e.c, rel: e.rel || [], terms: [e.k].concat(e.syn || []).map(norm).filter(function (t) { return t.length >= 2; }) };
  });
  function dictOf(k) { return DICT.filter(function (e) { return e.k === k; })[0]; }
  // 검색에서 빼는 흔한 말
  var STOP = ["설명회", "특강", "강의", "강연", "우리", "동네", "학원", "아이", "아이들", "학생", "학생들", "학부모", "부모님", "관련", "주제", "내용", "방법", "어떻게", "하는", "잡기", "해주세요", "주세요", "해줘", "설명해", "알려", "싶어요", "싶은", "위한", "대한", "준비"];
  // 원장님이 쓴 문장 → { hits: 사전 키워드, rel: 연결 키워드(한 단계 넓힘), words: 사전에 없는 낱말 }
  function interpret(q) {
    var nq = norm(q), hits = [], rel = [];
    if (!nq) return { hits: hits, rel: rel, words: [], empty: true };
    DICT.forEach(function (e) { if (hasAny(nq, e.terms)) hits.push(e); });
    hits.forEach(function (e) {
      e.rel.forEach(function (k) {
        var r = dictOf(k);
        if (r && hits.indexOf(r) < 0 && rel.indexOf(r) < 0) rel.push(r);
      });
    });
    var words = String(q).split(/[\s,·]+/).map(function (w) {
      return norm(w).replace(/(으로|에서|에게|하기|하는|이랑|까지|부터|처럼|을|를|이|가|은|는|에|의|도|로|와|과)$/, "");
    }).filter(function (w) {
      return w.length >= 2 && STOP.indexOf(w) < 0 && !hits.some(function (e) { return hasAny(w, e.terms) || e.terms.some(function (t) { return t.indexOf(w) >= 0; }); });
    });
    return { hits: hits, rel: rel, words: words, empty: !hits.length && !words.length };
  }

  // 검색어와 가장 잘 맞는 설명회 — 카드 제목과, 담을 때 2단계 설명회를 미리 골라 두는 데 씀
  function bestTopic(c, Q) {
    if (!Q || Q.empty) return null;
    var terms = [];
    Q.hits.concat(Q.rel).forEach(function (e) { terms = terms.concat(e.terms); });
    terms = terms.concat(Q.words);
    var best = null, top = 0;
    c.topics.forEach(function (t) {
      var txt = norm([t.name, list(t.cats || t.cat).join("|"), t.intro, lines(t.points).join("|")].join("|"));
      var n = terms.filter(function (x) { return txt.indexOf(x) >= 0; }).length;
      if (n > top) { top = n; best = t; }
    });
    return best;
  }

  /* ---------- 설명회 썸네일 (thumbs.js) — 강연자별 목록에서 설명회 이름이 가장 비슷한 것 ---------- */
  function bigrams(s) { var o = []; for (var i = 0; i < s.length - 1; i++) o.push(s.slice(i, i + 2)); return o; }
  function nameSim(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.indexOf(b) === 0 || b.indexOf(a) === 0) return 0.95;   // 파일 이름이 잘린 경우
    var A = bigrams(a), B = bigrams(b), n = A.filter(function (x) { return B.indexOf(x) >= 0; }).length;
    return A.length && B.length ? 2 * n / (A.length + B.length) : 0;
  }
  function thumbOf(c, t) {
    if (t._thumb !== undefined) return t._thumb;
    var best = "", top = 0.5;
    ((window.TOPIC_THUMBS || {})[c.name] || []).forEach(function (x) {
      var s = nameSim(x.t, t.name);
      if (s > top) { top = s; best = x.src; }
    });
    return (t._thumb = best);
  }

  /* ---------- 설명회 추천 — 학년(대상)과 주제로 설명회를 보여 줌 (비슷한 주제도 넉넉히) ---------- */
  var WIDE_SKIP = ["대상학년", "시기"];   // 같은 분류로 넓혀 찾지 않는 분류
  // 설명회마다 검색용 글과 키워드(사전에서 자동으로 붙임)를 한 번만 만들어 둠
  function prepTopic(c, t) {
    if (t._text) return;
    t._text = norm([t.name, t.area, list(t.cats || t.cat).join("|"), list(t.targets).join("|"), t.intro, lines(t.points).join("|")].join("|"));
    t._kw = DICT.filter(function (e) { return hasAny(t._text, e.terms); });
  }
  function ptypeOf(t) { return areaPage(t.area) === "biz" ? "biz" : "edu"; }
  // 검색 결과에서 다른 상품의 설명회를 누르면 그 상품으로 바꿈 (검색어는 그대로)
  function ensurePtype(t) {
    if (!t) return;
    var id = ptypeOf(t);
    if (id === S.ptype) return;
    var q = S.q;
    setPtype(id);   // 고른 설명회는 그대로 둠 — 보기만 해도 지워지지 않게
    S.q = q;
    renderFind(); renderCoaches(); renderSummary();
  }
  // 이름 검색으로 프로필 열기 — 지금 상품에 설명회가 없으면 설명회가 있는 상품으로 바꿔서
  function openCoach(c, from) {
    if (!c.topics.length) ensurePtype((S.ptype === "biz" ? c.edu : c.biz)[0]);
    openDetail(c, "", from);
  }
  // 학년 칩 보이는 이름 (시트에는 「초등 저」「초등 고」 그대로)
  var GRADE_LABEL = { "초등 저": "초등 저학년", "초등 고": "초등 고학년" };
  function gl(g) { return GRADE_LABEL[g] || g; }
  function topicOf(c, name) { return c.edu.concat(c.biz).filter(function (t) { return t.name === name; })[0]; }
  function topicGrades(c, t) {
    if (ptypeOf(t) === "biz") {
      var bt = list(t.targets).filter(function (x) { return GRADES.biz.indexOf(x) >= 0; });
      return bt.length ? bt : c.bizTargets;
    }
    var tg = C.TARGET_GRADES || {}, got = [];
    list(t.targets).forEach(function (x) { got = got.concat(tg[x] || []); });
    got = GRADES.edu.filter(function (g) { return got.indexOf(g) >= 0; });
    return got.length ? got : c.grades;
  }
  // 검색어 속 학년 → 학년 칩 (「중1」「고등학생」「수험생」…). 학년 칩을 안 골라도 검색어로 학년을 거름
  function qGrades(q) {
    if (S.ptype === "biz") return [];
    var n = norm(q), g = [];
    if (/초등?저|초저|초[123](?![0-9])/.test(n)) g.push("초등 저");
    if (/초등?고|초고|초[456](?![0-9])|예비중/.test(n)) g.push("초등 고");
    if (/초등학생|초등부|초등생/.test(n) && !g.length) g.push("초등 저", "초등 고");
    if (/중학|중등|중[123](?![0-9])|예비중/.test(n)) g.push("중등");
    if (/고1|예비고/.test(n)) g.push("고1");
    if (/고2/.test(n)) g.push("고2");
    if (/고3|수험생|n수|재수|반수/.test(n)) g.push("고3");
    if (/고등학생|고등부|고등생/.test(n) && !/고[123]/.test(n)) g.push("고1", "고2", "고3");
    return GRADES.edu.filter(function (x) { return g.indexOf(x) >= 0; });
  }
  var GRADE_WORD = /^(초등?(저|고)?(학년)?|초저|초고|초[1-6]|초등학생|초등부|중학생?|중등부?|중학교|중[123]|예비중1?|예비고1?|고[123]|고등학생|고등부|수험생|n수생?|재수생?|반수)$/;
  function effGrades() { return S.grades.length ? S.grades : qGrades(S.q); }
  // 검색어 속 강연자 이름
  function qCoaches(q) {
    var n = norm(q);
    return n.length < 2 ? [] : S.coaches.filter(function (c) { var m = norm(c.name); return m.length >= 2 && n.indexOf(m) >= 0; });
  }
  function exactCoach(q) {
    var n = norm(q);
    return n ? S.coaches.filter(function (c) { return norm(c.name) === n; })[0] : null;
  }
  // 입시 키워드 검색인지 — 키워드 사전(학년·입시·고입·학생부·내신·과목·학교·진로·공부법 — 「시기」 분류는 경영 교육에도 쓰여 제외)에 걸리거나 「입시」류 낱말
  function admissionQuery(q) {
    if (!String(q || "").trim()) return false;
    return interpret(q).hits.some(function (e) { return e.c !== "시기"; }) || /입시|대입|고입|수시|정시|수능|내신|학생부|진학/.test(q);
  }
  function topicPool() {
    var gs = effGrades(), who = qCoaches(S.q);
    var out = [], noAdm = !who.length && admissionQuery(S.q) ? (C.NO_ADMISSION_COACHES || []) : [];
    S.coaches.forEach(function (c) {
      if (noAdm.indexOf(c.name) >= 0) return;   // 입시 상담가가 아닌 소장님은 입시 키워드 결과에서 뺌
      (S.q.trim() ? c.edu.concat(c.biz) : c.topics).forEach(function (t) {   // 검색할 때는 모든 설명회에서
        prepTopic(c, t);
        var g = topicGrades(c, t);
        if (who.length && who.indexOf(c) < 0) return;
        if (ptypeOf(t) !== S.ptype && gs.length) return;   // 학년으로 거를 때는 지금 상품 설명회만
        if (!gs.length || !g.length || gs.some(function (x) { return g.indexOf(x) >= 0; })) out.push({ c: c, t: t });
      });
    });
    return out;
  }
  // 점수: 설명회 글에 검색 키워드 +6 · 연결 키워드 +3 · 설명회 키워드의 연결 키워드 +2 · 같은 분류 키워드 +1
  //       사전에 없는 낱말이 설명회 글에 +4 · 강연자 주력/일반 키워드에만 맞으면 +1
  function scoreTopic(x, Q) {
    var t = x.t, c = x.c, kw = 0, hit = [], direct = 0;
    function add(n, k) { kw += n; if (k && hit.indexOf(k) < 0) hit.push(k); }
    var ckw = norm(c.core.concat(c.keywords, [c.mainTitle]).join("|"));
    Q.hits.forEach(function (e) {
      if (hasAny(t._text, e.terms)) { add(6, e.k); direct++; }
      else if (t._kw.some(function (k) { return k.rel.indexOf(e.k) >= 0; }) || e.rel.some(function (r) { return t._kw.some(function (k) { return k.k === r; }); })) add(2, e.k);
      else if (WIDE_SKIP.indexOf(e.c) < 0 && t._kw.some(function (k) { return k.c === e.c; })) add(1, "");
      else if (hasAny(ckw, e.terms)) add(1, "");
    });
    Q.rel.forEach(function (e) { if (hasAny(t._text, e.terms)) add(3, e.k); });
    Q.words.forEach(function (w) {
      if (t._text.indexOf(w) >= 0) { add(4, w); direct++; }
      else if (ckw.indexOf(w) >= 0 || c.genText.indexOf(w) >= 0) add(1, "");
    });
    var bonus = (c.mainGrade && effGrades().indexOf(c.mainGrade) >= 0 ? 1 : 0) + (c.video ? 0.5 : 0);
    // 설명회 제목에 검색어(또는 그 비슷한 말)가 들어 있는지 — 「딱 맞는 설명회」로 먼저 보여 줌
    var nm = norm(t.name), title = Q.hits.some(function (e) { return hasAny(nm, e.terms); }) || Q.words.some(function (w) { return nm.indexOf(w) >= 0; });
    return { c: c, t: t, kw: kw, score: kw + bonus + (title ? 5 : 0), hit: hit, direct: direct, title: title };
  }
  var MAIN_MAX = 6;   // 제목에 검색어가 든 설명회가 없을 때 먼저 보여 줄 개수
  var SHOW_MORE = "";   // 「비슷한 설명회 더 보기」를 펼친 검색어
  function moreBtn(R) {
    return R.more && R.more.length && SHOW_MORE !== S.q ? '<div class="more-sim"><button type="button" class="btn ghost" data-moresim>비슷한 설명회 ' + R.more.length + "개 더 보기</button></div>" : "";
  }
  function shownItems(R) { return R.more && SHOW_MORE === S.q ? R.items.concat(R.more) : R.items; }
  function byTopicScore(a, b) { return b.score - a.score || a.c.name.localeCompare(b.c.name, "ko"); }
  function recommendTopics() {
    var Q = interpret(S.q), who = qCoaches(S.q), names = who.map(function (c) { return norm(c.name); });
    // 학년·강연자 이름은 거르는 데 썼으니 점수 계산에서는 뺌
    var gradeOnly = effGrades().length && !S.grades.length;
    Q = { hits: Q.hits.filter(function (e) { return !(gradeOnly && e.c === "대상학년"); }), rel: Q.rel,
      words: Q.words.filter(function (w) { return names.indexOf(w) < 0 && !names.some(function (m) { return w.indexOf(m) === 0; }) && !(gradeOnly && GRADE_WORD.test(w)); }) };
    if (!Q.hits.length) Q.rel = [];
    Q.empty = !Q.hits.length && !Q.words.length;
    var all = topicPool().map(function (x) { return scoreTopic(x, Q); });
    if (Q.empty) return { mode: who.length ? "coach" : "all", items: all.sort(byTopicScore), Q: Q, who: who };
    // 검색어(또는 그 비슷한 말·연결 키워드)가 설명회 글에 실제로 들어 있는 것만 — 없으면 느슨하게
    var hit = all.filter(function (x) { return x.direct > 0; }).sort(byTopicScore);
    if (!hit.length) hit = all.filter(function (x) { return x.kw >= 3; }).sort(byTopicScore);
    if (!hit.length) hit = all.filter(function (x) { return x.kw > 0; }).sort(byTopicScore);
    if (hit.length) {
      // 너무 많이 보이지 않게 — 제목에 검색어가 들어간 설명회만 먼저, 나머지 비슷한 설명회는 「더 보기」로
      var exact = hit.filter(function (x) { return norm(x.t.name) === norm(S.q); });   // 설명회 제목 그대로 검색하면 그 설명회만
      var main = exact.length ? exact : hit.filter(function (x) { return x.title; });
      if (!main.length) main = hit.slice(0, MAIN_MAX);
      var more = hit.filter(function (x) { return main.indexOf(x) < 0; });
      return { mode: "match", items: main, more: more, Q: Q };
    }
    return { mode: "none", items: all.sort(byTopicScore), Q: Q };   // 맞는 설명회가 없으면 이 학년 설명회 전체
  }
  // 설명회 카드 (썸네일 · 이름 · 강연자 · 키워드)
  function thumbHtml(c, t) {
    var src = thumbOf(c, t);
    return src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : '<span class="ec-noimg"><b>' + esc(t.name) + "</b></span>";
  }
  // 대상 — 시트 「대상」 칸(학부모·학생 등) + 학년
  function targetLine(c, t) {
    var who = list(t.targets), g = ptypeOf(t) === "biz" ? [] : topicGrades(c, t);
    var gtxt = g.length && g.length < GRADES.edu.length ? g.map(gl).join("·") : "";
    var txt = [who.join(", "), gtxt].filter(Boolean).join(" · ");
    return txt ? '<div class="ec-target"><b>대상</b><span>' + esc(txt) + "</span></div>" : "";
  }
  function eduCard(x, badge) {
    var c = x.c, t = x.t, on = topicOn(c, t.name);
    return '<div class="ecard' + (on ? " on" : "") + '" role="button" tabindex="0" data-c="' + esc(c.name) + '" data-t="' + esc(t.name) + '">' +
      '<div class="ec-thumb">' + thumbHtml(c, t) + (badge ? '<span class="ec-badge">추천</span>' : "") +
      (ptypeOf(t) !== S.ptype ? '<span class="ec-other">' + esc(((C.PRODUCTS || []).filter(function (p) { return p.id === ptypeOf(t); })[0] || {}).name || "") + "</span>" : "") + "</div>" +
      '<div class="ec-body"><div class="ec-title">' + esc(t.name) + "</div>" +
      '<div class="ec-coach">' + avatar(c, "xs") + "<span>" + esc(c.name) + "</span></div>" +
      targetLine(c, t) +
      // 목록에서는 바로 담지 않음 — 카드를 눌러 상세에서 고름 (고른 카드만 표시)
      "</div></div>";
  }

  function renderFind() {
    $("ptypeSeg").innerHTML = (C.PRODUCTS || []).map(function (p) {
      var on = p.id === S.ptype;
      return '<button type="button" class="lp-tab' + (on ? " on" : "") + '" role="tab" aria-selected="' + on + '" data-ptype="' + esc(p.id) + '">' +
        '<i class="lt-radio" aria-hidden="true"></i><b>' + esc(p.name) + "</b><span>" + esc(p.desc || "") + "</span></button>";
    }).join("");
    $("ptypeDesc").textContent = ((C.PRODUCTS || []).filter(function (p) { return p.id === S.ptype; })[0] || {}).desc || "";
    renderQuick();
    $("gradeTitle").innerHTML = "설명회 대상 <em>중복 선택 가능</em>";
    $("gradeChips").innerHTML = gradeList().map(function (g) {
      var on = S.grades.indexOf(g) >= 0;
      return '<button type="button" class="chip' + (on ? " on" : "") + '" aria-pressed="' + on + '" data-grade="' + esc(g) + '">' + esc(gl(g)) + "</button>";
    }).join("");
    $("kwChips").innerHTML = ((window.KEYWORD_CHIPS || {})[S.ptype] || []).map(function (k) {
      var on = norm(S.q) === norm(k);
      return '<button type="button" class="chip sm' + (on ? " on" : "") + '" data-kw="' + esc(k) + '"># ' + esc(k) + "</button>";
    }).join("");
    if ($("q").value !== S.q) $("q").value = S.q;
    renderAllCount();
  }

  /* ---------- 랜딩 (히어로 바로가기 · 안내 창 · 메뉴 이동) ---------- */
  // 두 겹 아이콘: f = 연한 면, s = 파란 선 (32×32)
  var ICONS = {
    school: ["M5 14h22v13H5z", "M3 14 16 6l13 8M5 14v13h22V14M3 27h26M10 27v-6h4v6M18 27v-6h4v6"],
    medal: ["M16 13a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15z", "M11 3l3.5 10M21 3l-3.5 10M16 13a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15zM16 17l1.3 2.6 2.8.4-2 2 .5 2.8-2.6-1.4-2.6 1.4.5-2.8-2-2 2.8-.4z"],
    snow: ["M16 5a11 11 0 1 0 0 22 11 11 0 1 0 0-22z", "M16 4v24M5.6 10l20.8 12M5.6 22l20.8-12M12.5 6.5 16 9l3.5-2.5M12.5 25.5 16 23l3.5 2.5"],
    book: ["M4 7.5c4-1.5 8-1.5 12 1.5v17c-4-3-8-3-12-1.5z", "M4 7.5c4-1.5 8-1.5 12 1.5 4-3 8-3 12-1.5v17c-4-1.5-8-1.5-12 1.5-4-3-8-3-12-1.5zM16 9v17"],
    doc: ["M8 4h12l4 4v18a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M24 13V8l-4-4H8a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h7M10 11h8M10 16h6M10 21h3M25 16l3 3-8 8h-3v-3z"],
    check: ["M8 4h16a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z", "M8 4h16a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM10 11l2 2 3.5-3.5M10 19l2 2 3.5-3.5M19 12h4M19 20h4"],
    cap: ["M16 7 3 13l13 6 13-6z", "M16 7 3 13l13 6 13-6zM9 16.5V23c4 3 10 3 14 0v-6.5M29 13v7"],
    rocket: ["M16 3c5 4 6.5 10 4 17h-8c-2.5-7-1-13 4-17z", "M16 3c5 4 6.5 10 4 17h-8c-2.5-7-1-13 4-17zM12 20l-4 3.5.5-6M20 20l4 3.5-.5-6M14 25h4M16 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4z"],
    clock: ["M16 5a11 11 0 1 0 0 22 11 11 0 1 0 0-22z", "M16 5a11 11 0 1 0 0 22 11 11 0 1 0 0-22zM16 10v6l4 3"],
    headset: ["M4 18h6v8H6a2 2 0 0 1-2-2zM28 18h-6v8h4a2 2 0 0 0 2-2z", "M4 22v-5a12 12 0 0 1 24 0v5M4 18h6v8H6a2 2 0 0 1-2-2zM28 18h-6v8h4a2 2 0 0 0 2-2z"],
    chat: ["M4 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-8l-5 4v-4H7a3 3 0 0 1-3-3z", "M4 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-8l-5 4v-4H7a3 3 0 0 1-3-3zM22 10h3a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-1v4l-5-4h-4a3 3 0 0 1-3-3v-1"],
    mega: ["M6 12h5l12-6v20l-12-6H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z", "M6 12h5l12-6v20l-12-6H6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zM11 20l2 7h3l-1-7M27 13v6"],
    phone: ["M11 3h10a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z", "M11 3h10a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM14 25h4M16 9l1.3 3 3 1.3-3 1.3-1.3 3-1.3-3-3-1.3 3-1.3z"],
    board: ["M5 5h22v15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z", "M3 5h26M5 5v15a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5M16 22v4M11 29l5-3 5 3M10 17l4-4 3 3 5-5"],
    star: ["M16 4l3.5 7.2 7.9 1.1-5.7 5.6 1.4 7.9L16 22l-7.1 3.8 1.4-7.9-5.7-5.6 7.9-1.1z", "M16 4l3.5 7.2 7.9 1.1-5.7 5.6 1.4 7.9L16 22l-7.1 3.8 1.4-7.9-5.7-5.6 7.9-1.1z"],
    won: ["M16 5a11 11 0 1 0 0 22 11 11 0 1 0 0-22z", "M16 5a11 11 0 1 0 0 22 11 11 0 1 0 0-22zM10 11l2.5 10L16 13l3.5 8L22 11M9.5 15.5h13"],
    shield: ["M16 3l10 4v8c0 7-4.5 11-10 14C10.5 26 6 22 6 15V7z", "M16 3l10 4v8c0 7-4.5 11-10 14C10.5 26 6 22 6 15V7zM11.5 16l3 3 6-6"],
    camera: ["M6 9h4l2-3h8l2 3h4a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3z", "M6 9h4l2-3h8l2 3h4a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM16 13a5 5 0 1 0 0 10 5 5 0 1 0 0-10z"],
    faq: ["M4 7a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H12l-6 5v-5H7a3 3 0 0 1-3-3z", "M4 7a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H12l-6 5v-5H7a3 3 0 0 1-3-3zM13 10a3 3 0 1 1 4.2 2.8c-.7.3-1.2.9-1.2 1.7M16 18v.01"],
    search: ["M14 5a9 9 0 1 0 0 18 9 9 0 1 0 0-18z", "M14 5a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM21 21l6 6"]
  };
  ICONS.flow = ICONS.check;
  // 바로가기 키워드 → 아이콘 (없으면 돋보기)
  var KW_ICON = { "고교 분석": "school", "특목·자사": "medal", "겨울방학": "snow", "공부법": "book", "세특": "doc", "수행평가": "check",
    "2028 대입": "cap", "예비고1": "rocket", "학습습관": "clock", "상담·CS": "headset", "학부모 커뮤니케이션": "chat",
    "마케팅·홍보": "mega", "AI 활용": "phone", "설명회 기획·운영": "board", "리더십": "star" };
  function icon(name) {
    var d = ICONS[name] || ICONS.search;
    return '<svg viewBox="0 0 32 32" aria-hidden="true"><path class="f" d="' + d[0] + '"/><path class="s" d="' + d[1] + '"/></svg>';
  }
  function renderQuick() {
    $("quickMenu").innerHTML = ((window.KEYWORD_CHIPS || {})[S.ptype] || []).map(function (k) {
      var on = norm(S.q) === norm(k);
      return '<button type="button" class="qk' + (on ? " on" : "") + '" data-kw="' + esc(k) + '"><span class="qi">' + icon(KW_ICON[k]) + "</span>" + esc(k) + "</button>";
    }).join("");
  }
  /* ---------- 연관검색어 — 입력하는 동안 아래에 맞는 키워드·설명회·강연자를 띄움 ("데" → 데이터…) ---------- */
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  function choOf(s) { return String(s).replace(/[가-힣]/g, function (ch) { return CHO.charAt(Math.floor((ch.charCodeAt(0) - 44032) / 588)); }); }
  var POOL = null, POOL_N = -1;
  function suggestPool() {
    if (POOL && POOL_N === S.coaches.length) return POOL;
    var seen = {}; POOL = [];
    function add(t, kind, alt, ref) {
      t = String(t || "").trim(); var n = norm(t);
      if (!t || n.length < 2 || seen[n]) return;
      seen[n] = 1; POOL.push({ t: t, n: n, c: choOf(n), kind: kind, alt: (alt || []).map(norm), ref: ref });
    }
    DICT.forEach(function (e) { add(e.k, "키워드", (window.KEYWORDS || []).filter(function (x) { return x.k === e.k; }).map(function (x) { return (x.syn || []).join("|"); }).join("|").split("|")); });
    S.coaches.forEach(function (c) { c.edu.concat(c.biz).forEach(function (t) { add(t.name, "설명회", [], { c: c, t: t }); }); });
    S.coaches.forEach(function (c) { add(c.name, "강연자"); });
    POOL_N = S.coaches.length;
    return POOL;
  }
  function suggestList(raw) {
    var words = String(raw || "").trim().split(/\s+/), tries = [raw, words[words.length - 1]];
    for (var k = 0; k < tries.length; k++) {
      var q = norm(tries[k]).replace(/[ㄱ-ㅎㅏ-ㅣ]+$/, function (j) { return /^[ㄱ-ㅎ]+$/.test(norm(tries[k])) ? j : ""; });
      if (!q) continue;
      var jamo = /^[ㄱ-ㅎ]+$/.test(q), out = [];
      suggestPool().forEach(function (e) {
        var sc = -1;
        if (jamo) { if (e.c.indexOf(q) === 0) sc = 0; else if (e.c.indexOf(q) > 0) sc = 2; }
        else if (e.n.indexOf(q) === 0) sc = e.n === q ? 0 : 0.1;
        else if (e.alt.some(function (a) { return a.indexOf(q) === 0; })) sc = 1;
        else if (e.n.indexOf(q) > 0) sc = 2;
        if (sc >= 0) out.push({ e: e, sc: sc + (e.kind === "키워드" ? 0 : e.kind === "설명회" ? 0.3 : 0.6) });
      });
      out.sort(function (a, b) { return a.sc - b.sc || a.e.t.length - b.e.t.length; });
      if (out.length) return { q: tries[k], items: out.slice(0, 8).map(function (x) { return x.e; }) };
    }
    return { q: raw, items: [] };
  }
  function attachSuggest(input, onPick, topicDetail) {
    var box = document.createElement("ul"), act = -1, items = [];
    box.className = "sugg"; box.hidden = true;
    input.parentNode.appendChild(box);
    function hide() { box.hidden = true; act = -1; }
    function show() {
      var r = suggestList(input.value), q = String(r.q || "").trim().toLowerCase();
      items = r.items; act = -1;
      if (!items.length || !input.value.trim()) return hide();
      box.innerHTML = items.map(function (e, i) {
        var t = esc(e.t), at = q ? e.t.toLowerCase().indexOf(q) : -1;
        if (at >= 0) t = esc(e.t.slice(0, at)) + "<b>" + esc(e.t.slice(at, at + q.length)) + "</b>" + esc(e.t.slice(at + q.length));
        return '<li data-i="' + i + '"><span>' + t + "</span><em>" + e.kind + "</em></li>";
      }).join("");
      box.hidden = false;
    }
    function mark() { [].forEach.call(box.children, function (li, i) { li.classList.toggle("on", i === act); }); }
    function pick(i) {
      var e = items[i]; if (!e) return;
      hide();
      // 설명회 제목을 고르면 검색하지 않고 그 설명회를 바로 엶 (긴 제목으로 검색하면 비슷한 설명회가 너무 많이 나옴)
      if (topicDetail && e.kind === "설명회" && e.ref) { ensurePtype(e.ref.t); openDetail(e.ref.c, e.ref.t.name); return; }
      input.value = e.t; onPick(e.t);
    }
    input.addEventListener("input", show);
    input.addEventListener("focus", function () { if (input.value.trim()) show(); });
    input.addEventListener("blur", function () { setTimeout(hide, 150); });
    input.addEventListener("keydown", function (ev) {
      if (box.hidden) return;
      if (ev.key === "ArrowDown") { act = Math.min(items.length - 1, act + 1); mark(); ev.preventDefault(); }
      else if (ev.key === "ArrowUp") { act = Math.max(-1, act - 1); mark(); ev.preventDefault(); }
      else if (ev.key === "Enter" && act >= 0) { ev.preventDefault(); pick(act); }
      else if (ev.key === "Escape") hide();
    });
    box.addEventListener("mousedown", function (ev) {
      var li = ev.target.closest("li"); if (!li) return;
      ev.preventDefault(); pick(+li.dataset.i);
    });
  }
  // 검색어를 넣고 신청 화면(학년 칸)으로 내려감
  function searchFor(q) {
    S.q = q;
    $("heroQ").value = q;
    renderFind();
    renderCoaches();
    renderSummary();
    // 맨 위에서 검색하면 아래로 내려가지 않고 결과 창을 띄움 (강연자 이름이면 그 소장님 프로필)
    var c = exactCoach(q);
    if (c) { openCoach(c, "lineup"); return; }
    if (!q) { jumpTo("find"); return; }
    openSearch();
  }
  // 검색 결과 창 — 카드를 누르면 상세, 「선택」하면 아래 「날짜·시간 선택 ›」으로 바로 다음 단계
  function renderSearch() {
    var R = recommendTopics(), items = shownItems(R), n = items.length;
    var picked = S.picked.length && S.product[S.picked[0]];
    var head = R.mode === "match" ? "「" + esc(S.q) + "」 관련 설명회 <span>" + n + "개</span>"
      : "「" + esc(S.q) + "」와 딱 맞는 설명회가 없어 전체 설명회를 보여 드립니다";
    $("searchHead").innerHTML = head;
    $("searchQ").value = S.q;
    $("searchList").innerHTML = items.map(function (x, i) { return eduCard(x, R.mode === "match" && i < (C.TOP_BADGE || 3)); }).join("") + moreBtn(R);
    $("searchFoot").innerHTML = picked
      ? '<span class="sf-pick">선택: <b>' + esc(S.product[S.picked[0]]) + "</b> · " + esc(S.picked[0]) + '</span><button type="button" class="btn primary" data-gowhen>날짜·시간 선택 ›</button>'
      : '<span class="sf-pick muted">설명회를 눌러 자세히 보고 골라 주세요.</span><button type="button" class="btn ghost" data-close>닫기</button>';
  }
  function openSearch() {
    renderSearch();
    if (!$("searchModal").open) $("searchModal").showModal();
    $("searchBody").scrollTop = 0;
  }
  // 메뉴·버튼으로 섹션 이동 (다른 단계에 있으면 첫 단계로 돌아가서)
  function jumpTo(id) {
    var back = S.step !== 1 && S.step !== 5;
    if (back) go(1);
    setTimeout(function () {
      var el = $(id);
      if (!el || el.offsetParent === null) return;
      var top = el.getBoundingClientRect().top + window.pageYOffset - document.querySelector(".top").offsetHeight;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }, back ? 120 : 0);
  }
  // 안내 창 (진행 순서 · 가격 · 맞춤 설명회 · 촬영·게시)
  function openInfo(key) {
    var custom = (C.KINDS || []).filter(function (k) { return k.id === "custom"; })[0] || {};
    var html = {
      flow: "<h3>진행 순서</h3><p class=\"sub\">신청만으로 일정이 확정되지는 않습니다.</p><ol class=\"flow info-flow\">" +
        "<li class=\"on\"><b>설명회 찾기 · 신청</b><span>원하는 설명회를 찾아 선택하고, 날짜·시간을 골라 신청합니다</span></li>" +
        "<li><b>강연자 일정 확인</b><span>선택하신 강연자의 희망 일정 진행 가능 여부를 확인합니다.</span></li>" +
        "<li><b>담당자 연락 및 일정 조율</b><span>담당자가 연락드려 세부 일정을 조율합니다.</span></li>" +
        "<li><b>일정 확정 및 결제 안내</b><span>최종 확정 일정과 결제 금액을 알림톡으로 안내해 드립니다.</span></li>" +
        "<li><b>설명회 진행</b><span>확정된 일정에 맞춰 설명회를 진행합니다.</span></li></ol>",
      price: "<h3>가격 안내</h3><p class=\"sub\">설명회 1회 기준, 모두 VAT 별도입니다.</p><table class=\"policy info-price\"><tr><th>강연 시간</th><th>회원</th><th>비회원</th></tr>" +
        DURS.map(function (d) { return "<tr><th>" + esc(d.label) + "</th><td><b>" + man(d.member) + "만원</b></td><td>" + man(d.nonmember) + "만원</td></tr>"; }).join("") +
        "</table><ul class=\"dots\"><li>클럽하와이 구독 회원 여부는 담당자 연락 시 확인합니다.</li><li><b>" + esc(custom.name || "맞춤 설명회") + "</b>는 담당자가 요청 내용을 확인한 후 별도로 비용을 안내해 드립니다.</li></ul>",
      custom: "<h3>" + esc(custom.name || "맞춤 설명회") + "</h3><p class=\"sub\">" + esc(custom.desc || "") + "</p><ul class=\"dots\">" +
        "<li>원하시는 주제, 대상(학년·학교), 우리 지역·학원의 특징을 요청사항에 적어 주세요.</li>" +
        "<li>" + esc(custom.note || "") + "</li><li>준비 기간이 필요해 진행일 한 달 반(" + (CUSTOM_DAYS / 7) + "주) 뒤 날짜부터 고를 수 있습니다.</li></ul>",
      shoot: "<h3>촬영·게시 안내</h3>" + [].map.call(document.querySelectorAll("#step4 .rule-box"), function (b) { return '<div class="rule-box">' + b.innerHTML + "</div>"; }).join("")
    }[key];
    if (!html) return;
    $("infoModalBody").innerHTML = html;
    $("infoModal").showModal();
  }

  /* ---------- 등록된 설명회 전체보기 ---------- */
  var ALL_CAT = "";
  function allTopics() {
    var out = [];
    S.coaches.forEach(function (c) { c.topics.forEach(function (t) { out.push({ c: c, t: t }); }); });
    return out;
  }
  function renderAllCount() {
    var n = allTopics().length;
    if ($("allCount")) $("allCount").textContent = "등록된 설명회 전체보기" + (n ? " (" + n + "개)" : "");
  }
  function renderAll() {
    var items = allTopics();
    var cats = uniq([].concat.apply([], items.map(function (x) { return list(x.t.cats || x.t.cat); })));
    if (ALL_CAT && cats.indexOf(ALL_CAT) < 0) ALL_CAT = "";
    var shown = items.filter(function (x) { return !ALL_CAT || list(x.t.cats || x.t.cat).indexOf(ALL_CAT) >= 0; });
    $("allBody").innerHTML = "<h3>등록된 설명회 전체보기</h3>" +
      '<p class="sub">강연자 ' + uniq(items.map(function (x) { return x.c.name; })).length + "명 · 설명회 " + items.length + "개 · 설명회를 누르면 강연자 소개와 함께 볼 수 있습니다.</p>" +
      (cats.length > 1 ? '<div class="chips wrap-chips all-cats">' + [""].concat(cats).map(function (k) {
        var on = k === ALL_CAT;
        return '<button type="button" class="chip sm' + (on ? " on" : "") + '" data-allcat="' + esc(k) + '">' + esc(k || "전체") + "</button>";
      }).join("") + "</div>" : "") +
      (shown.length ? '<ul class="all-list">' + shown.map(function (x) {
        var t = x.t, meta = [list(t.cats || t.cat).join(", "), list(t.targets).join(", ")].filter(Boolean).join(" · ");
        return '<li><button type="button" class="all-row" data-allc="' + esc(x.c.name) + '">' + avatar(x.c, "sm") +
          '<span class="all-txt"><b>' + esc(t.name) + "</b><span>" + esc(x.c.name) + (meta ? " · " + esc(meta) : "") + "</span></span><i>›</i></button></li>";
      }).join("") + "</ul>" : '<p class="muted">' + (S.coaches.length ? "아직 등록된 설명회가 없습니다." : "설명회를 불러오는 중입니다…") + "</p>");
  }
  function openAll() {
    renderAll();
    $("allModal").showModal();
    $("allBody").scrollTop = 0;
  }

  function renderHero() {
    var n = S.coaches.filter(function (c) { return c.edu.length || c.biz.length; }).length;   // 설명회를 등록한 강연자만
    $("heroCount").innerHTML = n ? "현장에서 검증된 <b>최정상 전문가</b>" : "";
  }

  // 라인업 흐름 — 자동으로 흐르고, ‹ › 로 직접 넘기고, 휴대폰은 손가락으로 밀어 넘김
  var ROLL = { pos: 0, half: 0, speed: 40, jump: 0, hover: false, drag: null, hold: 0, last: 0, moved: false };
  var REDUCE = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function rollTrack() { return document.querySelector("#lineupRoll .roll-track"); }
  function rollTick(t) {
    var tr = rollTrack(), dt = ROLL.last ? Math.min(50, t - ROLL.last) : 0;
    ROLL.last = t;
    if (tr) {
      if (!ROLL.half || t % 1000 < 20) ROLL.half = tr.scrollWidth / 2;
      if (ROLL.jump) { var d = Math.abs(ROLL.jump) < 1 ? ROLL.jump : ROLL.jump * 0.16; ROLL.pos += d; ROLL.jump -= d; }
      else if (!ROLL.hover && !ROLL.drag && !REDUCE && t > ROLL.hold) ROLL.pos += ROLL.speed * dt / 1000;
      if (ROLL.half) ROLL.pos = ((ROLL.pos % ROLL.half) + ROLL.half) % ROLL.half;
      tr.style.transform = "translateX(" + (-ROLL.pos) + "px)";
    }
    requestAnimationFrame(rollTick);
  }
  function initRoll() {
    var roll = $("lineupRoll"), wrap = roll.parentNode;
    wrap.addEventListener("mouseenter", function () { ROLL.hover = true; });
    wrap.addEventListener("mouseleave", function () { ROLL.hover = false; });
    wrap.addEventListener("click", function (e) {
      var a = e.target.closest("[data-roll]");
      if (!a) return;
      var item = roll.querySelector(".roll-item"), step = item ? item.offsetWidth + 14 : 164;
      ROLL.jump += +a.dataset.roll * step * 2;
      ROLL.hold = performance.now() + 3000;
    });
    roll.addEventListener("touchstart", function (e) {
      ROLL.drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, pos: ROLL.pos, dir: "" };
      ROLL.jump = 0; ROLL.moved = false;
    }, { passive: true });
    roll.addEventListener("touchmove", function (e) {
      var d = ROLL.drag;
      if (!d) return;
      var dx = e.touches[0].clientX - d.x, dy = e.touches[0].clientY - d.y;
      if (!d.dir) d.dir = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (d.dir !== "x") return;
      if (Math.abs(dx) > 6) ROLL.moved = true;
      ROLL.pos = d.pos - dx;
    }, { passive: true });
    roll.addEventListener("touchend", function () { ROLL.drag = null; ROLL.hold = performance.now() + 2500; });
    // 밀어 넘긴 손가락이 프로필을 여는 클릭으로 처리되지 않게
    roll.addEventListener("click", function (e) { if (ROLL.moved) { e.stopPropagation(); e.preventDefault(); ROLL.moved = false; } }, true);
    requestAnimationFrame(rollTick);
  }

  // 전문가 라인업 — 설명회를 등록한 소장님을 이름 순으로 흘려 보냄 (같은 줄을 두 번 이어 붙여 끊김 없이)
  function renderLineup() {
    var cs = S.coaches.filter(function (c) { return c.edu.length || c.biz.length; })
      .slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    if (!cs.length) { $("lineupRoll").innerHTML = ""; return; }
    var row = cs.map(function (c) {
      var sub = c.slogan[0] || (c.history[0] || "");
      return '<button type="button" class="roll-item" data-lineup="' + esc(c.name) + '">' + avatar(c, "lg") +
        '<b>' + esc(c.name) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + "</button>";
    }).join("");
    ROLL.half = 0;
    ROLL.speed = 164 / 4;   // 한 사람당 4초 정도
    $("lineupRoll").innerHTML = '<div class="roll-track">' + row +
      '<span class="roll-dup" aria-hidden="true">' + row.replace(/data-lineup=/g, "tabindex=\"-1\" data-lineup=") + "</span></div>";
  }

  function uniq(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); }

  var REC = { mode: "", items: [], Q: null };
  var PER = 9, PAGE = 1, LIST_KEY = "";   // 설명회 목록 한 페이지 9개
  function pagerHtml(pages) {
    if (pages < 2) return "";
    var b = '<button type="button" class="pg-arrow" data-page="' + (PAGE - 1) + '"' + (PAGE === 1 ? " disabled" : "") + ' aria-label="이전 페이지">‹</button>';
    for (var i = 1; i <= pages; i++) b += '<button type="button" class="pg-num' + (i === PAGE ? " on" : "") + '" data-page="' + i + '"' + (i === PAGE ? ' aria-current="page"' : "") + ">" + i + "</button>";
    b += '<button type="button" class="pg-arrow" data-page="' + (PAGE + 1) + '"' + (PAGE === pages ? " disabled" : "") + ' aria-label="다음 페이지">›</button>';
    return '<nav class="pager" aria-label="설명회 페이지">' + b + "</nav>";
  }
  // 「원하는 주제로 맞춤 설명회 요청하기」 — 설명회 대신 소장님만 고름 (주제는 다음 단계 요청사항에)
  var CUSTOM_PICK = false;
  var CUSTOM_LINK = '<button type="button" class="custom-link" data-custom-start>원하는 주제로 맞춤 설명회 요청하기 ›</button>';
  function renderCustomPick() {
    var cs = S.coaches.filter(function (c) { return c.edu.length || c.biz.length; }).slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ko"); });
    $("resultHead").innerHTML = '<div class="no-match-box custom-head"><b>맞춤 설명회 요청</b><p>원하는 주제를 함께 준비할 <b>소장님을 선택</b>해 주세요. 주제·대상·학원 상황은 다음 단계 <b>요청사항</b>에 적어 주시면 됩니다.<br>' +
      "준비 기간이 필요해 진행일 " + (CUSTOM_DAYS / 7) + "주 뒤 날짜부터 고를 수 있고, 비용은 담당자가 요청 내용을 확인한 후 별도로 안내해 드립니다.</p>" +
      '<button type="button" class="inline-link" data-custom-exit>‹ 설명회 목록으로 돌아가기</button></div>';
    $("kwChips").innerHTML = "";
    $("pairHint").hidden = true;
    $("noMatch").hidden = true;
    $("coachList").innerHTML = '<div class="cpick-list">' + cs.map(function (c) {
      var sub = c.mainTitle ? "주력 · " + c.mainTitle : (c.slogan[0] || c.history[0] || "");
      return '<div class="cpick">' + avatar(c, "md") + '<div class="cp-txt"><b>' + esc(c.name) + " 소장님</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") +
        '<button type="button" class="link cp-more" data-more="' + esc(c.name) + '">프로필 보기</button></div>' +
        '<button type="button" class="btn primary sm" data-tc="' + esc(c.name) + '" data-tt="' + esc(CUSTOM) + '">이 소장님께 요청 ›</button></div>';
    }).join("") + "</div>";
  }
  function renderCoaches() {
    if (CUSTOM_PICK) { renderCustomPick(); return; }
    var unit = S.ptype === "biz" ? "교육 대상" : "학년";
    REC = recommendTopics();
    var gs = effGrades(), gtxt = gs.length ? gs.map(gl).join(", ") + " " : "";
    S.mode = REC.mode;
    var items = shownItems(REC), n = items.length, head = "";
    if (!n) head = '<div class="rh"><h3>아직 ' + (gs.length ? "이 " + (S.ptype === "biz" ? "대상" : "학년") + " " : "") + '설명회가 없습니다</h3><span>원하시는 내용을 <a class="inline-link" data-contact href="' + esc(C.CONTACT_URL || "#") + '" target="_blank" rel="noopener">카카오톡 클럽하와이cs 채널</a>로 알려 주시면 맞는 설명회를 찾아 드리겠습니다.</span></div>';
    else if (REC.mode === "match") head = '<div class="rh"><h3>찾으시는 주제와 맞는 설명회</h3><span>' + n + "개</span></div>";
    else if (REC.mode === "coach") head = '<div class="rh"><h3>' + esc(REC.who.map(function (c) { return c.name; }).join(", ")) + " 소장님 " + esc(gtxt) + "설명회</h3><span>" + n + '개 · <button type="button" class="inline-link" data-profile="' + esc(REC.who[0].name) + '">프로필 보기 ›</button></span></div>';
    else if (REC.mode === "all") head = '<div class="rh"><h3>' + (gtxt ? esc(gtxt) + "설명회" : "전체 설명회 목록") + "</h3></div>";
    else head = '<div class="no-match-box"><b>딱 맞는 설명회가 없습니다</b><p>' + esc(gtxt || "전체 ") + "설명회 " + n + "개를 보여 드립니다.</p>" + CUSTOM_LINK + "</div>";
    $("resultHead").innerHTML = head;
    var top = C.TOP_BADGE || 3;
    // 한 페이지 PER개 · 아래 페이지 번호로 넘김 (검색어·학년·상품이 바뀌면 1페이지부터)
    var key = [S.ptype, S.q, gs.join("|")].join("/");
    if (key !== LIST_KEY) { LIST_KEY = key; PAGE = 1; }
    var pages = Math.max(1, Math.ceil(n / PER));
    PAGE = Math.min(Math.max(1, PAGE), pages);
    var from = (PAGE - 1) * PER;
    $("coachList").innerHTML = items.slice(from, from + PER).map(function (x, i) { return eduCard(x, REC.mode === "match" && from + i < top); }).join("") + pagerHtml(pages) + (PAGE === pages ? moreBtn(REC) : "");
    $("pairHint").hidden = true;
    $("noMatch").hidden = false;
    $("noMatch").innerHTML = '<span class="cn-tag">맞춤</span><p>찾는 주제가 없으신가요? ' + CUSTOM_LINK + "</p>";
  }

  function togglePick(c) {
    if (!c) return;
    var i = S.picked.indexOf(c.name);
    if (i >= 0) { S.picked.splice(i, 1); delete S.product[c.name]; }
    else {
      var auto = autoTopic(c);
      if (auto) { pickTopic(c, auto); return; }   // 설명회까지 함께 담음
      var was = makeRoom();
      if (was === false) return;
      S.picked.push(c.name);   // 설명회를 준비 중인 강연자 — 요청사항으로 상의
    }
    refreshPicks(c);
  }
  // 담을 자리 만들기 — 한 명만 고르는 구조(MAX_PICKS 1)면 먼저 담은 강연자와 바꿈. 바꾼 강연자 이름 / 자리 없음이면 false
  // 담기 버튼 글자 — 한 명만 고르는 구조에서 이미 담은 강연자가 있으면 「바꾸기」
  function makeRoom() {
    if (S.picked.length < MAX_PICKS) return "";
    if (MAX_PICKS === 1) {
      var old = S.picked[0];
      S.picked = [];
      delete S.product[old];
      return old;
    }
    toast("강연자는 " + MAX_PICKS + "명까지 선택할 수 있습니다.");
    return false;
  }

  // 상품을 바꾸면 학년·담은 강연자를 비움 (상품마다 설명회가 다름)
  function setPtype(id) {
    if (id === S.ptype) return;
    S.ptype = id;
    S.grades = [];
    S.q = "";
    useTopics();
    $("form").elements.target.value = "";
    renderTargets();
    renderFind();
    renderCoaches();
    renderSummary();
  }

  /* ---------- 소장님 상세 ---------- */
  function youtubeId(u) {
    var m = String(u || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
    return m ? m[1] : "";
  }
  function ul(items) { return '<ul class="dots ink">' + items.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>"; }
  function safeUrl(u) { return /^https?:\/\//i.test(u) ? u : "https://" + u; }
  // 설명회 카드 — 1단계 상세에서는 「이 설명회로 담기」 버튼이 붙음 (담을 때 설명회까지 정함, 따로 고르는 단계 없음)
  function topicCard(c, t) {
    var meta = [list(t.targets).join(", "), list(t.seasons).join(", ")].filter(Boolean);
    var th = thumbOf(c, t);
    return '<div class="tcard' + (topicOn(c, t.name) ? " on" : "") + (DETAIL_T === t.name ? " focus" : "") + '" data-tname="' + esc(t.name) + '">' + (th ? '<img class="tc-thumb" src="' + esc(th) + '" alt="" loading="lazy">' : "") + '<div class="tc-cat">' + esc(t.area || "") + "</div>" +
      '<div class="tc-name">' + esc(t.name) + "</div>" +
      (t.intro ? '<p class="tc-intro">' + esc(t.intro) + "</p>" : "") +
      (lines(t.points).length ? ul(lines(t.points)) : "") +
      (meta.length ? '<div class="tc-meta">' + meta.map(esc).join("<i></i>") + "</div>" : "") + topicBtn(c, t.name) + "</div>";
  }
  function customTopicCard(c) {
    return '<div class="tcard custom' + (topicOn(c, CUSTOM) ? " on" : "") + '"><div class="tc-cat">맞춤 · 금액 별도 안내</div><div class="tc-name">' + esc(CUSTOM) + "</div>" +
      '<p class="tc-intro">지역·학교·학원 상황에 맞춰 이 학원만을 위해 새로 준비합니다. 진행일 ' + (CUSTOM_DAYS / 7) + "주 전까지 신청 · 원하시는 내용은 요청사항에 적어 주세요.</p>" + topicBtn(c, CUSTOM) + "</div>";
  }
  function topicOn(c, name) { return S.picked.indexOf(c.name) >= 0 && S.product[c.name] === name; }
  function topicBtn(c, name) {
    if (S.step !== 1) return "";
    // 「선택됨」 표시 없이 — 누르면 이 설명회로 정하고 바로 날짜·시간 선택으로
    return '<button type="button" class="pick-btn tc-pick" data-tc="' + esc(c.name) + '" data-tt="' + esc(name) + '">선택하고 날짜·시간 고르기 ›</button>';
  }
  var DETAIL_T = "";   // 설명회 카드에서 상세를 열었을 때 그 설명회
  function detailTopics(c) {
    var ts = c.topics.slice().sort(function (a, b) { return (b.name === DETAIL_T) - (a.name === DETAIL_T); });
    return (ts.length ? ts.map(function (t) { return topicCard(c, t); }).join("") : '<p class="muted">준비 중입니다.</p>') +
      (S.step === 1 ? customTopicCard(c) : "");
  }
  // 설명회를 골라 담기 (이미 담은 강연자면 설명회만 바꿈)
  function pickTopic(c, name) {
    if (!c) return;
    var was = "";
    if (S.picked.indexOf(c.name) < 0) {
      was = makeRoom();
      if (was === false) return;
      S.picked.push(c.name);
    }
    S.product[c.name] = name;
    if (S.date && parse(S.date) < minDate()) {
      S.date = ""; S.time = "";
      toast("맞춤 설명회는 " + (CUSTOM_DAYS / 7) + "주 뒤 날짜부터 고를 수 있어 날짜를 다시 골라 주세요.");
    }
    refreshPicks(c);
  }
  function refreshPicks(c) {
    renderCoaches();
    renderSummary();
    if ($("searchModal").open) renderSearch();
    if ($("coachModal").open && $("detailCta")) {
      $("detailCta").innerHTML = detailCta(c);
      $("detailTopics").innerHTML = detailTopics(c);
    }
  }
  var DETAIL_FROM = "";   // 「lineup」: 전문가 라인업에서 연 상세 — 설명회를 고르면 바로 날짜·시간으로
  function openDetail(c, tname, from) {
    if (!c) return;
    DETAIL_T = tname || "";
    DETAIL_FROM = from || "";
    var intro = c.history.length ? "<h4>경력</h4>" + ul(c.history) : "";
    if (!intro) intro = '<p class="muted">준비 중입니다.</p>';
    var topics = '<div id="detailTopics">' + detailTopics(c) + "</div>";
    // 유튜브 링크는 바로 재생, 나머지 링크는 버튼으로
    // 유튜브 영상은 모두 임베드로만 보여 주고 링크 버튼은 두지 않음 (같은 영상은 한 번만). 링크 버튼은 블로그 등 유튜브가 아닌 것만
    var vidIds = [], vids = c.links.filter(function (l) { var id = youtubeId(l.url); if (!id || vidIds.indexOf(id) >= 0) return false; vidIds.push(id); return true; });
    var seenUrl = {}, others = c.links.filter(function (l) {
      var id = youtubeId(l.url), key = String(l.url || "").trim().replace(/\/+$/, "").toLowerCase();
      if (id || seenUrl[key]) return false;
      seenUrl[key] = 1; return true;
    });
    var media = vids.map(function (l) {
      return '<div class="video"><iframe src="https://www.youtube.com/embed/' + youtubeId(l.url) + '" allowfullscreen title="강의 영상"></iframe></div>';
    }).join("") +
      (others.length ? '<div class="link-list">' + others.map(function (l) {
        return '<a href="' + esc(safeUrl(l.url)) + '" target="_blank" rel="noopener"><span>' + esc(l.type || "링크") + "</span>" + esc(l.url.replace(/^https?:\/\/(www\.)?/i, "")) + "</a>";
      }).join("") + "</div>" : "") +
      (c.photos.length ? '<div class="photos-wrap"><div class="photos">' + c.photos.map(function (p, i) { return '<img src="' + esc(p) + '" alt="현장 사진 ' + (i + 1) + '" loading="lazy" data-zoom="' + (i + (c.photo ? 1 : 0)) + '" title="눌러서 크게 보기">'; }).join("") + "</div>" + (c.photos.length > 1 ? '<button type="button" class="ph-arr prev" data-phmove="-1" aria-label="이전 사진">‹</button><button type="button" class="ph-arr next" data-phmove="1" aria-label="다음 사진">›</button>' : "") + "</div>" : "");
    if (!media) media = '<p class="muted">아직 등록된 강의 미리보기가 없습니다.</p>';

    var grades = S.ptype === "biz" ? c.bizTargets : c.grades;
    $("coachDetail").innerHTML =
      '<div class="profile">' + avatar(c, "lg") + '<div class="nm">' + esc(c.name) + "</div>" +
        (c.slogan.length ? '<div class="slogan">' + c.slogan.map(esc).join("<br>") + "</div>" : "") +
        (c.mainTitle ? '<div class="main-title">주력 설명회 · <b>' + esc(c.mainTitle) + "</b></div>" : "") +
        (grades.length ? '<div class="rec-grades">대상 ' + esc(grades.join(" · ")) + "</div>" : "") + "</div>" +
      // 탭은 바로가기 — 내용은 한 페이지에 이어서 보이고, 탭을 누르면 그 부분으로 이동
      '<div class="tabs" role="tablist"><button type="button" class="on" data-tab="0">소개</button><button type="button" data-tab="1">설명회 ' + c.topics.length + '개</button><button type="button" data-tab="2">강의 미리보기</button></div>' +
      '<section class="tab-pane" data-pane="0"><h3 class="pane-title">소개</h3>' + intro + "</section>" +
      '<section class="tab-pane" data-pane="1"><h3 class="pane-title">설명회</h3>' + topics + "</section>" +
      '<section class="tab-pane" data-pane="2"><h3 class="pane-title">강의 미리보기</h3>' + media + "</section>" +
      // 상세에서 고른 강연자는 그대로 담겨서 「구매하러 가기」로 넘어감 (다시 고르지 않음)
      (S.step === 1 ? '<div class="modal-cta" id="detailCta">' + detailCta(c) + "</div>" : "");
    // 사진을 누르면 전체 화면으로 — 프로필 사진 + 현장 사진을 한 묶음으로 넘겨 봄
    gallery = (c.photo ? [c.photo] : []).concat(c.photos);
    var pf = $("coachDetail").querySelector(".profile .avatar img");
    if (pf) { pf.dataset.zoom = "0"; pf.title = "눌러서 크게 보기"; pf.alt = c.name + " 프로필 사진"; }
    $("coachModal").showModal();
    $("coachDetail").scrollTop = 0;
  }

  /* ---------- 사진 크게 보기 ---------- */
  var gallery = [], zoomAt = 0;
  function openPhoto(i) {
    if (!gallery.length) return;
    zoomAt = (i + gallery.length) % gallery.length;
    $("photoImg").src = gallery[zoomAt];
    var many = gallery.length > 1;
    $("photoCount").textContent = many ? (zoomAt + 1) + " / " + gallery.length : "";
    $("photoPrev").hidden = $("photoNext").hidden = !many;
    if (!$("photoModal").open) $("photoModal").showModal();
  }
  function initPhoto() {
    var m = $("photoModal"), sx = null;
    $("photoPrev").addEventListener("click", function (e) { e.stopPropagation(); openPhoto(zoomAt - 1); });
    $("photoNext").addEventListener("click", function (e) { e.stopPropagation(); openPhoto(zoomAt + 1); });
    m.addEventListener("click", function (e) { if (e.target === m || e.target.classList.contains("photo-stage")) m.close(); });
    m.addEventListener("keydown", function (e) {
      // Esc는 사진만 닫고 강연자 상세는 그대로 둠
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); m.close(); return; }
      if (e.key === "ArrowLeft") openPhoto(zoomAt - 1);
      if (e.key === "ArrowRight") openPhoto(zoomAt + 1);
    });
    // 휴대폰: 옆으로 밀어서 넘기기
    m.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
    m.addEventListener("touchend", function (e) {
      if (sx === null) return;
      var dx = e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(dx) > 50 && gallery.length > 1) openPhoto(zoomAt + (dx < 0 ? 1 : -1));
    });
    m.addEventListener("close", function () { $("photoImg").removeAttribute("src"); });
  }
  // 상세 창 아래 버튼 — 설명회 카드에서 열었으면 「선택」, 이미 골랐거나 그냥 열었으면 「확인」(닫기)
  function detailCta(c) {
    if (S.step === 1 && DETAIL_T && c.topics.some(function (t) { return t.name === DETAIL_T; }))
      return '<button type="button" class="btn primary" data-tc="' + esc(c.name) + '" data-tt="' + esc(DETAIL_T) + '">선택하고 날짜·시간 고르기 ›</button>';
    return '<button type="button" class="btn primary" data-close>확인</button>';
  }
  // 담기만 눌렀을 때 함께 담길 설명회 — 맞는 강연자가 없던 검색이면 맞춤 설명회, 아니면 검색어와 가장 맞는 것 → 첫 설명회
  function autoTopic(c) {
    if (S.mode === "none" && S.q.trim()) return CUSTOM;
    var best = bestTopic(c, interpret(S.q));
    return best ? best.name : c.topics.length ? c.topics[0].name : "";
  }

  function productsDone() {
    return S.picked.length > 0 && S.picked.every(function (n) { var c = findCoach(n); return S.product[n] || (c && !c.topics.length); });
  }

  /* ---------- 3단계: 날짜 하나 · 시작 시간 ---------- */
  function renderCal() {
    var m = S.month;
    $("monthLabel").textContent = m.getFullYear() + "년 " + (m.getMonth() + 1) + "월";
    var first = new Date(m.getFullYear(), m.getMonth(), 1);
    var last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    var t = ymd(today());
    var html = "";
    for (var i = 0; i < first.getDay(); i++) html += "<span></span>";
    for (var d = 1; d <= last; d++) {
      var dt = new Date(m.getFullYear(), m.getMonth(), d), s = ymd(dt);
      // 고른 소장님 모두가 그날 하루 전체 일정이 있으면 막음
      var full = S.picked.length > 0 && S.picked.every(function (n) { return dayOff(n, s); });
      var cls = "day" + (s === t ? " today" : "") + (s === S.date ? " pick cur" : "") + (full ? " blocked" : "");
      html += '<button type="button" class="' + cls + '" data-d="' + s + '"' + (dt < minDate() || full ? " disabled" : "") + ">" + d + "</button>";
    }
    $("calDays").innerHTML = html;
    $("prevMonth").disabled = m <= new Date(today().getFullYear(), today().getMonth(), 1);
  }

  function fillTimeSelects() {
    var r = C.START_HOURS || [8, 21], step = C.MINUTE_STEP || 10;
    var hs = ['<option value="">시</option>'], ms = ['<option value="">분</option>'];
    for (var h = r[0]; h <= r[1]; h++) hs.push('<option value="' + String(h).padStart(2, "0") + '">' + (h < 12 ? "오전 " : "오후 ") + (h % 12 || 12) + "시</option>");
    for (var m = 0; m < 60; m += step) ms.push('<option value="' + String(m).padStart(2, "0") + '">' + String(m).padStart(2, "0") + "분</option>");
    $("tH").innerHTML = hs.join("");
    $("tM").innerHTML = ms.join("");
  }

  function renderWhen() {
    renderCal();
    var p = S.time ? S.time.split(":") : ["", ""];
    $("tH").value = p[0];
    $("tM").value = p[1];
    $("tH").disabled = $("tM").disabled = !S.date;
    $("dateLabel").innerHTML = S.date ? "<b>" + esc(krDate(S.date)) + "</b> 몇 시에 시작할까요?" : "먼저 달력에서 날짜를 골라 주세요.";
    $("timeHint").textContent = S.date && !S.time ? "시와 분을 골라 주세요." : S.time ? krTime(S.time) + " 시작" : "";
    var bad = clashed();
    $("clashNotice").hidden = !bad.length;
    $("clashNotice").innerHTML = bad.map(function (n) {
      var b = clashOf(n, S.date, S.time);
      return "<p><b>" + esc(n) + " 소장님</b>은 " + (b.time ? krTime(b.time) + "에 다른 설명회가 있습니다. 다른 시간을 골라 보세요." : "이날 다른 일정이 있습니다. 다른 날짜를 골라 보세요.") +
        ' <button type="button" class="link" data-browse>다른 강연자 둘러보기</button></p>';
    }).join("") + (bad.length ? '<p class="muted">확정된 일정 앞뒤 ' + (OVERLAP / 60) + "시간을 피해 골라 주시면 됩니다.</p>" : "");
    $("soonNotice").hidden = !(S.date && daysFromToday(S.date) < (C.WARN_DAYS || 21));
    var cu = hasCustom();
    $("reqTag").textContent = cu ? "맞춤 설명회 필수" : "선택";
    $("reqTag").classList.toggle("must", cu);
    $("customReq").hidden = !cu;
    renderSummary();
  }

  function pickDate(s) {
    if (parse(s) < minDate()) { $("calMsg").textContent = hasCustom() ? "맞춤 설명회는 준비 기간이 필요해 진행일 최소 한 달 반(" + (CUSTOM_DAYS / 7) + "주) 전까지만 신청할 수 있습니다." : "진행일 최소 한 달 반(6주) 전까지만 신청할 수 있습니다."; return; }
    S.date = s;
    var off = S.picked.filter(function (n) { return dayOff(n, s); });
    $("calMsg").textContent = off.length ? off.join(", ") + " 소장님은 이날 일정이 있습니다." : "";
    renderWhen();
  }
  function setTime() {
    var h = $("tH").value, m = $("tM").value;
    if (h && !m) m = "00";   // 시만 고르면 정각으로
    S.time = h && m ? h + ":" + m : "";
    renderWhen();
  }
  function needRequest() { return hasCustom() && !$("request").value.trim(); }
  function whenDone() { return !!(S.date && S.time) && !clashed().length && S.picked.length > 0 && !needRequest(); }

  /* ---------- 신청 내역 / 하단 바 ---------- */
  function memberVal() { return ($("form").elements.member || {}).value; }

  function priceText() {
    if (!S.picked.length) return "0원";
    if (S.picked.every(function (n) { return S.product[n] === CUSTOM; })) return "맞춤 설명회 금액 별도 안내" + (travelFee() ? " + 출장비 " + man(TRAVEL_FEE) + "만원" : "");
    if (hasCustom()) return basePrice() + " (맞춤 설명회는 별도 안내)";
    return basePrice();
  }
  // 강연 시간·회원 여부(4단계)를 고른 만큼 좁혀서 보여 줌
  function basePrice() {
    var m = memberVal(), d = durOf(fv("duration")), ds = d ? [d] : DURS;
    var fee = travelFee();   // 출장비가 있으면 예상 금액에 더함
    var mem = rangeText(ds.map(function (x) { return x.member + fee; })), non = rangeText(ds.map(function (x) { return x.nonmember + fee; }));
    if (m === "회원") return mem;
    if (m === "비회원") return non;
    return "회원 " + mem + " · 비회원 " + non;
  }

  function summaryHtml() {
    var one = S.step === 1;   // 1단계는 장바구니처럼 — 담은 강연자와 빼기 버튼
    var cnt = MAX_PICKS > 1 ? " <small>" + S.picked.length + "/" + MAX_PICKS + "</small>" : "";
    var picks = "<h4>주제" + cnt + "</h4>" +
      (S.picked.length ? '<ul class="sum-picks">' + S.picked.map(function (n) {
        var c = findCoach(n), p = S.product[n] || (c && !c.topics.length ? "요청사항으로 상의" : "설명회 미선택");
        return '<li><b>' + esc(p) + "</b><span>" + esc(n) + "</span>" +
          (one ? '<span class="sum-acts"><button type="button" class="link sum-change" data-browse>변경</button></span>' : "") + "</li>";
      }).join("") + "</ul>" : '<p class="sum-kind"><span class="none">설명회를 선택해 주세요</span></p>');
    var when = '<h4>희망 일정</h4><p class="sum-kind">' + (S.date ? esc(krDate(S.date)) + (S.time ? "<span>" + esc(krTime(S.time)) + " 시작</span>" : "") : '<span class="none">미선택</span>') + "</p>";
    return { picks: picks, when: when };
  }

  function stepState() {
    if (S.step === 1) {
      var n = S.picked.length;
      var first = S.picked[0];
      return { ok: n > 0, label: "다음",
        txt: n ? "<b>" + esc(S.product[first] || "요청사항으로 상의") + "</b>" + esc(first)
          : "<b>설명회를 선택해 주세요</b>마음에 드는 설명회를 골라 주세요" };
    }
    if (S.step === 3) {
      return { ok: whenDone(), label: "다음", txt: "<b>" + (S.date ? esc(krDate(S.date)) : "희망 날짜") + "</b>" +
        (!S.date ? "날짜를 골라 주세요" : !S.time ? "시작 시간을 골라 주세요" : clashed().length ? "일정이 겹치는 소장님이 있습니다" : needRequest() ? "맞춤 설명회 내용을 요청사항에 적어 주세요" : esc(krTime(S.time)) + " 시작") };
    }
    var left4 = formErrors().length;
    return { ok: !S.sending && !left4, soft: true, label: S.sending ? "신청 중…" : "신청하기",
      txt: left4 ? "<b>필수 항목 " + left4 + "개 남음</b>모두 입력하면 신청할 수 있습니다" : "<b>예상 " + esc(priceText()) + '</b><em class="vat">VAT 별도</em>' };
  }

  /* ---------- 출장비 — 강연자 출발 지역 → 설명회 장소 예상 이동 시간이 기준(travel.js) 이상이면 ---------- */
  function venueText() {
    var f = $("form").elements;
    return (!f.venueSame.checked && f.vaddr1.value.trim()) || f.addr1.value.trim();
  }
  function travelInfo() {
    if (!TRAVEL_FEE) return null;
    var T = window.TRAVEL, to = venueText();
    if (!T || !to) return null;
    var hit = null;
    S.picked.forEach(function (n) {
      var c = findCoach(n), h = c && c.region ? T.hours(c.region, to) : null;
      if (h !== null && h >= T.FEE_HOURS && (!hit || h > hit.hours)) hit = { coach: n, region: c.region, hours: h };
    });
    return hit;
  }
  var TRAVEL_FEE = C.TRAVEL_FEE || 0;
  function travelFee() { return 0; }   // 출장비 안내 뺌 (2026-12-11)
  function renderTravel() {
    var t = travelInfo();
    $("travelNote").hidden = !t;
    if (t) $("travelNote").innerHTML = "<b>출장비 " + man(TRAVEL_FEE) + "만원</b>신청 지역에 따른 출장비가 반영되었습니다.";
    $("sumPriceNote").innerHTML = '<em class="vat">VAT 별도</em>' + (t ? " · 출장비 " + man(TRAVEL_FEE) + "만원 포함" : "");
  }

  // 개인정보 제3자 제공 — 제공받는 자를 고른 소장님 이름으로
  function renderThird() {
    var txt = S.picked.length ? S.picked.join(", ") + " 소장님 (설명회 강연자)" : "신청서에서 고르신 소장님(설명회 강연자)";
    each(document.querySelectorAll(".third-coach"), function (el) { el.textContent = txt; });
  }
  function renderSummary() {
    renderThird();
    var h = summaryHtml();
    $("sumPicks").innerHTML = h.picks;
    $("sumWhen").innerHTML = h.when;
    $("sumWhen").hidden = S.step === 1;   // 첫 단계에서는 희망 일정 칸을 숨김 (다음 단계에서 고름)
    // 예상 금액은 신청 정보 단계에서 회원 여부를 고른 뒤에만 보임
    $("sumPriceBox").hidden = !(S.step === 4 && memberVal());
    renderTravel();
    $("sumPrice").textContent = priceText();
    $("mSum").innerHTML = '<div class="sum-block">' + h.picks + "</div>" + (S.step === 1 ? "" : '<div class="sum-block">' + h.when + "</div>");

    var st = stepState();
    // 4단계는 눌러 보면 빠진 항목을 빨갛게 알려 주도록, 막지 않고 흐리게만 둔다
    each(document.querySelectorAll("[data-next]"), function (b) {
      b.textContent = st.label;
      b.disabled = !st.ok && !st.soft;
      b.classList.toggle("is-off", !st.ok && !!st.soft);
      b.setAttribute("aria-disabled", String(!st.ok));
    });
    save();
    each(document.querySelectorAll("[data-prev]"), function (b) { b.hidden = S.step === 1; });
    $("barTxt").innerHTML = st.txt;
    $("sumNote").textContent = "강연자 일정을 확인한 뒤 담당자가 바로 연락드립니다.";
    if (S.step === 4) renderMember();
  }

  /* ---------- 4단계: 강연 시간 · 회원 여부 (금액은 아래 표로) ---------- */
  function renderMember() {
    var m = memberVal(), dur = fv("duration");
    $("durSeg").innerHTML = DURS.map(function (d) {
      return '<button type="button" class="mcard' + (dur === d.id ? " on" : "") + '" data-dur="' + esc(d.id) + '"><span class="radio"></span><span class="mc-body"><b>' + esc(d.label) + "</b></span></button>";
    }).join("");
    $("memberSeg").innerHTML =
      '<button type="button" class="mcard' + (m === "회원" ? " on" : "") + '" data-v="회원"><span class="radio"></span><span class="mc-body"><b>클럽하와이 회원</b><span class="mc-tag">회원가</span></span></button>' +
      '<button type="button" class="mcard' + (m === "비회원" ? " on" : "") + '" data-v="비회원"><span class="radio"></span><span class="mc-body"><b>비회원</b><span class="mc-tag gray">비회원가</span></span></button>';
    renderPriceTable();
  }

  /* ---------- 단계 이동 ---------- */
  // 단계 번호: 1 강연자 찾기 · 3 날짜·시간 · 4 신청 정보 · 5 완료 (예전 2단계 「설명회 고르기」는 1단계 담기에 합침)
  function syncPtype() {
    var n = S.picked[0], c = n && findCoach(n), t = c && topicOf(c, S.product[n]);
    if (t && ptypeOf(t) !== S.ptype) setPtype(ptypeOf(t));
  }
  // 날짜·시간 / 신청 정보 단계에 다시 들어왔을 때 — 입력해 둔 내용은 그대로 두고 알려 줌 (지우고 싶으면 「다시 작성하기」)
  var STEP4_CHECKS = ["venueSame", "agreePrivacy", "agreeThird", "agreeShoot", "agreePhoto", "agreePolicy"];
  function stepHasInput(step) {
    var form = $("form");
    if (step === 3) return !!(S.date || S.time || $("request").value.trim());
    if (step === 4) return KEEP.some(function (n) { return form.elements[n] && String(form.elements[n].value).trim(); }) ||
      STEP4_CHECKS.some(function (n) { return form.elements[n] && form.elements[n].checked; });
    return false;
  }
  var restoreTimer;
  function hideRestore() { $("restoreToast").classList.remove("show"); clearTimeout(restoreTimer); }
  function showRestore(step) {
    var t = $("restoreToast");
    t.dataset.step = step;
    t.classList.add("show");
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(hideRestore, 7000);
  }
  function clearStep(step) {
    var form = $("form");
    if (step === 3) {
      S.date = ""; S.time = "";
      $("request").value = "";
      renderWhen();
    } else if (step === 4) {
      KEEP.forEach(function (n) { if (form.elements[n]) form.elements[n].value = ""; });
      STEP4_CHECKS.forEach(function (n) { if (form.elements[n]) form.elements[n].checked = false; });
      $("venueBox").hidden = false;
      each(form.querySelectorAll(".err"), function (f) { f.classList.remove("err"); var m = f.querySelector(".msg"); if (m) m.remove(); });
      renderTargets();
      renderMember();
    }
    renderSummary();
    hideRestore();
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast("입력한 내용을 지웠습니다. 다시 작성해 주세요.");
  }
  // how: "init"(처음 열 때) · "pop"(브라우저 뒤로/앞으로) · 없음(버튼·단계 표시를 눌러 이동)
  function go(step, how) {
    var from = S.step;
    if (step === 2) step = S.step >= 3 ? 1 : 3;
    if (step >= 3) syncPtype();
    if (step >= 3 && (!S.picked.length || !productsDone())) step = 1;
    else if (step >= 4 && !whenDone()) step = 3;
    var back = (step === 3 || step === 4) && step > S.step && stepHasInput(step);   // 앞 단계에서 다시 들어옴
    if (step !== S.step) hideRestore();
    S.step = step;
    document.body.dataset.step = step;
    ["step1", "step3", "step4", "done"].forEach(function (id) { $(id).hidden = id !== (step === 5 ? "done" : "step" + step); });
    each($("steps").children, function (li) {
      var n = +li.dataset.step;
      li.classList.toggle("on", n === step);
      li.classList.toggle("past", n < step);
    });
    var finished = step === 5;
    $("side").hidden = finished;
    $("bar").hidden = finished;
    $("pageHead").hidden = finished;
    $("headIntro").hidden = step !== 1;   // 제목·맞춤 설명회 안내는 첫 단계에서만 (이후 단계는 단계 표시만)
    if (step === 1) renderCoaches();
    if (step === 3) {
      if (!S.month) { var md = minDate(); S.month = new Date(md.getFullYear(), md.getMonth(), 1); }
      renderWhen();
    }
    renderSummary();
    // 브라우저 뒤로가기로 단계를 오갈 수 있게 단계마다 기록을 남김
    if (how === "init") history.replaceState({ step: step }, "");
    else if (how !== "pop" && step !== from) history.pushState({ step: step }, "");
    // 처음 열 때는 맨 위, 단계를 옮길 때는 메인 첫 화면이 아니라 그 단계(단계 표시) 위치로
    if (how === "init" || finished) window.scrollTo({ top: 0, behavior: "smooth" });
    else {
      var anchor = step === 1 ? (document.querySelector(".lp-tabs-q") || $("steps")) : $("steps");
      var y = anchor.getBoundingClientRect().top + window.pageYOffset - document.querySelector(".top").offsetHeight - 16;
      window.scrollTo({ top: Math.max(0, y), behavior: how === "pop" ? "auto" : "smooth" });
    }
    if (back) showRestore(step);
  }

  function next() {
    if (S.step === 4) submit();
    else if (stepState().ok) {
      // 맞는 강연자가 없던 검색어는 요청사항에 미리 적어 둠 (강연자에게 그 주제로 가능한지 여쭘)
      if (S.step === 1 && S.mode === "none" && S.q.trim() && !$("request").value.trim()) $("request").value = "원하는 주제: " + S.q.trim();
      go(S.step + 1);
    }
  }
  function prev() { if (S.step > 1 && S.step < 5) go(S.step - 1); }

  /* ---------- 4단계: 입력 확인 ---------- */
  function fieldOf(el) { return el.closest(".field") || el.closest(".check"); }
  function setErr(el, msg) {
    var f = fieldOf(el);
    if (!f) return;
    f.classList.add("err");
    if (f.classList.contains("field")) {
      var m = f.querySelector(".msg");
      if (!m) { m = document.createElement("span"); m.className = "msg"; f.appendChild(m); }
      m.textContent = msg;
    }
  }
  function clearErr(el) {
    var f = fieldOf(el);
    if (!f) return;
    f.classList.remove("err");
    var m = f.querySelector(".msg");
    if (m) m.remove();
  }

  var AGREES = ["agreePrivacy", "agreeThird", "agreeShoot", "agreePhoto", "agreePolicy"];
  var AGREE_OPTIONAL = ["agreePhoto"];   // [선택] 현장 사진 홍보 활용 — 동의하지 않아도 신청 가능
  function syncAgreeAll() { $("agreeAll").checked = AGREES.every(function (n) { return $("form").elements[n].checked; }); }
  function fv(n) { return String($("form").elements[n].value || "").trim(); }
  // 빠진·틀린 항목 목록 (화면에 표시하지 않고 세기만 함)
  function formErrors() {
    var form = $("form"), out = [];
    function bad(name, msg) { out.push({ name: name, msg: msg }); }
    if (!fv("duration")) bad("duration", "강연 시간을 골라 주세요.");
    if (!fv("member")) bad("member", "회원 여부를 골라 주세요.");
    if (!fv("academy")) bad("academy", "학원명을 입력해 주세요.");
    if (!fv("director")) bad("director", "원장님 성함을 입력해 주세요.");
    if (!/^01[016789]-?\d{3,4}-?\d{4}$/.test(fv("phone"))) bad("phone", fv("phone") ? "휴대폰 번호를 끝까지 입력해 주세요." : "휴대폰 번호를 입력해 주세요.");
    if (fv("attendees") && !/^\d+$/.test(fv("attendees"))) bad("attendees", "숫자만 입력해 주세요.");
    if (!fv("target")) bad("target", "설명회 대상을 하나 이상 골라 주세요.");
    if (!fv("addr1")) bad("addr1", "학원 주소를 입력해 주세요.");
    else if (!fv("addr2")) bad("addr2", "상세 주소를 입력해 주세요.");
    if (!form.elements.venueSame.checked) {
      if (!fv("vaddr1")) bad("vaddr1", "설명회 진행 장소를 입력하거나 「학원 주소와 동일합니다.」를 체크해 주세요.");
      else if (!fv("vaddr2")) bad("vaddr2", "상세 주소나 장소 이름을 입력해 주세요.");
    }
    AGREES.forEach(function (n) { if (AGREE_OPTIONAL.indexOf(n) < 0 && !form.elements[n].checked) bad(n, ""); });
    return out;
  }
  // 한 칸만 다시 검사해서 틀렸으면 빨갛게 (칸을 벗어날 때)
  function checkOne(name) {
    var el = $("form").elements[name];
    if (!el) return;
    var hit = formErrors().filter(function (e) { return e.name === name; })[0];
    if (hit) setErr(el, hit.msg); else clearErr(el);
  }

  function check() {
    var form = $("form"), first = null;
    each(form.querySelectorAll("input, select, textarea"), clearErr);
    formErrors().forEach(function (e) {
      var el = form.elements[e.name];
      setErr(el, e.msg);
      if (!first) first = el;
    });
    if (first) {
      fieldOf(first).scrollIntoView({ behavior: "smooth", block: "center" });
      if (first.type !== "hidden" && first.type !== "checkbox") setTimeout(function () { first.focus({ preventScroll: true }); }, 300);
      toast(first.type === "checkbox" ? "필수 항목에 동의해 주세요." : "입력하지 않은 항목이 있습니다.");
      return null;
    }
    var v = fv;
    var address = v("addr1") + " " + v("addr2") + (v("zip") ? " (" + v("zip") + ")" : "");
    return {
      academy: v("academy"), director: v("director"), phone: v("phone"),
      member: v("member"), target: v("target"), duration: (durOf(v("duration")) || {}).label || "",
      address: address,
      venue: form.elements.venueSame.checked ? address + " (학원)" : v("vaddr1") + " " + v("vaddr2") + (v("vzip") ? " (" + v("vzip") + ")" : ""),
      attendees: v("attendees"), request: $("request").value.trim(),
      agreePhoto: form.elements.agreePhoto.checked,
      date: S.date, time: S.time,
      picks: S.picked.map(function (n) { return { coach: n, product: S.product[n] || "" }; }),
      kind: kindOf(S.kind).name,
      travel: (function (t) { return t ? man(TRAVEL_FEE) + "만원 — " + t.coach + " 소장님(" + t.region + ") → 설명회 장소 예상 이동 약 " + t.hours.toFixed(1) + "시간" : ""; })(travelInfo())
    };
  }

  function submit() {
    if (S.sending) return;
    var body = check();
    if (!body) return;
    S.sending = true;
    renderSummary();
    var req = DEMO
      ? new Promise(function (ok) { setTimeout(function () { ok({ ok: true, id: "SEM-" + ymd(today()).replace(/-/g, "") + "-000", due: new Date(Date.now() + HOURS * 3600e3).toISOString() }); }, 700); })
      : fetch(C.APPS_SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json(); });
    req.then(function (res) {
      if (!res.ok) throw new Error(res.error || "");
      showDone(res, body);
    }).catch(function (e) {
      S.sending = false;
      renderSummary();
      toast(e && e.message && !/fetch|network|json/i.test(e.message) ? e.message : "신청을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    });
  }

  function showDone(res, b) {
    S.sending = false;
    S.finished = true;
    try { sessionStorage.removeItem(SAVE_KEY); } catch (e) {}
    $("doneSum").innerHTML =
      "<dt>신청번호</dt><dd>" + esc(res.id) + "</dd>" +
      "<dt>학원</dt><dd>" + esc(b.academy) + " · " + esc(b.director) + " 원장님</dd>" +
      "<dt>희망 일정</dt><dd>" + esc(krDate(b.date)) + " " + esc(krTime(b.time)) + " 시작 · 강연 " + esc(b.duration) + "</dd>" +
      '<dt>소장님 · 설명회</dt><dd><ul class="done-picks">' + b.picks.map(function (p) {
        return "<li><b>" + esc(p.coach) + "</b><span>" + esc(p.product || "요청사항으로 상의") + "</span></li>";
      }).join("") + "</ul></dd>" +
      (b.request ? "<dt>요청사항</dt><dd>" + esc(b.request) + '<small class="muted">담당자가 확인한 뒤 연락드립니다.</small></dd>' : "") +
      (b.travel ? "<dt>출장비</dt><dd>" + man(TRAVEL_FEE) + "만원 (VAT 별도)</dd>" : "");
    go(5);
  }

  /* ---------- 주소 검색 (다음 우편번호) ---------- */
  var ADDR = { academy: ["zip", "addr1", "addr2"], venue: ["vzip", "vaddr1", "vaddr2"] };
  function openPost(which) {
    var form = $("form"), f = ADDR[which] || ADDR.academy;
    var zip = form.elements[f[0]], a1 = form.elements[f[1]], a2 = form.elements[f[2]];
    // 파일을 더블클릭해 열면(file://) 검색 결과를 눌러도 값이 넘어오지 않는다 — 미리보기.bat으로 열어야 함
    if (location.protocol === "file:") toast("파일로 열면 주소 검색이 동작하지 않습니다. 폴더의 '미리보기.bat'으로 열어 주세요.");
    if (!window.daum || !window.daum.Postcode) {
      // 검색 창을 못 불러오면 직접 입력할 수 있게 연다
      a1.readOnly = false;
      a1.placeholder = "도로명 주소를 입력해 주세요";
      a1.focus();
      toast("주소 검색을 불러오지 못해 직접 입력으로 바꿨습니다.");
      return;
    }
    // 검색 창 안에서 결과 쪽으로 자동 스크롤되면 맨 위 「검색 결과가 많습니다」 안내가 가려짐 —
    // 검색 창 높이를 내용만큼 늘려 안쪽 스크롤을 없애고, 바깥(우리 창)은 새 검색마다 맨 위에서 시작
    var wrap = $("postWrap");
    wrap.innerHTML = '<div id="postInner"></div>';
    wrap.scrollTop = 0;
    new window.daum.Postcode({
      width: "100%",
      height: "100%",
      onresize: function (size) { $("postInner").style.height = Math.max(size.height, wrap.clientHeight) + "px"; },
      onsearch: function () { wrap.scrollTop = 0; setTimeout(function () { wrap.scrollTop = 0; }, 300); },
      oncomplete: function (d) {
        var extra = [d.bname && /[동로가]$/.test(d.bname) ? d.bname : "", d.apartment === "Y" ? d.buildingName : ""].filter(Boolean).join(", ");
        zip.value = d.zonecode;
        a1.value = (d.roadAddress || d.jibunAddress) + (extra ? " (" + extra + ")" : "");
        clearErr(a1);
        $("postModal").close();
        a2.focus();
        renderSummary();
      }
    }).embed($("postInner"));
    $("postModal").showModal();
  }

  // 입력하는 대로 010-1234-5678 형태로 하이픈을 붙인다 (010이 아닌 10자리 번호는 011-123-4567)
  function phoneFmt(v) {
    var d = v.replace(/\D/g, "").slice(0, 11);
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + "-" + d.slice(3);
    if (d.length === 10 && d.indexOf("010") !== 0) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
    return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7);
  }

  /* ---------- 이벤트 ---------- */
  function bind() {
    // 1단계
    $("ptypeSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ptype]");
      if (b) setPtype(b.dataset.ptype);
    });
    $("gradeChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-grade]");
      if (!b) return;
      var g = b.dataset.grade, i = S.grades.indexOf(g);
      if (i >= 0) S.grades.splice(i, 1); else S.grades.push(g);
      S.grades = gradeList().filter(function (x) { return S.grades.indexOf(x) >= 0; });   // 칩 순서대로
      renderFind();
      renderCoaches();
      renderSummary();
    });
    // 히어로 검색 카드 · 아이콘 바로가기 → 검색어를 넣고 신청 화면으로
    $("heroSearch").addEventListener("submit", function (e) {
      e.preventDefault();
      searchFor($("heroQ").value.trim());
    });
    $("quickMenu").addEventListener("click", function (e) {
      var b = e.target.closest("[data-kw]");
      if (b) searchFor(b.dataset.kw);
    });
    $("kwChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-kw]");
      if (!b) return;
      S.q = norm(S.q) === norm(b.dataset.kw) ? "" : b.dataset.kw;   // 같은 칩을 다시 누르면 지움
      renderFind();
      renderCoaches();
      renderSummary();
      if (S.q) jumpTo("resultHead");
    });
    // 연관검색어
    attachSuggest($("heroQ"), function (v) { searchFor(v); }, true);
    attachSuggest($("searchQ"), function (v) { searchFor(v); }, true);
    // 설명회 찾기 단계 — 새 창을 띄우지 않고 아래 설명회 목록을 검색에 맞게 바꿈 (설명회 제목·강연자 이름도 목록으로)
    attachSuggest($("q"), function (v) {
      S.q = v; renderFind(); renderCoaches(); renderSummary();
      jumpTo("resultHead");
    });
    $("resultHead").addEventListener("click", function (e) {
      var b = e.target.closest("[data-profile]");
      if (b) openDetail(findCoach(b.dataset.profile));
    });
    $("q").addEventListener("input", function (e) {
      S.q = e.target.value;
      renderFind();
      renderCoaches();
      renderSummary();
    });
    $("q").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.defaultPrevented) {
        e.target.blur();
        if (S.q) jumpTo("resultHead");
      }
    });
    // 카드를 누르면 자세히 보기 — 담기는 카드 안 버튼과 상세 창 버튼으로
    $("coachList").addEventListener("click", function (e) {
      var pg = e.target.closest("[data-page]");
      if (pg) { if (!pg.disabled) { PAGE = +pg.dataset.page; renderCoaches(); jumpTo("resultHead"); } return; }
      if (e.target.closest("[data-more]") || e.target.closest("[data-pick]") || e.target.closest("[data-tc]") || e.target.closest("button")) return;   // 아래 공통 처리
      var card = e.target.closest("[data-c]");
      if (card) { var cc = findCoach(card.dataset.c); ensurePtype(topicOf(cc, card.dataset.t)); openDetail(cc, card.dataset.t); }
    });
    // 검색 결과 창 — 카드 누르면 상세(고르면 바로 날짜·시간으로), 창 안에서 다시 검색
    $("searchList").addEventListener("click", function (e) {
      if (e.target.closest("button")) return;   // 「선택」은 아래 공통 처리
      var card = e.target.closest("[data-c]");
      if (card) { var cc = findCoach(card.dataset.c); ensurePtype(topicOf(cc, card.dataset.t)); openDetail(cc, card.dataset.t, "lineup"); }
    });
    $("searchForm").addEventListener("submit", function (e) { e.preventDefault(); searchFor($("searchQ").value.trim()); });
    // 맞춤 설명회 요청 — 소장님만 고르는 목록으로 / 돌아가기
    document.addEventListener("click", function (e) {
      var st = e.target.closest("[data-custom-start]"), ex = e.target.closest("[data-custom-exit]");
      if (!st && !ex) return;
      CUSTOM_PICK = !!st;
      each(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
      if (S.step !== 1) go(1);
      renderCoaches();
      jumpTo("resultHead");
    });
    // 「비슷한 설명회 N개 더 보기」 — 검색 결과 창·설명회 목록 둘 다
    document.addEventListener("click", function (e) {
      if (!e.target.closest("[data-moresim]")) return;
      SHOW_MORE = S.q;
      if ($("searchModal").open) renderSearch(); else renderCoaches();
    });
    $("coachList").addEventListener("keydown", function (e) {
      var card = e.target.closest("[data-c]");
      if (card && e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); var cc = findCoach(card.dataset.c); ensurePtype(topicOf(cc, card.dataset.t)); openDetail(cc, card.dataset.t); }
    });
    $("coachDetail").addEventListener("click", function (e) {
      var t = e.target.closest("[data-tab]");
      if (!t) return;
      var body = this, pane = body.querySelector('[data-pane="' + t.dataset.tab + '"]');
      setTab(t.dataset.tab);
      body.scrollTo({ top: pane.offsetTop - body.querySelector(".tabs").offsetHeight - 8, behavior: "smooth" });
    });
    // 스크롤한 위치에 맞춰 탭 표시를 바꿈
    $("coachDetail").addEventListener("scroll", function () {
      var body = this, tabs = body.querySelector(".tabs");
      if (!tabs) return;
      var y = body.scrollTop + tabs.offsetHeight + 24, cur = "0";
      each(body.querySelectorAll("[data-pane]"), function (p) { if (p.offsetTop <= y) cur = p.dataset.pane; });
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4) cur = String(body.querySelectorAll("[data-pane]").length - 1);
      setTab(cur);
    });
    function setTab(k) {
      each($("coachDetail").querySelectorAll("[data-tab]"), function (b) { b.classList.toggle("on", b.dataset.tab === k); });
    }

    // 3단계
    $("calDays").addEventListener("click", function (e) {
      var d = e.target.closest("[data-d]");
      if (d && !d.disabled) pickDate(d.dataset.d);
    });
    $("prevMonth").addEventListener("click", function () { S.month = new Date(S.month.getFullYear(), S.month.getMonth() - 1, 1); renderCal(); });
    $("nextMonth").addEventListener("click", function () { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + 1, 1); renderCal(); });
    $("tH").addEventListener("change", setTime);
    $("tM").addEventListener("change", setTime);
    $("clashNotice").addEventListener("click", function (e) {
      var b = e.target.closest("[data-unpick]");
      if (!b) return;
      togglePick(findCoach(b.dataset.unpick));
      renderWhen();
    });
    $("request").addEventListener("input", function () { renderSummary(); });
    $("restoreToast").addEventListener("click", function (e) {
      if (e.target.closest("[data-rewrite]")) clearStep(+$("restoreToast").dataset.step);
      else if (e.target.closest("[data-rtclose]")) hideRestore();
    });

    // 4단계
    $("durSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dur]");
      if (!b) return;
      var input = $("form").elements.duration;
      input.value = b.dataset.dur;
      clearErr(input);
      renderSummary();
    });
    $("memberSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-v]");
      if (!b) return;
      var input = $("form").elements.member;
      input.value = b.dataset.v;
      clearErr(input);
      renderSummary();
    });
    $("form").addEventListener("input", function (e) {
      if (e.target.name === "phone") e.target.value = phoneFmt(e.target.value);
      if (e.target.name === "attendees") e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4);   // 숫자만
      if (fieldOf(e.target) && fieldOf(e.target).classList.contains("err")) checkOne(e.target.name);
      renderSummary();
    });
    // 자주 묻는 질문 — 하나를 열면 열려 있던 다른 질문은 닫힘
    // 단계 표시 누르기 — 뒤로는 언제든, 앞으로는 앞 단계를 다 채웠을 때만
    function stepJump(li) {
      if (!li || S.step === 5) return;
      var t = +li.dataset.step;
      if (t === S.step) return;
      if (t >= 3 && (!S.picked.length || !productsDone())) {
        if (S.step !== 1) go(1);
        toast("먼저 설명회를 선택해 주세요.");
        return;
      }
      if (t === 4 && !whenDone()) {
        if (S.step !== 3) go(3);
        toast(needRequest() ? "맞춤 설명회는 요청사항을 먼저 적어 주세요." : clashed().length ? "다른 시작 시간을 골라 주세요." : "희망 날짜와 시작 시간을 먼저 골라 주세요.");
        return;
      }
      go(t);
    }
    $("steps").addEventListener("click", function (e) { stepJump(e.target.closest("[data-step]")); });
    $("steps").addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); stepJump(e.target.closest("[data-step]")); }
    });
    $("faqList").addEventListener("toggle", function (e) {
      if (!e.target.open) return;
      each($("faqList").querySelectorAll("details[open]"), function (dl) { if (dl !== e.target) dl.open = false; });
    }, true);
    $("form").addEventListener("change", function (e) {
      if (e.target.name === "venueSame") { $("venueBox").hidden = e.target.checked; ["vaddr1", "vaddr2"].forEach(function (n) { clearErr($("form").elements[n]); }); }
      if (e.target.id === "agreeAll") AGREES.forEach(function (n) { $("form").elements[n].checked = e.target.checked; checkOne(n); });
      else if (e.target.type === "checkbox") checkOne(e.target.name);
      syncAgreeAll();
      renderSummary();
    });
    // 칸을 벗어날 때 틀렸으면 빨갛게
    $("form").addEventListener("focusout", function (e) {
      var n = e.target.name;
      if (!n || e.target.type === "checkbox" || e.target.type === "hidden") return;
      if (e.target.readOnly && !fv(n)) return;
      checkOne(n);
    });
    $("targetChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-target]");
      if (!b) return;
      var input = $("form").elements.target;
      var cur = list(input.value), t = b.dataset.target, i = cur.indexOf(t);
      if (i >= 0) cur.splice(i, 1); else cur.push(t);
      input.value = targetList().filter(function (x) { return cur.indexOf(x) >= 0; }).join(", ");
      renderTargets();
      checkOne("target");
      renderSummary();
    });
    $("form").addEventListener("submit", function (e) { e.preventDefault(); submit(); });
    $("form").addEventListener("click", function (e) {
      var a = e.target.closest("[data-addr]");
      if (a && !(a.tagName === "INPUT" && !a.readOnly)) openPost(a.dataset.addr);
    });

    // 등록된 설명회 전체보기
    $("allBody").addEventListener("click", function (e) {
      var k = e.target.closest("[data-allcat]");
      if (k) { ALL_CAT = k.dataset.allcat; renderAll(); return; }
      var r = e.target.closest("[data-allc]");
      if (r) openDetail(findCoach(r.dataset.allc));
    });

    // 공통
    initPhoto();
    initRoll();
    // 현장 사진 ‹ › — 한 장씩 넘김
    document.addEventListener("click", function (e) {
      var b = e.target.closest("[data-phmove]");
      if (!b) return;
      var box = b.parentNode.querySelector(".photos"), img = box && box.querySelector("img");
      if (box) box.scrollBy({ left: +b.dataset.phmove * (img ? img.offsetWidth + 8 : box.clientWidth * 0.8), behavior: "smooth" });
    });
    document.addEventListener("click", function (e) {
      var lu = e.target.closest("[data-lineup]");
      if (lu) { var lc = findCoach(lu.dataset.lineup); if (lc) openCoach(lc, "lineup"); return; }
      var zm = e.target.closest("[data-zoom]");
      if (zm) { openPhoto(+zm.dataset.zoom); return; }
      var tc = e.target.closest("[data-tc]");
      if (tc) {
        var pc = findCoach(tc.dataset.tc), dlg = tc.hasAttribute("data-closeafter") && tc.closest("dialog");
        if (pc) ensurePtype(topicOf(pc, tc.dataset.tt));
        pickTopic(pc, tc.dataset.tt);
        // 고르면 「선택됨」으로 남겨 두지 않고 바로 날짜·시간 선택으로 넘어감
        if (pc && S.product[pc.name] === tc.dataset.tt) {
          each(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
          CUSTOM_PICK = false;
          go(3);
        } else if (dlg) dlg.close();
        return;
      }
      var pk = e.target.closest("[data-pick]");
      if (pk) { togglePick(findCoach(pk.dataset.pick)); return; }
      var more = e.target.closest("[data-more]");
      if (more) { openDetail(findCoach(more.dataset.more)); return; }
      var nb = e.target.closest("[data-next]");
      if (nb && nb.classList.contains("is-off")) { check(); return; }
      if (nb) next();
      if (e.target.closest("[data-prev]")) prev();
      if (e.target.closest("[data-browse]")) {
        each(document.querySelectorAll("dialog[open]"), function (dl) { dl.close(); });
        jumpTo("results");
        return;
      }
      var gp = e.target.closest("[data-goptype]");
      if (gp) { setPtype(gp.dataset.goptype); jumpTo("find"); return; }
      var sc = e.target.closest("[data-scroll]");
      if (sc) { e.preventDefault(); jumpTo(sc.dataset.scroll); return; }
      if (e.target.closest("[data-all]")) { openAll(); return; }
      var inf = e.target.closest("[data-info]");
      if (inf) { openInfo(inf.dataset.info); return; }
      if (e.target.closest("[data-top]")) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
      // 왼쪽 위 로고 — 어느 단계에서든 메인(첫 화면)으로 (고른 설명회·입력한 내용은 그대로)
      if (e.target.closest(".brand")) {
        e.preventDefault();
        each(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
        if (S.step !== 1) go(1);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      var o = e.target.closest("[data-open]");
      if (o) $(o.dataset.open + "Modal").showModal();
      if (e.target.closest("[data-gowhen]")) { each(document.querySelectorAll("dialog[open]"), function (dl) { dl.close(); }); go(3); return; }
      if (e.target.closest("[data-close]")) e.target.closest("dialog").close();
      if (e.target.tagName === "DIALOG") e.target.close();   // 바깥 클릭으로 닫기
    });
  }

  /* ---------- 설명회 대상 (여러 개) — 기업·기관 상품이면 교육 대상 ---------- */
  function targetList() { return S.ptype === "biz" ? GRADES.biz : (C.TARGETS || []); }
  function renderTargets() {
    var cur = list($("form").elements.target.value);
    $("targetChips").innerHTML = targetList().map(function (t) {
      var on = cur.indexOf(t) >= 0;
      return '<button type="button" class="chip' + (on ? " on" : "") + '" aria-pressed="' + on + '" data-target="' + esc(t) + '">' + esc(t) + "</button>";
    }).join("");
  }

  /* ---------- 입력 내용 보관 (같은 탭에서 새로고침해도 이어서) ---------- */
  var SAVE_KEY = "seminar-signup-v4";
  var KEEP = ["duration", "member", "academy", "director", "phone", "attendees", "target", "zip", "addr1", "addr2", "vzip", "vaddr1", "vaddr2"];
  function save() {
    if (S.finished) return;
    try {
      var form = $("form"), f = {};
      KEEP.forEach(function (n) { f[n] = form.elements[n].value; });
      f.venueSame = form.elements.venueSame.checked;
      sessionStorage.setItem(SAVE_KEY, JSON.stringify({
        step: S.step, ptype: S.ptype, grades: S.grades, q: S.q, mode: S.mode,
        picked: S.picked, product: S.product, date: S.date, time: S.time, request: $("request").value, form: f
      }));
    } catch (e) {}
  }
  function restore() {
    var d = null;
    try { d = JSON.parse(sessionStorage.getItem(SAVE_KEY) || "null"); } catch (e) {}
    if (!d || !Array.isArray(d.picked)) return 1;
    // 고르던 설명회가 있을 때만 상품(기업·기관)을 이어 감 — 아니면 늘 학부모·학생 설명회부터
    if (d.picked.length && (C.PRODUCTS || []).some(function (p) { return p.id === d.ptype; })) S.ptype = d.ptype;
    S.grades = Array.isArray(d.grades) ? gradeList().filter(function (g) { return d.grades.indexOf(g) >= 0; }) : [];
    S.q = typeof d.q === "string" ? d.q : "";
    S.mode = d.mode || "";
    S.picked = d.picked.map(String).slice(0, MAX_PICKS);
    S.product = d.product && typeof d.product === "object" ? d.product : {};
    S.date = /^\d{4}-\d{2}-\d{2}$/.test(d.date) && parse(d.date) >= minDate() ? d.date : "";
    S.time = /^\d{2}:\d{2}$/.test(d.time) ? d.time : "";
    $("request").value = d.request || "";
    var form = $("form"), f = d.form || {};
    KEEP.forEach(function (n) { if (f[n] != null) form.elements[n].value = f[n]; });
    form.elements.venueSame.checked = !!f.venueSame;
    $("venueBox").hidden = !!f.venueSame;
    renderTargets();
    if (S.date) { var p = parse(S.date); S.month = new Date(p.getFullYear(), p.getMonth(), 1); }
    return Math.min(4, Math.max(1, +d.step || 1));
  }

  /* ---------- 시작 ---------- */
  function init() {
    $("demoBar").hidden = !DEMO;
    if (DEMO && REAL) $("demoText").textContent = "미리보기 — 실제 강연자 정보로 보여 드립니다. 신청은 아직 저장되지 않습니다.";
    each(document.querySelectorAll(".retention"), function (el) { el.textContent = C.PRIVACY_RETENTION || ""; });
    each(document.querySelectorAll(".resp-h"), function (el) { el.textContent = HOURS; });
    each(document.querySelectorAll(".max-picks"), function (el) { el.textContent = MAX_PICKS; });
    $("policyModalBody").innerHTML = $("policyInline").innerHTML;
    each(document.querySelectorAll("[data-icon]"), function (el) { el.innerHTML = icon(el.dataset.icon); });
    $("faqPrice").textContent = DURS.map(function (d) { return d.label + " 회원 " + man(d.member) + "만원 · 비회원 " + man(d.nonmember) + "만원"; }).join(", ") + ".";
    renderTargets();
    renderPerk();
    fillTimeSelects();
    if (C.CONTACT_URL) {
      each(document.querySelectorAll("[data-contact]"), function (a) { a.href = C.CONTACT_URL; });
      $("helpCard").hidden = false;
    }
    bind();
    var step = restore();   // 새로고침·화면 갱신이 있어도 입력한 내용과 단계를 이어서 보여 줌
    renderTargets();        // 상품(학부모·학생 / 기업·기관)에 맞는 대상 칩
    renderFind();
    $("coachList").innerHTML = '<p class="empty">강연자 정보를 불러오는 중…</p>';
    load().then(function (d) {
      useData(d);
      renderHero();
      renderLineup();
      renderAllCount();
      if ($("allModal").open) renderAll();
      go(step, "init");
      // 브라우저 뒤로가기·앞으로가기 → 그 단계로 (신청을 마친 뒤에는 움직이지 않음)
      window.addEventListener("popstate", function (e) {
        if (S.step === 5) return;
        each(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
        go((e.state && e.state.step) || 1, "pop");
      });
    }).catch(function () {
      $("coachList").innerHTML = '<p class="empty">강연자 정보를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.</p>';
    });
  }

  init();
})();
