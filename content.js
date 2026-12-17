(() => {
  "use strict";

  // ── 설정 ─────────────────────────────────────────────
  // 광고 건너뛰기를 끄려면 치지직 페이지 콘솔에서:
  //   localStorage.setItem("fullcheese.adblock", "off")
  const AD_ON = (() => { try { return localStorage.getItem("fullcheese.adblock") !== "off"; } catch { return true; } })();

  const P = HTMLMediaElement.prototype;
  // 플레이어가 광고 영상에 자체 setter 를 덮어씌우므로 원래 setter 를 직접 쓴다
  const native = name => Object.getOwnPropertyDescriptor(P, name);
  const setMuted = native("muted").set;
  const setRate = native("playbackRate").set;

  const AD_WRAP = '#preAdPlayerWrapper, [id$="AdPlayerWrapper"]';
  const isVisible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const adWrap = () => [...document.querySelectorAll(AD_WRAP)].find(isVisible) || null;
  const layer = () => document.fullscreenElement || document.body;

  // ── 1. 최고 화질 ─────────────────────────────────────
  let list = null, listPath = null;
  const from = Array.from;
  const isTracks = a => a && typeof a === "object" && a.length > 0 && a[0] &&
    typeof a[0].label === "string" && typeof a[0].width === "number" && typeof a[0].selected === "boolean";
  Array.from = function (src, ...rest) {
    // 플레이어의 원본 트랙 목록(배열이 아닌 TrackList)을 잡는다. 채널을 옮기면 새 목록으로 바꾼다
    if ((src !== list && !Array.isArray(src) && isTracks(src)) || (!list && isTracks(src))) {
      list = src; listPath = location.pathname;
    }
    return from.call(this, src, ...rest);
  };

  const isP2P = t => t.kind === "p2p" || t.kind === "low-latency-p2p";
  const isLL = t => t.kind === "low-latency" || t.kind === "low-latency-p2p";
  const side = t => Math.min(t.width, t.height);

  const mainVideo = () => {
    const v = document.querySelector("video.webplayer-internal-video");
    if (v) return v;
    return [...document.querySelectorAll("video")].find(v => !v.closest(AD_WRAP) && v.videoHeight > 0) || null;
  };

  // ── 알약 알림 ───────────────────────────────────────
  const pill = (text, ms = 3500) => {
    const el = document.createElement("div");
    el.textContent = text;
    el.setAttribute("data-fullcheese", "pill");
    el.style.cssText = "position:fixed;top:20px;left:50%;z-index:2147483647;" +
      "transform:translate(-50%,-12px);opacity:0;transition:opacity .3s,transform .3s;" +
      "padding:9px 18px;border-radius:999px;background:rgba(20,20,20,.88);color:#fff;" +
      "font:600 14px/1.2 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);" +
      "border:1px solid #00ffa3;pointer-events:none;white-space:nowrap";
    layer().appendChild(el);
    // 두 프레임 뒤에 띄워야 transition 이 확실히 걸린다
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "translate(-50%,0)"; }));
    setTimeout(() => {
      el.style.opacity = "0"; el.style.transform = "translate(-50%,-12px)";
      setTimeout(() => el.remove(), 350);
    }, ms);
  };

  let session = null, left = 0, pillDue = false;
  const adSrcs = new Set();
  const sessionKey = () => location.pathname;

  setInterval(() => {
    if (!list || !list.length) return;
    const tracks = from(list);
    const key = sessionKey();
    if (listPath !== key) return; // 채널을 옮긴 뒤 새 목록을 아직 못 잡았다
    if (key !== session) { session = key; left = 15; pillDue = true; }
    if (left > 0) {
      left--;
      const ok = tracks.filter(t => !isP2P(t) && t.label !== "ABR" && side(t) > 0);
      if (ok.length) {
        const best = ok.reduce((a, b) =>
          side(b) !== side(a) ? (side(b) > side(a) ? b : a) : (isLL(b) && !isLL(a) ? b : a));
        const cur = tracks.find(t => t.selected);
        if (!cur || side(cur) < side(best)) best.selected = true;
      }
    }
    // 알약은 실제로 방송 화면이 나오고, 탭이 보이고, 광고가 끝났을 때 띄운다
    if (pillDue && document.body && document.visibilityState === "visible" && !adWrap()) {
      const v = mainVideo();
      if (v && !v.paused && v.videoHeight > 0) {
        pillDue = false;
        const extra = adSrcs.size ? ` · 광고 ${adSrcs.size}개 건너뜀` : "";
        adSrcs.clear();
        pill(`🧀 ${Math.min(v.videoWidth, v.videoHeight)}p로 재생 중${extra}`);
      }
    }
  }, 1000);

  // 채널을 옮기면 목록을 다시 잡도록 비운다
  const resetOnNav = () => { if (sessionKey() !== listPath) list = null; };
  for (const m of ["pushState", "replaceState"]) {
    const o = history[m];
    history[m] = function () { const r = o.apply(this, arguments); setTimeout(resetOnNav, 0); return r; };
  }
  addEventListener("popstate", () => setTimeout(resetOnNav, 0));

  // ── 2. 광고 ─────────────────────────────────────────
  if (!AD_ON) return;

  // 페이지 배너 광고 (영상 아래·오른쪽 네이버 광고 칸)
  const css = `
    #live_end_banner, #live_rs_banner, [id^="live_end_banner"], [id^="live_rs_banner"],
    div:has(> #live_end_banner), div:has(> #live_rs_banner) { display: none !important; }
  `;
  const addStyle = () => {
    const s = document.createElement("style");
    s.setAttribute("data-fullcheese", "style");
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  };
  if (document.documentElement) addStyle(); else addEventListener("DOMContentLoaded", addStyle, { once: true });

  // 영상 광고: 소리 끄고, 빨리 돌리고, SKIP 이 열리면 바로 누른다. 그동안 광고 화면은 가린다
  let cover = null;
  const showCover = wrap => {
    const r = wrap.getBoundingClientRect();
    if (!cover) {
      cover = document.createElement("div");
      cover.setAttribute("data-fullcheese", "cover");
      cover.style.cssText = "position:fixed;z-index:2147483646;background:#000;color:#9fffd9;" +
        "display:flex;align-items:center;justify-content:center;pointer-events:none;" +
        "font:600 15px/1.4 system-ui,sans-serif;letter-spacing:.2px";
      cover.textContent = "🧀 광고 건너뛰는 중…";
    }
    if (cover.parentNode !== layer()) layer().appendChild(cover);
    Object.assign(cover.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  };
  const hideCover = () => { if (cover) cover.remove(); };

  setInterval(() => {
    const wrap = adWrap();
    if (!wrap) { hideCover(); return; }
    let playing = false;
    for (const v of wrap.querySelectorAll("video")) {
      if (!v.currentSrc) continue;
      playing = true;
      adSrcs.add(v.currentSrc);
      try { setMuted.call(v, true); } catch {}
      try { if (!v.paused) setRate.call(v, 16); } catch {}
    }
    const btn = wrap.querySelector('button[data-role="skipBtn"]:not(.hide), button.btn_skip:not(.hide)');
    if (btn && isVisible(btn)) btn.click();
    if (playing) showCover(wrap); else hideCover();
  }, 250);
})();
