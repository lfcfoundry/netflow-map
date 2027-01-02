/* Copyright (c) 2026 LFC Foundry. MIT License. The page's name for the scene module (vendor/netflow-scene.js, a copy of JS-modules netflow-scene); the app and renderer say NFMScene. */
var NFMScene = Object.assign({}, NetflowScene, {
  /* o.steer (the page's Steered links, src/steer.js) bends the links of the finished picture; without it the module's picture is untouched */
  /* the round and nested views (src/charts.js) draw their own shapes on top of the module's items, names and key */
  make: function (L, o) { if (L && L.chart && typeof NFMCharts !== 'undefined') return NFMCharts.scene(L, o || {}, NetflowScene); var S = NetflowScene.make(L, o); if (o && o.steer && typeof NFMSteer !== 'undefined') S = NFMSteer.shape(S, L, o.steer); return nfmBigLast(S, L); }
});
/** Flat Network maps whose links have more than one color: the widest links are drawn last, so they lie on top (equal widths keep the data's order). One-color maps are left alone, because see-through links of one color look the same in any order;
 * so are maps of 2,000 links and more, which the module keeps in packed lists that this must not open. */
function nfmBigLast(S, L) {
  if (!S || !L || L.view !== 'network' || L.is3d || !S.curveCount || S.curveCount() < 2 || S.curveCount() >= 2000 || S.curvesPacked()) return S;
  var cs = S.curves, a = cs[0].color, many = false, sorted = true, i, c;
  for (i = 1; i < cs.length; i++) { c = cs[i].color; if (c[0] !== a[0] || c[1] !== a[1] || c[2] !== a[2]) many = true; if (cs[i].w < cs[i - 1].w) sorted = false; }
  if (many && !sorted) { cs.sort(function (p, q) { return p.w - q.w; }); S.bigLast = true; }
  return S;
}
