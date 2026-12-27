/* ============================================================
   크레마 그랑데 (안드로이드 4.4 WebView) 전용 프론트엔드 스크립트
   - 순수 ES5 문법만 사용 (var, function, XMLHttpRequest)
   - const, let, 화살표 함수, fetch, 템플릿 리터럴 미사용
   ============================================================ */
(function () {
  'use strict';

  var DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  var MONTH_EN = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
  ];
  var WEATHER_REFRESH_MS = 30 * 60 * 1000; // 날씨 30분 갱신
  var WEATHER_RETRY_MS = 30 * 1000;        // 날씨 실패 시 30초 뒤 자동 재시도
  var KEEP_ALIVE_MS = 10 * 60 * 1000;      // 10분마다 Render 절전 방지용 초경량 핑
  var FULL_RELOAD_MS = 60 * 60 * 1000;     // 전자잉크 잔상 방지 1시간 안전 새로고침
  var RELOAD_RETRY_MS = 2 * 60 * 1000;     // 새로고침 전 서버 미응답 시 2분 뒤 재시도
  var CAL_AUTO_RETURN_MS = 2 * 60 * 1000;  // 다른 달 조회 후 2분 지나면 이번 달로 자동 복귀
  var MEMO_STORAGE_KEY = 'crema_calendar_memos_v1';

  var lastRenderedDateKey = '';
  var calendarMetaCache = {};
  var currentDdayConfig = null;
  var viewYear = null;
  var viewMonth = null; // 0 ~ 11
  var calReturnTimer = null;
  var weatherRetryTimer = null;
  var selectedMemoDateKey = null;
  var userMemos = {};

  /**
   * 1자리 숫자를 2자리 문자열로 변환 (예: 6 -> '06')
   */
  function pad2(num) {
    return num < 10 ? '0' + num : '' + num;
  }

  /**
   * HTML 특수문자 이스케이프 (일정 메모 안전 표시)
   */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * 기기 localStorage에서 사용자 일정 불러오기/저장하기
   */
  function loadUserMemos() {
    try {
      var raw = window.localStorage.getItem(MEMO_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          userMemos = parsed;
        }
      }
    } catch (e) {
      userMemos = {};
    }
  }

  function saveUserMemos() {
    try {
      window.localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify(userMemos));
    } catch (e) {
      // 저장 공간 오류 시 무시
    }
  }

  /**
   * 안드로이드 4.4에서도 깨지지 않는 흑백 인라인 SVG 하트 아이콘
   */
  function getHeartSvg(cls) {
    var className = cls || 'dday-heart';
    return '<svg class="' + className + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#000000">' +
      '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"></path>' +
      '</svg>';
  }

  /**
   * 선명한 흑백 인라인 SVG 날씨 아이콘 반환
   */
  function getWeatherSvg(iconKey) {
    var head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#000000" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">';
    var tail = '</svg>';

    if (iconKey === 'sunny') {
      return head +
        '<circle cx="32" cy="32" r="12" fill="#000000"></circle>' +
        '<line x1="32" y1="6" x2="32" y2="14"></line>' +
        '<line x1="32" y1="50" x2="32" y2="58"></line>' +
        '<line x1="6" y1="32" x2="14" y2="32"></line>' +
        '<line x1="50" y1="32" x2="58" y2="32"></line>' +
        '<line x1="13.6" y1="13.6" x2="19.3" y2="19.3"></line>' +
        '<line x1="44.7" y1="44.7" x2="50.4" y2="50.4"></line>' +
        '<line x1="50.4" y1="13.6" x2="44.7" y2="19.3"></line>' +
        '<line x1="19.3" y1="44.7" x2="13.6" y2="50.4"></line>' +
        tail;
    }

    if (iconKey === 'partly-cloudy') {
      return head +
        '<circle cx="24" cy="24" r="9" fill="#000000"></circle>' +
        '<line x1="24" y1="7" x2="24" y2="11"></line>' +
        '<line x1="7" y1="24" x2="11" y2="24"></line>' +
        '<line x1="12" y1="12" x2="15" y2="15"></line>' +
        '<line x1="36" y1="12" x2="33" y2="15"></line>' +
        '<path d="M22 48 H48 C53.5 48 58 43.8 58 38.5 C58 33.6 54.2 29.6 49.4 29.1 C47.7 23.2 42.3 19 35.8 19 C28.2 19 22 25 22 32.5 C17.5 33 14 36.7 14 41.2 C14 45 17.4 48 22 48 Z" fill="#FFFFFF"></path>' +
        tail;
    }

    if (iconKey === 'fog') {
      return head +
        '<path d="M18 32 H48 C52.4 32 56 28.6 56 24.5 C56 20.6 52.9 17.5 49 17.1 C47.5 12.4 43.1 9 37.8 9 C31.4 9 26.2 14 26 20.3 C22.5 20.6 19.5 23.2 19 26.7 C15.1 27.1 12 29.3 12 32 Z" fill="#FFFFFF"></path>' +
        '<line x1="10" y1="41" x2="54" y2="41"></line>' +
        '<line x1="14" y1="49" x2="50" y2="49"></line>' +
        '<line x1="18" y1="57" x2="46" y2="57"></line>' +
        tail;
    }

    if (iconKey === 'rain') {
      return head +
        '<path d="M18 38 H48 C53 38 57 34.1 57 29.2 C57 24.7 53.6 21 49.1 20.5 C47.5 14.5 42 10 35.4 10 C27.7 10 21.5 16 21.5 23.5 C16.7 24 13 27.9 13 32.7 C13 35.7 15.2 38 18 38 Z" fill="#FFFFFF"></path>' +
        '<line x1="22" y1="45" x2="18" y2="56"></line>' +
        '<line x1="34" y1="45" x2="30" y2="56"></line>' +
        '<line x1="46" y1="45" x2="42" y2="56"></line>' +
        tail;
    }

    if (iconKey === 'snow') {
      return head +
        '<path d="M18 37 H48 C53 37 57 33.1 57 28.2 C57 23.7 53.6 20 49.1 19.5 C47.5 13.5 42 9 35.4 9 C27.7 9 21.5 15 21.5 22.5 C16.7 23 13 26.9 13 31.7 C13 34.7 15.2 37 18 37 Z" fill="#FFFFFF"></path>' +
        '<circle cx="21" cy="48" r="2.8" fill="#000000"></circle>' +
        '<circle cx="33" cy="54" r="2.8" fill="#000000"></circle>' +
        '<circle cx="45" cy="48" r="2.8" fill="#000000"></circle>' +
        tail;
    }

    if (iconKey === 'thunder') {
      return head +
        '<path d="M18 36 H48 C53 36 57 32.1 57 27.2 C57 22.7 53.6 19 49.1 18.5 C47.5 12.5 42 8 35.4 8 C27.7 8 21.5 14 21.5 21.5 C16.7 22 13 25.9 13 30.7 C13 33.7 15.2 36 18 36 Z" fill="#FFFFFF"></path>' +
        '<polygon points="34,37 24,50 32,50 29,60 42,46 34,46" fill="#000000" stroke="#000000" stroke-width="1.5"></polygon>' +
        tail;
    }

    return head +
      '<path d="M18 46 H48 C53.5 46 58 41.6 58 36.2 C58 31.1 54.1 26.9 49.1 26.4 C47.3 19.8 41.3 15 34.2 15 C25.8 15 19 21.6 19 29.8 C13.9 30.3 10 34.5 10 39.6 C10 43.2 13.5 46 18 46 Z" fill="#FFFFFF"></path>' +
      tail;
  }

  /**
   * YYYY-MM-DD 문자열을 로컬 자정 Date 객체로 변환
   */
  function parseYmd(dateStr) {
    if (!dateStr) return null;
    var parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }

  /**
   * 아기 D-Day 영역 렌더링 (출산 전 D-XX / 출산 후 D+XX & 생후 개월 수 자동 지원)
   */
  function renderDday(config) {
    var ddayCol = document.getElementById('dday-col');
    var clockCol = document.getElementById('clock-col');
    if (!ddayCol || !clockCol) return;

    if (!config || !config.enabled) {
      ddayCol.style.display = 'none';
      clockCol.className = 'clock-col clock-col-full';
      return;
    }

    ddayCol.style.display = 'table-cell';
    clockCol.className = 'clock-col';

    var titleEl = document.getElementById('dday-title');
    var valueEl = document.getElementById('dday-value');
    var subEl = document.getElementById('dday-sub');

    var titleHtml = config.name || '복떡이';
    if (config.showHeart) {
      titleHtml += getHeartSvg();
    }
    if (titleEl) titleEl.innerHTML = titleHtml;

    var target = parseYmd(config.targetDate);
    if (!target) return;

    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);

    var formattedDate = target.getFullYear() + '.' + pad2(target.getMonth() + 1) + '.' + pad2(target.getDate());

    if (config.mode === 'born' || diffDays < 0) {
      // 출산 후: 태어난 날을 1일(D+1)로 계산
      var daysSinceBirth = Math.round((today.getTime() - target.getTime()) / 86400000) + 1;
      if (daysSinceBirth < 1) daysSinceBirth = 1;

      if (valueEl) valueEl.innerHTML = 'D+' + daysSinceBirth;

      // 생후 개월 수 계산
      var months = (today.getFullYear() - target.getFullYear()) * 12 + (today.getMonth() - target.getMonth());
      var remDays = today.getDate() - target.getDate();
      if (remDays < 0) {
        months -= 1;
        var prevMonthLastDay = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
        remDays = prevMonthLastDay + remDays;
      }
      if (months < 0) months = 0;

      if (subEl) {
        if (months > 0) {
          subEl.innerHTML = '생후 ' + months + '개월 ' + remDays + '일';
        } else {
          subEl.innerHTML = '탄생일 ' + formattedDate;
        }
      }
    } else if (diffDays === 0) {
      if (valueEl) valueEl.innerHTML = 'D-Day';
      if (subEl) subEl.innerHTML = '오늘 만나요!';
    } else {
      if (valueEl) valueEl.innerHTML = 'D-' + pad2(diffDays);
      if (subEl) subEl.innerHTML = '예정일 ' + formattedDate;
    }
  }

  /**
   * 상단 시계 및 날짜 갱신 (초 제외, HH:MM)
   */
  function updateClock() {
    var now = new Date();
    var hours = pad2(now.getHours());
    var minutes = pad2(now.getMinutes());
    var year = now.getFullYear();
    var month = now.getMonth() + 1;
    var date = now.getDate();
    var dayName = DAY_NAMES[now.getDay()];

    var timeEl = document.getElementById('clock-time');
    var dateEl = document.getElementById('clock-date');

    if (timeEl) {
      timeEl.innerHTML = hours + ':' + minutes;
    }
    if (dateEl) {
      dateEl.innerHTML = year + '년 ' + month + '월 ' + date + '일 ' + dayName + '요일';
    }

    // 날짜가 바뀌었으면 달력 및 D-Day도 다시 그리기
    var dateKey = year + '-' + month + '-' + date;
    if (dateKey !== lastRenderedDateKey) {
      lastRenderedDateKey = dateKey;
      viewYear = year;
      viewMonth = month - 1;
      renderCalendar(viewYear, viewMonth);
      fetchCalendarMeta(viewYear, viewMonth + 1);
      if (currentDdayConfig) {
        renderDday(currentDdayConfig);
      }
    }
  }

  /**
   * 다음 분의 0초에 정확히 맞춘 뒤 1분 주기로 시계 갱신
   */
  function startClockLoop() {
    updateClock();
    var now = new Date();
    var msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
    if (msUntilNextMinute < 100) {
      msUntilNextMinute = 60 * 1000;
    }

    setTimeout(function () {
      updateClock();
      setInterval(updateClock, 60 * 1000);
    }, msUntilNextMinute);
  }

  /**
   * 하단 달력 렌더링 (이전/다음 달 이동 + 공휴일·24절기·음력 1일 표시)
   */
  function renderCalendar(year, month) {
    var now = new Date();
    var isCurrentMonth = (year === now.getFullYear() && month === now.getMonth());
    var todayDate = now.getDate();

    var titleEl = document.getElementById('calendar-title');
    if (titleEl) {
      titleEl.innerHTML = year + '년 ' + (month + 1) + '월';
    }

    var monthEnEl = document.getElementById('calendar-month-en');
    if (monthEnEl) {
      monthEnEl.innerHTML = MONTH_EN[month] || '';
    }

    var todayBtn = document.getElementById('cal-today-btn');
    if (todayBtn) {
      todayBtn.style.display = isCurrentMonth ? 'none' : 'inline-block';
    }

    var firstDayOfWeek = new Date(year, month, 1).getDay(); // 0(일) ~ 6(토)
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var cacheKey = year + '-' + (month + 1);
    var metaObj = calendarMetaCache[cacheKey];
    var metaDays = (metaObj && metaObj.days) ? metaObj.days : {};

    var html = '';
    var dayCounter = 1;
    var totalCells = firstDayOfWeek + daysInMonth;
    var totalRows = Math.ceil(totalCells / 7);

    var calTable = document.getElementById('calendar-table');
    if (calTable) {
      calTable.className = totalRows >= 6 ? 'calendar-table cal-rows-6' : 'calendar-table cal-rows-5';
    }

    for (var row = 0; row < totalRows; row++) {
      html += '<tr>';
      for (var col = 0; col < 7; col++) {
        var cellIndex = row * 7 + col;
        if (cellIndex < firstDayOfWeek || dayCounter > daysInMonth) {
          html += '<td></td>';
        } else {
          var meta = metaDays[String(dayCounter)] || null;
          var classes = [];
          if (col === 0) {
            classes.push('cal-sun');
          }
          if (meta && meta.isHoliday) {
            classes.push('cal-holiday');
          }
          if (isCurrentMonth && dayCounter === todayDate) {
            classes.push('cal-today');
          }
          var classAttr = classes.length > 0 ? ' class="' + classes.join(' ') + '"' : '';
          var memoDateKey = year + '-' + pad2(month + 1) + '-' + pad2(dayCounter);
          var memoText = userMemos[memoDateKey] || '';
          var subClass = 'cal-sub';
          var subText = '&nbsp;';

          if (memoText) {
            subClass = 'cal-sub cal-sub-memo';
            subText = escapeHtml(memoText);
          } else if (meta && meta.label) {
            if (meta.isBirthday) {
              subClass = 'cal-sub cal-sub-birthday';
              subText = meta.label + getHeartSvg('cal-heart');
            } else {
              subText = meta.label;
            }
          }

          html += '<td' + classAttr + ' data-date="' + memoDateKey + '">' +
            '<span class="cal-day-num">' + dayCounter + '</span>' +
            '<div class="' + subClass + '">' + subText + '</div>' +
            '</td>';
          dayCounter++;
        }
      }
      html += '</tr>';
    }

    var bodyEl = document.getElementById('calendar-body');
    if (bodyEl) {
      bodyEl.innerHTML = html;
      var cells = bodyEl.getElementsByTagName('td');
      for (var c = 0; c < cells.length; c++) {
        var dateAttr = cells[c].getAttribute('data-date');
        if (dateAttr) {
          cells[c].onclick = (function (dk) {
            return function () {
              openMemoModal(dk);
            };
          })(dateAttr);
        }
      }
    }
  }

  /**
   * 날짜 터치 시 일정 입력 모달 열기
   */
  function openMemoModal(dateKey) {
    selectedMemoDateKey = dateKey;
    var modal = document.getElementById('memo-modal');
    var dateEl = document.getElementById('memo-modal-date');
    var infoEl = document.getElementById('memo-modal-info');
    var inputEl = document.getElementById('memo-input');
    var deleteBtn = document.getElementById('memo-delete-btn');

    var d = parseYmd(dateKey);
    if (dateEl && d) {
      dateEl.innerHTML = d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DAY_NAMES[d.getDay()] + ')';
    }

    // 해당 날짜의 공휴일/절기/가족 생일 안내 표시
    var cacheKey = d ? (d.getFullYear() + '-' + (d.getMonth() + 1)) : '';
    var metaObj = calendarMetaCache[cacheKey];
    var dayMeta = (metaObj && metaObj.days && d) ? metaObj.days[String(d.getDate())] : null;
    if (infoEl) {
      if (dayMeta && dayMeta.label) {
        infoEl.innerHTML = dayMeta.isBirthday ? dayMeta.label + getHeartSvg('cal-heart') : dayMeta.label;
        infoEl.style.display = 'inline-block';
      } else {
        infoEl.style.display = 'none';
      }
    }

    var existing = userMemos[dateKey] || '';
    if (inputEl) {
      inputEl.value = existing;
    }
    if (deleteBtn) {
      deleteBtn.style.display = existing ? 'inline-block' : 'none';
    }

    // 입력 중에는 달력 자동 복귀 타이머 일시 정지
    if (calReturnTimer) {
      clearTimeout(calReturnTimer);
      calReturnTimer = null;
    }

    if (modal) {
      modal.style.display = 'block';
    }
    if (inputEl) {
      inputEl.focus();
    }
  }

  function closeMemoModal() {
    var modal = document.getElementById('memo-modal');
    if (modal) {
      modal.style.display = 'none';
    }
    selectedMemoDateKey = null;

    // 다른 달을 보고 있다면 자동 복귀 타이머 재시작
    var now = new Date();
    if (viewYear !== null && viewMonth !== null && (viewYear !== now.getFullYear() || viewMonth !== now.getMonth())) {
      calReturnTimer = setTimeout(function () {
        changeCalendarMonth(0);
      }, CAL_AUTO_RETURN_MS);
    }
  }

  function bindMemoModal() {
    var saveBtn = document.getElementById('memo-save-btn');
    var deleteBtn = document.getElementById('memo-delete-btn');
    var closeBtn = document.getElementById('memo-close-btn');
    var inputEl = document.getElementById('memo-input');

    function handleSave() {
      if (!selectedMemoDateKey || !inputEl) return;
      var text = inputEl.value.replace(/^\s+|\s+$/g, '');
      if (text.length > 0) {
        userMemos[selectedMemoDateKey] = text;
      } else {
        delete userMemos[selectedMemoDateKey];
      }
      saveUserMemos();
      renderCalendar(viewYear, viewMonth);
      closeMemoModal();
    }

    if (saveBtn) {
      saveBtn.onclick = handleSave;
    }
    if (deleteBtn) {
      deleteBtn.onclick = function () {
        if (!selectedMemoDateKey) return;
        delete userMemos[selectedMemoDateKey];
        saveUserMemos();
        renderCalendar(viewYear, viewMonth);
        closeMemoModal();
      };
    }
    if (closeBtn) {
      closeBtn.onclick = closeMemoModal;
    }
    if (inputEl) {
      inputEl.onkeydown = function (e) {
        var evt = e || window.event;
        if (evt && evt.keyCode === 13) {
          handleSave();
        }
      };
    }
  }

  /**
   * 달력 월 이동 (delta: -1 이전 달, +1 다음 달, 0 오늘로 복귀)
   */
  function changeCalendarMonth(delta) {
    var now = new Date();
    if (delta === 0 || viewYear === null || viewMonth === null) {
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
    } else {
      var d = new Date(viewYear, viewMonth + delta, 1);
      viewYear = d.getFullYear();
      viewMonth = d.getMonth();
    }

    renderCalendar(viewYear, viewMonth);

    var cacheKey = viewYear + '-' + (viewMonth + 1);
    if (!calendarMetaCache[cacheKey]) {
      fetchCalendarMeta(viewYear, viewMonth + 1);
    }

    // 다른 달을 보고 있다면 3분 후 자동으로 이번 달로 복귀
    if (calReturnTimer) {
      clearTimeout(calReturnTimer);
      calReturnTimer = null;
    }
    if (viewYear !== now.getFullYear() || viewMonth !== now.getMonth()) {
      calReturnTimer = setTimeout(function () {
        changeCalendarMonth(0);
      }, CAL_AUTO_RETURN_MS);
    }
  }

  /**
   * 달력 이전/다음/오늘 버튼 이벤트 연결
   */
  function bindCalendarButtons() {
    var prevBtn = document.getElementById('cal-prev');
    var nextBtn = document.getElementById('cal-next');
    var todayBtn = document.getElementById('cal-today-btn');

    if (prevBtn) {
      prevBtn.onclick = function () {
        changeCalendarMonth(-1);
      };
    }
    if (nextBtn) {
      nextBtn.onclick = function () {
        changeCalendarMonth(1);
      };
    }
    if (todayBtn) {
      todayBtn.onclick = function () {
        changeCalendarMonth(0);
      };
    }
  }

  /**
   * 백엔드(/api/calendar)에서 공휴일·24절기·음력 1일 정보 가져오기
   */
  function fetchCalendarMeta(year, month) {
    var xhr = new XMLHttpRequest();
    var url = '/api/calendar?year=' + year + '&month=' + month + '&_t=' + new Date().getTime();

    xhr.open('GET', url, true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300) {
        try {
          var parsed = JSON.parse(xhr.responseText);
          calendarMetaCache[year + '-' + month] = parsed;
          if (viewYear === year && viewMonth === (month - 1)) {
            renderCalendar(viewYear, viewMonth);
          }
        } catch (e) {
          // 파싱 실패 시 기본 달력 유지
        }
      }
    };
    xhr.send(null);
  }

  /**
   * YYYY-MM-DD 문자열에서 요일 구하기
   */
  function getWeekdayFromDateString(dateStr) {
    var d = parseYmd(dateStr);
    if (!d) return '';
    return DAY_NAMES[d.getDay()];
  }

  /**
   * 날씨 및 미세먼지 화면 업데이트
   */
  function renderWeather(data) {
    if (!data || !data.current) {
      return;
    }

    if (data.dday) {
      currentDdayConfig = data.dday;
      renderDday(currentDdayConfig);
    }

    var current = data.current;
    var air = data.air || {};

    var iconEl = document.getElementById('today-icon');
    var tempEl = document.getElementById('today-temp');
    var labelEl = document.getElementById('today-label');
    var minEl = document.getElementById('today-min');
    var maxEl = document.getElementById('today-max');
    var rainEl = document.getElementById('today-rain');
    var humEl = document.getElementById('today-humidity');

    if (iconEl) iconEl.innerHTML = getWeatherSvg(current.icon);
    if (tempEl) tempEl.innerHTML = (current.temp !== null ? current.temp : '--') + '&deg;';

    var labelText = current.label || '-';
    if (current.feelsLike !== null && current.feelsLike !== undefined) {
      labelText += ' · 체감 ' + current.feelsLike + '&deg;';
    }
    if (labelEl) labelEl.innerHTML = labelText;

    if (minEl) minEl.innerHTML = (current.minTemp !== null ? current.minTemp : '--') + '&deg;';
    if (maxEl) maxEl.innerHTML = (current.maxTemp !== null ? current.maxTemp : '--') + '&deg;';
    if (rainEl) rainEl.innerHTML = (current.rainProb !== null && current.rainProb !== undefined ? current.rainProb : '--') + '%';
    if (humEl) humEl.innerHTML = (current.humidity !== null ? current.humidity : '--') + '%';

    // 미세먼지(PM10) 배지
    var pm10El = document.getElementById('badge-pm10');
    if (pm10El && air.pm10) {
      var pm10Val = air.pm10.value !== null ? air.pm10.value : '-';
      pm10El.innerHTML = '미세 ' + pm10Val + ' ' + air.pm10.grade;
      pm10El.className = air.pm10.isBad ? 'dust-badge dust-badge-bad' : 'dust-badge';
    }

    // 초미세먼지(PM2.5) 배지
    var pm25El = document.getElementById('badge-pm25');
    if (pm25El && air.pm25) {
      var pm25Val = air.pm25.value !== null ? air.pm25.value : '-';
      pm25El.innerHTML = '초미세 ' + pm25Val + ' ' + air.pm25.grade;
      pm25El.className = air.pm25.isBad ? 'dust-badge dust-badge-bad' : 'dust-badge';
    }

    // 일주일 예보 (오늘 포함 7칸)
    var weeklyRow = document.getElementById('weekly-row');
    if (weeklyRow && data.weekly && data.weekly.length > 0) {
      var rowHtml = '';
      var count = data.weekly.length > 7 ? 7 : data.weekly.length;
      for (var i = 0; i < count; i++) {
        var item = data.weekly[i];
        var dayLabel = i === 0 ? '<span class="weekly-day-today">오늘</span>' : getWeekdayFromDateString(item.date);
        var maxT = item.maxTemp !== null ? item.maxTemp + '&deg;' : '--';
        var minT = item.minTemp !== null ? item.minTemp + '&deg;' : '--';
        var rainHtml = (item.rainProb !== null && item.rainProb !== undefined && item.rainProb >= 20)
          ? '<div class="weekly-rain">강수 ' + item.rainProb + '%</div>'
          : '<div class="weekly-rain">&nbsp;</div>';

        rowHtml += '<td>';
        rowHtml += '<div class="weekly-day">' + dayLabel + '</div>';
        rowHtml += '<div class="weekly-icon">' + getWeatherSvg(item.icon) + '</div>';
        rowHtml += '<div class="weekly-temps">' + maxT + ' / <span class="weekly-min">' + minT + '</span></div>';
        rowHtml += rainHtml;
        rowHtml += '</td>';
      }
      weeklyRow.innerHTML = rowHtml;
    }

    // 상단 상태바 (위치 + 마지막 갱신 시각)
    var locEl = document.getElementById('top-location');
    var updEl = document.getElementById('top-updated');
    var now = new Date();
    if (locEl) {
      locEl.innerHTML = data.location || '대전광역시 신탄진동';
    }
    if (updEl) {
      updEl.innerHTML = pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ' 갱신';
    }
  }

  /**
   * 백엔드(/api/weather)에서 날씨 JSON 가져오기 (실패 시 30초 뒤 자동 재시도)
   */
  function fetchWeather() {
    if (weatherRetryTimer) {
      clearTimeout(weatherRetryTimer);
      weatherRetryTimer = null;
    }

    var xhr = new XMLHttpRequest();
    var url = '/api/weather?_t=' + new Date().getTime();

    xhr.open('GET', url, true);
    xhr.timeout = 35000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            var json = JSON.parse(xhr.responseText);
            renderWeather(json);
          } catch (e) {
            setWeatherError('데이터 형식 오류');
            scheduleWeatherRetry();
          }
        } else {
          setWeatherError('날씨 연결 대기 중');
          scheduleWeatherRetry();
        }
      }
    };
    xhr.onerror = function () {
      setWeatherError('네트워크 연결 확인');
      scheduleWeatherRetry();
    };
    xhr.ontimeout = function () {
      setWeatherError('서버 깨우는 중...');
      scheduleWeatherRetry();
    };
    xhr.send(null);
  }

  function scheduleWeatherRetry() {
    if (weatherRetryTimer) return;
    weatherRetryTimer = setTimeout(function () {
      weatherRetryTimer = null;
      fetchWeather();
    }, WEATHER_RETRY_MS);
  }

  /**
   * 10분마다 /health 초경량 핑 (Render 무료 서버 절전 방지, 화면 깜빡임 없음)
   */
  function pingServerHealth(onOk, onFail) {
    var done = false;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/health?_t=' + new Date().getTime(), true);
    xhr.timeout = 35000;
    function finish(ok) {
      if (done) return;
      done = true;
      if (ok && onOk) onOk();
      if (!ok && onFail) onFail();
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        finish(xhr.status >= 200 && xhr.status < 300);
      }
    };
    xhr.onerror = function () {
      finish(false);
    };
    xhr.ontimeout = function () {
      finish(false);
    };
    xhr.send(null);
  }

  /**
   * 전자잉크 잔상 방지용 안전 새로고침
   * - 서버가 응답할 때만 새로고침하여 밤새 에러 화면으로 빠지는 문제 방지
   */
  function safeFullReload() {
    pingServerHealth(
      function () {
        window.location.reload(true);
      },
      function () {
        setTimeout(safeFullReload, RELOAD_RETRY_MS);
      }
    );
  }

  function setWeatherError(message) {
    var labelEl = document.getElementById('today-label');
    if (labelEl && labelEl.innerHTML === '불러오는 중') {
      labelEl.innerHTML = message;
    }
  }

  /**
   * 배터리 아이콘 SVG 생성 (20% 이하는 반전 강조용 흰색 스트로크)
   */
  function getBatterySvg(level, isCharging, isLow) {
    var fg = isLow ? '#FFFFFF' : '#000000';
    var pct = level < 0 ? 0 : (level > 100 ? 100 : level);
    var fillWidth = Math.round((pct / 100) * 16);

    var svg = '<svg class="battery-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 14">';
    svg += '<rect x="1" y="1" width="20" height="12" rx="2" ry="2" fill="none" stroke="' + fg + '" stroke-width="2"></rect>';
    svg += '<rect x="22" y="4" width="3" height="6" rx="1" ry="1" fill="' + fg + '"></rect>';
    if (fillWidth > 0) {
      svg += '<rect x="3" y="3" width="' + fillWidth + '" height="8" fill="' + fg + '"></rect>';
    }
    svg += '</svg>';
    return svg;
  }

  /**
   * 크레마 APK(또는 지원 브라우저)로부터 배터리 잔량 수신 및 표시
   */
  function renderBattery(level, isCharging) {
    var el = document.getElementById('top-battery');
    if (!el || level === null || level === undefined || level < 0) {
      return;
    }
    var rounded = Math.round(level);
    var isLow = !isCharging && rounded <= 20;
    var chargeMark = isCharging ? ' +' : '';
    el.className = isLow ? 'top-battery top-battery-low' : 'top-battery';
    el.innerHTML = getBatterySvg(rounded, isCharging, isLow) + rounded + '%' + chargeMark;
    el.style.display = 'inline-block';
  }

  // Android MainActivity에서 호출할 전역 콜백
  window.updateCremaBattery = function (level, isCharging) {
    renderBattery(level, isCharging);
  };

  /**
   * 초기 배터리 조회 (CremaApp 브리지 우선, 일반 브라우저는 getBattery 폴백)
   */
  function initBattery() {
    if (window.CremaApp && typeof window.CremaApp.getBatteryLevel === 'function') {
      try {
        var lvl = window.CremaApp.getBatteryLevel();
        var chg = typeof window.CremaApp.isCharging === 'function' ? window.CremaApp.isCharging() : false;
        if (lvl >= 0) {
          renderBattery(lvl, chg);
        }
      } catch (e) {
        // 브리지 호출 실패 시 무시
      }
      return;
    }
    if (navigator && typeof navigator.getBattery === 'function') {
      navigator.getBattery().then(function (battery) {
        var update = function () {
          renderBattery(battery.level * 100, battery.charging);
        };
        update();
        battery.addEventListener('levelchange', update);
        battery.addEventListener('chargingchange', update);
      });
    }
  }

  /**
   * 상단 새로고침 버튼 이벤트 연결
   */
  function bindRefreshButton() {
    var refreshBtn = document.getElementById('btn-refresh');
    if (refreshBtn) {
      refreshBtn.onclick = function () {
        window.location.reload(true);
      };
    }
  }

  /**
   * 초기 실행
   */
  function init() {
    loadUserMemos();
    initBattery();
    bindRefreshButton();
    bindCalendarButtons();
    bindMemoModal();
    startClockLoop();
    fetchWeather();

    // 30분마다 날씨 갱신
    setInterval(fetchWeather, WEATHER_REFRESH_MS);

    // 10분마다 Render 절전 방지용 초경량 핑
    setInterval(function () {
      pingServerHealth(null, null);
    }, KEEP_ALIVE_MS);

    // 1시간마다 서버 정상 응답 확인 후 안전 전체 새로고침
    setTimeout(safeFullReload, FULL_RELOAD_MS);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    init();
  } else {
    window.onload = init;
  }
})();
