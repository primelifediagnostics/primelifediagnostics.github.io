/* =============================================================
   FESTIVE OFFER BANNER
   Free home blood testing across South Yorkshire at no extra cost.
   To switch the offer off after the festive period, either delete the
   <script src="/festive-offer.js"> lines from the pages or set
   OFFER_ON to false below.
============================================================= */
(function () {
    var OFFER_ON = true;
    var BOOK_URL = "/appointment.html?mode=festive";
    if (!OFFER_ON) return;

    var css = ""
        + ".pld-festive{position:fixed;top:0;left:0;right:0;z-index:9999;"
        + "background:linear-gradient(90deg,#7f1d1d 0%,#b91c1c 50%,#7f1d1d 100%);"
        + "color:#fff;border-bottom:3px solid #f5c542;box-shadow:0 4px 14px rgba(0,0,0,.18);"
        + "font-family:Arial,Helvetica,sans-serif}"
        + ".pld-festive-inner{max-width:1280px;margin:0 auto;padding:10px 46px 10px 16px;display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;text-align:center}"
        + ".pld-festive-tag{background:#f5c542;color:#7f1d1d;font-weight:800;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;border-radius:999px;padding:4px 11px;white-space:nowrap}"
        + ".pld-festive-text{font-size:15px;line-height:1.35}"
        + ".pld-festive-text b{color:#ffe08a}"
        + ".pld-festive-cta{background:#fff;color:#7f1d1d;font-weight:700;font-size:14px;border-radius:999px;padding:7px 16px;text-decoration:none;white-space:nowrap;transition:transform .2s ease}"
        + ".pld-festive-cta:hover{transform:translateY(-1px)}"
        + ".pld-festive-close{position:absolute;right:10px;top:50%;transform:translateY(-50%);background:transparent;border:0;color:#fff;opacity:.8;font-size:22px;line-height:1;cursor:pointer;padding:4px 8px}"
        + ".pld-festive-close:hover{opacity:1}"
        + ".pld-festive-short{display:none}"
        + ".pld-festive-link{position:absolute;inset:0;z-index:1}"
        + ".pld-festive-inner{position:relative}.pld-festive-cta,.pld-festive-close{position:relative;z-index:2}"
        + ".pld-festive-close{position:absolute}"
        + ".pld-festive-arrow{display:none;font-weight:700;color:#ffe08a;white-space:nowrap}"
        + "@media (max-width:768px){.pld-festive-inner{gap:8px;padding:9px 38px 9px 12px;flex-wrap:nowrap}"
        + ".pld-festive-long,.pld-festive-tag,.pld-festive-cta{display:none}.pld-festive-short{display:inline}.pld-festive-arrow{display:inline}"
        + ".pld-festive-text{font-size:14px}}"
        + ".pld-festive-spacer{display:block;width:100%}"
        + ".hero.pld-has-callout{padding-top:36px;padding-bottom:36px}"
        /* Big hero callout (homepage + Doncaster landing page) */
        + ".pld-festive-hero{display:flex;align-items:center;gap:14px;max-width:600px;margin:0 0 26px;"
        + "background:linear-gradient(135deg,rgba(185,28,28,.95),rgba(127,29,29,.95));border:2px solid #f5c542;"
        + "border-radius:14px;padding:14px 18px;color:#fff;text-decoration:none;box-shadow:0 14px 34px rgba(0,0,0,.30);transition:transform .2s ease}"
        + ".pld-festive-hero:hover{transform:translateY(-2px)}"
        + ".pld-festive-hero-icon{font-size:34px;line-height:1;flex-shrink:0}"
        + ".pld-festive-hero small{display:block;color:#ffe08a;font-weight:800;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:3px}"
        + ".pld-festive-hero strong{display:block;font-size:19px;line-height:1.3}"
        + ".pld-festive-hero span.pld-sub{display:block;font-size:14px;opacity:.92;margin-top:3px}"
        + "@media (max-width:768px){.pld-festive-hero{padding:12px 14px;gap:11px}.pld-festive-hero strong{font-size:16px}.pld-festive-hero-icon{font-size:28px}}";

    function addBar() {
        try { if (sessionStorage.getItem("pldFestiveClosed") === "1") return null; } catch (e) {}

        var bar = document.createElement("div");
        bar.className = "pld-festive";
        bar.setAttribute("role", "region");
        bar.setAttribute("aria-label", "Festive offer");
        bar.innerHTML = ''
            + '<a class="pld-festive-link" href="' + BOOK_URL + '" aria-label="Book a free home visit"></a>'
            + '<div class="pld-festive-inner">'
            + '<span class="pld-festive-tag">🎄 Festive offer</span>'
            + '<span class="pld-festive-text">'
            + '<span class="pld-festive-long"><b>FREE home blood testing</b> across South Yorkshire, at no extra cost this festive period</span>'
            + '<span class="pld-festive-short">🎄 <b>FREE home blood tests</b> across South Yorkshire</span>'
            + '</span>'
            + '<span class="pld-festive-arrow">Book →</span>'
            + '<a class="pld-festive-cta" href="' + BOOK_URL + '">Book a home visit →</a>'
            + '</div>'
            + '<button class="pld-festive-close" type="button" aria-label="Close offer">×</button>';
        document.body.insertBefore(bar, document.body.firstChild);
        return bar;
    }

    function addHeroCallout() {
        var spot = document.querySelector(".hero .hero-content [data-aos]");
        if (!spot) return;
        var a = document.createElement("a");
        a.className = "pld-festive-hero";
        a.href = BOOK_URL;
        a.innerHTML = ''
            + '<span class="pld-festive-hero-icon" aria-hidden="true">🎁</span>'
            + '<span><small>Festive offer</small>'
            + '<strong>FREE home blood testing across South Yorkshire</strong>'
            + '<span class="pld-sub">We come to you at no extra cost this festive period →</span></span>';
        spot.insertBefore(a, spot.firstChild);
        var hero = spot.closest(".hero");
        if (hero && parseFloat(getComputedStyle(hero).paddingTop) < 36) hero.classList.add("pld-has-callout");
    }

    /* Push fixed / sticky top bars (site menus) down below the banner */
    var moved = [];
    var spacer = null;
    function layout(bar) {
        if (!bar || !bar.isConnected) return;
        var h = bar.offsetHeight;
        if (!spacer) {
            spacer = document.createElement("div");
            spacer.className = "pld-festive-spacer";
            spacer.setAttribute("aria-hidden", "true");
            document.body.insertBefore(spacer, bar.nextSibling);
        }
        spacer.style.height = h + "px";

        if (!moved.length) {
            document.querySelectorAll("body *").forEach(function (el) {
                if (el === bar || bar.contains(el)) return;
                var cs = getComputedStyle(el);
                if (cs.position !== "fixed" && cs.position !== "sticky") return;
                if (cs.display === "none") return;
                var top = parseFloat(cs.top);
                if (isNaN(top) || top > 60) return;
                if (el.classList.contains("pld-festive-spacer")) return;
                var r = el.getBoundingClientRect();
                if (r.width < window.innerWidth * 0.8) return;          // only full-width bars
                if (r.height > window.innerHeight * 0.5) return;        // skip full-screen overlays
                moved.push(el);
            });
        }
        moved.forEach(function (el) { el.style.setProperty("top", h + "px", "important"); });
    }

    function init() {
        var style = document.createElement("style");
        style.id = "pld-festive-style";
        style.textContent = css;
        document.head.appendChild(style);

        addHeroCallout();
        var bar = addBar();
        layout(bar);
        window.addEventListener("resize", function () { layout(bar); });
        window.addEventListener("load", function () { layout(bar); });

        if (bar) {
            bar.querySelector(".pld-festive-close").addEventListener("click", function () {
                try { sessionStorage.setItem("pldFestiveClosed", "1"); } catch (e) {}
                bar.remove();
                if (spacer) spacer.remove();
                moved.forEach(function (el) { el.style.removeProperty("top"); });
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
