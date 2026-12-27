// Styles of the overlay, inside its shadow root. Smooth, not impressive: only transform and opacity move, with one
// ease-out curve and short durations; transitions can be interrupted. `.still` keeps opacity only.
export const VISIT_CSS = `
.layer{--ease:cubic-bezier(.23,1,.32,1);font:14px/1.35 "Be Vietnam Pro","Segoe UI",system-ui,Roboto,sans-serif;color:#EEF8FB;letter-spacing:normal;text-align:left;direction:ltr;-webkit-user-select:none;user-select:none}
.layer *{box-sizing:border-box;margin:0}
.pill{position:fixed;left:0;top:0;display:flex;align-items:center;gap:8px;padding:5px 14px 5px 8px;border-radius:999px;background:rgba(7,21,29,.94);border:1px solid rgba(157,176,185,.55);box-shadow:0 6px 20px rgba(0,0,0,.4),inset 0 1px 0 rgba(217,245,255,.12);cursor:grab;touch-action:none;pointer-events:auto;white-space:nowrap;transition:opacity 180ms var(--ease),scale 180ms var(--ease)}
.pill.settle{transition:opacity 180ms var(--ease),scale 180ms var(--ease),translate 260ms var(--ease)}
.pill:active{cursor:grabbing}
.icon{display:block}
.time{min-width:5ch;font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}
.urgent.pill{border-color:#FF8A66;box-shadow:0 6px 20px rgba(0,0,0,.4),0 0 0 3px rgba(255,138,102,.25)}
.urgent .time{color:#FF8A66}
.close{display:none;font:600 13px/1 inherit;font-family:inherit;border:0;border-radius:999px;padding:7px 12px;margin-right:-8px;background:#46CBEA;color:#04202A;cursor:pointer;transition:opacity 180ms var(--ease),scale 120ms var(--ease)}
.open .close{display:block}
.close:active{scale:.97}
.banner{position:fixed;top:0;left:0;right:0;display:flex;justify-content:center;pointer-events:none;padding:28px 16px 0;transition:opacity 260ms var(--ease),translate 260ms var(--ease)}
.banner.out{opacity:0;translate:0 -100%;transition-duration:180ms}
.chain{position:absolute;top:-4px;width:4px;height:36px;background:repeating-linear-gradient(#9DB0B9 0 6px,#36454D 6px 9px);border-radius:2px}
.chain.left{left:calc(50% - 120px)}
.chain.right{left:calc(50% + 116px)}
.card{position:relative;display:flex;align-items:center;gap:14px;width:100%;max-width:380px;padding:14px 18px;border-radius:16px;background:rgba(14,34,44,.97);border:2px solid #5C6E77;border-top-color:#9DB0B9;border-bottom-color:#36454D;box-shadow:0 0 0 4px #36454D,0 16px 36px rgba(0,0,0,.5)}
.banner-icon{display:block;flex:none}
.texts{display:flex;flex-direction:column;gap:2px;min-width:0}
.title{font-size:19px;font-variant-numeric:tabular-nums}
.line{color:#A9C3CD}
.final{position:fixed;left:0;right:0;bottom:0;pointer-events:none;transition:opacity 260ms var(--ease),translate 600ms var(--ease)}
.final *{pointer-events:none}
.wall{display:block;opacity:.96}
.tremble .wall{animation:tremble .18s linear infinite}
.urgent .wall{animation-duration:.12s}
.guard{position:absolute;left:24px;top:calc(14% - 92px)}
.bubble{position:absolute;left:50%;top:14%;transform:translate(-50%,-72%);display:flex;flex-direction:column;align-items:center;width:210px;padding:8px 0 12px;border-radius:24px;background:rgba(7,21,29,.93);border:1px solid rgba(157,176,185,.5);box-shadow:0 10px 30px rgba(0,0,0,.5)}
.num{font-size:64px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}
.urgent .num{color:#FF8A66}
.pulse0{animation:pulse0 260ms var(--ease)}
.pulse1{animation:pulse1 260ms var(--ease)}
.caption{color:#A9C3CD;white-space:nowrap}
@media print{.layer{display:none}}
@starting-style{
.pill{opacity:0;scale:.96}
.open .close{opacity:0}
.banner{opacity:0;translate:0 -100%}
.final{opacity:0;translate:0 100%}
}
.still .pill,.still .pill.settle,.still .banner,.still .final,.still .close{transition:opacity 180ms var(--ease)}
.still .banner,.still .final{translate:none}
.still .pill{scale:none}
.still .wall,.still .num{animation:none}
@keyframes tremble{0%,100%{transform:translateX(0)}25%{transform:translateX(-1.5px)}75%{transform:translateX(1.5px)}}
@keyframes pulse0{from{transform:scale(1.12)}to{transform:scale(1)}}
@keyframes pulse1{from{transform:scale(1.12)}to{transform:scale(1)}}
`;
