(() => {
  'use strict';

  const DATA = window.CDHA_DATA;
  const TOPICS = DATA.topics;
  const ALL_QS = DATA.questions;
  const TOPIC_MAP = Object.fromEntries(TOPICS.map(t => [t.id, t.name]));

  const STORE_KEY = 'cdha_pwa_state_v1';
  const loadState = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        done: new Set(raw.done || []),
        wrong: new Set(raw.wrong || []),
        star: new Set(raw.star || []),
        shuffleQ: !!raw.shuffleQ,
        shuffleOpt: !!raw.shuffleOpt,
        autoExplain: raw.autoExplain !== false,
      };
    } catch {
      return { done: new Set(), wrong: new Set(), star: new Set(), shuffleQ: false, shuffleOpt: false, autoExplain: true };
    }
  };
  const saveState = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        done: [...state.done],
        wrong: [...state.wrong],
        star: [...state.star],
        shuffleQ: state.shuffleQ,
        shuffleOpt: state.shuffleOpt,
        autoExplain: state.autoExplain,
      }));
    } catch {}
  };

  const state = loadState();
  let session = null; // { mode: 'practice'|'exam', title, items: [{q, opts}], idx, answers: Map<qid, {chosen:[], revealed:bool, correct:bool|null}>, timerId, secsLeft, submitted }

  const $ = (id) => document.getElementById(id);
  const appMain = $('appMain');
  const bottomBar = $('quizBottomBar');
  const topProgressWrap = $('topProgressWrap');
  const topProgressFill = $('topProgressFill');
  const timerPill = $('timerPill');
  const topSubtitle = $('topSubtitle');

  const esc = (s) => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const md = (s) => esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // --- Theme (modern-web-guidance: dark-mode-toggle) ---
  const colorMeta = document.querySelector('meta[name="color-scheme"]');
  const applyThemeUI = () => {
    let val = 'system';
    try { val = localStorage.getItem('color-scheme') || 'system'; } catch {}
    colorMeta.content = val === 'system' ? 'light dark' : val;
    document.querySelectorAll('.seg-btn[data-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === val);
    });
  };
  document.querySelectorAll('.seg-btn[data-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.theme;
      try {
        if (t === 'system') localStorage.removeItem('color-scheme');
        else localStorage.setItem('color-scheme', t);
      } catch {}
      applyThemeUI();
    });
  });
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applyThemeUI();
  });

  // --- Dialog light-dismiss fallback for Safari (modern-web-guidance) ---
  const initDialogs = () => {
    const dialogs = document.querySelectorAll('dialog');
    dialogs.forEach(d => {
      d.addEventListener('close', () => { d.returnValue = ''; });
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
        dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, dialog)) dialog.close(); });
      }
    }
  };

  // --- Timer ---
  const stopTimer = () => {
    if (session && session.timerId) {
      clearInterval(session.timerId);
      session.timerId = null;
    }
    timerPill.hidden = true;
  };
  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // --- Start Session ---
  const startSession = ({ mode, title, qs, examMinutes = 30 }) => {
    stopTimer();
    if (!qs.length) return;
    const ordered = (mode === 'exam' || state.shuffleQ) ? shuffle(qs) : qs.slice();
    const doShuffleOpt = (mode === 'exam' || state.shuffleOpt);
    const items = ordered.map(q => {
      let opts = q.opts.slice();
      if (doShuffleOpt && opts.length > 1 && !q.noShuffle) {
        opts = shuffle(opts);
      }
      return { q, opts };
    });

    session = {
      mode,
      title,
      items,
      idx: 0,
      answers: new Map(),
      timerId: null,
      secsLeft: examMinutes * 60,
      submitted: false,
    };

    topSubtitle.textContent = title;
    bottomBar.hidden = false;
    topProgressWrap.hidden = false;

    if (mode === 'exam') {
      timerPill.hidden = false;
      timerPill.textContent = fmtTime(session.secsLeft);
      session.timerId = setInterval(() => {
        if (!session || session.submitted) return stopTimer();
        session.secsLeft--;
        timerPill.textContent = fmtTime(Math.max(0, session.secsLeft));
        if (session.secsLeft <= 0) submitExam();
      }, 1000);
    }
    renderQuestion();
  };

  // --- Render Home ---
  const renderHome = () => {
    stopTimer();
    session = null;
    bottomBar.hidden = true;
    topProgressWrap.hidden = true;
    topSubtitle.textContent = `${ALL_QS.length} câu • 5 chuyên đề`;

    const wrongCount = state.wrong.size;
    const noteCount = ALL_QS.filter(q => q.note).length;
    const starCount = state.star.size;
    const doneCount = state.done.size;

    appMain.innerHTML = `
      <section class="hero-card">
        <div class="hero-top">
          <div>
            <h1 class="hero-title">Ôn Thi Trắc Nghiệm CĐHA</h1>
            <p class="hero-sub">${ALL_QS.length} câu chuẩn bài giảng • Kèm giải thích, ${ALL_QS.filter(q => q.img).length} ảnh phim &amp; chạy 100% Offline</p>
          </div>
        </div>
        <div class="stats-row">
          <div class="stat-box"><strong>${doneCount}/${ALL_QS.length}</strong><span>Đã làm đúng</span></div>
          <div class="stat-box"><strong>${wrongCount}</strong><span>Câu hay sai</span></div>
          <div class="stat-box"><strong>${starCount}</strong><span>Đã đánh dấu</span></div>
        </div>
      </section>

      <div class="quick-actions">
        <button type="button" class="action-card primary" id="actExam40">
          <strong>Thi thử 40 câu / 30 phút</strong>
          <span>Trộn câu &amp; trộn đáp án giống thi thật</span>
        </button>
        <button type="button" class="action-card" id="actAll">
          <strong>Ôn toàn bộ ${ALL_QS.length} câu</strong>
          <span>Chấm ngay &amp; hiện giải thích chi tiết</span>
        </button>
        <button type="button" class="action-card warn-card" id="actWrong" ${wrongCount ? '' : 'disabled'}>
          <strong>Ôn lại câu làm sai (${wrongCount})</strong>
          <span>${wrongCount ? 'Luyện riêng các câu bạn vừa nhầm' : 'Chưa có câu sai nào'}</span>
        </button>
        <button type="button" class="action-card" id="actNotes">
          <strong>${noteCount} câu lệch ảnh / bẫy đề</strong>
          <span>Xem nhanh các câu ảnh cũ khoanh nhầm</span>
        </button>
        ${starCount ? `
        <button type="button" class="action-card" id="actStar">
          <strong>Câu đã gắn sao (${starCount})</strong>
          <span>Ôn lại các câu bạn tự đánh dấu</span>
        </button>` : ''}
      </div>

      <h2 class="section-heading">Ôn theo Chuyên đề</h2>
      <div class="topic-list">
        ${TOPICS.map(t => {
          const tQs = ALL_QS.filter(q => q.cd === t.id);
          const tDone = tQs.filter(q => state.done.has(q.id)).length;
          return `
            <button type="button" class="topic-item" data-topic="${t.id}">
              <div class="topic-info">
                <strong>Chuyên đề ${t.id}: ${esc(t.name)}</strong>
                <small>Đã nắm chắc: ${tDone}/${t.count} câu</small>
              </div>
              <span class="topic-pill">${t.count} câu →</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    $('actExam40').onclick = () => {
      const mcq = ALL_QS.filter(q => q.type !== 'recall');
      startSession({ mode: 'exam', title: 'Thi thử 40 câu (30 phút)', qs: shuffle(mcq).slice(0, 40), examMinutes: 30 });
    };
    $('actAll').onclick = () => startSession({ mode: 'practice', title: `Ôn toàn bộ ${ALL_QS.length} câu`, qs: ALL_QS });
    $('actWrong').onclick = () => startSession({ mode: 'practice', title: `Ôn câu sai (${wrongCount})`, qs: ALL_QS.filter(q => state.wrong.has(q.id)) });
    $('actNotes').onclick = () => startSession({ mode: 'practice', title: `${noteCount} câu lệch ảnh / bẫy đề`, qs: ALL_QS.filter(q => q.note) });
    if ($('actStar')) {
      $('actStar').onclick = () => startSession({ mode: 'practice', title: `Câu gắn sao (${starCount})`, qs: ALL_QS.filter(q => state.star.has(q.id)) });
    }
    appMain.querySelectorAll('.topic-item').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.topic);
        startSession({ mode: 'practice', title: `Chuyên đề ${id}: ${TOPIC_MAP[id]}`, qs: ALL_QS.filter(q => q.cd === id) });
      };
    });
  };

  // --- Render Question ---
  const isCorrectAnswer = (q, chosen) => {
    if (q.type === 'recall') return chosen[0] === 'OK';
    if (chosen.length !== q.ans.length) return false;
    const s = new Set(chosen);
    return q.ans.every(k => s.has(k));
  };

  const renderQuestion = () => {
    const item = session.items[session.idx];
    const q = item.q;
    const rec = session.answers.get(q.id) || { chosen: [], revealed: false, correct: null };
    const showResult = (session.mode === 'practice' && rec.revealed) || (session.mode === 'exam' && session.submitted);
    const total = session.items.length;

    topProgressFill.style.width = `${((session.idx + 1) / total) * 100}%`;
    $('gridCounter').textContent = `${session.idx + 1} / ${total}`;
    $('btnPrev').disabled = session.idx === 0;
    const isLast = session.idx === total - 1;
    $('btnNext').textContent = isLast
      ? (session.mode === 'exam' && !session.submitted ? 'Nộp bài ✓' : 'Hoàn thành ✓')
      : 'Tiếp →';

    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
    const optsHtml = q.type === 'recall'
      ? `
        <div class="recall-actions">
          ${!showResult
            ? `<button type="button" id="btnRevealRecall" class="btn-primary btn-full">Hiện đáp án chuẩn</button>`
            : `<button type="button" id="btnRecallOk" class="btn-primary">Đã thuộc ✓</button>
               <button type="button" id="btnRecallAgain" class="btn-secondary">Cần ôn lại</button>`
          }
        </div>`
      : `
        <div class="opts-list">
          ${item.opts.map((o, i) => {
            const isSel = rec.chosen.includes(o.k);
            const isAns = q.ans.includes(o.k);
            let cls = 'opt-btn';
            if (showResult) {
              if (isAns) cls += ' correct';
              else if (isSel && !isAns) cls += ' wrong';
            } else if (isSel) {
              cls += ' selected';
            }
            return `
              <button type="button" class="${cls}" data-k="${o.k}" ${showResult ? 'disabled' : ''}>
                <span class="opt-key">${labels[i] || o.k}</span>
                <span>${md(o.t)}</span>
              </button>
            `;
          }).join('')}
        </div>
        ${q.type === 'multi' && !showResult ? `
          <div class="multi-submit">
            <button type="button" id="btnMultiCheck" class="btn-primary btn-full" ${rec.chosen.length ? '' : 'disabled'}>
              Chốt đáp án (đã chọn ${rec.chosen.length})
            </button>
          </div>` : ''}
      `;

    appMain.innerHTML = `
      <article class="quiz-card">
        <div class="q-meta">
          <div class="q-badges">
            <span class="badge badge-accent">Chuyên đề ${q.cd} • Câu ${q.num}</span>
            ${q.type === 'multi' ? '<span class="badge badge-warn">Chọn nhiều đáp án</span>' : ''}
            ${q.note ? '<span class="badge badge-warn">Có lưu ý lệch ảnh</span>' : ''}
          </div>
          <button type="button" id="btnStar" class="star-btn ${state.star.has(q.id) ? 'active' : ''}">
            ${state.star.has(q.id) ? '★ Đã lưu' : '☆ Đánh dấu'}
          </button>
        </div>

        <p class="q-stem">${md(q.q)}</p>

        ${q.img ? `
          <div class="q-img-wrap">
            <button type="button" id="btnZoomImg" class="q-img-btn" aria-label="Phóng to ảnh phim">
              <img src="${q.img}" alt="Hình ảnh chẩn đoán minh họa">
              <div class="q-img-hint">Chạm vào ảnh để phóng to xem rõ phim</div>
            </button>
          </div>` : ''}

        ${optsHtml}

        ${showResult && (state.autoExplain || session.mode === 'exam' || q.type === 'recall') ? `
          <div class="explain-box">
            <span class="exp-title">Đáp án đúng: ${esc(q.ansText)}</span>
            <div>${md(q.exp)}</div>
          </div>
          ${q.note ? `<div class="note-box"><strong>Lưu ý đối chiếu ảnh / đề cũ:</strong> ${md(q.note)}</div>` : ''}
        ` : ''}
      </article>
    `;

    $('btnStar').onclick = () => {
      if (state.star.has(q.id)) state.star.delete(q.id);
      else state.star.add(q.id);
      saveState();
      renderQuestion();
    };

    if ($('btnZoomImg')) {
      $('btnZoomImg').onclick = () => {
        $('imgDialogEl').src = q.img;
        $('imgDialogCaption').textContent = `Chuyên đề ${q.cd} • Câu ${q.num}`;
        $('imgDialog').showModal();
      };
    }

    if (q.type === 'recall') {
      if ($('btnRevealRecall')) {
        $('btnRevealRecall').onclick = () => {
          session.answers.set(q.id, { chosen: [], revealed: true, correct: null });
          renderQuestion();
        };
      }
      if ($('btnRecallOk')) {
        $('btnRecallOk').onclick = () => {
          session.answers.set(q.id, { chosen: ['OK'], revealed: true, correct: true });
          state.done.add(q.id);
          state.wrong.delete(q.id);
          saveState();
          goNext();
        };
      }
      if ($('btnRecallAgain')) {
        $('btnRecallAgain').onclick = () => {
          session.answers.set(q.id, { chosen: ['AGAIN'], revealed: true, correct: false });
          state.wrong.add(q.id);
          saveState();
          goNext();
        };
      }
    } else if (!showResult) {
      appMain.querySelectorAll('.opt-btn').forEach(btn => {
        btn.onclick = () => {
          const k = btn.dataset.k;
          if (q.type === 'single') {
            const ok = isCorrectAnswer(q, [k]);
            session.answers.set(q.id, { chosen: [k], revealed: session.mode === 'practice', correct: ok });
            if (session.mode === 'practice') {
              if (ok) { state.done.add(q.id); state.wrong.delete(q.id); }
              else { state.wrong.add(q.id); }
              saveState();
            }
            renderQuestion();
          } else {
            const next = new Set(rec.chosen);
            if (next.has(k)) next.delete(k); else next.add(k);
            session.answers.set(q.id, { chosen: [...next], revealed: false, correct: null });
            renderQuestion();
          }
        };
      });
      if ($('btnMultiCheck')) {
        $('btnMultiCheck').onclick = () => {
          const cur = session.answers.get(q.id) || { chosen: [] };
          const ok = isCorrectAnswer(q, cur.chosen);
          session.answers.set(q.id, { chosen: cur.chosen, revealed: session.mode === 'practice', correct: ok });
          if (session.mode === 'practice') {
            if (ok) { state.done.add(q.id); state.wrong.delete(q.id); }
            else { state.wrong.add(q.id); }
            saveState();
          }
          renderQuestion();
        };
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const submitExam = () => {
    stopTimer();
    session.submitted = true;
    let right = 0;
    for (const item of session.items) {
      const q = item.q;
      const rec = session.answers.get(q.id) || { chosen: [] };
      const ok = isCorrectAnswer(q, rec.chosen);
      session.answers.set(q.id, { chosen: rec.chosen, revealed: true, correct: ok });
      if (ok) { right++; state.done.add(q.id); state.wrong.delete(q.id); }
      else { state.wrong.add(q.id); }
    }
    saveState();
    const total = session.items.length;
    const pct = Math.round((right / total) * 100);
    bottomBar.hidden = true;
    appMain.innerHTML = `
      <section class="result-card">
        <span class="badge badge-accent">${esc(session.title)}</span>
        <div class="result-score">${right}/${total}</div>
        <p class="hero-sub">Đạt <strong>${pct}%</strong> • ${total - right} câu sai đã được tự động lưu vào mục <em>Ôn câu sai</em>.</p>
        <div class="result-actions">
          <button type="button" id="btnReviewAll" class="btn-primary">Xem lại chi tiết bài làm</button>
          <button type="button" id="btnBackHome" class="btn-secondary">Về trang chủ</button>
        </div>
      </section>
    `;
    $('btnReviewAll').onclick = () => {
      session.idx = 0;
      bottomBar.hidden = false;
      renderQuestion();
    };
    $('btnBackHome').onclick = renderHome;
  };

  const goNext = () => {
    if (!session) return;
    if (session.idx < session.items.length - 1) {
      session.idx++;
      renderQuestion();
    } else if (session.mode === 'exam' && !session.submitted) {
      submitExam();
    } else {
      renderHome();
    }
  };

  $('btnHome').onclick = renderHome;
  $('btnPrev').onclick = () => { if (session && session.idx > 0) { session.idx--; renderQuestion(); } };
  $('btnNext').onclick = goNext;

  $('btnGrid').onclick = () => {
    if (!session) return;
    const grid = $('gridCells');
    grid.innerHTML = session.items.map((item, i) => {
      const rec = session.answers.get(item.q.id);
      let cls = 'q-cell';
      if (i === session.idx) cls += ' cur';
      else if (rec && (session.mode === 'practice' || session.submitted)) {
        if (rec.correct === true) cls += ' ok';
        else if (rec.correct === false) cls += ' err';
      } else if (rec && rec.chosen.length) {
        cls += ' ans';
      }
      return `<button type="button" class="${cls}" data-i="${i}">${i + 1}</button>`;
    }).join('');
    grid.querySelectorAll('.q-cell').forEach(btn => {
      btn.onclick = () => {
        session.idx = Number(btn.dataset.i);
        $('gridDialog').close();
        renderQuestion();
      };
    });
    $('gridSubmitWrap').hidden = !(session.mode === 'exam' && !session.submitted);
    $('gridDialog').showModal();
  };
  $('btnSubmitExamFromGrid').onclick = () => { $('gridDialog').close(); submitExam(); };

  // Settings
  $('btnSettings').onclick = () => {
    $('chkShuffleQ').checked = state.shuffleQ;
    $('chkShuffleOpt').checked = state.shuffleOpt;
    $('chkAutoExplain').checked = state.autoExplain;
    applyThemeUI();
    $('settingsDialog').showModal();
  };
  $('chkShuffleQ').onchange = (e) => { state.shuffleQ = e.target.checked; saveState(); };
  $('chkShuffleOpt').onchange = (e) => { state.shuffleOpt = e.target.checked; saveState(); };
  $('chkAutoExplain').onchange = (e) => { state.autoExplain = e.target.checked; saveState(); };
  $('btnResetProgress').onclick = () => {
    state.done.clear();
    state.wrong.clear();
    state.star.clear();
    saveState();
    $('settingsDialog').close();
    renderHome();
  };

  // Search
  const renderSearch = (kw) => {
    const q = kw.trim().toLowerCase();
    const hits = q
      ? ALL_QS.filter(item =>
          item.q.toLowerCase().includes(q) ||
          item.exp.toLowerCase().includes(q) ||
          item.opts.some(o => o.t.toLowerCase().includes(q))
        ).slice(0, 30)
      : ALL_QS.slice(0, 12);
    $('searchResults').innerHTML = hits.length
      ? hits.map(item => `
          <button type="button" class="search-hit" data-id="${item.id}">
            <strong>Chuyên đề ${item.cd} • Câu ${item.num} (Đáp án: ${esc(item.ansText)})</strong>
            <span>${esc(item.q.slice(0, 120))}${item.q.length > 120 ? '…' : ''}</span>
          </button>
        `).join('')
      : '<p class="hero-sub">Không tìm thấy câu hỏi phù hợp.</p>';
    $('searchResults').querySelectorAll('.search-hit').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.id);
        const found = ALL_QS.find(x => x.id === id);
        $('searchDialog').close();
        if (found) {
          startSession({ mode: 'practice', title: `Tra cứu: CĐ ${found.cd} • Câu ${found.num}`, qs: [found] });
          session.answers.set(found.id, { chosen: found.ans.slice(), revealed: true, correct: true });
          renderQuestion();
        }
      };
    });
  };
  $('btnSearchOpen').onclick = () => {
    $('searchInput').value = '';
    renderSearch('');
    $('searchDialog').showModal();
  };
  $('searchInput').addEventListener('input', (e) => renderSearch(e.target.value));

  document.addEventListener('keydown', (e) => {
    if (!session || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowLeft' && session.idx > 0) { session.idx--; renderQuestion(); }
    if (e.key === 'ArrowRight') goNext();
  });

  initDialogs();
  applyThemeUI();
  renderHome();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
