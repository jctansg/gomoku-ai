/*
 * Gomoku AI — game + application logic
 *
 * ES module. Imports { t, applyStaticI18n } from ./i18n.js and translates the
 * static markup on boot. All user-facing strings go through t(); AI prompt
 * and system strings intentionally remain English (except the "thought"
 * language note, which tells the model which language to write it in).
 *
 * Game: full gomoku rules on a 15×15 board — stones on intersections, five in
 * an unbroken line wins, draws on a full board — plus a pattern-evaluation
 * engine as the built-in offline opponent. Playable offline against the
 * built-in engine; no AI configuration needed.
 *
 * Optional AI opponent via any OpenAI-compatible chat-completions endpoint
 * (BYOK — bring your own key); every AI point is validated against the empty
 * intersections before being applied, with up to three re-asks on illegal
 * replies, then the built-in engine takes the drop.
 * Storage: localStorage key 'gomoku-ai'.
 */

import { t, applyStaticI18n } from './i18n.js';
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';
const AI_LANG_NOTE='\nWrite the "thought" field in '+AI_LANG_NAME+'.';


applyStaticI18n();

(function(){
'use strict';

/* ===== RULES START ===== */
const N=15;                 /* 15 × 15 points */
const P=1;                  /* the human */
const A=2;                  /* the AI */
const EMPTY=0;
const NEED=5;               /* five in an unbroken line */
const DIRS=[[0,1],[1,0],[1,1],[1,-1]];
const STARS=[[3,3],[3,11],[11,3],[11,11],[7,7]];

/**
 * Fresh empty board: N*N cells, all EMPTY.
 * @returns {number[]} flat cell array
 */
function newCells(){ return new Array(N*N).fill(EMPTY); }
/**
 * Flatten a (row,col) point to a cell index.
 * @param {number} r - 0-based row
 * @param {number} c - 0-based column
 * @returns {number} cell index
 */
function idx(r,c){ return r*N+c; }
/**
 * 0-based row of a flat cell index.
 * @param {number} i - cell index
 * @returns {number}
 */
function rowOf(i){ return (i/N)|0; }
/**
 * 0-based column of a flat cell index.
 * @param {number} i - cell index
 * @returns {number}
 */
function colOf(i){ return i%N; }
/**
 * Whether (r,c) is a valid board point.
 * @param {number} r
 * @param {number} c
 * @returns {boolean}
 */
function inBoard(r,c){ return r>=0 && r<N && c>=0 && c<N; }
/**
 * Whether (r,c) is a star (hoshi) point.
 * @param {number} r
 * @param {number} c
 * @returns {boolean}
 */
function isStar(r,c){ for(let k=0;k<STARS.length;k++) if(STARS[k][0]===r&&STARS[k][1]===c) return true; return false; }

/**
 * Count occupied cells on the board.
 * @param {number[]} cells
 * @returns {number}
 */
function cellCount(cells){
  let n=0;
  for(let i=0;i<cells.length;i++) if(cells[i]!==EMPTY) n++;
  return n;
}
/**
 * True when every point holds a stone — board full means draw.
 * @param {number[]} cells
 * @returns {boolean}
 */
function isFull(cells){ return cellCount(cells)>=N*N; }

/**
 * The five-or-more line through (r,c) — the whole run, so it can be highlighted.
 * @param {number[]} cells - board state
 * @param {number} r - row of the stone just placed
 * @param {number} c - column of the stone just placed
 * @returns {number[]|null} cell indices of the winning run, or null
 */
function lineThrough(cells,r,c){
  const who=cells[idx(r,c)];
  if(!who) return null;
  for(let d=0;d<4;d++){
    const dr=DIRS[d][0], dc=DIRS[d][1];
    const run=[[r,c]];
    for(let s=1;s>=-1;s-=2){
      let rr=r+dr*s, cc=c+dc*s;
      while(inBoard(rr,cc)&&cells[idx(rr,cc)]===who){
        if(s===1) run.push([rr,cc]); else run.unshift([rr,cc]);
        rr+=dr*s; cc+=dc*s;
      }
    }
    if(run.length>=NEED) return run.map(function(q){ return idx(q[0],q[1]); });
  }
  return null;
}

/**
 * Scan the whole board for any completed five-in-a-row.
 * @param {number[]} cells - board state
 * @returns {{who:number,line:number[]}|null} winner and winning cells, or null
 */
function findWin(cells){
  for(let r=0;r<N;r++) for(let c=0;c<N;c++){
    if(!cells[idx(r,c)]) continue;
    const line=lineThrough(cells,r,c);
    if(line) return {who:cells[idx(r,c)],line:line};
  }
  return null;
}

/**
 * Would placing `who` at (r,c) complete a five right now?
 * Mutates then restores the cell, so the board is unchanged on return.
 * @param {number[]} cells - board state
 * @param {number} r
 * @param {number} c
 * @param {number} who - P or A
 * @returns {boolean}
 */
function wouldWin(cells,r,c,who){
  const i=idx(r,c);
  if(cells[i]!==EMPTY) return false;
  cells[i]=who;
  const made=!!lineThrough(cells,r,c);
  cells[i]=EMPTY;
  return made;
}

/**
 * Every empty point that completes a five for `who`.
 * @param {number[]} cells - board state
 * @param {number} who - P or A
 * @returns {number[]} cell indices of immediate winning moves
 */
function winningPoints(cells,who){
  const out=[];
  for(let i=0;i<cells.length;i++){
    if(cells[i]!==EMPTY) continue;
    if(wouldWin(cells,rowOf(i),colOf(i),who)) out.push(i);
  }
  return out;
}

/**
 * Empty points within two of a stone — the only ones worth considering.
 * On an empty board the only sensible first move is tengen (7,7); the all-
 * empties fallback is defensive and effectively unreachable.
 * @param {number[]} cells - board state
 * @returns {number[]} candidate cell indices for the engine
 */
function candidates(cells){
  const seen={}, out=[];
  let any=false;
  for(let r=0;r<N;r++) for(let c=0;c<N;c++){
    if(cells[idx(r,c)]===EMPTY) continue;
    any=true;
    for(let dr=-2;dr<=2;dr++) for(let dc=-2;dc<=2;dc++){
      const rr=r+dr, cc=c+dc;
      if(!inBoard(rr,cc)) continue;
      const i=idx(rr,cc);
      if(cells[i]!==EMPTY||seen[i]) continue;
      seen[i]=1; out.push(i);
    }
  }
  if(!any) return [idx(7,7)];
  if(out.length) return out;
  const all=[];
  for(let i=0;i<cells.length;i++) if(cells[i]===EMPTY) all.push(i);
  return all;
}

/* ---------- shape scoring for the local engine ---------- */
/**
 * A 9-cell window through (r,c) in one direction, with the point we are
 * considering forced to X, the opponent as O and the edge as #.
 * @param {number[]} cells - board state
 * @param {number} r - window centre row
 * @param {number} c - window centre column
 * @param {number} dr - direction row step
 * @param {number} dc - direction column step
 * @param {number} who - stone colour being evaluated (P or A)
 * @returns {string} 9-char pattern string
 */
function windowAt(cells,r,c,dr,dc,who){
  const opp=3-who;
  let w='';
  for(let k=-4;k<=4;k++){
    if(k===0){ w+='X'; continue; }
    const rr=r+dr*k, cc=c+dc*k;
    if(!inBoard(rr,cc)){ w+='#'; continue; }
    const v=cells[idx(rr,cc)];
    w+= v===who?'X':(v===EMPTY?'.':(v===opp?'O':'#'));
  }
  return w;
}

/**
 * What one direction is worth, counting the stone we would place at the centre.
 * Patterns are tested most-specific first: 'XXXXX' (already five) outranks an
 * open four, which outranks a broken four, and so on down to pairs.
 * @param {string} w - 9-char window pattern
 * @returns {number} shape score
 */
function windowValue(w){
  if(w.indexOf('XXXXX')>=0) return 1000000;
  if(w.indexOf('.XXXX.')>=0) return 50000;
  if(w.indexOf('XXXX.')>=0||w.indexOf('.XXXX')>=0) return 12000;
  if(w.indexOf('XXX.X')>=0||w.indexOf('X.XXX')>=0||w.indexOf('XX.XX')>=0) return 10000;
  if(w.indexOf('.XXX.')>=0||w.indexOf('.XX.X.')>=0||w.indexOf('.X.XX.')>=0) return 1600;
  if(w.indexOf('XXX')>=0) return 300;
  if(w.indexOf('.XX.X')>=0||w.indexOf('X.XX.')>=0) return 260;
  if(w.indexOf('.XX.')>=0||w.indexOf('.X.X.')>=0) return 120;
  if(w.indexOf('XX')>=0||w.indexOf('X.X')>=0) return 40;
  return 6;
}

/**
 * How much a stone of `who` at (r,c) is worth — attack and shape in one number.
 * @param {number[]} cells - board state
 * @param {number} r
 * @param {number} c
 * @param {number} who - P or A
 * @returns {number} summed window scores across all four directions
 */
function pointValue(cells,r,c,who){
  let total=0;
  for(let d=0;d<4;d++){
    total+=windowValue(windowAt(cells,r,c,DIRS[d][0],DIRS[d][1],who));
  }
  return total;
}

/**
 * The built-in opponent: take a five, block a five, then weigh attack against
 * the opponent's counter-threat at every nearby point.
 * @param {number[]} cells - board state
 * @param {number} who - engine colour to move (A when AI plays)
 * @returns {number} chosen cell index
 */
function localMove(cells,who){
  const opp=3-who;
  const mine=winningPoints(cells,who);
  if(mine.length) return mine[0];
  const theirs=winningPoints(cells,opp);
  if(theirs.length){
    /* Blocking is only worth it if we cannot counter with our own four. */
    let bestBlock=-1, bestBlockValue=-1;
    for(let k=0;k<theirs.length;k++){
      const i=theirs[k];
      const v=pointValue(cells,rowOf(i),colOf(i),who);
      if(v>bestBlockValue){ bestBlockValue=v; bestBlock=i; }
    }
    return bestBlock;
  }

  const list=candidates(cells);
  let best=-Infinity, pick=-1, ties=[];
  for(let k=0;k<list.length;k++){
    const i=list[k];
    const r=rowOf(i), c=colOf(i);
    /* Defend is weighted 15% higher than attack (blocking matters more), with
       bonuses for tengen, a penalty for edge-hugging points, and small random
       jitter so equal moves vary. */
    const attack=pointValue(cells,r,c,who);
    const defend=pointValue(cells,r,c,opp)*1.15;
    const centre=idx(7,7);
    const spread=Math.abs(r-7)+Math.abs(c-7);
    const v=attack+defend+(i===centre?70:0)-spread*0.8+Math.random()*4;
    if(v>best){ best=v; pick=i; ties=[i]; }
    else if(v===best){ ties.push(i); }
  }
  if(pick<0) return list[0];
  return ties.length>1 ? ties[(Math.random()*ties.length)|0] : pick;
}

/* ---------- model helpers (pure) ---------- */
/**
 * A 15-row board, one character per point, plus column numbers under it.
 * X = human, O = AI, . = empty — the compact text form sent to the model.
 * @param {number[]} cells - board state
 * @returns {string} numbered board text
 */
function boardText(cells){
  const rows=[];
  for(let r=0;r<N;r++){
    let line='';
    for(let c=0;c<N;c++){
      const v=cells[idx(r,c)];
      line+= v===P?'X':(v===A?'O':'.');
    }
    rows.push((r+1<10?' ':'')+(r+1)+' '+line.split('').join(' '));
  }
  let cols='   ';
  for(let c=1;c<=N;c++) cols+=(c<10?' ':'')+c+' ';
  rows.push(cols);
  return rows.join('\n');
}

const LETTERS='ABCDEFGHIJKLMNO';
/**
 * Accept {row, col}, "H8", "8,8" or "row 8 column 8" and return a point index or -1.
 * Also rejects occupied points — returns -1 unless the cell is EMPTY.
 * @param {*} value - model-supplied coordinate (object or string)
 * @param {number[]} cells - board state used to verify emptiness
 * @returns {number} cell index or -1 when invalid/occupied/out of range
 */
function matchPoint(value,cells){
  if(value==null) return -1;
  let r=-1, c=-1;
  if(typeof value==='object'){
    const o=value;
    r=Number(o.row!=null?o.row:o.r);
    c=Number(o.col!=null?o.col:(o.c!=null?o.c:o.column));
  }else{
    const s=String(value).trim().toUpperCase();
    let m=s.match(/^([A-O])\s*-?\s*(\d{1,2})$/);           /* H8, h-8 */
    if(m){ c=LETTERS.indexOf(m[1])+1; r=Number(m[2]); }
    else if((m=s.match(/R(?:OW)?\s*(\d{1,2})\D{0,10}C(?:OL(?:UMN)?)?\s*(\d{1,2})/))){
      r=Number(m[1]); c=Number(m[2]);                          /* row 8 column 8 */
    }
    else if((m=s.match(/^(\d{1,2})\s*[,\s]\s*(\d{1,2})$/))){ r=Number(m[1]); c=Number(m[2]); }
  }
  if(!(r>=1&&r<=N&&c>=1&&c<=N)) return -1;
  const i=idx(r-1,c-1);
  return cells[i]===EMPTY ? i : -1;
}
/* ===== RULES END ===== */

/* ------------------------------------------------------------------ *
 * Config (same conventions as the other aikit tools)
 * ------------------------------------------------------------------ */
/**
 * First matching element within root (defaults to document).
 * @param {string} s - CSS selector
 * @param {ParentNode} [r] - scope root
 * @returns {Element|null}
 */
const $=(s,r)=>(r||document).querySelector(s);
/**
 * All elements matching s within root, as an array.
 * @param {string} s - CSS selector
 * @param {ParentNode} [r] - scope root
 * @returns {Element[]}
 */
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
/**
 * HTML-escape a value for safe interpolation into markup.
 * @param {*} s - value to escape (null/undefined become empty string)
 * @returns {string} escaped HTML-safe string
 */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/**
 * Promise that resolves after ms milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const LS_KEY='gomoku-ai';
const DEFAULT_CFG={baseUrl:'',apiKey:'',model:'',temperature:0.2};
const S={cfg:Object.assign({},DEFAULT_CFG)};

/**
 * Persist the AI settings (endpoint/key/model/temperature) to localStorage.
 * Side effect: writes LS_KEY; silently ignores storage errors.
 */
function saveCfg(){ try{ localStorage.setItem(LS_KEY,JSON.stringify({cfg:S.cfg})); }catch(e){} }
/**
 * Restore AI settings from localStorage, merged over DEFAULT_CFG.
 * Side effect: mutates S.cfg on success; ignores parse/storage errors.
 */
function loadCfg(){
  let d=null;
  try{ d=JSON.parse(localStorage.getItem(LS_KEY)||'null'); }catch(e){ d=null; }
  if(d && d.cfg) S.cfg=Object.assign({},DEFAULT_CFG,d.cfg);
}
/* apiKey is only mandatory for api.openai.com; self-hosted gateways may be open. */
/**
 * Whether the configured endpoint and model are usable.
 * An API key is required only for api.openai.com; self-hosted endpoints may be open.
 * @returns {boolean}
 */
function modelReady(){
  const c=S.cfg;
  if(!String(c.baseUrl||'').trim() || !String(c.model||'').trim()) return false;
  if(c.apiKey && c.apiKey.trim()) return true;
  return !/api\.openai\.com/i.test(c.baseUrl);
}
/**
 * Normalize a user-pasted base URL into a .../chat/completions endpoint.
 * Accepts a bare host, a /v1 base, or a full chat/completions path.
 * @param {string} raw - configured baseUrl
 * @returns {string} absolute endpoint URL, or '' for empty input
 */
function resolveEndpoint(raw){
  let u=String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  u=u.replace(/\/+$/,'');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u+'/chat/completions';
  return u+'/v1/chat/completions';
}
/**
 * Derive the /models listing URL from the configured chat endpoint.
 * @returns {string} models endpoint URL ('' if no baseUrl)
 */
function modelsEndpoint(){ return resolveEndpoint(S.cfg.baseUrl).replace(/\/chat\/completions$/i,'')+'/models'; }
/**
 * Build request headers: JSON content type plus Bearer auth when a key is set.
 * @param {object} cfg - settings record
 * @returns {object} headers map
 */
function authHeaders(cfg){
  const h={'Content-Type':'application/json'};
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization='Bearer '+cfg.apiKey.trim();
  return h;
}
/* fetch rejects with TypeError on network failure and AbortError on timeout —
   map both to friendly messages before the generic fallback. */
/**
 * Map a fetch/chat error to a localized user-facing message.
 * AbortError → timeout, TypeError → unreachable, err.status passes through.
 * @param {*} err - thrown error
 * @returns {string} localized message
 */
function describeFetchError(err){
  if(err && err.name==='AbortError') return t('err.timeout');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}

/**
 * POST a chat completion to the configured endpoint (25s abort timeout).
 * @param {Array} messages - OpenAI-style message list
 * @param {object} [opts] - {temperature, maxTokens}
 * @returns {Promise<string>} assistant message content
 * @throws {Error} localized errors for no endpoint, HTTP failure, bad JSON, empty reply
 */
async function chat(messages,opts){
  opts=opts||{};
  const url=resolveEndpoint(S.cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpoint'));
  const body={
    model:S.cfg.model,
    messages:messages,
    temperature: opts.temperature!=null ? opts.temperature : Number(S.cfg.temperature),
    max_tokens: opts.maxTokens || 200,
    stream:false
  };
  const ctrl=typeof AbortController!=='undefined' ? new AbortController() : null;
  const timer=ctrl ? setTimeout(function(){ ctrl.abort(); },25000) : null;
  let res;
  try{
    res=await fetch(url,{method:'POST',headers:authHeaders(S.cfg),body:JSON.stringify(body),signal:ctrl?ctrl.signal:undefined});
  }catch(err){
    if(timer) clearTimeout(timer);
    throw new Error(describeFetchError(err));
  }
  if(timer) clearTimeout(timer);
  if(!res.ok){
    let detail='';
    try{
      const txt=await res.text();
      try{
        const j=JSON.parse(txt);
        detail=(j && j.error && (j.error.message||j.error)) || j.message || '';
      }catch(e2){ detail=txt; }
    }catch(e3){}
    const err=new Error(t('err.requestFailed',{status:res.status})+(detail?': '+String(detail).slice(0,240):''));
    err.status=res.status;
    throw err;
  }
  let data;
  try{ data=await res.json(); }
  catch(e4){ throw new Error(t('err.notJson')); }
  const msg=data && data.choices && data.choices[0] && data.choices[0].message;
  let content=msg ? msg.content : '';
  if(Array.isArray(content)) content=content.map(c=>(c && (c.text||c.content)) || '').join('');
  content=String(content||'').trim();
  if(!content) throw new Error(t('err.emptyReply'));
  return content;
}

/* ------------------------------------------------------------------ *
 * Game state
 * ------------------------------------------------------------------ */
const G={
  phase:'start',       /* start | play | busy | over */
  started:false,
  you:'black',         /* the human's stones: black | white */
  cells:newCells(),
  history:[],          /* {i,who} */
  win:null,
  wonBy:null,
  note:'',
  thought:'',
  hover:-1,
  last:-1,
  cursor:-1,
  busy:false
};
let aiTimer=null;

/* A stone is dark or light by colour; the human is P, the AI is A. */
/**
 * Map a player (P or A) to its stone colour class ('dark'|'light'),
 * honouring the human's chosen colour in G.you.
 * @param {number} who - P or A
 * @returns {string} 'dark' or 'light'
 */
function stoneClass(who){
  const humanDark = G.you!=='white';
  if(who===P) return humanDark?'dark':'light';
  return humanDark?'light':'dark';
}

/* ------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------ */
/**
 * Rebuild the board DOM from G.cells and toggle the 'done' frame class.
 * Side effects: writes #grid.innerHTML, resets the one-shot 'placed'
 * animation state (G.last) after rendering.
 */
function renderGrid(){
  const winSet={};
  if(G.win) G.win.forEach(function(i){ winSet[i]=1; });
  const out=[];
  for(let r=0;r<N;r++){
    for(let c=0;c<N;c++){
      const i=idx(r,c), v=G.cells[i];
      const cls=['cell'];
      if(c===0) cls.push('c0');
      if(c===N-1) cls.push('cl');
      if(r===0) cls.push('r0');
      if(r===N-1) cls.push('rl');
      if(v===P) cls.push('p1');
      if(v===A) cls.push('p2');
      if(winSet[i]) cls.push('win');
      if(i===G.last) cls.push('placed');
      if(i===G.cursor) cls.push('cursor');
      const state= v===P?t('cell.you'):(v===A?t('cell.ai'):t('cell.empty'));
      out.push('<button type="button" class="'+cls.join(' ')+'" data-i="'+i+'" role="gridcell" tabindex="-1"'
        +' aria-label="'+esc(t('cell.aria',{r:r+1,c:c+1,state:state}))+'">'
        +(isStar(r,c)?'<span class="star"></span>':'')
        +'<span class="stone '+stoneClass(v||P)+'"></span>'
        +'</button>');
    }
  }
  $('#grid').innerHTML=out.join('');
  $('#frame').classList.toggle('done',G.phase==='over');
  G.last=-1;   /* the placement animation is one-shot: later renders must not replay it */
}

/**
 * Update the status chip, AI note/thought panel, board meta, legend keys,
 * undo button state and cursor highlight to match the current phase.
 * Side effects: DOM writes only.
 */
function renderStatus(){
  const dot=$('#turnDot'), chip=$('#turnChip'), sub=$('#turnSub');
  const plies=G.history.length;
  const humanStone=stoneClass(P), aiStone=stoneClass(A);
  if(G.phase==='start'){
    chip.textContent=t('status.ready');
    sub.textContent=t('status.choose');
    dot.className='turnDot';
  }else if(G.phase==='busy'){
    chip.textContent=t('status.aiThinking');
    sub.textContent=t('status.move',{n:plies+1});
    dot.className='turnDot '+aiStone+' thinking';
  }else if(G.phase==='over'){
    const won=G.wonBy===P;
    chip.textContent=G.wonBy===0?t('status.draw'):(won?t('status.youWin'):t('status.aiWin'));
    sub.textContent=t('boardMeta.closed');
    dot.className='turnDot '+(G.wonBy===0?'':(won?'done':'bad'));
  }else{
    chip.textContent=t('status.yourMove');
    sub.textContent=t('status.move',{n:plies+1});
    dot.className='turnDot '+humanStone;
  }
  const thought=$('#thought');
  if(G.note){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.note); }
  else if(G.thought){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.thought); }
  else{ thought.hidden=true; thought.textContent=''; }

  $('#boardMeta').textContent=G.phase==='over'?t('boardMeta.closed'):t('boardMeta.open');
  $('#undoBtn').disabled=!G.history.length;
  $('#keyYou').className=humanStone;
  $('#keyAi').className=aiStone;
  $$('#grid .cell').forEach(function(el){
    const i=Number(el.dataset.i);
    el.classList.toggle('cursor',i===G.cursor);
  });
}

/**
 * Full re-render: board grid plus status chrome.
 */
function render(){
  renderGrid();
  renderStatus();
}

/* ------------------------------------------------------------------ *
 * Play
 * ------------------------------------------------------------------ */
/**
 * Show/hide the 'ghost' preview stone on the hovered empty cell.
 * @param {number} i - cell index under the pointer, or -1 to clear
 * Side effects: toggles .ghost classes on grid cells.
 */
function setHover(i){
  if(G.hover===i) return;
  G.hover=i;
  $$('#grid .cell').forEach(function(el){
    const n=Number(el.dataset.i);
    const empty=!el.classList.contains('p1') && !el.classList.contains('p2');
    el.classList.toggle('ghost',empty && n===i);
  });
}

/**
 * Place the human stone at cell i: validates phase/occupancy, applies it,
 * checks for a win or draw, then hands off to the AI turn.
 * @param {number} i - cell index to play
 * Side effects: mutates G.cells/history; may end the game or start AI.
 */
function humanPlace(i){
  if(G.phase!=='play') return;
  if(!(i>=0&&i<N*N)) return;
  if(G.cells[i]!==EMPTY){ toast(t('toast.taken')); return; }
  G.cells[i]=P;
  G.history.push({i:i,who:P});
  G.last=i;
  G.hover=-1;
  G.cursor=i;
  G.note='';
  G.thought='';
  /* Only the new stone can complete a line, so checking through it suffices. */
  const line=lineThrough(G.cells,rowOf(i),colOf(i));
  if(line){ endGame(P,line); return; }
  if(isFull(G.cells)){ endGame(0,null); return; }
  render();
  beginAI();
}

/**
 * Enter the 'busy' phase and schedule the AI's move after a short delay
 * so the human's stone visibly lands first.
 * Side effects: mutates G.phase/G.busy, schedules aiTurn via aiTimer.
 */
function beginAI(){
  G.phase='busy';
  G.busy=true;
  G.note='';
  renderStatus();
  clearTimeout(aiTimer);
  aiTimer=setTimeout(function(){ aiTurn(); },460);
}

/**
 * AI turn: ask the model when configured, else fall back to the built-in
 * engine (with a first-empty-point last resort). Applies the stone, ends the
 * game on win/draw, and warns the human of immediate winning threats.
 * Side effects: mutates board/history/G.*; async.
 */
async function aiTurn(){
  if(G.phase!=='busy') return;
  let i=-1, note='';

  if(modelReady()){
    try{
      const res=await requestModelMove();
      if(res){ i=res.i; note=res.thought||''; }
      else{
        G.note=t('note.modelNoPoint');
        toast(t('note.modelTaken'));
      }
    }catch(err){
      G.note=t('note.endpointError',{err:describeFetchError(err)});
      toast(t('toast.endpointFail',{err:describeFetchError(err)}));
    }
  }

  if(i<0){
    if(!G.note) G.note=t('note.engineLooking');
    renderStatus();
    await sleep(20);
    i=localMove(G.cells,A);
  }
  if(i<0){
    const open=candidates(G.cells);
    i=open.length?open[0]:-1;
  }
  await sleep(240);
  if(i<0||G.cells[i]!==EMPTY){
    const open=candidates(G.cells);
    i=open.length?open[0]:-1;
  }
  if(i<0||G.cells[i]!==EMPTY){ endGame(0,null); return; }

  G.cells[i]=A;
  G.history.push({i:i,who:A});
  G.last=i;
  G.busy=false;
  G.phase='play';
  G.thought=note||G.thought;
  G.note='';
  const line=lineThrough(G.cells,rowOf(i),colOf(i));
  if(line){ endGame(A,line); return; }
  if(isFull(G.cells)){ endGame(0,null); return; }
  render();
  /* Warn the human if the AI's move left them a point that completes five. */
  const threats=winningPoints(G.cells,P);
  if(threats.length) toast(t('toast.humanWin',{point:pointName(threats[0])}));
}

/**
 * Cell index → human-readable point name like "H8" (column letter + row).
 * @param {number} i - cell index
 * @returns {string}
 */
function pointName(i){
  return LETTERS[colOf(i)]+(rowOf(i)+1);
}

/**
 * End the game: mark phase 'over', record the winner and winning line,
 * populate the end dialog and move focus to its close button.
 * @param {number} wonBy - P, A, or 0 for a draw
 * @param {number[]|null} line - winning cell indices, or null
 * Side effects: mutates G.*, writes end-dialog DOM, shows the dialog.
 */
function endGame(wonBy,line){
  clearTimeout(aiTimer);
  G.phase='over';
  G.wonBy=wonBy;
  G.win=line||null;
  G.hover=-1;
  G.cursor=-1;
  render();
  const plies=G.history.length;
  const moves=Math.ceil(plies/2);
  $('#endKicker').textContent=wonBy===0?t('end.kickerDraw'):(wonBy===P?t('end.kickerYou'):t('end.kickerAI'));
  $('#endHeadline').textContent=wonBy===0?t('end.headlineDraw'):(wonBy===P?t('end.headlineYou'):t('end.headlineAI'));
  $('#endBody').textContent=wonBy===0
    ? t('end.bodyDraw')
    : (wonBy===P
      ? t('end.bodyYou',{moves:moves})
      : t('end.bodyAI',{moves:moves}));
  $('#endHint').textContent=t(wonBy===P?'end.hintGood':'end.hintBad');
  $('#endDialog').hidden=false;
  $('#endClose').focus();
}

/**
 * Undo the last move pair: pop plies until the human's move is removed,
 * clear any end-of-game state, and return to the 'play' phase.
 * Side effects: mutates G.cells/history/phase; shows a toast.
 */
function undo(){
  clearTimeout(aiTimer);
  if(!G.history.length){ toast(t('toast.nothingUndo')); return; }
  $('#endDialog').hidden=true;
  G.win=null;
  G.wonBy=null;
  G.last=-1;
  G.cursor=-1;
  /* Pop plies until the human's last move; guard caps it so a corrupted
     history can never loop forever. */
  let guard=0;
  while(G.history.length && guard++<4){
    const m=G.history.pop();
    G.cells[m.i]=EMPTY;
    if(m.who===P) break;
  }
  G.phase='play';
  G.busy=false;
  G.note='';
  G.thought='';
  G.hover=-1;
  render();
  toast(t('toast.undone'));
}

/**
 * Single-select helper: set aria-pressed on the picked button only.
 * @param {string} rowSel - container selector (e.g. '#colourRow')
 * @param {HTMLElement} btn - the chosen button element
 */
function setPick(rowSel,btn){
  $$(rowSel+' .pickBtn').forEach(function(b){ b.setAttribute('aria-pressed', b===btn?'true':'false'); });
}

/**
 * Reset the game to the 'start' phase: empty board, cleared history/dialog,
 * start overlay shown, colour pick re-synced, focus on Start.
 * Side effects: mutates G.*, DOM writes; cancels any pending AI move.
 */
function showStart(){
  clearTimeout(aiTimer);
  G.started=false;
  G.phase='start';
  G.cells=newCells();
  G.history=[];
  G.win=null;
  G.wonBy=null;
  G.note='';
  G.thought='';
  G.hover=-1;
  G.last=-1;
  G.cursor=-1;
  G.busy=false;
  $('#endDialog').hidden=true;
  $('#startOverlay').hidden=false;
  setPick('#colourRow', $('#colourRow [data-colour="'+G.you+'"]'));
  $('#firstLine').textContent=t('how.firstPick')+' '+t('how.firstSuffix');
  render();
  $('#startBtn').focus();
}

/**
 * Begin play: read the chosen stone colour, hide the start overlay, and —
 * when the human picked white — let the AI move first.
 * Side effects: mutates G.*, hides overlay; may schedule aiTurn.
 */
function startGame(){
  const colour=$('#colourRow [aria-pressed="true"]');
  G.you=(colour && colour.dataset.colour)||'black';
  G.started=true;
  G.phase='play';
  G.cursor=idx(7,7);
  $('#startOverlay').hidden=true;
  $('#firstLine').textContent=(G.you==='black'?t('first.youMove'):t('first.aiMove'))+' '+t('how.firstSuffix');
  render();
  if(G.you==='white') beginAI();
}

/* ------------------------------------------------------------------ *
 * Asking the model
 * ------------------------------------------------------------------ */
const AI_SYSTEM=[
  'You are the second player in a game of Gomoku (five in a row) on a 15 by 15 board.',
  'Rows are numbered 1 to 15 from the top, columns 1 to 15 from the left; each point holds one stone.',
  'X is the human, O is you, . is empty. Five of your stones in an unbroken line — across, down or diagonally — wins.',
  'Reply with one JSON object and nothing else: {"row":<1-15>,"col":<1-15>,"thought":"<12 words at most>"}'
].join('\n');

/**
 * Build the user prompt for the model: numbered board plus the lists of
 * points that win for each side right now.
 * @returns {string} prompt text
 */
function aiPrompt(){
  const threats=winningPoints(G.cells,P).map(pointName);
  const mine=winningPoints(G.cells,A).map(pointName);
  return [
    'The board, row 1 at the top (X is the human, O is you):',
    boardText(G.cells),
    '',
    'POINTS THAT COMPLETE FIVE FOR YOU NOW: '+(mine.join(', ')||'none'),
    'POINTS WHERE THE HUMAN WOULD COMPLETE FIVE NEXT: '+(threats.join(', ')||'none'),
    '',
    'Choose one empty point. Reply with JSON only: {"row":<1-15>,"col":<1-15>,"thought":"<12 words>"}'
  ].join('\n');
}

/**
 * Extract a move ({row,col} or loose coordinate) and a short "thought" from
 * raw model output, tolerating markdown fences, nested JSON braces, and
 * plain "H8"/"8,8" coordinate tokens.
 * @param {string} raw - model reply text
 * @returns {{point:*,thought:string}} parsed point (validated later by
 * matchPoint) and thought capped at 160 chars
 */
function parseMoveReply(raw){
  const s=String(raw||'').replace(/```(?:json)?/gi,'');
  let obj=null;
  const start=s.indexOf('{');
  if(start>=0){
    let depth=0, end=-1;
    for(let i=start;i<s.length;i++){
      if(s[i]==='{') depth++;
      else if(s[i]==='}'){ depth--; if(!depth){ end=i; break; } }
    }
    if(end>start){ try{ obj=JSON.parse(s.slice(start,end+1)); }catch(e){ obj=null; } }
  }
  let point=null;
  if(obj){
    if(obj.row!=null || obj.r!=null) point={row:obj.row!=null?obj.row:obj.r, col:obj.col!=null?obj.col:(obj.c!=null?obj.c:obj.column)};
    else if(obj.move!=null) point=obj.move;
  }
  const thought=(obj && (obj.thought||obj.reason||obj.why))||'';
  /* Last resort: grab the first coordinate-looking token ("H8" or "8,8"). */
  if(point==null||point===''){
    const m=s.match(/\b[A-O]\s?\d{1,2}\b/i) || s.match(/\b\d{1,2}\s*,\s*\d{1,2}\b/);
    if(m) point=m[0];
  }
  return {point:point,thought:String(thought).slice(0,160)};
}

/**
 * Ask the model for a move, retrying up to 3 times: illegal/occupied points
 * are fed back with a valid example so the model can self-correct.
 * @returns {Promise<{i:number,thought:string}|null>} cell index + thought,
 * or null when all attempts produced no legal point
 * @throws {Error} propagated from chat() on endpoint/HTTP failure
 * Side effects: updates G.note/G.thought while retrying.
 */
async function requestModelMove(){
  const msgs=[
    {role:'system',content:AI_SYSTEM+AI_LANG_NOTE},
    {role:'user',content:aiPrompt()}
  ];
  const open=candidates(G.cells);
  const example=open.length?pointName(open[0]):'H8';
  /* Up to 3 attempts: illegal points are fed back so the model can correct
     itself before the built-in engine takes the move. */
  for(let attempt=1;attempt<=3;attempt++){
    const raw=await chat(msgs,{temperature:Number(S.cfg.temperature),maxTokens:140});
    const parsed=parseMoveReply(raw);
    const i=matchPoint(parsed.point,G.cells);
    if(i>=0) return {i:i,thought:parsed.thought};

    G.note=t('note.attempt',{n:attempt,point:String(parsed.point&&parsed.point.row!=null?(parsed.point.row+','+parsed.point.col):(parsed.point||'none')).slice(0,10)});
    renderStatus();
    msgs.push({role:'assistant',content:String(raw).slice(0,300)});
    msgs.push({role:'user',content:'That point is taken or does not exist and has been refused. Reply with one empty point such as '+example+', JSON only.'});
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Toast & settings
 * ------------------------------------------------------------------ */
let toastTimer=null;
/**
 * Show a transient toast message, auto-hiding after ms (default 2.6s).
 * @param {string} msg - message text
 * @param {number} [ms] - display duration
 * Side effects: DOM write on #toast; resets toastTimer.
 */
function toast(msg,ms){
  const el=$('#toast');
  el.textContent=msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.classList.remove('show'); },ms||2600);
}

/**
 * Refresh the header AI status pill, model badge and status line from
 * modelReady() — shows either the configured model name or 'local engine'.
 * Side effects: DOM writes only.
 */
function syncAiLabels(){
  const ready=modelReady();
  const name=ready ? String(S.cfg.model||'AI') : t('ai.statusLocal');
  $('#statusText').textContent=name;
  $('#statusPill').classList.toggle('on',ready);
  $('#statusPill').hidden=!ready;
  $('#settingsBtn').hidden=!ready;
  $('#connectBtn').hidden=ready;
  $('#aiBadge').textContent=ready?t('ai.badgeModel'):t('ai.badgeLocal');
  $('#aiLine').textContent=ready
    ? t('ai.lineModel',{name:name})
    : t('ai.lineLocal');
}

/**
 * Populate the settings sheet fields from S.cfg, reset the test result and
 * model chips, and reveal the sheet.
 * Side effects: DOM writes; shows #settingsSheet.
 */
function openSettings(){
  $('#cfgUrl').value=S.cfg.baseUrl||'';
  $('#cfgKey').value=S.cfg.apiKey||'';
  $('#cfgModel').value=S.cfg.model||'';
  $('#cfgTemp').value=String(S.cfg.temperature);
  $('#cfgTempVal').textContent=Number(S.cfg.temperature).toFixed(2);
  $('#cfgResolved').textContent=resolveEndpoint(S.cfg.baseUrl)||'—';
  $('#testResult').textContent='';
  $('#testResult').className='testResult';
  $('#modelChips').hidden=true;
  $('#modelChips').innerHTML='';
  $('#cfgKey').type='password';
  $('#toggleKey').textContent=t('settings.show');
  $('#settingsSheet').hidden=false;
}
/**
 * Hide the settings sheet.
 * Side effects: DOM write on #settingsSheet.
 */
function closeSettings(){ $('#settingsSheet').hidden=true; }

/**
 * Read the settings form into S.cfg, persist it, refresh AI labels, close
 * the sheet and toast whether the AI or the local engine will play.
 * Side effects: mutates S.cfg; localStorage write; DOM writes; toast.
 */
function saveSettings(){
  S.cfg={
    baseUrl:$('#cfgUrl').value.trim()||DEFAULT_CFG.baseUrl,
    apiKey:$('#cfgKey').value,
    model:$('#cfgModel').value.trim()||DEFAULT_CFG.model,
    temperature:Number($('#cfgTemp').value)
  };
  saveCfg();
  syncAiLabels();
  closeSettings();
  toast(modelReady() ? t('toast.savedAI',{model:S.cfg.model}) : t('toast.savedLocal'));
}

/**
 * Send a one-token 'ready' probe through chat() using the form values
 * (without committing them to S.cfg), and report ok/error in #testResult.
 * Side effects: temporarily swaps S.cfg, DOM writes, disables the button.
 */
async function testConnection(){
  const btn=$('#testConn'), out=$('#testResult');
  const cfg={baseUrl:$('#cfgUrl').value.trim(),apiKey:$('#cfgKey').value,model:$('#cfgModel').value.trim(),temperature:0.2};
  if(!cfg.baseUrl || !cfg.model){
    out.textContent=t('settings.testNeedBoth');
    out.className='testResult bad';
    return;
  }
  const prev=Object.assign({},S.cfg);
  S.cfg=cfg;
  btn.disabled=true;
  out.textContent=t('settings.testing');
  out.className='testResult';
  try{
    await chat([{role:'user',content:'Reply with the single word: ready'}],{maxTokens:12,temperature:0});
    out.textContent=t('settings.connected');
    out.className='testResult ok';
  }catch(err){
    out.textContent=describeFetchError(err);
    out.className='testResult bad';
  }finally{
    S.cfg=prev;
    btn.disabled=false;
  }
}

/**
 * Query the endpoint's /models list and render up to 60 model ids as chips
 * that fill the model field when tapped.
 * Side effects: fetch; DOM writes on #modelChips; disables the button.
 */
async function fetchModels(){
  const btn=$('#fetchModels'), box=$('#modelChips');
  btn.disabled=true;
  try{
    const res=await fetch(modelsEndpoint(),{headers:authHeaders(S.cfg)});
    if(!res.ok) throw new Error(t('err.requestFailed',{status:res.status}));
    const data=await res.json();
    const ids=(data && data.data ? data.data : []).map(function(m){ return m && m.id; }).filter(Boolean).slice(0,60);
    if(!ids.length){ toast(t('toast.noModels')); return; }
    box.innerHTML=ids.map(function(id){ return '<button type="button" data-model="'+esc(id)+'">'+esc(id)+'</button>'; }).join('');
    box.hidden=false;
    $$('#modelChips button').forEach(function(b){ b.onclick=function(){ $('#cfgModel').value=b.dataset.model; }; });
  }catch(err){
    toast(describeFetchError(err));
  }finally{
    btn.disabled=false;
  }
}

/* ------------------------------------------------------------------ *
 * Wiring & boot
 * ------------------------------------------------------------------ */
/**
 * Bind all UI event handlers: settings/connect buttons, colour pick, board
 * clicks/hover, keyboard navigation (arrows/Enter/U/Escape), end dialog,
 * settings form, key visibility toggle, temperature/URL live previews,
 * model fetch, and language/share/contact widgets.
 * Side effects: registers listeners only; no state change.
 */
function wire(){
  $('#settingsBtn').onclick=openSettings;
  $('#connectBtn').onclick=openSettings;
  $('#statusPill').onclick=openSettings;
  $('#aiSettingsBtn').onclick=openSettings;
  $('#newBtn').onclick=showStart;
  $('#undoBtn').onclick=undo;
  $('#startBtn').onclick=startGame;
  $$('#colourRow .pickBtn').forEach(function(b){
    b.onclick=function(){ setPick('#colourRow',b); };
  });
  $('#grid').addEventListener('click',function(ev){
    const cell=ev.target.closest('.cell');
    if(!cell) return;
    humanPlace(Number(cell.dataset.i));
  });

  $('#grid').addEventListener('pointerover',function(ev){
    const cell=ev.target.closest('.cell');
    setHover(cell?Number(cell.dataset.i):-1);
  });
  $('#grid').addEventListener('pointerleave',function(){ setHover(-1); });

  document.addEventListener('keydown',function(ev){
    if(ev.key==='Escape'){
      if(!$('#settingsSheet').hidden){ closeSettings(); return; }
      if(!$('#endDialog').hidden){ $('#endDialog').hidden=true; }
      return;
    }
    const tag=(ev.target && ev.target.tagName)||'';
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT') return;
    if(!$('#settingsSheet').hidden || !$('#endDialog').hidden) return;
    if(G.phase!=='play'){ if(ev.key==='u'||ev.key==='U'){ undo(); ev.preventDefault(); } return; }
    const KEYS={ArrowLeft:[-0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]};
    if(KEYS[ev.key]){
      let r=G.cursor>=0?rowOf(G.cursor):7, c=G.cursor>=0?colOf(G.cursor):7;
      r=Math.min(N-1,Math.max(0,r+KEYS[ev.key][0]));
      c=Math.min(N-1,Math.max(0,c+KEYS[ev.key][1]));
      G.cursor=idx(r,c);
      renderStatus();
      ev.preventDefault();
      return;
    }
    if(ev.key==='Enter'||ev.key===' '){
      if(G.cursor>=0){ humanPlace(G.cursor); ev.preventDefault(); }
      return;
    }
    if(ev.key==='u'||ev.key==='U'){ undo(); ev.preventDefault(); }
  });

  $$('[data-close-settings]').forEach(function(b){ b.onclick=closeSettings; });
  $('#settingsForm').addEventListener('submit',function(ev){ ev.preventDefault(); saveSettings(); });
  $('#toggleKey').onclick=function(){
    const k=$('#cfgKey');
    k.type = k.type==='password' ? 'text' : 'password';
    $('#toggleKey').textContent = k.type==='password' ? t('settings.show') : t('settings.hide');
  };
  $('#cfgTemp').oninput=function(){ $('#cfgTempVal').textContent=Number($('#cfgTemp').value).toFixed(2); };
  $('#cfgUrl').oninput=function(){ $('#cfgResolved').textContent=resolveEndpoint($('#cfgUrl').value)||'—'; };
  $('#testConn').onclick=testConnection;
  $('#fetchModels').onclick=fetchModels;
  $('#endClose').onclick=function(){ $('#endDialog').hidden=true; };
  $('#endNew').onclick=function(){ $('#endDialog').hidden=true; showStart(); };
  $$('[data-close-end]').forEach(function(b){ b.onclick=function(){ $('#endDialog').hidden=true; }; });
}

loadCfg();
syncAiLabels();
wire();
showStart();


  /* ---------- Language selector ---------- */
  // Each language is a separate HTML file; picking one navigates to it.
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    const langBtn = langSelect.querySelector('.lang-btn');
    const langMenu = langSelect.querySelector('.lang-menu');
    const langItems = [...langMenu.querySelectorAll('li')];
    const langFull = langBtn.querySelector('.lang-full');
    const langCode = langBtn.querySelector('.lang-code');
    const curFile = location.pathname.split('/').pop() || 'index.html';
    /**
     * Mark the current HTML file's entry as aria-selected and copy its
     * display name/code onto the button label.
     */
    const markLang = () => {
      langItems.forEach(li => {
        const on = li.dataset.value === curFile;
        li.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
      });
    };
    /** Hide the language menu and reset the button's aria-expanded. */
    const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
    markLang();
    langBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = langMenu.hidden;
      langMenu.hidden = !open;
      langBtn.setAttribute('aria-expanded', String(open));
    });
    langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
    document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
  }

  /* ---------- Share ---------- */
  /**
   * Share the page via the Web Share API, falling back to copying the URL.
   * Side effects: may open the OS share sheet or write the clipboard; toast.
   */
  const sharePage = async () => {
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) { await navigator.share(data); }
      else {
        await navigator.clipboard.writeText(location.href);
        toast(t('nav.copied'));
      }
    } catch (e) {}
  };
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', sharePage);
  const footShare = document.getElementById('footShare');
  if (footShare) footShare.addEventListener('click', sharePage);

  /* ---------- Contact dialog ---------- */
  const contactSheet = document.getElementById('contactSheet');
  const contactForm = document.getElementById('contactForm');
  const contactStatus = document.getElementById('contactStatus');
  const cfSend = document.getElementById('cfSend');
  /** Hide the contact sheet dialog. */
  const closeContact = () => { if (contactSheet) contactSheet.hidden = true; };
  document.querySelectorAll('[data-contact-open]').forEach(btn => btn.addEventListener('click', () => {
    if (!contactSheet) return;
    contactStatus.hidden = true; contactStatus.textContent = '';
    contactStatus.className = 'cStatus';
    contactSheet.hidden = false;
    const n = document.getElementById('cfName'); if (n) n.focus();
  }));
  document.querySelectorAll('[data-close-contact]').forEach(el => el.addEventListener('click', closeContact));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact(); });

  if (contactForm) contactForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (cfSend.disabled) return;
    /**
     * Show a validation/send result inside the contact dialog.
     * @param {string} msg - status text
     * @param {boolean} ok - true for success styling, false for error
     */
    const status = (msg, ok) => {
      contactStatus.hidden = false;
      contactStatus.textContent = msg;
      contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
    };
    const name = document.getElementById('cfName').value.trim();
    const email = document.getElementById('cfEmail').value.trim();
    const message = document.getElementById('cfMessage').value.trim();
    if (!name) { status(t('contact.errName'), false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
    if (message.length < 10) { status(t('contact.errMessage'), false); return; }
    cfSend.disabled = true;
    const sendLabel = cfSend.querySelector('span');
    const oldLabel = sendLabel ? sendLabel.textContent : '';
    if (sendLabel) sendLabel.textContent = t('contact.sending');
    try {
      const body = new URLSearchParams({
        name, email, message,
        website: document.querySelector('#contactForm [name="website"]').value || ''
      });
      const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        contactForm.reset();
        status(t('contact.success'), true);
        setTimeout(closeContact, 2200);
      } else {
        status(t('contact.error'), false);
      }
    } catch (e) {
      status(t('contact.error'), false);
    } finally {
      cfSend.disabled = false;
      if (sendLabel) sendLabel.textContent = oldLabel;
    }
  });

})();
