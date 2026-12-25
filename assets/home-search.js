/* Homepage test search.
   Reads the tests, markers and prices from the blood tests page itself, so there is no second list to keep up to date. */
(function () {
    const box = document.querySelector(".home-search");
    if (!box) return;
    const PAGE = "bloodtestspanels.html", MAX = 6;
    const input = box.querySelector("input"), panel = box.querySelector(".hs-panel"), list = box.querySelector("ul");
    const more = box.querySelector(".hs-more"), help = box.querySelector(".hs-help"), clear = box.querySelector(".hs-clear"), status = box.querySelector("[aria-live]");
    let cards = null, loading = null, found = [], active = -1;

    function words(term) {
        return term.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    }

    function hits(text, list) {
        const w = words(text);
        return list.every(function (q) {
            return w.some(function (x) { return x.indexOf(q) === 0; });
        });
    }

    function cleanText(card, selector) {
        const el = card.querySelector(selector);
        return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
    }

    function findMatch(card, term) {
        const list = words(term);
        if (!list.length) return null;
        const title = cleanText(card, ".panel-title");
        const category = cleanText(card, ".panel-category");
        if (hits(title, list)) {
            return { score: 0, note: category };
        }
        const markers = (card.dataset.markers || "").split("|").filter(function (m) { return m && hits(m, list); });
        if (markers.length) return { score: 2, note: "Includes " + markers[0] };
        const chips = [].filter.call(card.querySelectorAll(".panel-measures li"), function (li) { return hits(li.textContent, list); });
        if (chips.length) return { score: 2, note: "Includes " + chips[0].textContent };
        if (hits([title, category, card.dataset.alias || "", card.dataset.category || "", cleanText(card, ".panel-description")].join(" "), list)) {
            return { score: 3, note: category };
        }
        return null;
    }

    function load() {
        if (!loading) loading = fetch(PAGE).then(function (r) {
            if (!r.ok) throw new Error("Tests not loaded");
            return r.text();
        }).then(function (text) {
            cards = [].slice.call(new DOMParser().parseFromString(text, "text/html").querySelectorAll(".panel-card"));
            if (document.activeElement === input) render();
        }).catch(function () { loading = null; });
        return loading;
    }

    function close() {
        panel.hidden = true; active = -1;
        input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
    }

    /* Passed privately in this browser tab, not in the web address, so searches about health are not sent to analytics */
    function showAll() {
        try { sessionStorage.setItem("pld_test_search", input.value.trim()); } catch (e) {}
        location.href = PAGE;
    }

    function pick(i) { location.href = found[i].link; }

    function mark(el, text, term) {
        const w = words(term);
        text.split(/([A-Za-z0-9]+)/).forEach(function (part) {
            const q = w.find(function (x) { return part.toLowerCase().indexOf(x) === 0; });
            if (q) { const m = document.createElement("mark"); m.textContent = part.slice(0, q.length); el.append(m, part.slice(q.length)); }
            else el.append(part);
        });
    }

    function setActive(i) {
        active = i;
        [].forEach.call(list.children, function (li, n) { li.setAttribute("aria-selected", String(n === i)); });
        input.setAttribute("aria-activedescendant", "hs" + i);
        list.children[i].scrollIntoView({ block: "nearest" });
    }

    function render() {
        const term = input.value.trim();
        clear.hidden = !input.value;
        if (!words(term).length) { found = []; status.textContent = ""; close(); return; }
        if (!cards) { load(); return; }
        /* Tests named after the search first, then the rest; fuller (higher priced) tests lead each group */
        found = cards.map(function (card, order) {
            const m = findMatch(card, term);
            return m && { name: cleanText(card, ".panel-title"), note: m.note, first: m.score === 0 ? 0 : 1, order: order,
                link: (card.querySelector(".learn-link") || card.querySelector("a") || { getAttribute: function () { return PAGE; } }).getAttribute("href"), priceText: cleanText(card, ".new-price"),
                price: parseFloat(cleanText(card, ".new-price").replace(/[^0-9.]/g, "")) || 0 };
        }).filter(Boolean).sort(function (a, b) { return a.first - b.first || b.price - a.price || a.order - b.order; });
        list.textContent = "";
        found.slice(0, MAX).forEach(function (r, i) {
            const li = document.createElement("li"), left = document.createElement("span"), name = document.createElement("strong"), note = document.createElement("small"), price = document.createElement("b");
            li.id = "hs" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false");
            mark(name, r.name, term); mark(note, r.note, term); price.textContent = r.priceText;
            left.append(name, note); li.append(left, price);
            li.addEventListener("click", function () { pick(i); });
            li.addEventListener("mousemove", function () { if (active !== i) setActive(i); });
            list.append(li);
        });
        list.hidden = !found.length;
        more.hidden = found.length < 2;
        more.textContent = "See all " + found.length + " matching tests";
        help.querySelector("b").textContent = found.length ? "Can't see the test you need?" : "We don't list that test, but we may be able to arrange it.";
        status.textContent = found.length ? found.length + (found.length === 1 ? " test found" : " tests found") : "No matching test";
        panel.hidden = false; active = -1;
        input.setAttribute("aria-expanded", "true"); input.removeAttribute("aria-activedescendant");
    }

    input.addEventListener("focus", function () { load(); render(); });
    input.addEventListener("pointerenter", load);
    input.addEventListener("input", render);
    clear.addEventListener("click", function () { input.value = ""; render(); input.focus(); });
    more.addEventListener("click", showAll);
    input.addEventListener("keydown", function (e) {
        const n = Math.min(found.length, MAX);
        if (e.key === "Escape") return close();
        if (e.key === "Enter" && words(input.value).length) {
            e.preventDefault();
            if (active >= 0) pick(active); else if (found.length === 1) pick(0); else if (found.length || !cards) showAll(); else render();
        } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) {
            e.preventDefault();
            if (panel.hidden) render(); else setActive(e.key === "ArrowDown" ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
        }
    });
    document.addEventListener("click", function (e) { if (!e.target.closest(".home-search")) close(); });
    box.addEventListener("focusout", function (e) { if (e.relatedTarget && !box.contains(e.relatedTarget)) close(); });
    window.addEventListener("pageshow", close);

    /* Once the search bar has scrolled out of view, show a search icon in the menu that goes back to it */
    const nav = document.querySelector(".main-nav"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (nav) {
        nav.querySelectorAll('a[href="/portal/"]').forEach(function (login) {
            const icon = document.createElement("button");
            icon.type = "button"; icon.className = "hs-icon"; icon.setAttribute("aria-label", "Search tests");
            icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
            login.classList.add("hs-login");
            login.before(icon);
            icon.addEventListener("click", function () {
                /* focus first, while it still counts as part of the tap, so phones open the keyboard */
                input.focus({ preventScroll: true });
                window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
            });
        });
        const check = function () { nav.classList.toggle("hs-away", box.getBoundingClientRect().bottom < nav.getBoundingClientRect().bottom + 4); };
        window.addEventListener("scroll", check, { passive: true });
        window.addEventListener("resize", check);
        window.addEventListener("load", check);
        check();
    }
})();
