// 나만의 가계부 Service Worker
const CACHE_NAME = 'gagyebu-hong-v125';  // deploy.py가 자동으로 올림
const RELEASE_NOTES = '동기화 글자를 누르면 클라우드·이 기기 내역 수와 마지막 저장 기기를 보여 주는 점검 창 추가';

// 설치
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['./index.html']))
  );
  // skipWaiting 안 함 — 앱이 "새 버전 있음" 배너 보여준 뒤 사용자가 승인할 때 활성화
});

// 활성화: 이전 캐시 삭제
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// 네트워크 우선 (브라우저 HTTP 캐시도 완전 우회)
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const isLocal = e.request.url.startsWith(self.location.origin);
  e.respondWith(
    fetch(e.request, isLocal ? { cache: 'reload' } : {})
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

// 메시지 핸들러
self.addEventListener('message', (e) => {
  // 앱에서 "지금 새로고침" 눌렀을 때
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  // 앱에서 릴리즈 노트 요청
  if (e.data && e.data.type === 'GET_RELEASE_NOTES') {
    e.ports[0].postMessage({ type: 'RELEASE_NOTES', notes: RELEASE_NOTES });
  }
});
