
const express = require('express');
const bodyParser = require('body-parser');
const chrono = require('chrono-node');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const recs = require('./recommendation');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-this';
const PORT = process.env.PORT || 4000;

const app = express();
app.use(cors());
app.use(bodyParser.json());

// In-memory DB (simple). You can replace with persistent DB later.
const db = {
  users: [],
  boards: [],
  lists: [],
  cards: [],
};

// Helpers
function nowIso(){ return (new Date()).toISOString(); }
function respondError(res, code, message){ return res.status(code).json({ error: message }); }
function findUserByEmail(e){ return db.users.find(u => u.email && u.email.toLowerCase() === (e||'').toLowerCase()); }

function signToken(user){
  const payload = { id: user.id, email: user.email, name: user.name || '' };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });
}

function requireAuth(req, res, next){
  const auth = req.headers.authorization;
  if(!auth) return respondError(res, 401, 'Missing Authorization header');
  const parts = auth.split(' ');
  const token = parts.length === 2 ? parts[1] : parts[0];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    return next();
  } catch(e){
    return respondError(res, 401, 'Invalid or expired token');
  }
}

// Routes

app.get('/api/ping', (req,res) => res.json({ ok:true, time: nowIso() }));

app.post('/api/register', (req,res) => {
  const { email, name, password } = req.body;
  if(!email || !password) return respondError(res,400,'email & password required');
  if(findUserByEmail(email)) return respondError(res,400,'Email already registered');
  const user = { id: uuidv4(), email, name: name||email.split('@')[0], passwordHash: password };
  db.users.push(user);
  const token = signToken(user);
  return res.json({ user: { id: user.id, email: user.email, name: user.name }, token });
});

app.post('/api/login', (req,res) => {
  const { email, password } = req.body;
  if(!email || !password) return respondError(res,400,'email & password required');
  const user = findUserByEmail(email);
  if(!user || user.passwordHash !== password) return respondError(res,401,'Invalid credentials');
  const token = signToken(user);
  return res.json({ user: { id: user.id, email: user.email, name: user.name }, token });
});

// Create board
app.post('/api/boards', requireAuth, (req,res) => {
  const { title } = req.body;
  if(!title) return respondError(res,400,'title required');
  const id = uuidv4();
  const board = { id, title, ownerId: req.user.id, memberships: [req.user.id], lists: [], createdAt: nowIso() };
  db.boards.push(board);
  return res.json(board);
});

// Invite
app.post('/api/boards/:id/invite', requireAuth, (req,res) => {
  const { id } = req.params;
  const { email } = req.body;
  if(!email) return respondError(res,400,'email required');
  const board = db.boards.find(b=>b.id===id);
  if(!board) return respondError(res,404,'Board not found');
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  let user = findUserByEmail(email);
  if(!user){
    user = { id: uuidv4(), email, name: email.split('@')[0], passwordHash: null };
    db.users.push(user);
  }
  if(!board.memberships.includes(user.id)) board.memberships.push(user.id);
  return res.json({ ok:true, boardId: id, invitedUser: { id: user.id, email: user.email }});
});

// Get board with lists & cards
app.get('/api/boards/:id', requireAuth, (req,res) => {
  const { id } = req.params;
  const board = db.boards.find(b=>b.id===id);
  if(!board) return respondError(res,404,'Board not found');
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  const lists = db.lists.filter(l => l.boardId === id).sort((a,b)=>(a.position||0)-(b.position||0))
    .map(l => ({ ...l, cards: l.cards.map(cid => db.cards.find(c=>c.id===cid)) }));
  const members = board.memberships.map(uid => {
    const u = db.users.find(x=>x.id===uid);
    return u ? { id:u.id, email:u.email, name:u.name } : { id: uid };
  });
  return res.json({ ...board, lists, members });
});

// Create list
app.post('/api/boards/:id/lists', requireAuth, (req,res) => {
  const { id } = req.params;
  const { title } = req.body;
  if(!title) return respondError(res,400,'title required');
  const board = db.boards.find(b=>b.id===id);
  if(!board) return respondError(res,404,'Board not found');
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  const list = { id: uuidv4(), boardId: id, title, position: db.lists.filter(l=>l.boardId===id).length, cards: [] };
  db.lists.push(list);
  board.lists.push(list.id);
  return res.json(list);
});

// Create card
app.post('/api/lists/:listId/cards', requireAuth, (req,res) => {
  const { listId } = req.params;
  const { title, description, labels } = req.body;
  if(!title) return respondError(res,400,'title required');
  const list = db.lists.find(l=>l.id===listId);
  if(!list) return respondError(res,404,'List not found');
  const board = db.boards.find(b=>b.id===list.boardId);
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  const card = {
    id: uuidv4(),
    listId,
    title,
    description: description || '',
    dueDate: null,
    labels: Array.isArray(labels) ? labels : [],
    position: list.cards.length,
    createdBy: req.user.id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.cards.push(card);
  list.cards.push(card.id);
  return res.json(card);
});

// Update card
app.put('/api/cards/:id', requireAuth, (req,res) => {
  const { id } = req.params;
  const card = db.cards.find(c=>c.id===id);
  if(!card) return respondError(res,404,'Card not found');
  const list = db.lists.find(l=>l.id===card.listId);
  const board = db.boards.find(b=>b.id===list.boardId);
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  const { title, description, dueDate, labels, moveToListId } = req.body;
  if(title !== undefined) card.title = title;
  if(description !== undefined) card.description = description;
  if(dueDate !== undefined) card.dueDate = dueDate;
  if(labels !== undefined) card.labels = labels;
  if(moveToListId){
    const targetList = db.lists.find(l=>l.id===moveToListId && l.boardId===board.id);
    if(!targetList) return respondError(res,400,'Target list invalid');
    const fromList = db.lists.find(l=>l.id===card.listId);
    fromList.cards = fromList.cards.filter(cid=>cid!==card.id);
    targetList.cards.push(card.id);
    card.listId = targetList.id;
  }
  card.updatedAt = nowIso();
  return res.json(card);
});

// Apply recommendation
app.post('/api/cards/:id/apply-recommendation', requireAuth, (req,res) => {
  const { id } = req.params;
  const { action } = req.body;
  const card = db.cards.find(c=>c.id===id);
  if(!card) return respondError(res,404,'Card not found');
  const list = db.lists.find(l=>l.id===card.listId);
  const board = db.boards.find(b=>b.id===list.boardId);
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  if(!action || !action.type) return respondError(res,400,'action required');
  if(action.type === 'dueDate'){
    card.dueDate = action.value;
    card.updatedAt = nowIso();
    return res.json({ ok:true, card });
  } else if(action.type === 'moveList'){
    let targetList = db.lists.find(l=>l.id===action.value && l.boardId===board.id);
    if(!targetList){
      targetList = db.lists.find(l=>l.title.toLowerCase() === String(action.value).toLowerCase() && l.boardId===board.id);
    }
    if(!targetList){
      const newList = { id: uuidv4(), boardId: board.id, title: action.value, position: db.lists.filter(l=>l.boardId===board.id).length, cards: [] };
      db.lists.push(newList);
      board.lists.push(newList.id);
      targetList = newList;
    }
    const fromList = db.lists.find(l=>l.id===card.listId);
    fromList.cards = fromList.cards.filter(cid=>cid!==card.id);
    targetList.cards.push(card.id);
    card.listId = targetList.id;
    card.updatedAt = nowIso();
    return res.json({ ok:true, card, movedTo: targetList });
  } else {
    return respondError(res,400,'Unknown action.type');
  }
});

// Recommendations endpoint (delegates to recommendation.js)
app.get('/api/boards/:id/recommendations', requireAuth, (req,res) => {
  const { id } = req.params;
  const board = db.boards.find(b=>b.id===id);
  if(!board) return respondError(res,404,'Board not found');
  if(!board.memberships.includes(req.user.id)) return respondError(res,403,'Not a member');
  // collect lists & cards
  const lists = db.lists.filter(l=>l.boardId===id).sort((a,b)=>(a.position||0)-(b.position||0));
  const allCards = lists.flatMap(l=>l.cards.map(cid=>db.cards.find(c=>c.id===cid)));
  const recsResult = recs.recommendationsForBoardSimple(allCards, lists);
  return res.json(recsResult);
});


// Helper: list boards for current user
app.get('/api/me/boards', requireAuth, (req,res) => {
  const boards = db.boards.filter(b => b.memberships.includes(req.user.id)).map(b => ({ id: b.id, title: b.title }));
  return res.json(boards);
});

app.listen(PORT, ()=> console.log('Server listening on', PORT));
