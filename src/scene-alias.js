/* Copyright (c) 2026 LFC Foundry. MIT License. The page's name for the scene module (vendor/netflow-scene.js, a copy of JS-modules netflow-scene); the app and renderer say NFMScene. */
var NFMScene = Object.assign({}, NetflowScene, {
  /* o.steer (the page's Steered links, src/steer.js) bends the links of the finished picture; without it the module's picture is untouched */
  /* the round and nested views (src/charts.js) draw their own shapes on top of the module's items, names and key */
  make: function (L, o) { if (L && L.chart && typeof NFMCharts !== 'undefined') return NFMCharts.scene(L, o || {}, NetflowScene); var S = NetflowScene.make(L, o); return o && o.steer && typeof NFMSteer !== 'undefined' ? NFMSteer.shape(S, L, o.steer) : S; }
});
