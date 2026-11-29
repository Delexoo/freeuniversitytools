/* Home graph entry. The implementation is split under js/graph/. */
(function () {
  var parts = [
    "js/graph/prelude.js?v=10",
    "js/graph/device.js?v=13",
    "js/graph/icons.js?v=6",
    "js/graph/catalog.js?v=7",
    "js/graph/layout.js?v=11",
    "js/graph/paint.js?v=10",
    "js/graph/interact.js?v=11",
    "js/graph/boot.js?v=11"
  ];

  function fail(err) {
    console.error(err);
    var hint = document.getElementById("graphHint");
    if (!hint) return;
    hint.removeAttribute("aria-busy");
    hint.textContent = "Could not load the graph.";
  }

  Promise.all(
    parts.map(function (url) {
      return fetch(url).then(function (res) {
        if (!res.ok) throw new Error("Missing " + url);
        return res.text();
      });
    })
  )
    .then(function (chunks) {
      var run = new Function(chunks.join("\n"));
      run();
    })
    .catch(fail);
})();
