import sys, re

PROBE = r'''<script>
(function(){
  var P = window.__probe = { t0: performance.now(), recs: [], last: null, done: false, dcl: null };
  document.addEventListener('DOMContentLoaded', function(){ P.dcl = +(performance.now() - P.t0).toFixed(0); });
  function num(s){ return s === 'none' ? 1 : parseFloat(s); }
  function mat(tr){
    var m = /matrix\(([^)]+)\)/.exec(tr || '');
    if (!m) return null;
    var p = m[1].split(',').map(parseFloat);
    return {a: p[0], e: p[4], f: p[5]};
  }
  function tick(ts){
    var dt = (P.last === null) ? 0 : +(ts - P.last).toFixed(1);
    P.last = ts;
    var r = { t: +(performance.now() - P.t0).toFixed(0), dt: dt, splash: false };
    var plate = document.getElementById('introSplashLogo');
    r.splash = !!document.getElementById('introSplash');
    if (plate) {
      var cs = getComputedStyle(plate);
      r.op = parseFloat(cs.opacity);
      r.tr = cs.transform;
      r.left = parseFloat(cs.left);
      r.top = parseFloat(cs.top);
      r.w = parseFloat(cs.width);
      r.h = parseFloat(cs.height);
    }
    P.recs.push(r);
    if (performance.now() - P.t0 < 3000) requestAnimationFrame(tick);
    else finish();
  }
  function finish(){
    var brand = document.querySelector('.topbar .brand-mark');
    var br = brand ? brand.getBoundingClientRect() : null;
    var recs = P.recs;
    var vis = recs.filter(function(x){ return x.op !== undefined && x.op > 0.01; });
    var firstVisT = vis.length ? vis[0].t : null;
    var gone = recs.filter(function(x){ return firstVisT !== null && x.t > firstVisT && !x.splash; });
    var endT = gone.length ? gone[0].t : null;
    function span(a, b){
      return recs.filter(function(x){ return x.t >= a && x.t <= b; }).map(function(x){ return x.dt; }).filter(function(v){ return v > 0; });
    }
    function drops(arr){ return arr.filter(function(v){ return v > 41; }); }
    var animDt = (firstVisT !== null && endT !== null) ? span(firstVisT, endT) : [];
    var bootDt = endT !== null ? span(endT + 1, endT + 700) : [];
    var preDt = firstVisT !== null ? span(0, firstVisT - 1) : [];
    var last = recs.filter(function(x){ return x.splash && x.tr && x.tr !== 'none'; }).pop();
    var m = last ? mat(last.tr) : null;
    var settle = null;
    if (m && br) {
      var cx = last.left + last.w / 2 + m.e;
      var cy = last.top + last.h / 2 + m.f;
      settle = {
        plateCenter: {x: +cx.toFixed(1), y: +cy.toFixed(1)},
        brandCenter: {x: +(br.x + br.width / 2).toFixed(1), y: +(br.y + br.height / 2).toFixed(1)},
        centerOffsetPx: +Math.max(Math.abs(cx - (br.x + br.width / 2)), Math.abs(cy - (br.y + br.height / 2))).toFixed(2),
        finalScale: +m.a.toFixed(4),
        renderedW: +(m.a * last.w).toFixed(2),
        brandW: +br.width.toFixed(1),
        sizeOffsetPx: +Math.abs(m.a * last.w - br.width).toFixed(2)
      };
    }
    P.result = {
      dcl: P.dcl,
      totalFrames: recs.length,
      firstVisibleT: firstVisT,
      introEndT: endT,
      visibleAnimMs: (firstVisT !== null && endT !== null) ? endT - firstVisT : null,
      animFrameDrops: drops(animDt),
      animBorderline20to41: animDt.filter(function(v){ return v > 20 && v <= 41; }).length,
      animMaxFrame: animDt.length ? Math.max.apply(null, animDt) : null,
      bootDrops: drops(bootDt),
      bootMax: bootDt.length ? Math.max.apply(null, bootDt) : null,
      preDrops: drops(preDt),
      allMax: Math.max.apply(null, recs.map(function(x){ return x.dt; })),
      settle: settle,
      brandOpacity: brand ? getComputedStyle(brand).opacity : null,
      finalSplashGone: !document.getElementById('introSplash'),
      errors: (window.__errs || []).slice(0),
      timeline: recs.filter(function(x){ return x.op !== undefined && (x.op > 0.01 || x.t > (firstVisT || 0) - 80); })
        .map(function(x){ return [x.t, x.dt, x.op, (x.tr || ''), x.left, x.top, x.w]; }),
      bootTimeline: recs.filter(function(x){ return endT !== null && x.t >= endT && x.t <= endT + 400; }).map(function(x){ return [x.t, x.dt, x.splash]; })
    };
    P.done = true;
    document.title = 'probe drops=' + P.result.animFrameDrops.length + ' animMax=' + P.result.animMaxFrame + ' boot=' + P.result.bootMax;
  }
  requestAnimationFrame(tick);
})();
</script>
'''

ERR = '<script>window.__errs=[];window.addEventListener("error",function(e){window.__errs.push(String((e&&e.message)||"error"))});window.addEventListener("unhandledrejection",function(e){window.__errs.push("rejection:"+String(e&&e.reason))});</script>\n'

for d in sys.argv[1:]:
    p = d + '/index.html'
    s = open(p, encoding='utf-8').read()
    if '__errs' not in s:
        s = s.replace('<head>', '<head>\n' + ERR, 1)
        open(p, 'w', encoding='utf-8').write(s)
    probe = s.replace('<head>', '<head>\n' + PROBE, 1)
    open(d + '/index-probe.html', 'w', encoding='utf-8').write(probe)
    print('probe written for', d)
