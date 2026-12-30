"""proof.html: every number in the report opens the moments it was counted from, and a person can mark each one right or wrong.

The marks are saved from the page as checks.json; `python -m ma.check` turns them into measured accuracy.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np

KINDS = {"serve": "Serve", "forehand": "Forehand", "backhand": "Backhand", "overhead": "Overhead"}


def small_video(video: str, out: Path, start: float, end: float) -> None:
    """A light copy of the match that a browser can jump around in."""
    cmd = lambda enc: ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-to", f"{end:.3f}", "-i", str(video), "-an", "-vf", "scale=-2:720", *enc,
                       "-g", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)]
    if subprocess.run(cmd(["-c:v", "h264_nvenc", "-cq", "30", "-b:v", "0"]), capture_output=True).returncode:
        subprocess.run(cmd(["-c:v", "libx264", "-crf", "27", "-preset", "veryfast"]), check=True)


def data(a: dict, d: dict) -> dict:
    t, (W, H) = d["t"], d["size"]
    at = {(int(i), int(f)): b for i, f, b in zip(d["id"], d["frame"], d["box"])}
    hits = []
    for n, r in enumerate(a["rally_list"]):
        for h in r["hits"]:
            b = at[h["id"], h["frame"]] / [W, H, W, H]
            hits.append({"id": f"{h['frame']}-{h['player']}", "t": round(float(t[h["frame"]] - t[0]), 2), "p": h["player"], "shot": h["shot"], "end": h["end"], "volley": h["volley"],
                         "sure": round(float(min(h["score"], h["sure"])), 2), "rally": n, "box": np.round(b, 4).tolist()})
    T = len(t) - 1
    rl = [{"from": round(float(t[r["from"]] - t[0]), 2), "to": round(float(t[min(r["to"], T)] - t[0]), 2), "won": r["won"], "n": len(r["hits"])} for r in a["rally_list"]]
    order = np.random.default_rng(0).permutation(len(hits)).tolist()          # a fair sample: nobody picks which shots are checked
    return {"players": [p["name"] for p in a["players"]], "hits": hits, "rallies": rl, "sample": order[:60], "score_known": a["score_known"]}


def write(a: dict, d: dict, video: str, out: Path) -> None:
    v = out / "match_small.mp4"
    if not v.exists():
        small_video(video, v, float(d["t"][0]), float(d["t"][-1]))
    js = json.dumps(data(a, d)).replace("</", "<\\/")
    (out / "proof.html").write_text(PAGE.replace("__DATA__", js), encoding="utf8")


PAGE = r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>See every shot</title><style>
body{margin:0;background:#101317;color:#eef1f4;font:15px/1.45 'Segoe UI',system-ui,sans-serif}main{max-width:1280px;margin:auto;padding:20px;display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px}
@media(max-width:900px){main{grid-template-columns:minmax(0,1fr)}#list{max-height:320px}}h1{font-size:22px;margin:0}a{color:#d4ff3f}.dim{color:#aab3bd}.top{grid-column:1/-1}
#box{position:relative}video{width:100%;display:block;background:#000;border-radius:8px}#ring{position:absolute;border:3px solid #d4ff3f;border-radius:8px;display:none;pointer-events:none}
select,button{font:inherit;color:inherit;background:#20262d;border:1px solid #3a434d;border-radius:6px;padding:7px 11px;cursor:pointer}button:hover{background:#2c343d}button:disabled{opacity:.45;cursor:default}button.on{background:#d4ff3f;color:#101317;border-color:#d4ff3f}
.bar{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;align-items:center}#list{max-height:72vh;overflow:auto;border:1px solid #2b323a;border-radius:8px}
#list button{display:flex;width:100%;gap:10px;border:0;border-bottom:1px solid #222930;border-radius:0;background:none;text-align:left}#list button.now{background:#2c343d}#list time{width:44px;color:#aab3bd}#list span{flex:1}</style>
<main><div class="top"><h1>See every shot</h1><span class="dim"><a href="report.html">Back to the report</a>. Pick a player and a number, then watch each moment it was counted from.</span></div>
<div><div id="box"><video id="v" src="match_small.mp4" controls muted preload="auto"></video><div id="ring"></div></div>
<h2 id="what" style="font-size:18px;margin:12px 0 0" aria-live="polite"></h2>
<div class="bar"><button id="prev">Previous</button><button id="again">Play again</button><button id="next">Next</button></div>
<div class="bar" id="marks"><span class="dim">Is this right?</span></div>
<div class="bar"><button id="missed">A shot here was missed</button><button id="full">I watched this whole rally</button><button id="save">Save my checks</button><span id="count" class="dim"></span></div></div>
<div><div class="bar" style="margin-top:0"><select id="who" aria-label="Player"></select><select id="kind" aria-label="What to show"></select></div><div id="list"></div></div></main>
<script>
const D=__DATA__,$=i=>document.getElementById(i),v=$('v'),NAME={serve:'Serve',forehand:'Forehand',backhand:'Backhand',overhead:'Overhead'};
const BAD=['not over the net','out or into the glass'],KEY='checks:'+location.pathname;
let S={marks:{},missed:[],full:[]};try{S=JSON.parse(localStorage.getItem(KEY))||S}catch(e){}
const store=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
const KIND={sample:['Random sample to check',(h,i)=>D.sample.includes(i)],all:['All shots',()=>1],winner:['Winners',h=>h.end=='winner'],error:['Errors',h=>BAD.includes(h.end)],last:['Last shot of each rally',h=>h.end],
 serve:['Serves',h=>h.shot=='serve'],forehand:['Forehands',h=>h.shot=='forehand'&&!h.volley],backhand:['Backhands',h=>h.shot=='backhand'&&!h.volley],overhead:['Overheads',h=>h.shot=='overhead'],
 volley:['Volleys',h=>h.volley],unsure:['The system was unsure',h=>h.sure<.6]};
if(!D.score_known){delete KIND.winner;delete KIND.error}
$('who').append(new Option('All players',-1),...D.players.map((n,i)=>new Option(n,i)));$('kind').append(...Object.entries(KIND).map(([k,x])=>new Option(x[0],k)));
const MARK={right:'All correct',shot:'Wrong shot type',player:'Wrong player',none:'Not a shot',end:'Wrong winner or error'};
for(const[k,n]of Object.entries(MARK)){const b=document.createElement('button');b.textContent=n;b.dataset.k=k;b.onclick=()=>{const h=L[at];if(!h)return;S.marks[h.id]=S.marks[h.id]==k?undefined:k;store();const go=S.marks[h.id]&&at<L.length-1;draw();if(go)show(at+1)};$('marks').append(b)}
let L=[],at=0,stop=0;const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'),say=h=>NAME[h.shot]+(h.volley?' volley':'')+(h.end?', '+h.end:'');
function fill(){const p=+$('who').value,f=KIND[$('kind').value][1];L=D.hits.filter((h,i)=>(p<0||h.p==p)&&f(h,i));at=0;$('list').innerHTML='';
 L.forEach((h,i)=>{const b=document.createElement('button'),t=document.createElement('time'),s=document.createElement('span'),m=document.createElement('i');t.textContent=clock(h.t);s.textContent=(p<0?D.players[h.p]+': ':'')+say(h);b.append(t,s,m);b.onclick=()=>show(i);$('list').append(b)});
 if(!L.length)$('list').textContent='None in this match.';draw();if(L.length)show(0)}
function draw(){const h=L[at];[...$('list').children].forEach((b,i)=>{if(!L[i])return;b.classList.toggle('now',i==at);b.lastChild.textContent=S.marks[L[i].id]?(S.marks[L[i].id]=='right'?'✓':'✗'):''});
 $('what').textContent=h?D.players[h.p]+': '+say(h)+' at '+clock(h.t)+' ('+(at+1)+' of '+L.length+')':'Nothing to show';
 document.querySelectorAll('#marks button').forEach(b=>{b.classList.toggle('on',!!h&&S.marks[h.id]==b.dataset.k);b.disabled=!h||(b.dataset.k=='end'&&!h.end)});
 $('prev').disabled=!at;$('next').disabled=at>=L.length-1;$('full').classList.toggle('on',!!h&&S.full.includes(h.rally));
 $('count').textContent=Object.values(S.marks).filter(Boolean).length+' shots checked, '+S.full.length+' whole rallies, '+S.missed.length+' missed shots'}
function show(i){at=i;const h=L[i];stop=h.t+1.3;v.currentTime=Math.max(0,h.t-1.3);v.play().catch(()=>{});draw();const b=$('list').children[i],l=$('list');if(b.offsetTop<l.scrollTop+l.offsetTop||b.offsetTop+b.offsetHeight>l.scrollTop+l.offsetTop+l.clientHeight)l.scrollTop=b.offsetTop-l.offsetTop-60}
function tick(){const h=L[at],r=$('ring'),on=h&&Math.abs(v.currentTime-h.t)<.35;r.style.display=on?'block':'none';if(on){const[a,b,c,d]=h.box;Object.assign(r.style,{left:a*100+'%',top:b*100+'%',width:(c-a)*100+'%',height:(d-b)*100+'%'})}
 if(stop&&v.currentTime>=stop){stop=0;v.pause()}requestAnimationFrame(tick)}
$('prev').onclick=()=>show(at-1);$('next').onclick=()=>show(at+1);$('again').onclick=()=>L.length&&show(at);$('who').onchange=$('kind').onchange=fill;
$('missed').onclick=()=>{const t=v.currentTime,r=D.rallies.findIndex(r=>t>=r.from&&t<=r.to);S.missed.push({t:+t.toFixed(2),rally:r});store();draw()};
$('full').onclick=()=>{const r=L[at]?.rally;if(r==null)return;S.full=S.full.includes(r)?S.full.filter(x=>x!=r):[...S.full,r];store();draw()};
$('save').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}));a.download='checks.json';a.click()};
const q=new URLSearchParams(location.hash.slice(1));if(q.get('p'))$('who').value=q.get('p');if(KIND[q.get('k')])$('kind').value=q.get('k');fill();tick();
</script></html>"""
