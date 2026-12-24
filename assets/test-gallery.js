/* Buttons and arrow keys for the test page gallery */
document.querySelectorAll(".tg").forEach(function (g) {
    var track = g.querySelector(".tg-track");
    var tabs = [].slice.call(g.querySelectorAll(".tg-tabs button"));
    var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function current() { return Math.round(track.scrollLeft / track.clientWidth); }
    function go(i) {
        i = Math.max(0, Math.min(tabs.length - 1, i));
        track.scrollTo({ left: i * track.clientWidth, behavior: calm ? "auto" : "smooth" });
    }
    function mark() {
        var c = current();
        tabs.forEach(function (b, i) { b.setAttribute("aria-pressed", String(i === c)); });
    }
    tabs.forEach(function (b, i) { b.addEventListener("click", function () { go(i); }); });
    track.addEventListener("scroll", mark, { passive: true });
    track.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") { e.preventDefault(); go(current() + 1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); go(current() - 1); }
    });
});
