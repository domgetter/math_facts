(function () {
  "use strict";

  const MIN = 1;
  const MAX = 12;
  const NORMAL_QUESTIONS = 20;
  const STORAGE_KEY = "mathFactsPersonalBest";
  const RECENT_KEY = "mathFactsRecent";
  const INSTA_KEY = "mathFactsInstaMode";
  const FACTORS_KEY = "mathFactsFactors";
  const DAY_MS = 24 * 60 * 60 * 1000;

  const factorAEl = document.getElementById("factor-a");
  const factorBEl = document.getElementById("factor-b");
  const answerEl = document.getElementById("answer");
  const formEl = document.getElementById("answer-form");
  const feedbackEl = document.getElementById("feedback");
  const scoreEl = document.getElementById("score");
  const streakEl = document.getElementById("streak");
  const progressEl = document.getElementById("progress");
  const actionButton = document.getElementById("action-button");
  const all144IdleBtn = document.getElementById("all144-idle");
  const gameEl = document.getElementById("game");
  const resultsEl = document.getElementById("results");
  const resultsGridEl = document.getElementById("results-grid");
  const resultsSummaryEl = document.getElementById("results-summary");
  const roundSummaryEl = document.getElementById("round-summary");
  const viewModeButtons = document.querySelectorAll(".view-mode");
  const playAgainEl = document.getElementById("play-again");
  const instaToggle = document.getElementById("insta-toggle");
  const cardEl = document.querySelector(".card");
  const all144Buttons = document.querySelectorAll(".all-144-btn");
  const resetButtons = document.querySelectorAll(".reset-stats-btn");
  const viewResultsButtons = document.querySelectorAll(".view-results-btn");
  const filterEl = document.getElementById("factor-filter");
  const factorGridEl = document.getElementById("factor-grid");
  const factorAllEl = document.getElementById("factor-all");
  const factorClearEl = document.getElementById("factor-clear");
  const factorWarningEl = document.getElementById("factor-warning");

  let currentA = 1;
  let currentB = 1;
  let score = 0;
  let streak = 0;
  let started = false;
  let questionStart = 0;
  let questionsDone = 0;
  let queue = [];
  let totalThisRound = 0;

  // One record per question this round: { a, b, ms } — ms is total time
  // to answer it correctly, including retries after a wrong guess.
  let times = [];

  // All-time best ms per cell, keyed "a x b", persisted across rounds
  // and page reloads. Loaded once at startup.
  const personalBest = loadPersonalBest();

  // Rolling log of individual answers within the last 24h, each
  // { a, b, ms, t }. Used to compute the "Last 24h" best per cell.
  let recentLog = loadRecent();

  // Which grid the results page currently shows: "all" or "24h".
  let currentMode = "all";

  // Factors (1..12) the player has enabled. A fact a×b is asked only if
  // a or b is selected. Persisted across sessions.
  let selectedFactors = loadFactors();

  function loadFactors() {
    try {
      const raw = window.localStorage.getItem(FACTORS_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          const set = new Set(arr.filter(function (n) { return n >= MIN && n <= MAX; }));
          if (set.size) return set;
        }
      }
    } catch (e) {
      /* fall through to default */
    }
    const all = new Set();
    for (let n = MIN; n <= MAX; n++) all.add(n);
    return all;
  }

  function saveFactors() {
    try {
      window.localStorage.setItem(
        FACTORS_KEY,
        JSON.stringify(Array.from(selectedFactors))
      );
    } catch (e) {
      /* ignore */
    }
  }

  // All facts a×b (1..12) where a or b is an enabled factor.
  function allowedPairs() {
    const list = [];
    for (let a = MIN; a <= MAX; a++) {
      for (let b = MIN; b <= MAX; b++) {
        if (selectedFactors.has(a) || selectedFactors.has(b)) {
          list.push({ a: a, b: b });
        }
      }
    }
    return list;
  }

  function renderFactorButtons() {
    factorGridEl.innerHTML = "";
    for (let n = MIN; n <= MAX; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "factor-btn" + (selectedFactors.has(n) ? " active" : "");
      btn.textContent = n;
      btn.dataset.n = n;
      btn.addEventListener("click", function () {
        const num = Number(btn.dataset.n);
        if (selectedFactors.has(num)) {
          selectedFactors.delete(num);
        } else {
          selectedFactors.add(num);
        }
        btn.classList.toggle("active");
        factorWarningEl.hidden = true;
        saveFactors();
      });
      factorGridEl.appendChild(btn);
    }
  }

  // Returns true if at least one factor is selected; otherwise warns.
  function ensureFactors() {
    if (selectedFactors.size === 0) {
      factorWarningEl.hidden = false;
      return false;
    }
    factorWarningEl.hidden = true;
    return true;
  }

  function loadPersonalBest() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function savePersonalBest() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(personalBest));
    } catch (e) {
      /* storage unavailable — keep bests in memory for this session */
    }
  }

  function pruneRecent(arr) {
    const cutoff = Date.now() - DAY_MS;
    return arr.filter(function (r) {
      return r.t >= cutoff;
    });
  }

  function loadRecent() {
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      return pruneRecent(raw ? JSON.parse(raw) : []);
    } catch (e) {
      return [];
    }
  }

  function saveRecent() {
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(recentLog));
    } catch (e) {
      /* storage unavailable — keep log in memory for this session */
    }
  }

  // Best (minimum) ms per cell among answers in the last 24h.
  function recentBestMap() {
    recentLog = pruneRecent(recentLog);
    const map = {};
    recentLog.forEach(function (r) {
      const key = r.a + "x" + r.b;
      if (!(key in map) || r.ms < map[key]) {
        map[key] = r.ms;
      }
    });
    return map;
  }

  // Fisher-Yates in place.
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  // 20 questions sampled (with replacement) from the enabled facts,
  // never repeating the same fact twice in a row.
  function buildNormalList() {
    const pool = allowedPairs();
    const list = [];
    let prev = null;
    for (let i = 0; i < NORMAL_QUESTIONS; i++) {
      let pick;
      if (pool.length === 1) {
        pick = pool[0]; // only one option — repeat is unavoidable
      } else {
        do {
          pick = pool[Math.floor(Math.random() * pool.length)];
        } while (prev && pick.a === prev.a && pick.b === prev.b);
      }
      list.push(pick);
      prev = pick;
    }
    return list;
  }

  // Every one of the 144 facts exactly once, in random order.
  // Ignores the factor filter — "All 144" always means all 144.
  function buildAll144List() {
    const list = [];
    for (let a = MIN; a <= MAX; a++) {
      for (let b = MIN; b <= MAX; b++) {
        list.push({ a: a, b: b });
      }
    }
    return shuffle(list);
  }

  function updateProgress() {
    progressEl.textContent = questionsDone + " / " + totalThisRound;
  }

  function newProblem() {
    const q = queue.shift();
    currentA = q.a;
    currentB = q.b;
    factorAEl.textContent = currentA;
    factorBEl.textContent = currentB;
    answerEl.value = "";
    answerEl.focus();
    questionStart = performance.now();
  }

  function setFeedback(message, type) {
    feedbackEl.textContent = message;
    feedbackEl.className = "feedback" + (type ? " " + type : "");
  }

  function startRound(list) {
    started = true;
    score = 0;
    streak = 0;
    questionsDone = 0;
    times = [];
    queue = list;
    totalThisRound = list.length;

    scoreEl.textContent = score;
    streakEl.textContent = streak;
    updateProgress();

    resultsEl.hidden = true;
    filterEl.hidden = true;
    cardEl.classList.remove("wide");
    gameEl.hidden = false;
    answerEl.hidden = false;
    if (all144IdleBtn) all144IdleBtn.hidden = true;
    actionButton.textContent = "Check";
    setFeedback(" ", "");
    newProblem();
  }

  function startNormal() {
    if (!ensureFactors()) return;
    startRound(buildNormalList());
  }

  function startAll144() {
    // All 144 ignores the factor filter entirely.
    startRound(buildAll144List());
  }

  function formatSeconds(ms) {
    return (ms / 1000).toFixed(1) + "s";
  }

  // Background color for a cell based on its best answer time.
  // Note: sub-second (< 1.0s) is handled separately as a gold cell.
  function colorForMs(ms) {
    const s = ms / 1000;
    if (s < 2) return "#43a047";   // green:         1.0–1.99s
    if (s < 3) return "#7cb342";   // limegreen:     2.0–2.99s
    if (s < 5) return "#fdd835";   // yellow:        3.0–4.99s
    if (s < 8) return "#ffb300";   // yellow-orange: 5.0–7.99s
    if (s < 11) return "#fb8c00";  // orange:        8.0–10.99s
    return "#ff4500";              // orangered:     11s+
  }

  // Fold this round's times into the all-time personal bests (min per
  // cell) and into the rolling 24h log, then persist both.
  function mergeRoundIntoPersonalBest() {
    times.forEach(function (t) {
      const key = t.a + "x" + t.b;
      if (!(key in personalBest) || t.ms < personalBest[key]) {
        personalBest[key] = t.ms;
      }
      recentLog.push({ a: t.a, b: t.b, ms: t.ms, t: t.t });
    });
    recentLog = pruneRecent(recentLog);
    savePersonalBest();
    saveRecent();
  }

  // Draw the 12x12 grid from a best-times map (keyed "a x b").
  function renderGrid(best) {
    resultsGridEl.innerHTML = "";

    // Header row: empty corner + column labels 1..12.
    const headRow = document.createElement("tr");
    headRow.appendChild(document.createElement("th")).className = "corner";
    for (let c = 1; c <= MAX; c++) {
      const th = document.createElement("th");
      th.textContent = c;
      headRow.appendChild(th);
    }
    resultsGridEl.appendChild(headRow);

    // One row per "down" factor (1..12); column is the "across" factor.
    for (let r = 1; r <= MAX; r++) {
      const tr = document.createElement("tr");
      const rowHead = document.createElement("th");
      rowHead.textContent = r;
      tr.appendChild(rowHead);

      for (let c = 1; c <= MAX; c++) {
        const td = document.createElement("td");
        const product = document.createElement("span");
        product.className = "cell-product";
        product.textContent = c * r;
        td.appendChild(product);

        const ms = best[c + "x" + r];
        if (ms !== undefined) {
          td.classList.add("asked");
          if (ms < 1000) {
            // Sub-second: shining gold (styled via CSS gradient).
            td.classList.add("gold-cell");
          } else {
            td.style.background = colorForMs(ms);
          }
          const time = document.createElement("span");
          time.className = "cell-time";
          time.textContent = (ms / 1000).toFixed(1);
          td.appendChild(time);
        }
        tr.appendChild(td);
      }
      resultsGridEl.appendChild(tr);
    }
  }

  // Render the grid + caption for the selected mode ("all" or "24h").
  function applyMode(mode) {
    currentMode = mode;
    const map = mode === "24h" ? recentBestMap() : personalBest;
    renderGrid(map);

    const n = Object.keys(map).length;
    resultsSummaryEl.textContent =
      (mode === "24h" ? "Last 24 hours" : "All time") +
      " — best per fact (" + n + " / 144 facts)";

    viewModeButtons.forEach(function (b) {
      b.classList.toggle("active", b.dataset.mode === mode);
    });
  }

  function finishGame() {
    started = false;
    gameEl.hidden = true;

    mergeRoundIntoPersonalBest();

    // Summary line for this round.
    let totalMs = 0;
    let fastest = times[0];
    let slowest = times[0];
    times.forEach(function (t) {
      totalMs += t.ms;
      if (t.ms < fastest.ms) fastest = t;
      if (t.ms > slowest.ms) slowest = t;
    });
    const avgMs = totalMs / times.length;
    roundSummaryEl.textContent =
      "This round — total " + formatSeconds(totalMs) +
      " · average " + formatSeconds(avgMs) +
      " · fastest " + formatSeconds(fastest.ms) +
      " · slowest " + formatSeconds(slowest.ms);

    applyMode(currentMode);
    cardEl.classList.add("wide");
    resultsEl.hidden = false;
    filterEl.hidden = false;
  }

  // Show the results grid on demand (all-time bests), independent of
  // finishing a round.
  function showResultsPage() {
    started = false;
    gameEl.hidden = true;
    roundSummaryEl.textContent = "";
    applyMode(currentMode);
    cardEl.classList.add("wide");
    resultsEl.hidden = false;
    filterEl.hidden = false;
  }

  function resetStats() {
    if (!window.confirm("Clear all saved best times? This cannot be undone.")) {
      return;
    }
    Object.keys(personalBest).forEach(function (k) {
      delete personalBest[k];
    });
    recentLog = [];
    savePersonalBest();
    saveRecent();

    // If the results grid is on screen, blank it out to reflect the reset.
    if (!resultsEl.hidden) {
      roundSummaryEl.textContent = "";
      applyMode(currentMode);
    }
  }

  // Record a correct answer and advance (or finish the round).
  function acceptCorrect() {
    const elapsed = performance.now() - questionStart;
    times.push({
      a: currentA,
      b: currentB,
      ms: Math.round(elapsed),
      t: Date.now(),
    });

    score += 1;
    streak += 1;
    questionsDone += 1;
    scoreEl.textContent = score;
    streakEl.textContent = streak;
    updateProgress();

    if (queue.length === 0) {
      finishGame();
    } else {
      setFeedback("Correct! ✓", "correct");
      newProblem();
    }
  }

  formEl.addEventListener("submit", function (event) {
    event.preventDefault();

    if (!started) {
      startNormal();
      return;
    }

    const guess = parseInt(answerEl.value, 10);
    if (Number.isNaN(guess)) {
      return;
    }

    if (guess === currentA * currentB) {
      acceptCorrect();
    } else {
      streak = 0;
      streakEl.textContent = streak;
      setFeedback("Not quite — try again", "wrong");
      answerEl.select();
      // Do not reset questionStart: the retry time counts toward this
      // question's total.
    }
  });

  // Insta-mode: auto-accept as soon as the typed value is correct,
  // without waiting for Enter. Wrong input is ignored (no penalty).
  answerEl.addEventListener("input", function () {
    if (!started || !instaToggle.checked) {
      return;
    }
    const guess = parseInt(answerEl.value, 10);
    if (!Number.isNaN(guess) && guess === currentA * currentB) {
      acceptCorrect();
    }
  });

  // Persist the Insta-mode preference.
  try {
    instaToggle.checked = window.localStorage.getItem(INSTA_KEY) === "1";
  } catch (e) {
    /* storage unavailable — default off */
  }
  instaToggle.addEventListener("change", function () {
    try {
      window.localStorage.setItem(INSTA_KEY, instaToggle.checked ? "1" : "0");
    } catch (e) {
      /* ignore */
    }
    answerEl.focus();
  });

  factorAllEl.addEventListener("click", function () {
    selectedFactors = new Set();
    for (let n = MIN; n <= MAX; n++) selectedFactors.add(n);
    factorWarningEl.hidden = true;
    saveFactors();
    renderFactorButtons();
  });
  factorClearEl.addEventListener("click", function () {
    selectedFactors = new Set();
    saveFactors();
    renderFactorButtons();
  });
  renderFactorButtons();

  playAgainEl.addEventListener("click", startNormal);
  all144Buttons.forEach(function (b) {
    b.addEventListener("click", startAll144);
  });
  resetButtons.forEach(function (b) {
    b.addEventListener("click", resetStats);
  });
  viewResultsButtons.forEach(function (b) {
    b.addEventListener("click", showResultsPage);
  });
  viewModeButtons.forEach(function (b) {
    b.addEventListener("click", function () {
      applyMode(b.dataset.mode);
    });
  });

  // Expose the timing log for later use.
  window.mathFactsTimes = function () {
    return times;
  };
})();
