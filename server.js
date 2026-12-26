const express = require('express');
const path = require('path');
const os = require('os');
const { getMonthCalendarMeta } = require('./calendar-data');

// ==========================================
// [사용자 설정] 위치, 디데이 및 서버 설정
// ==========================================
const PORT = Number(process.env.PORT) || 3000;
const LOCATION_NAME = process.env.LOCATION_NAME || '대전광역시 신탄진동';
const LATITUDE = Number(process.env.LATITUDE) || 36.4496;
const LONGITUDE = Number(process.env.LONGITUDE) || 127.4310;
const TIMEZONE = process.env.TIMEZONE || 'Asia/Seoul';
const CACHE_DURATION_MS = 30 * 60 * 1000; // 30분 캐시

// [아기 D-Day 설정] 출산 후 name, targetDate, mode('born')만 바꾸면 자동 전환됩니다.
const DDAY_CONFIG = {
  enabled: true,
  name: '복떡이',
  showHeart: true,
  targetDate: '2027-01-01', // YYYY-MM-DD (2026-12-26 기준 D-06)
  mode: 'countdown'         // 'countdown'(출산 전) 또는 'born'(출산 후)
};

const app = express();

// 메모리 캐시 저장소
let weatherCache = {
  data: null,
  fetchedAt: 0
};

/**
 * WMO 날씨 코드를 한국어 상태와 아이콘 키로 변환
 */
function interpretWeatherCode(code) {
  if (code === 0) return { label: '맑음', icon: 'sunny' };
  if (code === 1 || code === 2) return { label: '구름 조금', icon: 'partly-cloudy' };
  if (code === 3) return { label: '흐림', icon: 'cloudy' };
  if (code === 45 || code === 48) return { label: '안개', icon: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: '비', icon: 'rain' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { label: '눈', icon: 'snow' };
  }
  if (code >= 95 && code <= 99) {
    return { label: '뇌우', icon: 'thunder' };
  }
  return { label: '흐림', icon: 'cloudy' };
}

/**
 * 한국 환경부 기준 미세먼지(PM10) 등급 판정
 * 0~30: 좋음, 31~80: 보통, 81~150: 나쁨, 151~: 매우나쁨
 */
function getPm10Grade(value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return { value: null, grade: '정보없음', isBad: false };
  }
  const rounded = Math.round(value);
  if (rounded <= 30) return { value: rounded, grade: '좋음', isBad: false };
  if (rounded <= 80) return { value: rounded, grade: '보통', isBad: false };
  if (rounded <= 150) return { value: rounded, grade: '나쁨', isBad: true };
  return { value: rounded, grade: '매우나쁨', isBad: true };
}

/**
 * 한국 환경부 기준 초미세먼지(PM2.5) 등급 판정
 * 0~15: 좋음, 16~35: 보통, 36~75: 나쁨, 76~: 매우나쁨
 */
function getPm25Grade(value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return { value: null, grade: '정보없음', isBad: false };
  }
  const rounded = Math.round(value);
  if (rounded <= 15) return { value: rounded, grade: '좋음', isBad: false };
  if (rounded <= 35) return { value: rounded, grade: '보통', isBad: false };
  if (rounded <= 75) return { value: rounded, grade: '나쁨', isBad: true };
  return { value: rounded, grade: '매우나쁨', isBad: true };
}

/**
 * Open-Meteo Weather API & Air Quality API 호출 및 데이터 정리
 */
async function fetchWeatherFromOpenMeteo() {
  const weatherUrl =
    'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + encodeURIComponent(LATITUDE) +
    '&longitude=' + encodeURIComponent(LONGITUDE) +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    '&timezone=' + encodeURIComponent(TIMEZONE) +
    '&forecast_days=7';

  const airUrl =
    'https://air-quality-api.open-meteo.com/v1/air-quality' +
    '?latitude=' + encodeURIComponent(LATITUDE) +
    '&longitude=' + encodeURIComponent(LONGITUDE) +
    '&current=pm10,pm2_5' +
    '&timezone=' + encodeURIComponent(TIMEZONE);

  const [weatherRes, airRes] = await Promise.all([
    fetch(weatherUrl),
    fetch(airUrl)
  ]);

  if (!weatherRes.ok) {
    throw new Error('Weather API 요청 실패: HTTP ' + weatherRes.status);
  }
  if (!airRes.ok) {
    throw new Error('Air Quality API 요청 실패: HTTP ' + airRes.status);
  }

  const weatherJson = await weatherRes.json();
  const airJson = await airRes.json();

  const currentCode = weatherJson.current ? weatherJson.current.weather_code : 3;
  const currentInfo = interpretWeatherCode(currentCode);

  const dailyTimes = (weatherJson.daily && weatherJson.daily.time) || [];
  const dailyCodes = (weatherJson.daily && weatherJson.daily.weather_code) || [];
  const dailyMax = (weatherJson.daily && weatherJson.daily.temperature_2m_max) || [];
  const dailyMin = (weatherJson.daily && weatherJson.daily.temperature_2m_min) || [];
  const dailyRainProb = (weatherJson.daily && weatherJson.daily.precipitation_probability_max) || [];

  const weekly = [];
  for (let i = 0; i < dailyTimes.length; i++) {
    const info = interpretWeatherCode(dailyCodes[i]);
    weekly.push({
      date: dailyTimes[i],
      icon: info.icon,
      label: info.label,
      maxTemp: dailyMax[i] !== undefined && dailyMax[i] !== null ? Math.round(dailyMax[i]) : null,
      minTemp: dailyMin[i] !== undefined && dailyMin[i] !== null ? Math.round(dailyMin[i]) : null,
      rainProb: dailyRainProb[i] !== undefined && dailyRainProb[i] !== null ? Math.round(dailyRainProb[i]) : null
    });
  }

  const todayMax = weekly.length > 0 ? weekly[0].maxTemp : null;
  const todayMin = weekly.length > 0 ? weekly[0].minTemp : null;
  const todayRainProb = weekly.length > 0 ? weekly[0].rainProb : null;

  const pm10Raw = airJson.current ? airJson.current.pm10 : null;
  const pm25Raw = airJson.current ? airJson.current.pm2_5 : null;

  return {
    location: LOCATION_NAME,
    dday: DDAY_CONFIG,
    updatedAt: new Date().toISOString(),
    current: {
      temp: weatherJson.current ? Math.round(weatherJson.current.temperature_2m) : null,
      feelsLike: weatherJson.current ? Math.round(weatherJson.current.apparent_temperature) : null,
      humidity: weatherJson.current ? Math.round(weatherJson.current.relative_humidity_2m) : null,
      rainProb: todayRainProb,
      label: currentInfo.label,
      icon: currentInfo.icon,
      minTemp: todayMin,
      maxTemp: todayMax
    },
    air: {
      pm10: getPm10Grade(pm10Raw),
      pm25: getPm25Grade(pm25Raw)
    },
    weekly: weekly
  };
}

/**
 * 15분 캐시 적용 날씨 조회
 */
async function getCachedWeather() {
  const now = Date.now();
  const isCacheValid = weatherCache.data && (now - weatherCache.fetchedAt < CACHE_DURATION_MS);

  if (isCacheValid) {
    return weatherCache.data;
  }

  try {
    const freshData = await fetchWeatherFromOpenMeteo();
    weatherCache = {
      data: freshData,
      fetchedAt: now
    };
    return freshData;
  } catch (err) {
    console.error('[날씨 API 오류]', err.message);
    if (weatherCache.data) {
      return weatherCache.data;
    }
    throw err;
  }
}

// 정적 파일(HTML, CSS, JS) 제공
app.use(express.static(path.join(__dirname, 'public')));

// 날씨 + 미세먼지 + D-Day 설정 JSON API
app.get('/api/weather', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  try {
    const data = await getCachedWeather();
    res.json(data);
  } catch (err) {
    res.status(502).json({
      error: '날씨 정보를 불러오지 못했습니다.',
      detail: err.message
    });
  }
});

// 달력 메타 정보(공휴일, 24절기, 음력 매월 1일) JSON API
app.get('/api/calendar', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const now = new Date();
  const year = parseInt(req.query.year, 10) || now.getFullYear();
  const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);

  if (month < 1 || month > 12 || year < 1900 || year > 2100) {
    return res.status(400).json({ error: '유효하지 않은 연/월입니다.' });
  }

  try {
    const meta = getMonthCalendarMeta(year, month);
    res.json(meta);
  } catch (err) {
    console.error('[달력 계산 오류]', err.message);
    res.status(500).json({ error: '달력 정보를 계산하지 못했습니다.' });
  }
});

// 클라우드 배포용 상태 확인(Health Check) 엔드포인트
app.get('/health', (req, res) => {
  res.json({ ok: true, location: LOCATION_NAME });
});

/**
 * 같은 Wi-Fi 네트워크에서 접속할 수 있는 로컬 IPv4 주소 목록 조회
 */
function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  Object.keys(interfaces).forEach((name) => {
    const ifaceList = interfaces[name] || [];
    ifaceList.forEach((iface) => {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    });
  });

  return addresses;
}

app.listen(PORT, '0.0.0.0', () => {
  const localIps = getLocalIPv4Addresses();
  console.log('===============================================');
  console.log('  크레마 그랑데 탁상 현황판 서버가 시작되었습니다');
  console.log('===============================================');
  console.log('  위치 설정   : ' + LOCATION_NAME + ' (' + LATITUDE + ', ' + LONGITUDE + ')');
  console.log('  디데이 설정 : ' + DDAY_CONFIG.name + ' (' + DDAY_CONFIG.targetDate + ')');
  console.log('  PC 확인용   : http://localhost:' + PORT);
  if (localIps.length > 0) {
    localIps.forEach((ip) => {
      console.log('  크레마 접속 : http://' + ip + ':' + PORT);
    });
  } else {
    console.log('  크레마 접속 : 같은 Wi-Fi의 로컬 IP를 찾을 수 없습니다.');
  }
  console.log('===============================================');
});
