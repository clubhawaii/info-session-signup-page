// 페이지 설정 — 오픈 전에 이 파일만 고치면 됩니다.
window.APP_CONFIG = {
  // Google Apps Script 웹앱 주소 (README 3단계). 비워 두면 예시 데이터로 보여 주고, 신청은 저장되지 않습니다(시험 모드).
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbyoK44w11pyb62hncmIlBYnHc0kPVTwujfFCy8hUd623u2XGL5r4Z4rDJIlyNwbXRS9/exec",
  // 원장님 신청 페이지를 실제로 열었는지. false면 신청 페이지만 시험 모드(예시 데이터, 저장 안 됨) — 소장님 입력·응답 페이지는 위 주소로 실제 저장
  SIGNUP_OPEN: true,
  // 시험 모드에서도 시트의 실제 강연자·설명회를 보여 줄지 (true = 실제 강연자로 미리보기, 신청은 여전히 저장 안 됨)
  PREVIEW_REAL_DATA: true,

  // 카카오톡 「클럽하와이cs」 채널 주소 (예: https://pf.kakao.com/_xxxxx). 비워 두면 문구만 보이고 버튼은 숨겨집니다.
  CONTACT_URL: "https://pf.kakao.com/_xdrlwX",

  // 개인정보 보관 기간 (2026-12-15 확정: 미진행 1년 / 진행 건 5년 — 전자상거래법 계약·결제 기록)
  PRIVACY_RETENTION: "진행되지 않은 신청은 신청일로부터 1년, 진행한 설명회의 계약·결제 기록은 「전자상거래 등에서의 소비자보호에 관한 법률」에 따라 5년간 보관한 뒤 파기합니다",

  // 설명회 종류. 가격은 아래 DURATIONS(강연 시간별). 맞춤 설명회는 금액을 담당자가 따로 정해 안내
  KINDS: [
    { id: "standard", name: "소장님 설명회", desc: "소장님이 등록한 설명회로 진행합니다." },
    {
      id: "custom",
      name: "우리 학원 맞춤 설명회",
      desc: "지역·학교·학원 상황에 맞춰 이 학원만을 위해 새로 준비하는 설명회입니다.",
      note: "담당자가 내용을 확인한 뒤 금액을 따로 안내드립니다."
    }
  ],
  // 강연 시간별 가격 (설명회 1회, VAT 별도). 회원가 = 클럽하와이 기준, 비회원가는 회원가와 같은 비율(100/60)로 맞춤
  DURATIONS: [
    { id: "90-120", label: "90분 ~ 120분", member: 600000, nonmember: 1000000 },
    { id: "120-180", label: "120분 ~ 180분", member: 900000, nonmember: 1500000 }
  ],

  // 진행일까지 최소 남아야 하는 날 수 (14 = 오늘로부터 딱 2주 뒤 날짜부터 선택 가능)
  MIN_DAYS: 42,   // 한 달 반(6주) — 2026-12-11 변경
  // 맞춤 설명회 — 소장님마다 설명회 목록 끝에 붙는 선택지. 새로 준비하므로 진행일까지 최소 날 수가 더 김 (Code.gs의 CUSTOM_NAME·CUSTOM_MIN_DAYS와 같게)
  CUSTOM_NAME: "우리 학원 맞춤 설명회",
  CUSTOM_MIN_DAYS: 42,
  // 이 날 수보다 가까운 날짜를 고르면 안내를 띄움
  WARN_DAYS: 21,

  // 시작 시간 직접 입력 범위 (시) — 이 사이에서 10분 단위로 고름
  START_HOURS: [8, 21],
  MINUTE_STEP: 30,   // 00분 · 30분 두 가지만

  // 원장님이 고르는 소장님 수 — 한 명만 (1이면 다른 강연자를 담으면 바뀜). 시트 스크립트(Code.gs)의 MAX_PICKS와 같게
  MAX_PICKS: 1,
  // 소장님 응답 기한(약 24시간 — 요청 시각의 정각부터, 기한이 주말·공휴일이면 다음 평일). 기한 안에 답이 없으면 「불가」로 처리. 시트 스크립트(Code.gs)의 RESPONSE_HOURS와 같게
  RESPONSE_HOURS: 24,
  // 소장님이 보낸 응답을 바꿔야 할 때 연락할 본사 번호 (Code.gs의 HQ_CONTACT와 같게)
  HQ_CONTACT: "010-2939-7909",
  // 같은 날 다른 일정과 겹침 기준(시간) — 시작 시간 앞뒤로 이 시간 안이면 겹침 (설명회 약 2시간 + 이동)
  OVERLAP_HOURS: 3,
  // 출장비 (VAT 별도) — 강연자 출발 지역에서 설명회 장소까지 예상 이동이 2시간 이상이면 (기준 시간은 travel.js FEE_HOURS)
  TRAVEL_FEE: 0,   // 2026-12-11 출장비 안내 전부 뺌 (기준이 정해지면 다시 켬)
  // 입시 상담가가 아닌 소장님 — 학년·입시·공부법 같은 학부모·학생 키워드로 검색하면 결과에서 뺌 (이름 검색·기업·기관 키워드로는 보임)
  NO_ADMISSION_COACHES: ["김광운", "박현숙"],

  TARGETS: ["초등 학부모", "중등 학부모", "고등 학부모", "초등학생", "중학생", "고등학생"],

  // ── 1단계 「강연자 찾기」 — 상품 → 학년(필수) → 고민·키워드 → 강력 추천순 강연자 ──
  // 상품 2종. edu = 설명회 영역의 page가 edu인 것, biz = page가 biz인 것 (아래 AREAS)
  PRODUCTS: [
    { id: "edu", name: "학부모·학생 설명회", desc: "입시·학습·진로 설명회와 학생 특강" },
    { id: "biz", name: "기업·기관 설명회", desc: "강사·직원 교육, 원장 경영 교육, 단체·기관 특강" }
  ],
  // 학년 칩 (상품별). 소장님 「대상 학년」 칸도 이 이름 그대로 적습니다
  GRADES: {
    edu: ["초등 저", "초등 고", "중등", "고1", "고2", "고3"],
    biz: ["강사·직원", "원장", "기업·기관·단체"]
  },
  // 「대상 학년」 칸이 빈 소장님은 설명회의 대상으로 학년을 짐작함
  TARGET_GRADES: {
    "초등 학부모": ["초등 저", "초등 고"], "초등학생": ["초등 저", "초등 고"],
    "중등 학부모": ["중등"], "중학생": ["중등"],
    "고등 학부모": ["고1", "고2", "고3"], "고등학생": ["고1", "고2", "고3"]
  },
  // 강력 추천 배지를 다는 인원 (점수 높은 순)
  TOP_BADGE: 3,

  // ── 강연자 정보 입력 페이지(profile.html)와 설명회에 쓰는 목록 ──
  // 영역(대분류) → 주제 카테고리. page: "edu" = 이 신청 페이지, "biz" = 나중에 열 비즈니스 교육 페이지
  AREAS: [
    { name: "학부모 설명회", page: "edu", cats: ["고교선택", "중학 학교분석", "학년 전환", "고교학점제·선택과목", "대입 전략"] },
    { name: "학생 특강", page: "edu", cats: ["공부법·자기주도학습", "진로·진학", "자소서·면접"] },
    { name: "강사·조직원 교육", page: "biz", cats: ["상담·CS", "관리 공통기준", "학부모 커뮤니케이션", "마인드셋·태도"] },
    { name: "원장 경영 교육", page: "biz", cats: ["마케팅·홍보", "AI 활용", "설명회 기획·운영", "경영 전략·리더십"] },
    { name: "단체·연합회 특강", page: "biz", cats: ["연합회·스터디 모임", "기업·기관 교육"] }
  ],
  TOPIC_TARGETS: ["초등 학부모", "중등 학부모", "고등 학부모", "초등학생", "중학생", "고등학생", "강사·직원", "원장", "기업·기관·단체"],
  SEASONS: ["상시", "1학기 초", "1학기 말", "여름방학", "2학기 초", "2학기 말", "겨울방학"],
  // 소장님이 넣을 수 있는 링크 — 클럽하와이·이즈유 유튜브, 클럽하와이 블로그에 있는 본인 영상·글만 (다른 채널·회사 콘텐츠 홍보를 막음). Code.gs와 같게
  LINK_TYPES: ["클럽하와이 유튜브", "이즈유 유튜브", "클럽하와이 블로그"],
  // 받을 수 있는 유튜브 채널 (두 유튜브 구분 모두 이 채널들 영상이면 통과)
  CH_YOUTUBES: [
    { name: "클럽하와이", handle: "@ISYOUHAWAII", id: "UCpPQizkoUXzT-xN_ELtEMfA" },     // https://www.youtube.com/@ISYOUHAWAII
    { name: "이즈유", handle: "@isyou_official", id: "UCf3dybFyWD4TPmwvzFpyIHQ" }      // https://www.youtube.com/@isyou_official
  ],
  CH_BLOG: "isyou0943",                     // https://blog.naver.com/isyou0943
  // 슬로건 글자 수 — 이 수보다 짧게 (브랜딩 이미지 슬로건 중 가장 긴 45자를 반올림한 50)
  SLOGAN_MAX: 50,
  // 강연자 개인정보 보유·이용 기간 (입력 페이지 「개인정보 수집·이용 동의」에 그대로 보임 — 회사 기준 확인 필요)
  COACH_RETENTION: "클럽하와이 강연자 활동 종료 시까지 (삭제를 요청하시면 지체 없이 파기)",
  MAX_PHOTOS: 5,
  // 프로필 동그라미 맞춤 — 모든 사진을 박정환 소장님 사진과 같은 얼굴 크기·위치로 (2026-12-09)
  // 사진 주소별: x·y = 동그라미 가운데에 올 사진 속 위치(%), zoom = 확대 배율. 목록에 없는 새 사진은 기본(가운데 채우기)
  // 사진을 바꾸면 주소가 달라져 맞춤이 풀림 → 새 사진도 맞추려면 여기 한 줄 추가
  PHOTO_FOCUS: {
    "photos/tony.jpg": { x: 50.7, y: 37.6, zoom: 1.23 },   // Tony
    "photos/kim-sehyung.jpg": { x: 42.6, y: 43.4, zoom: 1.19 },   // 김세형
    "photos/park-hyunsook.jpg": { x: 60.3, y: 40.6, zoom: 1.39 },   // 박현숙
    "https://lh3.googleusercontent.com/d/1zWpwccR2RBWw1qr0LXp-8NI6PW5lSG7W": { x: 50.2, y: 35.7, zoom: 1.32 },   // 강석
    "https://lh3.googleusercontent.com/d/15sWPS4hrZLjhIrzhcEeZzHsCe-e30Tv0": { x: 50.0, y: 38.6, zoom: 1.0 },   // 권정안
    "https://lh3.googleusercontent.com/d/1q5czyl7rT7UOdU1uV-ffIcHYUDgRkReX": { x: 50.0, y: 54.9, zoom: 1.0 },   // 김광운
    "https://lh3.googleusercontent.com/d/1aHYGZ_7m13RSUsnY5JSt6C5-vwCFEWoH": { x: 51.0, y: 40.9, zoom: 1.27 },   // 김덕현
    "https://lh3.googleusercontent.com/d/1z4iRMjjAZt9Fhns12fciEDlV-k2EgkzM": { x: 47.8, y: 41.5, zoom: 1.14 },   // 김민철
    "https://lh3.googleusercontent.com/d/1LyNxDAFRTM7XbVsne5C7PHfgCa5mDFCg": { x: 56.2, y: 45.1, zoom: 1.29 },   // 노혜림
    "https://lh3.googleusercontent.com/d/1IuGKdlfYLrEw6hCMSGya3gjGdkB6b6VD": { x: 50.0, y: 50.0, zoom: 1.0 },   // 박정환
    "https://lh3.googleusercontent.com/d/1jxX-2VU_HxpSPRwyH_Jova1DVTGZgw88": { x: 52.7, y: 42.3, zoom: 1.19 },   // 박지훈
    "https://lh3.googleusercontent.com/d/1QPTPqWIG4P1NvsEBCIIaRI9895SBgqNA": { x: 50.2, y: 36.2, zoom: 1.25 },   // 배용효
    "https://lh3.googleusercontent.com/d/1P-Gm9fPAjFPzb9x5PdPHh4VCKGyCUGI2": { x: 51.6, y: 40.8, zoom: 1.39 },   // 송화림
    "https://lh3.googleusercontent.com/d/1G8kzIIqpCqHiK7HrbSdAf5QhRrrHLiVL": { x: 50.0, y: 41.4, zoom: 1.0 },   // 이대희
    "https://lh3.googleusercontent.com/d/1Ivb7KqDiZzavC6OwdjLpmiV0YZ27oCAZ": { x: 61.0, y: 25.7, zoom: 2.22 },   // 이성훈
    "https://lh3.googleusercontent.com/d/1526X-H-wfHlFDJv1y3g1OQOry67MeO14": { x: 51.0, y: 44.2, zoom: 1.16 },   // 장문성
    "https://lh3.googleusercontent.com/d/17RFAgbcp4qHeLYSwAx0G1TsCPFMWzI3t": { x: 52.1, y: 31.2, zoom: 2.2 },   // 조재헌
    "https://lh3.googleusercontent.com/d/1hllKO2TJJOQ8Er6377zpVe4NE8Y9k5Vx": { x: 49.4, y: 37.7, zoom: 1.41 },   // 최세인
    "https://lh3.googleusercontent.com/d/1rGhK-UD_Zu8Ts5WQdPpgxkH1A9KFM-ht": { x: 53.0, y: 39.0, zoom: 1.09 },   // 한승석
    "https://lh3.googleusercontent.com/d/1NvHUA8BdHWM7bcV-Fsi-539wfn7nBpqP": { x: 52.6, y: 60.7, zoom: 1.34 },   // 한주연 (2026-12-09 제출 새 사진)
    "https://lh3.googleusercontent.com/d/1Oahx59X00f22dLkb_XVWEDQGK3g5dz_6": { x: 45.5, y: 45.9, zoom: 1.1 },   // 허진오
  },
  // 시트 사진 대신 쓸 사진 (이름: 저장소 안 파일)
  PHOTO_OVERRIDE: {
    "Tony": "photos/tony.jpg",   // 임점섭.jpg를 줄인 것
    "김세형": "photos/kim-sehyung.jpg",   // 누끼 + 넥타이색 연한 배경 (2026-12-09)
    "박현숙": "photos/park-hyunsook.jpg"   // 누끼 + 연한 배경 (2026-12-09)
  }
};
