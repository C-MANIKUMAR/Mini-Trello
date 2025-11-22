
function tokenize(text){
  if(!text) return [];
  return String(text).toLowerCase().replace(/[^a-z0-9\s]/g,' ').split(/\s+/).filter(w=>w.length>2);
}

function buildTfIdf(docs){
  const tf = docs.map(doc=>{
    const toks = tokenize(doc);
    const m = {};
    toks.forEach(t => m[t] = (m[t]||0)+1);
    return m;
  });
  const docCount = docs.length;
  const df = {};
  tf.forEach(m => { Object.keys(m).forEach(t => df[t] = (df[t]||0) + 1); });
  const idf = {};
  Object.keys(df).forEach(t => idf[t] = Math.log(1 + docCount / df[t]));
  const vectors = tf.map(m => {
    const vec = {};
    Object.keys(m).forEach(t => vec[t] = m[t] * idf[t]);
    return vec;
  });
  return vectors;
}

function cosine(a,b){
  let num=0, na=0, nb=0;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.forEach(k=>{
    const va = a[k]||0, vb = b[k]||0;
    num += va*vb; na += va*va; nb += vb*vb;
  });
  if(na===0 || nb===0) return 0;
  return num / (Math.sqrt(na)*Math.sqrt(nb));
}

function parseDateWithChrono(chrono, text){
  try {
    const d = chrono.parseDate(text||'');
    return d ? d.toISOString() : null;
  } catch(e){ return null; }
}

function recommendationsForBoardSimple(allCards, lists){
  // allCards: array of card objects
  const chrono = require('chrono-node');
  const docs = allCards.map(c => (c.title||'') + ' ' + (c.description||''));
  const vectors = buildTfIdf(docs);
  const recsPerCard = allCards.map((card, idx) => {
    const recs = [];
    const text = ((card.title||'') + ' ' + (card.description||'')).toLowerCase();
    // date extraction
    const parsed = parseDateWithChrono(chrono, card.description || card.title || '');
    if(parsed) recs.push({ type: 'dueDate', suggestion: parsed, reason: 'explicit date parsed', confidence: 0.95 });
    else if(/\b(urgent|asap|immediately|priority)\b/i.test(text)) {
      const d = new Date(); d.setDate(d.getDate()+1);
      recs.push({ type:'dueDate', suggestion: d.toISOString(), reason:'contains urgency', confidence:0.7 });
    }
    // list movement rules
    const keywordsToList = [
      { regex: /\b(started|in progress|working on|begin|implemented)\b/i, listTitle: 'In Progress' },
      { regex: /\b(review|please review|code review|peer review)\b/i, listTitle: 'Review' },
      { regex: /\b(done|completed|finished)\b/i, listTitle: 'Done' },
      { regex: /\b(blocked|waiting|blocked by|dependency)\b/i, listTitle: 'Blocked' },
    ];
    for(const rule of keywordsToList){
      if(rule.regex.test(text)){
        const targetList = lists.find(l => l.title.toLowerCase() === rule.listTitle.toLowerCase());
        if(targetList) recs.push({ type:'moveList', suggestion: rule.listTitle, listId: targetList.id, reason: 'keyword match', confidence:0.9 });
        else recs.push({ type:'moveList', suggestion: rule.listTitle, listId: null, reason: 'keyword match (no list)', confidence:0.6 });
        break;
      }
    }
    // related cards
    const related = [];
    for(let j=0;j<vectors.length;j++){
      if(j===idx) continue;
      const score = cosine(vectors[idx], vectors[j]);
      if(score > 0.2) related.push({ cardId: allCards[j].id, title: allCards[j].title, score: Number(score.toFixed(3)) });
    }
    related.sort((a,b)=>b.score-a.score);
    if(related.length) recs.push({ type:'relatedCards', suggestion: related.slice(0,4), reason:'tf-idf similarity', confidence:0.6 });
    // inactivity
    const updatedAt = new Date(card.updatedAt || card.createdAt);
    const days = (Date.now() - updatedAt.getTime()) / (1000*60*60*24);
    if(days > 7) recs.push({ type:'followUp', suggestion: `Not updated for ${Math.floor(days)} days`, reason:'inactivity', confidence:0.5 });
    return { cardId: card.id, recs };
  });
  return { recsPerCard };
}

module.exports = { recommendationsForBoardSimple };
