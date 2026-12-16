/* Estilos do painel do criador, servidos como /painel/app.css. */
export const PANEL_CSS = `
:root { color-scheme: dark; --bg: #050818; --card: rgba(13, 19, 52, 0.62); --card-strong: rgba(13, 19, 52, 0.82); --hair: rgba(150, 175, 255, 0.16); --hair-strong: rgba(150, 175, 255, 0.3); --ink: #eef2ff; --mist: #a3afdc; --star: #5ad7ff; --violet: #9b7bff; --rose: #ff5b6e; --ok: #46e6a0; --warn: #ffc15a; --radius: 16px; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body { margin: 0; padding: 26px clamp(16px, 4vw, 44px) 40px; color: var(--ink); font: 14px/1.55 "Segoe UI Variable", "Segoe UI", system-ui, Roboto, sans-serif; min-height: 100vh; position: relative; }
.wall { position: fixed; inset: 0; z-index: -1; background: linear-gradient(180deg, rgba(5, 8, 24, 0.25), rgba(5, 8, 24, 0.7) 60%, rgba(5, 8, 24, 0.92)), url('/painel/fundo.svg') center / cover no-repeat, var(--bg); }
body.locked { display: grid; place-items: center; background: url('/painel/fundo.svg') center / cover no-repeat, var(--bg); }
body.locked main { max-width: 520px; padding: 28px 30px; text-align: center; border: 1px solid var(--hair); border-radius: var(--radius); background: var(--card-strong); backdrop-filter: blur(14px); }
h1 { margin: 4px 0 2px; font-size: 24px; letter-spacing: -.01em; }
h3 { margin: 0 0 10px; font-size: 15px; font-weight: 650; }
.muted { color: var(--mist); }
.small { font-size: 12px; font-weight: 400; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.badge { display: inline-block; padding: 2px 9px; border-radius: 99px; border: 1px solid rgba(255, 91, 110, 0.5); background: rgba(255, 91, 110, 0.1); color: #ff8a98; font-size: 10.5px; font-weight: 700; letter-spacing: .1em; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 22px; }
.brand { display: flex; align-items: center; gap: 14px; }
.mark { width: 48px; height: 48px; filter: drop-shadow(0 0 12px rgba(90, 215, 255, 0.45)); }
.top-actions { display: flex; gap: 8px; align-items: center; }
.pill { padding: 4px 10px; border-radius: 99px; border: 1px solid var(--hair); color: var(--mist); font-size: 12px; background: rgba(5, 8, 24, 0.5); }
button, select, input { font: inherit; color: inherit; }
button { padding: 7px 14px; border-radius: 11px; border: 1px solid var(--hair-strong); background: rgba(90, 215, 255, 0.14); cursor: pointer; transition: background .15s, border-color .15s; }
button:hover { background: rgba(90, 215, 255, 0.24); }
button:focus-visible, select:focus-visible, input:focus-visible, li[tabindex]:focus-visible { outline: 2px solid var(--star); outline-offset: 2px; }
button.ghost { background: rgba(5, 8, 24, 0.45); }
button.danger { border-color: rgba(255, 91, 110, 0.5); background: rgba(255, 91, 110, 0.14); }
button.ok { border-color: rgba(70, 230, 160, 0.5); background: rgba(70, 230, 160, 0.14); }
select, input[type=search], input[type=text], input[type=number] { padding: 8px 11px; border-radius: 11px; border: 1px solid var(--hair-strong); background: rgba(5, 8, 24, 0.7); }
.check { display: inline-flex; gap: 6px; align-items: center; }
.count-start { margin: 0 0 14px; padding: 10px 14px; border-radius: 13px; border: 1px solid rgba(255, 193, 90, 0.4); background: rgba(255, 193, 90, 0.08); color: #ffd58a; font-size: 13px; }
.funnel { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 22px; margin-bottom: 14px; position: relative; }
.step { position: relative; padding: 16px 16px 14px; border-radius: 18px; border: 1px solid transparent; background: linear-gradient(var(--card-strong), var(--card-strong)) padding-box, linear-gradient(150deg, rgba(90, 215, 255, 0.55), rgba(155, 123, 255, 0.35) 60%, rgba(150, 175, 255, 0.12)) border-box; backdrop-filter: blur(14px); box-shadow: 0 14px 40px -24px rgba(90, 120, 255, 0.8); }
.step + .step::before { content: ""; position: absolute; left: -23px; top: 50%; width: 24px; height: 2px; background: linear-gradient(90deg, var(--star), var(--violet)); box-shadow: 0 0 10px rgba(90, 215, 255, 0.8); }
.step span { display: block; font-size: 12px; color: var(--mist); letter-spacing: .02em; }
.step strong { display: block; font-size: 34px; line-height: 1.15; font-weight: 650; font-variant-numeric: tabular-nums; background: linear-gradient(180deg, #ffffff, #c9d6ff); -webkit-background-clip: text; background-clip: text; color: transparent; }
.step em { display: inline-block; margin-top: 4px; padding: 1px 8px; border-radius: 99px; font-style: normal; font-size: 11.5px; color: var(--star); border: 1px solid rgba(90, 215, 255, 0.35); background: rgba(90, 215, 255, 0.08); }
.step.hero { background: linear-gradient(var(--card-strong), var(--card-strong)) padding-box, linear-gradient(150deg, rgba(70, 230, 160, 0.75), rgba(90, 215, 255, 0.5) 55%, rgba(155, 123, 255, 0.3)) border-box; box-shadow: 0 16px 50px -22px rgba(70, 230, 160, 0.7); }
.side { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
.side span { padding: 4px 11px; border-radius: 99px; border: 1px solid var(--hair); background: rgba(5, 8, 24, 0.5); font-size: 12.5px; color: var(--mist); }
.side span b { color: var(--ink); font-variant-numeric: tabular-nums; }
.side .gh { opacity: .55; border-style: dashed; }
.days.duo i { position: relative; overflow: hidden; }
.days.duo i b { position: absolute; left: 0; right: 0; bottom: 0; background: linear-gradient(180deg, #7dffc8, var(--ok)); border-radius: 5px 5px 0 0; }
.legend { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; color: var(--mist); }
.legend .key { width: 10px; height: 10px; border-radius: 3px; display: inline-block; margin-left: 8px; }
.legend .key.a { background: linear-gradient(180deg, var(--star), var(--violet)); margin-left: 0; }
.legend .key.n { background: var(--ok); }
@media (min-width: 980px) { .cols.users { grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); } .cols.users .card.span2 { grid-column: auto; } }
.rings { position: relative; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; text-align: center; margin-top: 14px; }
.rings > svg:first-child { position: absolute; width: 0; height: 0; }
.ring { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
.ring .dial { position: relative; width: 84px; height: 84px; margin-bottom: 6px; }
.ring svg { width: 84px; height: 84px; display: block; transform: rotate(-90deg); }
.ring .dial strong { position: absolute; inset: 0; display: grid; place-items: center; font-size: 19px; font-weight: 650; font-variant-numeric: tabular-nums; }
.ring small { font-size: 11px; color: var(--mist); opacity: .8; text-align: center; }
.ring circle { fill: none; stroke-width: 7; }
.ring .track { stroke: rgba(150, 175, 255, 0.14); }
.ring .arc { stroke: url(#ringGrad); stroke-linecap: round; filter: drop-shadow(0 0 6px rgba(90, 215, 255, 0.6)); transition: stroke-dashoffset .8s cubic-bezier(.2, .8, .2, 1); }
.ring span { font-size: 12px; color: var(--mist); text-align: center; }
table.versions { width: 100%; border-collapse: collapse; font-size: 13.5px; }
table.versions th, table.versions td { padding: 10px 10px; border-bottom: 1px solid var(--hair); text-align: left; white-space: nowrap; }
table.versions th { color: var(--mist); font-weight: 600; font-size: 12.5px; }
table.versions td { font-variant-numeric: tabular-nums; }
table.versions tr.newest td { background: rgba(90, 215, 255, 0.07); }
table.versions tr.newest td:first-child { box-shadow: inset 3px 0 0 var(--star); }
.vtag { margin-left: 8px; padding: 1px 8px; border-radius: 99px; font-size: 11px; color: var(--star); border: 1px solid rgba(90, 215, 255, 0.4); }
.health { display: flex; align-items: center; gap: 10px; min-width: 170px; }
.health i { display: block; flex: 1; height: 7px; border-radius: 99px; background: rgba(150, 175, 255, 0.14); overflow: hidden; }
.health i b { display: block; height: 100%; border-radius: 99px; }
.health i b.good { background: linear-gradient(90deg, #2fd4a0, var(--ok)); box-shadow: 0 0 10px rgba(70, 230, 160, 0.6); }
.health i b.mid { background: linear-gradient(90deg, #ffb347, var(--warn)); }
.health i b.bad { background: linear-gradient(90deg, #ff3d5a, var(--rose)); box-shadow: 0 0 10px rgba(255, 91, 110, 0.6); }
.reg, .reg-inline { display: inline-block; padding: 1px 8px; border-radius: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: .08em; color: #fff; background: linear-gradient(135deg, #ff3d5a, #ff7a59); box-shadow: 0 0 14px rgba(255, 70, 90, 0.55); }
@media (max-width: 900px) { .funnel { grid-template-columns: repeat(2, minmax(0, 1fr)); } .step + .step::before { display: none; } }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 20px; }
.tile { position: relative; overflow: hidden; padding: 14px 16px; border: 1px solid var(--hair); border-radius: var(--radius); background: var(--card); backdrop-filter: blur(12px); }
.tile::after { content: ""; position: absolute; inset: auto -30% -60% auto; width: 120px; height: 120px; border-radius: 50%; background: radial-gradient(circle, rgba(90, 215, 255, 0.18), transparent 70%); }
.tile.new::after { background: radial-gradient(circle, rgba(70, 230, 160, 0.22), transparent 70%); }
.tile.bad::after { background: radial-gradient(circle, rgba(255, 91, 110, 0.22), transparent 70%); }
.tile span { font-size: 12px; }
.tile strong { display: block; font-size: 28px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.tile em { display: block; font-style: normal; font-size: 11.5px; color: var(--mist); }
.tabs { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; margin-bottom: 16px; border: 1px solid var(--hair); border-radius: 14px; background: rgba(5, 8, 24, 0.55); backdrop-filter: blur(10px); width: fit-content; max-width: 100%; }
.tabs button { border-color: transparent; background: transparent; border-radius: 10px; }
.tabs button[aria-selected=true] { background: linear-gradient(135deg, rgba(90, 215, 255, 0.28), rgba(155, 123, 255, 0.28)); border-color: var(--hair-strong); }
.filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
.filters input[type=search] { flex: 1 1 220px; max-width: 420px; }
.split { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 14px; align-items: start; }
@media (max-width: 900px) { .split { grid-template-columns: minmax(0, 1fr); } }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.list li { padding: 11px 13px; border: 1px solid var(--hair); border-radius: 13px; background: var(--card); backdrop-filter: blur(10px); cursor: pointer; transition: border-color .15s, transform .15s; }
.list li:hover { border-color: var(--hair-strong); }
.list li.sel { border-color: var(--star); box-shadow: 0 0 0 1px rgba(90, 215, 255, 0.25), 0 8px 26px rgba(10, 20, 80, 0.35); }
.list.compact li { padding: 8px 11px; }
.list li strong { display: block; overflow-wrap: anywhere; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.chip { padding: 1px 8px; border-radius: 99px; border: 1px solid var(--hair); font-size: 12px; color: var(--mist); background: rgba(5, 8, 24, 0.35); }
.chip.aberto, .chip.erro { color: #ff8a98; border-color: rgba(255, 91, 110, 0.45); }
.chip.reaberto, .chip.aviso { color: var(--warn); border-color: rgba(255, 193, 90, 0.5); }
.chip.corrigido { color: var(--ok); border-color: rgba(70, 230, 160, 0.45); }
.detail { position: sticky; top: 12px; padding: 16px 18px; border: 1px solid var(--hair); border-radius: var(--radius); background: var(--card-strong); backdrop-filter: blur(14px); min-height: 200px; }
.detail pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; background: rgba(0, 0, 0, 0.4); padding: 10px; border-radius: 10px; max-height: 260px; overflow: auto; }
.detail .row, .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0; }
.trail { margin: 8px 0; padding: 8px 10px 8px 26px; border-radius: 10px; background: rgba(0, 0, 0, 0.3); font: 12px/1.6 ui-monospace, "Cascadia Code", Consolas, monospace; }
.emails { font-size: 13px; overflow-wrap: anywhere; }
.emails .unconfirmed { color: var(--warn); }
.bars { display: grid; gap: 5px; }
.bar { display: grid; grid-template-columns: minmax(80px, 45%) minmax(40px, 1fr) auto; gap: 10px; align-items: center; font-size: 13px; }
.bar i { display: block; height: 10px; border-radius: 99px; background: linear-gradient(90deg, var(--violet), var(--star)); box-shadow: 0 0 10px rgba(90, 215, 255, 0.25); }
.bar span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar span:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.claude-cols { margin-top: 14px; }
.card.claude { border: 1px solid transparent; background: linear-gradient(var(--card-strong), var(--card-strong)) padding-box, linear-gradient(140deg, rgba(90, 215, 255, 0.6), rgba(155, 123, 255, 0.45) 50%, rgba(255, 184, 168, 0.4)) border-box; box-shadow: 0 0 40px -18px rgba(155, 123, 255, 0.6); }
.card.claude .spark { background: linear-gradient(135deg, #ffc6b4, #9b7bff); -webkit-background-clip: text; background-clip: text; color: transparent; }
.card.claude code { flex: 1; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid var(--hair); background: rgba(5, 8, 24, 0.55); font: 12.5px/1.4 ui-monospace, "Cascadia Code", Consolas, monospace; overflow-wrap: anywhere; color: var(--star); }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; }
.card { padding: 16px 18px; border: 1px solid var(--hair); border-radius: var(--radius); background: var(--card); backdrop-filter: blur(12px); }
.card.wide { grid-column: 1 / -1; }
.vigias-card { margin-bottom: 16px; }
.vigias { display: grid; grid-template-columns: repeat(auto-fill, minmax(178px, 1fr)); gap: 10px; margin-top: 10px; }
.vigia { position: relative; text-align: left; padding: 12px 14px 11px; border-radius: 14px; border: 1px solid var(--hair); color: var(--ink); cursor: pointer; overflow: hidden;
  background: radial-gradient(120% 140% at 0% 0%, rgba(90, 215, 255, 0.10), transparent 55%), rgba(5, 8, 24, 0.45); transition: border-color .2s, transform .2s, box-shadow .2s; }
.vigia::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 3px; background: linear-gradient(180deg, var(--star), var(--violet)); opacity: .75; }
.vigia.hot::before { background: linear-gradient(180deg, var(--warn), var(--rose)); }
.vigia:hover, .vigia:focus-visible { border-color: var(--hair-strong); transform: translateY(-1px); box-shadow: 0 10px 30px -18px rgba(90, 215, 255, 0.7); outline: none; }
.vigia.sel { border-color: rgba(90, 215, 255, 0.6); box-shadow: 0 0 0 1px rgba(90, 215, 255, 0.35) inset; }
.vigia .nome { display: block; font-size: 12.5px; color: var(--mist); letter-spacing: .01em; }
.vigia .pcs { display: block; margin: 4px 0 2px; font-size: 26px; font-weight: 650; line-height: 1.1; font-variant-numeric: tabular-nums; }
.vigia .pcs small { font-size: 12px; font-weight: 500; color: var(--mist); margin-left: 4px; }
.vigia .meta { display: block; font-size: 11.5px; color: var(--mist); }
.vigia .meta b { color: var(--warn); font-weight: 600; }
.vigias .vazio { grid-column: 1 / -1; color: var(--mist); font-size: 13px; padding: 6px 2px; }
.lnk { background: none; border: 0; padding: 0; color: var(--star); cursor: pointer; text-decoration: underline; font: inherit; }
@media (min-width: 980px) { .card.span2 { grid-column: span 2; } }
.days { display: flex; align-items: flex-end; gap: 3px; height: 120px; }
.days.tall { height: 150px; }
.days i { flex: 1; min-width: 4px; border-radius: 5px 5px 0 0; background: linear-gradient(180deg, var(--star), var(--violet)); opacity: .9; }
.days i.zero { background: var(--hair); min-height: 2px; }
h2.group { margin: 26px 0 10px; font-size: 16px; color: var(--mist); font-weight: 600; letter-spacing: .02em; }
.table-wrap { overflow-x: auto; }
table.nums { width: 100%; border-collapse: collapse; font-size: 13px; }
table.nums th, table.nums td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--hair); white-space: nowrap; }
table.nums th { color: var(--mist); font-weight: 600; }
table.nums td:not(:first-child), table.nums th:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
#recent td, #recent th { text-align: left; }
.foot { margin-top: 30px; text-align: center; }
/* Admin 2.0 (frota, triagem, flags, canário, auditoria) */
.hw-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.hw-grid h4 { margin: 0 0 6px; font-size: 12.5px; color: var(--mist); font-weight: 650; }
h3.sec { margin: 22px 0 10px; }
td.bad { color: #ff8a98; font-weight: 700; }
.kv li { display: flex; justify-content: space-between; gap: 10px; }
#flag-rollout { width: 84px; }
#tri-list li, #canary-list li { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; }
@media (max-width: 640px) { .bar { grid-template-columns: minmax(70px, 50%) minmax(30px, 1fr) auto; } .tile strong { font-size: 22px; } h1 { font-size: 20px; } }
@media (prefers-reduced-transparency: reduce) { .card, .tile, .detail, .list li, .tabs { backdrop-filter: none; background: var(--card-strong); } }
`;
