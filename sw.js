/* 선데이프리다이빙 PWA — Service Worker (v1.8.1)
   · 페이지 이동(index.html) 은 항상 네트워크 우선 — 새 버전이 바로 반영되도록
   · ?v= 가 붙은 버전 관리 에셋(.js · .css)은 캐시 우선 — 재실행·재방문이 즉시 뜨도록
   · 그 밖의 파일은 캐시 우선 + 뒤에서 조용히 갱신
   · 오프라인일 때만 캐시로 대체

   v1.8.1 — 버전을 이 파일의 VERSION 한 곳에서만 관리한다.
   · APP_SHELL 의 ?v= 주소를 VERSION 으로 만들어, index.html 의 ?v= 만 같이 올리면 항상 맞는다.
     (v1.8.0 까지는 VERSION · APP_SHELL · index.html 이 따로 놀아, index.html 이 요청하지도 않는
      `?v=1.7.24` 주소를 미리 받아 두고 실제 요청은 네트워크로 나가는 일이 있었다)
   · 같은 파일을 '버전 없는 주소'와 '버전 주소'로 두 번 받지 않는다 — 설치 전송량이 절반이 된다.
   · cache.addAll 은 한 파일만 404 여도 전부 버리므로, 파일별로 받아 하나가 빠져도 나머지는 남긴다.
*/
const VERSION = "1.8.15";
const CACHE_NAME = "sunday-freediving-" + VERSION;

// index.html 이 요청하는 주소와 정확히 같은 주소를 미리 받아 둔다 (?v= 가 캐시 키에 들어간다)
function asset(path) { return path + "?v=" + VERSION; }

const APP_SHELL = [
  "./index.html",
  asset("./styles.css"),
  asset("./app.js"),
  asset("./config.js"),
  asset("./manifest.webmanifest"),
  asset("./icons/wordmark-black.png"),   // 인트로 검정 레터링
  "./icons/brand-logo.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
  // v1.7.20 — iOS 시작 화면(splash-*-*.png 8장)은 서비스워커를 거치지 않고
  //  iOS 가 홈 화면 앱을 띄울 때 직접 읽으므로 여기에 넣지 않는다(캐시만 110KB 늘어난다).
];

// 새 서비스워커는 기다리지 않고 바로 활성화합니다.
self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // 파일별로 받아 둔다 — 하나가 없어도 나머지 셸은 캐시에 남는다.
      return Promise.all(APP_SHELL.map(function (url) {
        return cache.add(url).catch(function () { return null; });
      }));
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME && key.indexOf("sunday-freediving-") === 0) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

// 버전 관리 에셋 (?v= 가 붙은 .js · .css) — 내용이 바뀌면 주소도 바뀌므로 캐시 우선이 안전합니다.
function isVersionedAsset(url) {
  return url.searchParams.has("v") && /\.(js|css)$/i.test(url.pathname);
}

// 페이지 이동 · HTML — 네트워크 우선
function isNetworkFirst(request, url) {
  if (request.mode === "navigate") return true;
  if (url.pathname.endsWith("/")) return true;
  if (isVersionedAsset(url)) return false;
  return /\.(html|js|css|webmanifest)$/i.test(url.pathname);
}

function putInCache(request, response) {
  if (!response || response.status !== 200) return;
  const copy = response.clone();
  caches.open(CACHE_NAME).then(function (cache) {
    cache.put(request, copy).catch(function () { /* ignore */ });
  });
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Supabase, CDN 등 외부 요청은 서비스워커가 가로채지 않습니다.
  if (url.origin !== self.location.origin) return;

  // 1) ?v= 가 붙은 버전 관리 에셋 → 캐시 우선 (있으면 즉시 응답, 없으면 받아서 저장)
  if (isVersionedAsset(url)) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (response) {
          putInCache(request, response);
          return response;
        });
      })
    );
    return;
  }

  // 2) 페이지 이동 · HTML · JS · CSS → 네트워크 우선 (캐시를 거치지 않고 새로 받아옴)
  if (isNetworkFirst(request, url)) {
    event.respondWith(
      fetch(request, { cache: "no-store" }).then(function (response) {
        putInCache(request, response);
        if (request.mode === "navigate") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put("./index.html", copy).catch(function () { /* ignore */ });
          }).catch(function () { /* ignore */ });
        }
        return response;
      }).catch(function () {
        return caches.match(request).then(function (cached) {
          if (cached) return cached;
          return caches.match("./index.html").then(function (shell) {
            return shell || caches.match("./");
          });
        });
      })
    );
    return;
  }

  // 3) 아이콘 · 이미지 등 나머지 파일 → 캐시 우선 + 뒤에서 조용히 갱신
  event.respondWith(
    caches.match(request).then(function (cached) {
      const network = fetch(request).then(function (response) {
        putInCache(request, response);
        return response;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});

// 페이지에서 새 버전으로 바로 전환을 요청할 때
self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
