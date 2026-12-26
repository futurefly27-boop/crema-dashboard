const KoreanLunarCalendar = require('korean-lunar-calendar');

const SOLAR_TERMS = [
  '춘분', '청명', '곡우', '입하', '소만', '망종',
  '하지', '소서', '대서', '입추', '처서', '백로',
  '추분', '한로', '상강', '입동', '소설', '대설',
  '동지', '소한', '대한', '입춘', '우수', '경칩'
];

const FIXED_HOLIDAYS = {
  '1-1': '신정',
  '3-1': '삼일절',
  '5-5': '어린이날',
  '6-6': '현충일',
  '8-15': '광복절',
  '10-3': '개천절',
  '10-9': '한글날',
  '12-25': '성탄절'
};

// ==========================================
// [가족 생일·생신 설정] 매년 자동 반복 (양력/음력 지원)
// ==========================================
const FAMILY_EVENTS = [
  { type: 'solar', month: 12, day: 9,  label: '아빠생일', shortLabel: '아빠' },     // 복떡 아빠 생일 (양력 12/9)
  { type: 'solar', month: 8,  day: 24, label: '엄마생일', shortLabel: '엄마' },     // 복떡 엄마 생일 (양력 8/24)
  { type: 'lunar', month: 10, day: 18, label: '할아버지', shortLabel: '할아버지' }, // 할아버지 생신 (음력 10/18)
  { type: 'lunar', month: 4,  day: 19, label: '할머니',   shortLabel: '할머니' },   // 할머니 생신 (음력 4/19)
  { type: 'lunar', month: 11, day: 1,  label: '외할머니', shortLabel: '외할머니' }  // 외할머니 생신 (음력 11/1)
];

/**
 * UTC 밀리초 타임스탬프 기준 태양 시황경(0~360도) 계산 (Jean Meeus 근사식)
 * 1900~2100년 한국(KST) 24절기 날짜 판정에 충분한 정밀도
 */
function getSunApparentLongitude(utcMs) {
  const jd = utcMs / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;

  // 태양 평균 황경 (deg)
  const L0 = (280.46646 + 36000.76983 * T + 0.0003032 * T * T) % 360;
  // 태양 평균 근점이각 (deg -> rad)
  const Mdeg = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) % 360;
  const Mrad = (Mdeg * Math.PI) / 180;

  // 중심차 (Equation of center)
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mrad) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * Mrad) +
    0.000289 * Math.sin(3 * Mrad);

  const trueLong = L0 + C;
  const omega = ((125.04 - 1934.136 * T) * Math.PI) / 180;
  let apparent = trueLong - 0.00569 - 0.00478 * Math.sin(omega);

  apparent = ((apparent % 360) + 360) % 360;
  return apparent;
}

/**
 * 특정 양력 날짜(KST 기준)가 24절기에 해당하는지 판정
 */
function getSolarTermForDate(year, month, day) {
  // KST 00:00:00 = UTC 전날 15:00:00
  const startUtcMs = Date.UTC(year, month - 1, day, -9, 0, 0);
  const endUtcMs = startUtcMs + 86400000;

  const lonStart = getSunApparentLongitude(startUtcMs);
  const lonEnd = getSunApparentLongitude(endUtcMs);

  const idxStart = Math.floor(lonStart / 15);
  const idxEnd = Math.floor(lonEnd / 15);

  if (idxStart !== idxEnd) {
    return SOLAR_TERMS[idxEnd % 24];
  }
  return null;
}

/**
 * 특정 양력 날짜의 음력 정보 반환
 */
function getLunarDate(year, month, day) {
  const cal = new KoreanLunarCalendar();
  cal.setSolarDate(year, month, day);
  return cal.getLunarCalendar();
}

/**
 * 특정 양력 날짜의 대한민국 공휴일명 반환 (고정 + 음력 주요 명절)
 */
function getHolidayName(year, month, day, lunar) {
  const fixedKey = month + '-' + day;
  if (FIXED_HOLIDAYS[fixedKey]) {
    return FIXED_HOLIDAYS[fixedKey];
  }

  if (!lunar.intercalation) {
    if (lunar.month === 1 && lunar.day === 1) return '설날';
    if (lunar.month === 1 && lunar.day === 2) return '설 연휴';
    if (lunar.month === 4 && lunar.day === 8) return '부처님오신날';
    if (lunar.month === 8 && lunar.day === 14) return '추석 연휴';
    if (lunar.month === 8 && lunar.day === 15) return '추석';
    if (lunar.month === 8 && lunar.day === 16) return '추석 연휴';
  }

  // 다음 날이 음력 1월 1일(설날)이면 오늘은 설 연휴 전날
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
  const nextLunar = getLunarDate(
    nextDay.getUTCFullYear(),
    nextDay.getUTCMonth() + 1,
    nextDay.getUTCDate()
  );
  if (!nextLunar.intercalation && nextLunar.month === 1 && nextLunar.day === 1) {
    return '설 연휴';
  }

  return null;
}

/**
 * 특정 양력/음력 날짜에 해당하는 가족 생일·생신 목록 반환
 */
function getFamilyEventsForDate(month, day, lunar) {
  const matched = [];
  for (let i = 0; i < FAMILY_EVENTS.length; i++) {
    const ev = FAMILY_EVENTS[i];
    if (ev.type === 'solar' && ev.month === month && ev.day === day) {
      matched.push(ev);
    } else if (
      ev.type === 'lunar' &&
      !lunar.intercalation &&
      lunar.month === ev.month &&
      lunar.day === ev.day
    ) {
      matched.push(ev);
    }
  }
  return matched;
}

/**
 * 해당 연/월의 모든 날짜에 대한 가족 생일, 공휴일, 24절기, 음력 1일 정보 생성
 */
function getMonthCalendarMeta(year, month) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const days = {};

  for (let d = 1; d <= daysInMonth; d++) {
    const lunar = getLunarDate(year, month, d);
    const holiday = getHolidayName(year, month, d, lunar);
    const solarTerm = getSolarTermForDate(year, month, d);
    const familyEvents = getFamilyEventsForDate(month, d, lunar);

    let lunarFirst = null;
    if (lunar.day === 1) {
      lunarFirst = (lunar.intercalation ? '윤' : '음') + lunar.month + '.1';
    }

    // 표시 우선순위: 가족 생일 > 공휴일 > 24절기 > 음력 매월 1일
    let subLabel = '';
    let isBirthday = false;
    if (familyEvents.length === 1) {
      subLabel = familyEvents[0].label;
      isBirthday = true;
    } else if (familyEvents.length > 1) {
      subLabel = familyEvents.map((e) => e.shortLabel).join('·');
      isBirthday = true;
    } else if (holiday) {
      subLabel = holiday;
    } else if (solarTerm) {
      subLabel = solarTerm;
    } else if (lunarFirst) {
      subLabel = lunarFirst;
    }

    if (holiday || isBirthday || subLabel) {
      days[String(d)] = {
        isHoliday: Boolean(holiday),
        isBirthday: isBirthday,
        label: subLabel
      };
    }
  }

  return {
    year: year,
    month: month,
    days: days
  };
}

module.exports = {
  getMonthCalendarMeta: getMonthCalendarMeta
};
