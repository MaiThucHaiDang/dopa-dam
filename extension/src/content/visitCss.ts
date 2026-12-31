// Styles of the overlay, inside its shadow root. Smooth, not impressive: only transform and opacity move, with one
// ease-out curve and short durations; transitions can be interrupted. `.still` keeps opacity only.
export const VISIT_CSS = `
.layer{--ease:cubic-bezier(.23,1,.32,1);font:14px/1.35 "Be Vietnam Pro","Segoe UI",system-ui,Roboto,sans-serif;color:#F4EDDB;letter-spacing:normal;text-align:left;direction:ltr;-webkit-user-select:none;user-select:none}
.layer *{box-sizing:border-box;margin:0}
.pill{position:fixed;left:0;top:0;display:flex;align-items:center;gap:8px;padding:5px 14px 5px 7px;border-radius:5px;background:#0F2B26;outline:1px solid rgba(244,237,219,.55);box-shadow:0 2px 0 rgba(0,0,0,.35);cursor:grab;touch-action:none;pointer-events:auto;white-space:nowrap;transition:opacity 180ms var(--ease),scale 180ms var(--ease)}
.pill.settle{transition:opacity 180ms var(--ease),scale 180ms var(--ease),translate 260ms var(--ease)}
.pill:active{cursor:grabbing}
.icon{display:block}
.time{min-width:5ch;font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}
.urgent.pill{background:#A44A2C;outline-color:#F4EDDB}
.close{display:none;font:600 13px/1 inherit;font-family:inherit;border:0;border-radius:3px;padding:8px 12px;margin-right:-8px;background:#F4EDDB;color:#0F2B26;cursor:pointer;transition:opacity 180ms var(--ease),scale 120ms var(--ease)}
.open .close{display:block}
.close:active{scale:.97}
.banner{position:fixed;top:0;left:0;right:0;display:flex;justify-content:center;pointer-events:none;padding:28px 16px 0;transition:opacity 260ms var(--ease),translate 260ms var(--ease)}
.banner.out{opacity:0;translate:0 -100%;transition-duration:180ms}
.chain{position:absolute;top:-4px;width:4px;height:36px;background:repeating-linear-gradient(#B8B4A1 0 6px,#55594F 6px 9px)}
.chain.left{left:calc(50% - 120px)}
.chain.right{left:calc(50% + 116px)}
.card{position:relative;display:flex;align-items:center;gap:14px;width:100%;max-width:380px;padding:14px 18px;border-radius:5px;background:#F4EDDB;color:#14322B;box-shadow:0 3px 0 #A39C85,0 0 0 1px rgba(15,43,38,.35)}
.banner-icon{display:block;flex:none}
.texts{display:flex;flex-direction:column;gap:2px;min-width:0}
.title{font-size:19px;font-variant-numeric:tabular-nums}
.line{color:#45584E}
.final{position:fixed;left:0;right:0;bottom:0;pointer-events:none;transition:opacity 260ms var(--ease),translate 600ms var(--ease)}
.final *{pointer-events:none}
.wall{display:block;opacity:.96}
.tremble .wall{animation:tremble .18s linear infinite}
.urgent .wall{animation-duration:.12s}
.guard{position:absolute;left:24px;top:calc(14% - 92px)}
.bubble{position:absolute;left:50%;top:14%;transform:translate(-50%,-72%);display:flex;flex-direction:column;align-items:center;width:210px;padding:8px 0 12px;border-radius:6px;background:#0F2B26;outline:1px solid rgba(244,237,219,.4)}
.num{font-size:64px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}
.urgent .bubble{background:#A44A2C}
.pulse0{animation:pulse0 260ms var(--ease)}
.pulse1{animation:pulse1 260ms var(--ease)}
.caption{white-space:nowrap}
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
