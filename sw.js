/* CineFlow Prep — service worker.
   Задача: приложение должно открываться и работать без интернета.
   Сам код (React, Firebase SDK, Tailwind и т.д.) грузится с CDN,
   поэтому без кэша офлайн не открылась бы даже пустая страница.

   ВАЖНО: запросы самого Firestore/Auth здесь НЕ трогаются — у них
   свой офлайн-механизм (IndexedDB + очередь правок). Если их
   перехватывать или кэшировать, живая синхронизация сломается. */

const VERSION = 'cineflow-v20';
const APP_CACHE = VERSION + '-app';
const LIB_CACHE = VERSION + '-lib';
const FONT_CACHE = VERSION + '-font';

// Оболочка приложения (относительные пути — работает и на localhost,
// и в подпапке вида /cineflow/ на GitHub Pages)
const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

// Библиотеки с CDN. Ссылки версионные и неизменяемые, поэтому кэшируем
// их «навсегда» и отдаём из кэша не спрашивая сеть.
const LIBS = [
  // Версии закреплены: «последняя» с CDN однажды приехала бы новой
  // мажорной и молча сломала бы приложение у всех, кто откроет его впервые.
  'https://cdn.tailwindcss.com/3.4.17',
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js',
  'https://unpkg.com/@babel/standalone@7.29.9/babel.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  // Чтение PDF: сама библиотека и её рабочий поток. Обе грузятся только
  // по надобности, но в кэше нужны — PDF бросают на доску и на площадке,
  // где связи нет.
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  // Сборщик PDF для печати в установленном приложении: там лист отдаётся
  // готовым PDF, и печатают отчёт как раз на площадке, без связи.
  'https://cdn.jsdelivr.net/npm/html2canvas-pro@1.6.7/dist/html2canvas-pro.min.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore-compat.js'
];

// Доска на Excalidraw (пробная) — свой готовый файл рядом с приложением,
// а не CDN: собран один раз скриптом vendor/excalidraw/build.mjs.
// Имя несёт версию, поэтому отдаём из кэша не спрашивая сеть, как LIBS.
// Шрифты доски докачиваются по требованию и ложатся в кэш сами (ниже,
// «всё остальное»): их девять семейств, а нужны обычно два.
const VENDOR = [
  // Гибридная доска CineBoard (DOM Display P3 + SVG perfect-freehand + шнуры)
  './vendor/cineboard/cineboard-1.0.1.min.js',
  './vendor/cineboard/cineboard-1.0.1.css',
  // Живой редактор заметок — тоже готовым файлом (vendor/tiptap/build.mjs).
  './vendor/tiptap/tiptap-3.33.0.min.js'
];

// Хосты, которые нельзя перехватывать (живой трафик Firebase)
const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'generativelanguage.googleapis.com', // запросы к Gemini тоже мимо кэша
  'polza.ai',
  'api.deepseek.com'
];

// Библиотеки, которые страница грузит с атрибутом crossorigin (mode: 'cors').
// Для них НЕЛЬЗЯ сохранять непрозрачный (opaque) ответ от no-cors:
// браузер отвергает opaque-ответ на CORS-запрос, и React не загружается.
const CORS_REQUIRED = [
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js'
];

// Кладём по одному: если какой-то CDN недоступен в момент установки,
// это не должно валить всю установку (в отличие от cache.addAll).
async function cacheAllSettled(cacheName, urls) {
  const cache = await caches.open(cacheName);
  await Promise.allSettled(urls.map(async url => {
    try {
      const res = await fetch(url, { cache: 'reload' });
      if (res && res.ok) { await cache.put(url, res); return; }
    } catch (e) { /* ниже пробуем no-cors, если допустимо */ }
    // Для тегов <script crossorigin> opaque-ответ несовместим с CORS-запросом —
    // не кладём его в кэш, доберём нормальный CORS-ответ при работе.
    if (CORS_REQUIRED.includes(url)) return;
    // Часть CDN (например cdn.tailwindcss.com) не отдаёт CORS-заголовки,
    // и обычный запрос отклоняется. Для тегов <script> без crossorigin
    // непрозрачного (opaque) ответа достаточно.
    try {
      const res = await fetch(new Request(url, { mode: 'no-cors', cache: 'reload' }));
      if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res);
    } catch (e) { /* пропускаем — доберём во время работы */ }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await cacheAllSettled(APP_CACHE, APP_SHELL);
    await cacheAllSettled(LIB_CACHE, LIBS);
    await cacheAllSettled(LIB_CACHE, VENDOR);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Собранное приложение лежит в отдельном кэше и к версиям не привязано:
  // его ключ — хэш исходника, устаревшее там подчищается само. Снести его
  // вместе со старыми версиями значило бы заставлять Babel переводить
  // десять тысяч строк заново после каждого обновления.
  await Promise.all(keys.filter(k => !k.startsWith(VERSION) && k !== 'cf-app-build')
                        .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Позволяет странице попросить обновиться немедленно
self.addEventListener('message', event => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

// Сколько ждём сеть, прежде чем открыть приложение из копии на устройстве.
// Целиком, вместе с телом: заголовки приходят быстро и на плохой связи,
// а два мегабайта страницы после них могут ехать десятки секунд.
const NET_WAIT = 3000;

async function pageFirstNet(event, req, isApp) {
  const cache = await caches.open(APP_CACHE);
  const cached = isApp ? ((await cache.match('./index.html')) || (await cache.match('./')))
                       : await cache.match(req);
  const net = fetch(req.url, { cache: 'no-cache' }).then(async res => {
    // Перенаправленный ответ в кэш не кладём: это чужая страница (вход
    // в Wi-Fi гостиницы и т.п.), и офлайн вместо приложения открылась бы она.
    if (isApp && res.ok && !res.redirected) await cache.put('./index.html', res.clone());
    return res;
  });
  if (!cached) return net.catch(() => Response.error());
  // Сеть дописывает свежую страницу в кэш и после того, как мы ответили
  // копией: иначе браузер вправе усыпить service worker на полпути.
  event.waitUntil(net.catch(() => {}));
  if (self.navigator && self.navigator.onLine === false) return cached;
  const res = await Promise.race([
    net.catch(() => null),
    new Promise(r => setTimeout(() => r(null), NET_WAIT))
  ]);
  return res && res.ok ? res : cached;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // ВИДЕО И ЗВУК ИДУТ МИМО КЭША. Плеер ходит частичными запросами
  // (заголовок Range), а caches.match заголовок Range не различает и
  // отдал бы на такой запрос ПОЛНЫЙ ответ из кэша — Safari на iPad
  // такое видео не играет вовсе, Chrome на столе разработчика прощает,
  // и на стенде беды не видно. Вдобавок ответ на весь ролик (сотни МБ)
  // лёг бы в APP_CACHE, а частичный ответ 206 cache.put отвергает
  // с ошибкой. Поэтому без respondWith: браузер сам сходит в сеть.
  if (req.headers.has('range') || req.destination === 'video' || req.destination === 'audio') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (BYPASS_HOSTS.some(h => url.hostname.endsWith(h))) return;

  // Папка /game/ — отдельное приложение («Капелла») со своим service
  // worker'ом. Не трогаем её вовсе: иначе навигация на игру подменит
  // в кэше './index.html' CineFlow на страницу игры.
  if (url.origin === self.location.origin && url.pathname.includes('/game/')) return;

  // Сама страница: сначала сеть (чтобы приезжали обновления), но НЕ ДОЛЬШЕ
  // NET_WAIT — дальше открываем копию с устройства, а сеть дописывает свежую
  // в кэш к следующему запуску. Раньше предела не было, и это было главной
  // причиной «без интернета долго открывается»: на площадке связь чаще
  // не ОТСУТСТВУЕТ, а МОЛЧИТ (одна палка, Wi-Fi без интернета), и запрос
  // висит минуту и больше. Замер: сеть молчит — приложение не открылось
  // за 90 с; медленная связь — 11,4 с. Совсем без сети отказ приходит сразу,
  // поэтому там было быстро, и беду на стенде не видно.
  //
  // cache:'no-cache', а НЕ 'reload': это условный запрос — без правок сервер
  // отвечает 304 и страница (2 МБ) берётся из кэша браузера, а не качается
  // заново на каждом запуске. Устаревшей она при этом не бывает: проверка
  // у сервера идёт всегда.
  //
  // ВАЖНО: под именем './index.html' кэшируется ТОЛЬКО сама страница
  // приложения. Раньше туда попадала любая открытая страница из этой
  // папки — и офлайн вместо приложения показывалось то, что человек
  // открыл последним (инструкция, пробная версия, что угодно).
  // Ошибок при этом не было: страница просто оказывалась не та.
  if (req.mode === 'navigate') {
    const appRoot = new URL('./', self.location).pathname;
    const isApp = url.origin === self.location.origin
               && (url.pathname === appRoot || url.pathname === appRoot + 'index.html');
    event.respondWith(pageFirstNet(event, req, isApp));
    return;
  }

  // index.html, запрошенный не как навигация (например проверка обновления):
  // так же. Сверяем ПОЛНЫЙ путь, а не окончание: «любой index.html» затянул
  // бы сюда страницы из соседних папок — та же ловушка, что и у навигации.
  if (url.origin === self.location.origin
      && url.pathname === new URL('./index.html', self.location).pathname) {
    event.respondWith(pageFirstNet(event, req, true));
    return;
  }

  // Шрифты: отдаём из кэша сразу, в фоне обновляем.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const hit = await cache.match(req);
      const network = fetch(req).then(res => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return hit || (await network) || Response.error();
    })());
    return;
  }

  // Библиотеки и всё остальное: кэш вперёд, иначе сеть (и запоминаем).
  event.respondWith((async () => {
    const hit = await caches.match(req);
    // Непрозрачный (opaque) ответ из no-cors нельзя отдавать на CORS-запрос
    // (например <script crossorigin> для React) — браузер отвергнет его
    // сетевой ошибкой. Пропускаем такой кэш и докачиваем из сети.
    if (hit && !(hit.type === 'opaque' && req.mode !== 'no-cors')) return hit;
    try {
      const res = await fetch(req);
      if (res && (res.ok || (res.type === 'opaque' && req.mode === 'no-cors'))) {
        const isLib = LIBS.some(l => req.url.startsWith(l.split('?')[0]));
        const cache = await caches.open(isLib ? LIB_CACHE : APP_CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (e) {
      return Response.error();
    }
  })());
});
