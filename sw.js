/* 에어 하키 오프라인 캐시 서비스 워커
   - index.html, 아이콘, PeerJS 스크립트를 캐시해 인터넷 없이도 1인용·2인용을 실행한다.
   - index.html을 수정해 배포하면 온라인일 때 자동으로 새 버전을 받아 캐시를 갱신한다. */
const CACHE_NAME = 'air-hockey-v1';
const CORE_FILES = ['./', './index.html', './air-hockey-icon.png'];
const PEER_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // 파일 하나가 없어도(예: 아이콘) 설치 전체가 실패하지 않도록 개별 처리
      await Promise.all(CORE_FILES.map((url) => cache.add(url).catch(() => {})));
      try {
        let res;
        try {
          res = await fetch(PEER_URL, { mode: 'cors' });
        } catch (err) {
          res = await fetch(PEER_URL, { mode: 'no-cors' });
        }
        if (res && (res.ok || res.type === 'opaque')) {
          await cache.put(PEER_URL, res);
        }
      } catch (err) {}
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// 같은 출처 파일: 네트워크 우선, 실패하거나 3초 넘게 걸리면 캐시
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const url = new URL(request.url);
  const cacheKey = url.origin + url.pathname; // ?room=1234 같은 쿼리는 무시
  try {
    const res = await fetchWithTimeout(request, NETWORK_TIMEOUT_MS);
    if (res && res.ok) {
      cache.put(cacheKey, res.clone()).catch(() => {});
    }
    return res;
  } catch (err) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const page = (await cache.match('./index.html')) || (await cache.match('./'));
      if (page) return page;
    }
    throw err;
  }
}

// PeerJS 스크립트: 캐시 우선
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(PEER_URL);
  if (cached) return cached;
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) {
    cache.put(PEER_URL, res.clone()).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.href === PEER_URL) {
    event.respondWith(cacheFirst(request));
    return;
  }
  // PeerJS 신호 서버 등 다른 출처 요청은 건드리지 않는다
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(request));
});
