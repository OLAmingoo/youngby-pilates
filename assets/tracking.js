/*!
 * 영바이필라테스 홈페이지 공통 전환 추적 스크립트
 * GA4 G-F8N5L9X8T6 · Meta Pixel 1733314415043492
 *
 * - 예약/네이버 플레이스 클릭  → GA4 booking_click  / Meta Lead
 * - 전화(tel:) 클릭            → GA4 call_click     / Meta Contact
 * - 카카오톡 링크 클릭          → GA4 kakao_click    / Meta Contact
 * - 스튜디오 둘러보기 클릭       → GA4 studio_tour_click / Meta StudioTour (custom)
 *
 * 공통 파라미터: cta_location, page_path (+ booking 링크는 link_url, 그 외 section은 cta_section)
 * 세션 첫 유입 URL에 utm_source/utm_medium/utm_campaign 이 있으면 sessionStorage에 보관했다가
 * 모든 이벤트에 first_utm_source / first_utm_medium / first_utm_campaign 으로 함께 전송합니다.
 *
 * - 클릭을 가로채지 않습니다(preventDefault / window.open 없음).
 * - 외부로 이동하는 링크도 이벤트가 유실되지 않도록 GA4는 transport_type: 'beacon'(sendBeacon)을 사용합니다.
 */
(function () {
  'use strict';

  var UTM_KEY = 'yb_first_utm';
  var UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign'];

  /* ---------- UTM 보관 (세션 첫 유입 기준) ---------- */
  function readStoredUtm() {
    try {
      var raw = window.sessionStorage.getItem(UTM_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function storeUtm(obj) {
    try {
      window.sessionStorage.setItem(UTM_KEY, JSON.stringify(obj));
    } catch (e) { /* 저장소를 막아둔 브라우저는 무시 */ }
  }

  (function captureFirstUtm() {
    var stored = readStoredUtm();
    if (stored && (stored.source || stored.medium || stored.campaign)) return;

    var search = window.location.search || '';
    if (!search || search.indexOf('utm_') === -1) return;

    var q;
    try {
      q = new URLSearchParams(search);
    } catch (e) {
      return;
    }

    var utm = {
      source: q.get('utm_source') || '',
      medium: q.get('utm_medium') || '',
      campaign: q.get('utm_campaign') || ''
    };
    if (utm.source || utm.medium || utm.campaign) storeUtm(utm);
  })();

  function attachUtm(params) {
    var u = readStoredUtm();
    if (!u) return params;
    if (u.source) params.first_utm_source = u.source;
    if (u.medium) params.first_utm_medium = u.medium;
    if (u.campaign) params.first_utm_campaign = u.campaign;
    return params;
  }

  /* ---------- DOM 도우미 ---------- */
  function closest(el, selector) {
    while (el && el.nodeType === 1) {
      if (el.matches && el.matches(selector)) return el;
      el = el.parentElement;
    }
    return null;
  }

  /* 클릭한 버튼의 위치 추론: hero / sticky / column / footer / section / other */
  function inferLocation(anchor) {
    var explicit = closest(anchor, '[data-cta-location]');
    if (explicit) return explicit.getAttribute('data-cta-location');

    if (closest(anchor, '.sticky-cta')) return 'sticky';
    if (closest(anchor, '.hero')) return 'hero';
    if (closest(anchor, 'footer')) return 'footer';
    if (closest(anchor, '#column, .column-actions, .column-cta-buttons, [class*="column-cta"]')) return 'column';
    if (closest(anchor, 'article, .article, .article-head, .cta-card, .post-nav')) return 'column';
    if (closest(anchor, 'section')) return 'section';
    return 'other';
  }

  function inferSection(anchor) {
    var sec = closest(anchor, 'section[id]');
    if (sec) return sec.id;
    if (closest(anchor, 'header')) return 'header';
    if (closest(anchor, 'nav')) return 'nav';
    return '';
  }

  /* ---------- 클릭 종류 판별 ---------- */
  function classify(anchor) {
    var rawHref = anchor.getAttribute('href');
    var href = rawHref ? rawHref.trim() : '';
    var lower = href.toLowerCase();
    var text = (anchor.textContent || '').replace(/\s+/g, ' ').trim();

    if (!href || lower.indexOf('javascript:') === 0 || lower.indexOf('mailto:') === 0) return null;

    // 같은 페이지 안의 #gallery 이동 또는 '스튜디오 둘러보기' 문구
    if (lower.charAt(0) === '#') {
      if (lower === '#gallery' || text.indexOf('스튜디오 둘러보기') !== -1) return 'studio_tour';
      return null;
    }

    if (lower.indexOf('tel:') === 0) return 'call';

    var abs;
    try {
      abs = new URL(href, window.location.href);
    } catch (e) {
      return null;
    }
    var host = abs.hostname.toLowerCase();

    // 카카오톡 상담 (pf.kakao.com, open.kakao.com 등)
    if (host.indexOf('kakao') !== -1 || lower.indexOf('kakao') !== -1) return 'kakao';

    // 네이버 예약 / 네이버 플레이스
    if (host === 'booking.naver.com' || host.slice(-18) === '.booking.naver.com' ||
        host === 'map.naver.com' || host === 'm.map.naver.com' ||
        host === 'place.naver.com' || host === 'm.place.naver.com') return 'booking';

    // 문구 기반 스튜디오 둘러보기
    if (text.indexOf('스튜디오 둘러보기') !== -1) return 'studio_tour';

    return null;
  }

  /* ---------- 전송 ---------- */
  var EVENT_MAP = {
    booking: { ga: 'booking_click', meta: 'Lead', metaCall: 'track' },
    call: { ga: 'call_click', meta: 'Contact', metaCall: 'track' },
    kakao: { ga: 'kakao_click', meta: 'Contact', metaCall: 'track' },
    studio_tour: { ga: 'studio_tour_click', meta: 'StudioTour', metaCall: 'trackCustom' }
  };

  function send(kind, anchor) {
    var map = EVENT_MAP[kind];
    if (!map) return;

    var location = inferLocation(anchor);
    var params = {
      cta_location: location,
      page_path: window.location.pathname
    };
    if (kind === 'booking') params.link_url = anchor.href;
    if (location === 'section') {
      var section = inferSection(anchor);
      if (section) params.cta_section = section;
    }
    attachUtm(params);

    // GA4 — 외부 이동 시에도 유실되지 않도록 beacon 전송
    if (typeof window.gtag === 'function') {
      var gaParams = {};
      for (var key in params) {
        if (Object.prototype.hasOwnProperty.call(params, key)) gaParams[key] = params[key];
      }
      try {
        if (window.navigator && typeof window.navigator.sendBeacon === 'function') {
          gaParams.transport_type = 'beacon';
        }
      } catch (e) { /* noop */ }
      window.gtag('event', map.ga, gaParams);
    }

    // Meta Pixel
    if (typeof window.fbq === 'function') {
      var metaParams = {
        content_name: location,
        content_category: kind,
        page_path: params.page_path
      };
      if (params.link_url) metaParams.link_url = params.link_url;
      if (params.cta_section) metaParams.cta_section = params.cta_section;
      if (params.first_utm_source) metaParams.first_utm_source = params.first_utm_source;
      if (params.first_utm_medium) metaParams.first_utm_medium = params.first_utm_medium;
      if (params.first_utm_campaign) metaParams.first_utm_campaign = params.first_utm_campaign;
      window.fbq(map.metaCall, map.meta, metaParams);
    }
  }

  /* ---------- 전역 클릭 감지 (캡처 단계 · 이동을 막지 않음) ---------- */
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target && target.nodeType !== 1) target = target.parentElement;
    var anchor = closest(target, 'a[href]');
    if (!anchor) return;
    var kind = classify(anchor);
    if (!kind) return;
    send(kind, anchor);
  }, true);
})();
