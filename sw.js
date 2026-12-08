// 근무일 달력 서비스 워커
// - 화면(index.html)은 network-first: 새로 배포한 내용이 바로 보이고, 오프라인일 때만 캐시로 뜹니다.
// - 아이콘 같은 고정 파일은 cache-first: 한 번 받아 두고 빠르게 씁니다.
const CACHE_NAME = 'workday-calendar-v8-android-backup';
const APP_FILES = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
// 새 버전 알림 기능이 없던 예전 화면들. 이 화면이 떠 있을 때는 배너를 기다릴 수 없어 바로 교체합니다.
const LEGACY_CACHE_NAMES = ['workday-calendar-v4-widget-bridge'];

self.addEventListener('install', event => {
  // 기본은 새 워커를 대기시키고, 화면의 '새로고침' 버튼이 SKIP_WAITING을 보낼 때 교체합니다.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 오프라인 설치 등으로 일부 파일을 못 받아도 설치는 계속합니다.
    await cache.addAll(APP_FILES).catch(() => {});
    const legacy = await caches.keys()
      .then(keys => keys.some(key => LEGACY_CACHE_NAMES.includes(key)))
      .catch(() => false);
    if (legacy) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isCacheable(response) {
  return Boolean(response) && response.status === 200 && response.type !== 'opaque' && response.type !== 'error';
}

async function cachedAppShell(cache, request) {
  return (await cache.match(request)) || (await cache.match('./index.html')) || (await cache.match('./'));
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (isCacheable(response)) {
      cache.put(request, response.clone());
      return response;
    }
    // 서버가 오류를 돌려주면 저장해 둔 화면으로 대신합니다.
    return (await cachedAppShell(cache, request)) || response;
  } catch (error) {
    const cached = await cachedAppShell(cache, request);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // 공휴일 외부 데이터는 요청할 때만 네트워크로 받으며, 앱 화면으로 대체하거나 캐시하지 않습니다.
  if (url.origin !== self.location.origin) return;
  const isAppShell = request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  event.respondWith(isAppShell ? networkFirst(request) : cacheFirst(request));
});
