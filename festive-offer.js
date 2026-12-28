/* =============================================================
   FREE HOME VISIT OFFER BANNER (New Year wording)
   Free home blood testing across South Yorkshire at no extra cost.
   To switch the offer off when the clinic says it has ended, either delete the
   <script src="/festive-offer.js"> lines from the pages or set
   OFFER_ON to false below.
============================================================= */
(function () {
    var OFFER_ON = true;
    var SPARK = "<svg viewBox='0 0 24 24' fill='currentColor' aria-hidden='true' style='width:1em;height:1em;display:inline-block;vertical-align:-.12em'><path d='M10 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 2l.8 2.200L22 5l-2.200.8L19 8l-.8-2.200L16 5l2.200-.8zM19 16l.8 2.200L22 19l-2.200.8L19 22l-.8-2.200L16 19l2.200-.8z'/></svg>";
    var BOOK_URL = "/appointment.html?mode=festive";
    if (!OFFER_ON) return;

    var css = ""
        + ".pld-festive{position:fixed;top:0;left:0;right:0;z-index:9999;"
        + "background:linear-gradient(90deg,#cb9a35 0%,#e3b858 50%,#cb9a35 100%);"
        + "color:#102a43;border-bottom:3px solid #102a43;box-shadow:0 4px 14px rgba(0,0,0,.18);"
        + "font-family:Arial,Helvetica,sans-serif}"
        + ".pld-festive-inner{max-width:1280px;margin:0 auto;padding:10px 46px 10px 16px;display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;text-align:center}"
        + ".pld-festive-tag{background:#102a43;color:#f3d58c;font-weight:800;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;border-radius:999px;padding:4px 11px;white-space:nowrap}"
        + ".pld-festive-text{font-size:16px;line-height:1.35}"
        + ".pld-festive-text b{color:#102a43;font-weight:800}"
        + ".pld-festive-cta{background:#102a43;color:#fff;font-weight:700;font-size:14px;border-radius:999px;padding:7px 16px;text-decoration:none;white-space:nowrap;transition:transform .2s ease}"
        + ".pld-festive-cta:hover{transform:translateY(-1px)}"
        + ".pld-festive-close{position:absolute;right:10px;top:50%;transform:translateY(-50%);background:transparent;border:0;color:#102a43;opacity:.8;font-size:22px;line-height:1;cursor:pointer;padding:4px 8px}"
        + ".pld-festive-close:hover{opacity:1}"
        + ".pld-festive-short{display:none}"
        + ".pld-festive-link{position:absolute;inset:0;z-index:1}"
        + ".pld-festive-inner{position:relative}.pld-festive-cta,.pld-festive-close{position:relative;z-index:2}"
        + ".pld-festive-close{position:absolute}"
        + ".pld-festive-arrow{display:none;font-weight:800;color:#102a43;white-space:nowrap}"
        + "@media (max-width:768px){.pld-festive-inner{gap:8px;padding:9px 38px 9px 12px;flex-wrap:nowrap}"
        + ".pld-festive-long,.pld-festive-tag,.pld-festive-cta{display:none}.pld-festive-short{display:inline}.pld-festive-arrow{display:inline}"
        + ".pld-festive-text{font-size:14px}}"
        + ".pld-festive-spacer{display:block;width:100%}"
        + ".hero.pld-has-callout{padding-top:36px;padding-bottom:36px}"
        /* Big hero callout (homepage + Doncaster landing page) */
        + ".pld-festive-hero{display:flex;align-items:center;gap:14px;max-width:600px;margin:0 0 26px;"
        + "background:linear-gradient(135deg,#cb9a35,#e3b858 50%,#cb9a35);border:2px solid #fff;"
        + "border-radius:14px;padding:14px 18px;color:#102a43;text-decoration:none;box-shadow:0 14px 34px rgba(0,0,0,.30);transition:transform .2s ease}"
        + ".pld-festive-hero:hover{transform:translateY(-2px)}"
        + ".pld-festive-hero-icon{color:#102a43;font-size:34px;line-height:1;flex-shrink:0}"
        + ".pld-festive-hero small{display:block;color:#102a43;font-weight:800;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:3px}"
        + ".pld-festive-hero strong{display:block;font-size:19px;line-height:1.3}"
        + ".pld-festive-hero span.pld-sub{display:block;font-size:14px;margin-top:3px}"
        + "@media (max-width:768px){.pld-festive-hero{padding:12px 14px;gap:11px}.pld-festive-hero strong{font-size:16px}.pld-festive-hero-icon{font-size:28px}}";

    function addBar() {
        try { if (sessionStorage.getItem("pldNewYearClosed") === "1") return null; } catch (e) {}

        var bar = document.createElement("div");
        bar.className = "pld-festive";
        bar.setAttribute("role", "region");
        bar.setAttribute("aria-label", "New Year offer");
        bar.innerHTML = ''
            + '<a class="pld-festive-link" href="' + BOOK_URL + '" aria-label="Book a free home visit"></a>'
            + '<div class="pld-festive-inner">'
            + '<span class="pld-festive-tag">' + SPARK + ' New Year offer</span>'
            + '<span class="pld-festive-text">'
            + '<span class="pld-festive-long"><b>10% off all blood tests</b> nationwide &nbsp;|&nbsp; <b>FREE home visits</b> in South Yorkshire only</span>'
            + '<span class="pld-festive-short">' + SPARK + ' <b>New Year offer:</b> <b>10% off all blood tests.</b> <b>FREE home visits</b> in South Yorkshire only</span>'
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
            + '<span class="pld-festive-hero-icon" aria-hidden="true">' + SPARK + '</span>'
            + '<span><small>New Year offer</small>'
            + '<strong>10% off all blood tests nationwide</strong><strong>FREE home visits in South Yorkshire only</strong>'
            + '<span class="pld-sub">The 10% is already off the prices shown. In South Yorkshire, we also come to you at no extra cost →</span></span>';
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
                try { sessionStorage.setItem("pldNewYearClosed", "1"); } catch (e) {}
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
