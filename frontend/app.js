// frontend/app.js
const API_BASE = 'http://localhost:4000/api';
let token = localStorage.getItem('mt_token') || null;
let currentBoard = null;

function headers(){
  return token ? { 'Authorization': 'Bearer ' + token, 'Content-Type':'application/json' } : { 'Content-Type':'application/json' };
}

async function api(path, opts={}){
  const res = await fetch(API_BASE + path, {
    method: opts.method || 'GET',
    headers: { ...(opts.headers||{}), ...(headers()) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await res.json();
  if(!res.ok) throw new Error(j.error || 'Request failed');
  return j;
}

document.getElementById('register').addEventListener('click', async ()=>{
  try{
    const email = document.getElementById('email').value, password = document.getElementById('password').value;
    const j = await api('/register', { method:'POST', body:{ email, password }});
    token = j.token; localStorage.setItem('mt_token', token);
    alert('Registered');
    refreshBoards();
  }catch(e){alert(e.message)}
});
document.getElementById('login').addEventListener('click', async ()=>{
  try{
    const email = document.getElementById('email').value, password = document.getElementById('password').value;
    const j = await api('/login', { method:'POST', body:{ email, password }});
    token = j.token; localStorage.setItem('mt_token', token);
    alert('Logged in');
    refreshBoards();
  }catch(e){alert(e.message)}
});

document.getElementById('createBoard').addEventListener('click', async ()=>{
  try{
    const title = document.getElementById('boardTitle').value.trim();
    if(!title) return alert('enter title');
    await api('/boards', { method:'POST', body:{ title }});
    document.getElementById('boardTitle').value = '';
    refreshBoards();
  }catch(e){alert(e.message)}
});

async function refreshBoards(){
  // server does not expose listing of all boards, but we will call a special endpoint /me/boards - create fallback
  try{
    const res = await fetch('http://localhost:4000/api/me/boards', { headers: headers() });
    const boards = await res.json();
    const sel = document.getElementById('boardsSelect'); sel.innerHTML='';
    boards.forEach(b => { const o = document.createElement('option'); o.value=b.id; o.textContent=b.title; sel.appendChild(o); });
  }catch(e){}
}

document.getElementById('openBoard').addEventListener('click', async ()=>{
  const id = document.getElementById('boardsSelect').value;
  if(!id) return alert('select board');
  openBoard(id);
});

document.getElementById('addList').addEventListener('click', async ()=>{
  try{
    const title = document.getElementById('newListTitle').value.trim();
    if(!title) return alert('enter list title');
    await api('/boards/' + currentBoard.id + '/lists', { method:'POST', body:{ title }});
    document.getElementById('newListTitle').value='';
    openBoard(currentBoard.id);
  }catch(e){alert(e.message)}
});

document.getElementById('refreshRecs').addEventListener('click', async ()=>{
  try{
    const recs = await api('/boards/' + currentBoard.id + '/recommendations');
    renderRecs(recs);
  }catch(e){alert(e.message)}
});

async function openBoard(id){
  try{
    const b = await api('/boards/' + id);
    currentBoard = b;
    document.getElementById('boardArea').style.display='block';
    document.getElementById('boardName').textContent = b.title;
    renderLists(b.lists);
    const recs = await api('/boards/' + id + '/recommendations');
    renderRecs(recs);
  }catch(e){alert(e.message)}
}

function renderLists(lists){
  const container = document.getElementById('lists');
  container.innerHTML = '';
  lists.forEach(list=>{
    const div = document.createElement('div'); div.className='list';
    const h = document.createElement('h3'); h.textContent = list.title; div.appendChild(h);
    const inpt = document.createElement('input'); inpt.placeholder='card title';
    const btn = document.createElement('button'); btn.textContent='Add';
    btn.addEventListener('click', async ()=>{
      const title = inpt.value.trim(); if(!title) return alert('enter title');
      await api('/lists/' + list.id + '/cards', { method:'POST', body:{ title }});
      inpt.value='';
      openBoard(currentBoard.id);
    });
    div.appendChild(inpt); div.appendChild(btn);
    list.cards.forEach(card=>{
      const c = document.createElement('div'); c.className='card';
      c.innerHTML = '<strong>' + card.title + '</strong><div>' + (card.description||'') + '</div>';
      div.appendChild(c);
    });
    container.appendChild(div);
  });
}

function renderRecs(recs){
  const container = document.getElementById('recs');
  container.innerHTML = '<h3>Recommendations</h3>';
  if(!recs || !recs.recsPerCard || recs.recsPerCard.length===0) { container.innerHTML += '<div>No recommendations</div>'; return; }
  recs.recsPerCard.forEach(rc=>{
    const title = document.createElement('div'); title.textContent = 'Card: ' + rc.cardId; container.appendChild(title);
    rc.recs.forEach(r=>{
      const box = document.createElement('div'); box.style.border='1px solid #eee'; box.style.padding='6px'; box.style.margin='6px 0';
      box.innerHTML = '<div><strong>' + r.type + '</strong> (' + (r.confidence||'') + ')</div><div>' + (r.reason||'') + '</div>';
      if(r.type==='dueDate') {
        const btn = document.createElement('button'); btn.textContent='Apply due'; btn.addEventListener('click', async ()=>{
          await api('/cards/' + rc.cardId + '/apply-recommendation', { method:'POST', body:{ action:{ type:'dueDate', value: r.suggestion } }});
          openBoard(currentBoard.id);
        });
        box.appendChild(btn);
      } else if(r.type==='moveList'){
        const btn = document.createElement('button'); btn.textContent='Move'; btn.addEventListener('click', async ()=>{
          await api('/cards/' + rc.cardId + '/apply-recommendation', { method:'POST', body:{ action:{ type:'moveList', value: r.listId || r.suggestion } }});
          openBoard(currentBoard.id);
        });
        box.appendChild(btn);
      } else if(r.type==='relatedCards'){
        r.suggestion.forEach(rel=>{ const el = document.createElement('div'); el.textContent = rel.title + ' (' + rel.score + ')'; box.appendChild(el); });
      }
      container.appendChild(box);
    });
  });
}

// init
refreshBoards();
