// ============================================================
// Notecard Catalog — app.js
// Vanilla JS + Supabase (auth, Postgres storage via RLS)
// ============================================================

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------------- App state ----------------
const state = {
  user: null,
  sets: [],               // dashboard list, each with card_count / last_score
  currentSet: null,       // { id, title, description }
  currentCards: [],       // cards for the open set
  editingCardId: null,    // set when modal-card is used to edit
  editingSetId: null,     // set when modal-set is used to edit

  flip: { queue: [], index: 0 },
  quiz: { queue: [], index: 0, correct: 0, answers: [], locked: false }
};

// ---------------- DOM refs ----------------
const el = (id) => document.getElementById(id);

const screens = {
  auth: el('screen-auth'),
  app: el('screen-app')
};
const views = {
  dashboard: el('view-dashboard'),
  set: el('view-set'),
  flip: el('view-flip'),
  quiz: el('view-quiz'),
  results: el('view-results')
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.add('hidden'));
  screens[name].classList.remove('hidden');
}

function showView(name) {
  Object.values(views).forEach(v => v.classList.add('hidden'));
  views[name].classList.remove('hidden');
}

function toast(msg, isErr = false) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.toggle('err', isErr);
  t.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function setLoading(on) {
  el('loading-line').classList.toggle('hidden', !on);
}

// ============================================================
// AUTH
// ============================================================

let authMode = 'signin'; // or 'signup'

el('auth-switch-btn').addEventListener('click', () => {
  authMode = authMode === 'signin' ? 'signup' : 'signin';
  el('auth-title').textContent = authMode === 'signin' ? 'Sign in' : 'Create account';
  el('auth-submit-btn').textContent = authMode === 'signin' ? 'Sign in' : 'Create account';
  el('auth-switch-text').textContent = authMode === 'signin' ? 'Need an account?' : 'Already have one?';
  el('auth-switch-btn').textContent = authMode === 'signin' ? 'Create one' : 'Sign in';
  hideAuthMessage();
});

function showAuthMessage(msg, type) {
  const box = el('auth-message');
  box.textContent = msg;
  box.className = `auth-message show ${type}`;
}
function hideAuthMessage() {
  el('auth-message').className = 'auth-message';
}

el('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAuthMessage();
  const email = el('auth-email').value.trim();
  const password = el('auth-password').value;
  const btn = el('auth-submit-btn');
  btn.disabled = true;

  try {
    if (authMode === 'signin') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.user && !data.session) {
        showAuthMessage('Account created — check your email to confirm, then sign in.', 'info');
        authMode = 'signin';
        el('auth-title').textContent = 'Sign in';
        el('auth-submit-btn').textContent = 'Sign in';
      }
    }
  } catch (err) {
    showAuthMessage(err.message || 'Something went wrong.', 'error');
  } finally {
    btn.disabled = false;
  }
});

el('signout-btn').addEventListener('click', async () => {
  await supabase.auth.signOut();
});

supabase.auth.onAuthStateChange((_event, session) => {
  if (session && session.user) {
    state.user = session.user;
    el('user-email').textContent = session.user.email;
    showScreen('app');
    goToDashboard();
  } else {
    state.user = null;
    showScreen('auth');
  }
});

// ============================================================
// DASHBOARD — study sets
// ============================================================

el('back-to-dashboard').addEventListener('click', goToDashboard);

async function goToDashboard() {
  showView('dashboard');
  await loadSets();
}

async function loadSets() {
  setLoading(true);
  const { data: sets, error } = await supabase
    .from('study_sets')
    .select('id, title, description, created_at')
    .order('created_at', { ascending: false });

  if (error) { toast(error.message, true); setLoading(false); return; }

  // card counts, done with one query per set kept simple & explicit
  const enriched = await Promise.all((sets || []).map(async (s) => {
    const { count } = await supabase
      .from('cards')
      .select('id', { count: 'exact', head: true })
      .eq('set_id', s.id);

    const { data: lastAttempt } = await supabase
      .from('quiz_attempts')
      .select('correct_count, total_count')
      .eq('set_id', s.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    return { ...s, cardCount: count || 0, lastAttempt };
  }));

  state.sets = enriched;
  renderDashboard();
  setLoading(false);
}

function renderDashboard() {
  el('dashboard-count').textContent =
    `${state.sets.length} set${state.sets.length === 1 ? '' : 's'} on the shelf`;

  const grid = el('set-grid');
  grid.innerHTML = '';

  state.sets.forEach((s, i) => {
    const tab = document.createElement('button');
    tab.className = 'set-tab';
    tab.innerHTML = `
      <span class="index-label">No. ${String(i + 1).padStart(2, '0')}</span>
      <h3></h3>
      <p class="desc"></p>
      <div class="meta-row">
        <span>${s.cardCount} card${s.cardCount === 1 ? '' : 's'}</span>
        ${s.lastAttempt
          ? `<span class="score-badge">${Math.round(100 * s.lastAttempt.correct_count / s.lastAttempt.total_count)}% last try</span>`
          : `<span>not quizzed yet</span>`}
      </div>
    `;
    tab.querySelector('h3').textContent = s.title;
    tab.querySelector('.desc').textContent = s.description || 'No description yet.';
    tab.addEventListener('click', () => openSet(s.id));
    grid.appendChild(tab);
  });

  const newTab = document.createElement('button');
  newTab.className = 'new-set-tab';
  newTab.innerHTML = `<span class="plus">+</span><span>New study set</span>`;
  newTab.addEventListener('click', () => openSetModal());
  grid.appendChild(newTab);

  if (state.sets.length === 0) {
    // grid already shows the "new set" tab, no separate empty state needed
  }
}

// ---- create / edit study set modal ----

el('modal-set-cancel').addEventListener('click', () => closeModal('modal-set'));

function openSetModal(existing = null) {
  state.editingSetId = existing ? existing.id : null;
  el('modal-set-title').textContent = existing ? 'Edit study set' : 'New study set';
  el('modal-set-submit').textContent = existing ? 'Save changes' : 'Save set';
  el('set-title-input').value = existing ? existing.title : '';
  el('set-desc-input').value = existing ? (existing.description || '') : '';
  openModal('modal-set');
  el('set-title-input').focus();
}

el('modal-set-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = el('set-title-input').value.trim();
  const description = el('set-desc-input').value.trim();
  if (!title) return;

  setLoading(true);
  const editingId = state.editingSetId;
  if (editingId) {
    const { error } = await supabase.from('study_sets')
      .update({ title, description })
      .eq('id', editingId);
    if (error) { toast(error.message, true); setLoading(false); return; }
    toast('Study set updated.');
  } else {
    const { error } = await supabase.from('study_sets')
      .insert({ title, description, user_id: state.user.id });
    if (error) { toast(error.message, true); setLoading(false); return; }
    toast('Study set created.');
  }
  setLoading(false);
  closeModal('modal-set');

  // if we edited the set currently open in the detail view, refresh it in place
  if (editingId && state.currentSet && state.currentSet.id === editingId) {
    state.currentSet = { ...state.currentSet, title, description };
    el('set-detail-title').textContent = title;
    el('set-detail-desc').textContent = description || 'No description yet.';
    if (!views.set.classList.contains('hidden')) {
      await loadSets();
      return;
    }
  }
  await loadSets();
  if (views.dashboard.classList.contains('hidden') === false) renderDashboard();
});

el('edit-set-btn').addEventListener('click', () => {
  if (!state.currentSet) return;
  openSetModal(state.currentSet);
});

el('delete-set-btn').addEventListener('click', async () => {
  if (!state.currentSet) return;
  if (!confirm(`Delete "${state.currentSet.title}" and all its notecards? This can't be undone.`)) return;
  setLoading(true);
  const { error } = await supabase.from('study_sets').delete().eq('id', state.currentSet.id);
  setLoading(false);
  if (error) { toast(error.message, true); return; }
  toast('Study set deleted.');
  goToDashboard();
});

// ============================================================
// SET DETAIL — card list
// ============================================================

async function openSet(setId) {
  setLoading(true);
  const { data: set, error } = await supabase
    .from('study_sets').select('*').eq('id', setId).single();
  if (error) { toast(error.message, true); setLoading(false); return; }

  state.currentSet = set;
  await loadCards(setId);
  showView('set');
  el('set-detail-title').textContent = set.title;
  el('set-detail-desc').textContent = set.description || 'No description yet.';
  setLoading(false);
}

async function loadCards(setId) {
  const { data: cards, error } = await supabase
    .from('cards').select('*').eq('set_id', setId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) { toast(error.message, true); return; }
  state.currentCards = cards || [];
  renderCardList();
}

function renderCardList() {
  const list = el('card-list');
  list.innerHTML = '';

  if (state.currentCards.length === 0) {
    list.innerHTML = `<div class="empty-state">No notecards yet. Add your first one to start building this set.</div>`;
    return;
  }

  state.currentCards.forEach((c, i) => {
    const row = document.createElement('div');
    row.className = 'card-row';
    row.innerHTML = `
      <span class="num">${i + 1}</span>
      <span class="q"></span>
      <span class="a"></span>
      <span class="row-actions">
        <button class="btn-link edit-btn">Edit</button>
        <button class="btn-link btn-danger del-btn">Delete</button>
      </span>
    `;
    row.querySelector('.q').textContent = c.question;
    row.querySelector('.a').textContent = c.answer;
    row.querySelector('.edit-btn').addEventListener('click', () => openCardModal(c));
    row.querySelector('.del-btn').addEventListener('click', () => deleteCard(c.id));
    list.appendChild(row);
  });
}

async function deleteCard(cardId) {
  if (!confirm('Delete this notecard?')) return;
  const { error } = await supabase.from('cards').delete().eq('id', cardId);
  if (error) { toast(error.message, true); return; }
  toast('Notecard deleted.');
  await loadCards(state.currentSet.id);
}

// ---- create / edit card modal ----

el('add-card-btn').addEventListener('click', () => openCardModal());
el('modal-card-cancel').addEventListener('click', () => closeModal('modal-card'));

function openCardModal(existing = null) {
  state.editingCardId = existing ? existing.id : null;
  el('modal-card-title').textContent = existing ? 'Edit notecard' : 'New notecard';
  el('modal-card-submit').textContent = existing ? 'Save changes' : 'Save notecard';
  el('card-question-input').value = existing ? existing.question : '';
  el('card-answer-input').value = existing ? existing.answer : '';
  openModal('modal-card');
  el('card-question-input').focus();
}

el('modal-card-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const question = el('card-question-input').value.trim();
  const answer = el('card-answer-input').value.trim();
  if (!question || !answer) return;

  setLoading(true);
  if (state.editingCardId) {
    const { error } = await supabase.from('cards')
      .update({ question, answer })
      .eq('id', state.editingCardId);
    if (error) { toast(error.message, true); setLoading(false); return; }
    toast('Notecard updated.');
  } else {
    const position = state.currentCards.length;
    const { error } = await supabase.from('cards')
      .insert({ question, answer, set_id: state.currentSet.id, position });
    if (error) { toast(error.message, true); setLoading(false); return; }
    toast('Notecard added.');
  }
  setLoading(false);
  closeModal('modal-card');
  await loadCards(state.currentSet.id);
}); 

// ============================================================
// MODAL helpers
// ============================================================

function openModal(id) { el(id).classList.remove('hidden'); }
function closeModal(id) { el(id).classList.add('hidden'); }
[['modal-set', 'modal-set'], ['modal-card', 'modal-card']].forEach(([overlayId]) => {
  el(overlayId).addEventListener('click', (e) => {
    if (e.target.id === overlayId) closeModal(overlayId);
  });
});

// ============================================================
// SHUFFLE helper
// ============================================================

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ============================================================
// DISTRACTOR GENERATION
// Prefer real answers from other cards in the same set (they're
// naturally plausible-but-wrong for this topic). If the set is
// too small to supply 3 unique ones, synthesize plausible wrong
// answers from the correct answer's own text.
// ============================================================

function generateDistractors(correctAnswer, allCards) {
  const pool = shuffle(
    allCards
      .map(c => c.answer.trim())
      .filter(a => a && a.toLowerCase() !== correctAnswer.trim().toLowerCase())
  );

  // de-dupe
  const seen = new Set([correctAnswer.trim().toLowerCase()]);
  const distractors = [];
  for (const candidate of pool) {
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(candidate);
    if (distractors.length === 3) break;
  }

  // fill any remaining slots with synthesized variants
  let attempts = 0;
  while (distractors.length < 3 && attempts < 25) {
    attempts++;
    const variant = synthesizeVariant(correctAnswer, distractors.length + attempts);
    const key = variant.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      distractors.push(variant);
    }
  }

  return distractors.slice(0, 3);
}

function synthesizeVariant(answer, seed) {
  const trimmed = answer.trim();

  // Numeric answers: offset the number
  const numMatch = trimmed.match(/-?\d+(\.\d+)?/);
  if (numMatch) {
    const original = parseFloat(numMatch[0]);
    const offsets = [1, -1, 2, -2, 5, -5, 10, -10];
    const offset = offsets[seed % offsets.length] * (Math.abs(original) < 5 ? 1 : Math.ceil(Math.abs(original) * 0.1));
    let changed = original + (offset === 0 ? 1 : offset);
    if (Number.isInteger(original)) changed = Math.round(changed);
    return trimmed.replace(numMatch[0], String(changed));
  }

  // Multi-word answers: shuffle word order
  const words = trimmed.split(/\s+/);
  if (words.length >= 3) {
    const shuffled = shuffle(words);
    const asString = shuffled.join(' ');
    if (asString.toLowerCase() !== trimmed.toLowerCase()) return asString;
  }

  // Two-word answers: swap the words
  if (words.length === 2) {
    return `${words[1]} ${words[0]}`;
  }

  // Single word / short phrase fallback templates
  const templates = [
    `Not ${trimmed}`,
    `${trimmed} (incorrect)`,
    `Opposite of ${trimmed}`,
    `${trimmed}, reversed`
  ];
  return templates[seed % templates.length];
}

// ============================================================
// STUDY MODE — flip cards
// ============================================================

el('study-flip-btn').addEventListener('click', () => {
  if (state.currentCards.length === 0) { toast('Add some notecards first.', true); return; }
  state.flip.queue = shuffle(state.currentCards);
  state.flip.index = 0;
  showView('flip');
  el('flip-set-title').textContent = state.currentSet.title;
  renderFlipCard();
});

el('flip-back-btn').addEventListener('click', () => showView('set'));

function renderFlipCard() {
  const card = state.flip.queue[state.flip.index];
  const flipEl = el('flip-card');
  flipEl.classList.remove('flipped');
  el('flip-question').textContent = card.question;
  el('flip-answer').textContent = card.answer;
  el('flip-count').textContent = `${state.flip.index + 1} / ${state.flip.queue.length}`;
  el('flip-progress-fill').style.width = `${((state.flip.index + 1) / state.flip.queue.length) * 100}%`;
  el('flip-prev').disabled = state.flip.index === 0;
  el('flip-next').disabled = state.flip.index === state.flip.queue.length - 1;
}

el('flip-card').addEventListener('click', () => {
  el('flip-card').classList.toggle('flipped');
});

el('flip-prev').addEventListener('click', (e) => {
  e.stopPropagation();
  if (state.flip.index > 0) { state.flip.index--; renderFlipCard(); }
});
el('flip-next').addEventListener('click', (e) => {
  e.stopPropagation();
  if (state.flip.index < state.flip.queue.length - 1) { state.flip.index++; renderFlipCard(); }
});

// ============================================================
// STUDY MODE — quiz (multiple choice)
// ============================================================

el('study-quiz-btn').addEventListener('click', () => startQuiz());
el('quiz-back-btn').addEventListener('click', () => showView('set'));
el('results-back-btn').addEventListener('click', () => showView('set'));
el('results-retry-btn').addEventListener('click', () => startQuiz());

function startQuiz() {
  if (state.currentCards.length < 2) {
    toast('Add at least 2 notecards to enable quiz mode.', true);
    return;
  }
  state.quiz = {
    queue: shuffle(state.currentCards),
    index: 0,
    correct: 0,
    answers: [], // { question, correct, chosen, wasCorrect }
    locked: false
  };
  showView('quiz');
  el('quiz-next-btn').classList.add('hidden');
  renderQuizQuestion();
}

function renderQuizQuestion() {
  const q = state.quiz;
  const card = q.queue[q.index];
  q.locked = false;

  el('quiz-progress-label').textContent = `Question ${q.index + 1} of ${q.queue.length}`;
  el('quiz-score-label').textContent = `Correct: ${q.correct}`;
  el('quiz-progress-fill').style.width = `${(q.index / q.queue.length) * 100}%`;
  el('quiz-question-text').textContent = card.question;
  el('quiz-feedback').textContent = '';
  el('quiz-feedback').className = 'quiz-feedback';
  el('quiz-next-btn').classList.add('hidden');

  const distractors = generateDistractors(card.answer, state.currentCards);
  const options = shuffle([card.answer, ...distractors]);
  const letters = ['A', 'B', 'C', 'D'];

  const optionsEl = el('quiz-options');
  optionsEl.innerHTML = '';
  options.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className = 'quiz-option';
    btn.innerHTML = `<span class="opt-letter">${letters[i]}</span><span class="opt-text"></span>`;
    btn.querySelector('.opt-text').textContent = opt;
    btn.addEventListener('click', () => selectAnswer(opt, card, btn, optionsEl));
    optionsEl.appendChild(btn);
  });
}

function selectAnswer(chosen, card, btnEl, optionsEl) {
  const q = state.quiz;
  if (q.locked) return;
  q.locked = true;

  const isCorrect = chosen.trim().toLowerCase() === card.answer.trim().toLowerCase();
  if (isCorrect) q.correct++;

  q.answers.push({ question: card.question, correct: card.answer, chosen, wasCorrect: isCorrect });

  // lock all options, mark correct/incorrect
  Array.from(optionsEl.children).forEach(btn => {
    btn.disabled = true;
    const text = btn.querySelector('.opt-text').textContent;
    if (text.trim().toLowerCase() === card.answer.trim().toLowerCase()) {
      btn.classList.add('correct');
    } else if (btn === btnEl) {
      btn.classList.add('incorrect');
    }
  });

  const fb = el('quiz-feedback');
  fb.textContent = isCorrect ? 'Correct!' : `Not quite — the answer was "${card.answer}"`;
  fb.className = `quiz-feedback ${isCorrect ? 'correct-text' : 'incorrect-text'}`;

  el('quiz-score-label').textContent = `Correct: ${q.correct}`;
  el('quiz-next-btn').classList.remove('hidden');
  el('quiz-next-btn').textContent = q.index < q.queue.length - 1 ? 'Next question →' : 'See results →';
}

el('quiz-next-btn').addEventListener('click', async () => {
  const q = state.quiz;
  if (q.index < q.queue.length - 1) {
    q.index++;
    renderQuizQuestion();
  } else {
    el('quiz-progress-fill').style.width = '100%';
    await finishQuiz();
  }
});

async function finishQuiz() {
  const q = state.quiz;
  const pct = Math.round((q.correct / q.queue.length) * 100);

  // best-effort: log the attempt (won't block results if it fails)
  try {
    await supabase.from('quiz_attempts').insert({
      set_id: state.currentSet.id,
      user_id: state.user.id,
      correct_count: q.correct,
      total_count: q.queue.length
    });
  } catch (_) { /* non-critical */ }

  el('results-pct').textContent = pct;
  el('results-caption').textContent = `${q.correct} of ${q.queue.length} correct`;

  const detail = el('results-detail');
  detail.innerHTML = '';
  q.answers.forEach(a => {
    const row = document.createElement('div');
    row.className = `results-row ${a.wasCorrect ? 'right' : 'wrong'}`;
    row.innerHTML = `
      <span class="mark">${a.wasCorrect ? '✓' : '✗'}</span>
      <span class="rr-text"></span>
    `;
    const textSpan = row.querySelector('.rr-text');
    const qP = document.createElement('div');
    qP.textContent = a.question;
    textSpan.appendChild(qP);
    if (!a.wasCorrect) {
      const yourP = document.createElement('div');
      yourP.className = 'rr-your';
      yourP.textContent = `You chose: ${a.chosen} — correct: ${a.correct}`;
      textSpan.appendChild(yourP);
    }
    detail.appendChild(row);
  });

  showView('results');
}

// ============================================================
// Boot
// ============================================================

(async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session && session.user) {
    state.user = session.user;
    el('user-email').textContent = session.user.email;
    showScreen('app');
    goToDashboard();
  } else {
    showScreen('auth');
  }
})();
