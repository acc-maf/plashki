import {
  DEMO,
  ROLE_LABEL,
  apply,
  caption,
  displayName,
  emptyRoster,
  prose,
  replay,
  roleCounts,
  selfCheck,
  sideCounts,
  validRoster,
} from "./game.js";

const TIMED = new Set(["speech", "tie_speech", "farewell", "night_farewell"]);
const CIRC = 2 * Math.PI * 54;

const problems = selfCheck();
const draft = emptyRoster();
const events = [];
let cursor = 0;
let follow = false;
let raf = 0;
let shown = 60;

const ui = {
  hideTableRoles: false,
  protocol: false,
  toast: "",
  pick: null,
  voter: null,
  missOpen: false,
  miss: {},
  best: [],
};

const app = document.querySelector("#app");

function current() {
  return replay(events.slice(0, cursor));
}

function isLive() {
  return cursor === events.length;
}

function e(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function player(state, seat) {
  return state.players.find((item) => item.seat === seat);
}

function name(state, seat) {
  return displayName(state.players, seat);
}

function dispatch(event) {
  if (!isLive()) return;
  const past = events.slice(0, cursor);
  const before = replay(past);
  const after = apply(before, event);
  if (after === before) return;
  events.push(event);
  cursor = events.length;
  ui.pick = null;
  if (event.type !== "vote") ui.voter = null;
  ui.missOpen = false;
  ui.miss = {};
  if (event.type === "best" || event.type !== "best") ui.best = event.type === "best" ? [] : ui.best;
  if (event.type !== "best") {
    /* keep a staged trio until it is committed or the phase changes */
  }
  if (before.phase.type !== after.phase.type) ui.best = [];
  follow = true;
  render();
}

function scrub(index) {
  cursor = Math.max(0, Math.min(events.length, index));
  ui.pick = null;
  ui.voter = null;
  ui.missOpen = false;
  ui.miss = {};
  ui.best = [];
  follow = true;
  render();
}

function cutFuture() {
  events.length = cursor;
  follow = true;
  render();
}

function mood(state) {
  const type = state.phase.type;
  if (type === "over") return state.winner === "mafia" ? "mafia" : "town";
  if (type === "morning") return "day";
  if (type === "setup" || type.startsWith("night") || type === "best") return "night";
  return "day";
}

function phaseLabel(state) {
  const { phase, day, night } = state;
  switch (phase.type) {
    case "setup":
      return "Первая ночь";
    case "speech":
      return `День ${day} · речи`;
    case "vote":
      return phase.revote ? `День ${day} · переголосование` : `День ${day} · голосование`;
    case "farewell":
      return `День ${day} · последнее слово`;
    case "tie_speech":
      return `День ${day} · ничья`;
    case "tie_choice":
      return `День ${day} · решение`;
    case "night_shot":
    case "night_don":
    case "night_sheriff":
      return `Ночь ${night}`;
    case "best":
      return "Утро · тройка";
    case "night_farewell":
      return "Утро · прощание";
    case "morning":
      return "Утро";
    case "over":
      return "Стол закрыт";
    default:
      return "";
  }
}

function focusSeat(state) {
  const phase = state.phase;
  if (phase.type === "speech") return phase.order[phase.index];
  if (phase.type === "tie_speech") return phase.seats[phase.index];
  if (phase.type === "farewell" || phase.type === "night_farewell") return phase.seat;
  if (phase.type === "best") return phase.killed;
  if (phase.type === "morning") return phase.killed;
  return null;
}

function starter(players, day) {
  const start = ((day - 1) % 10) + 1;
  for (let step = 0; step < 10; step += 1) {
    const seat = ((start - 1 + step) % 10) + 1;
    if (players.find((item) => item.seat === seat && item.alive)) return seat;
  }
  return start;
}

function stopClock() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function paintClock(remaining, duration) {
  const num = document.getElementById("clock-num");
  const ring = document.getElementById("clock-ring");
  const clock = document.getElementById("clock");
  if (!num || !ring || !clock) return;
  const safe = Math.max(0, remaining);
  const digits = safe <= 0 ? 0 : Math.ceil(safe);
  num.textContent = String(digits);
  ring.style.strokeDasharray = String(CIRC);
  ring.style.strokeDashoffset = String(CIRC * (1 - (duration ? safe / duration : 0)));
  clock.classList.toggle("danger", digits > 0 && digits <= 10);
  clock.classList.toggle("zero", digits === 0);
}

function syncClock() {
  stopClock();
  const state = current();
  if (!document.getElementById("clock-num")) return;
  if (isLive() && state.timer.running && TIMED.has(state.phase.type)) {
    const base = state.timer.remaining;
    const started = performance.now();
    const duration = state.timer.duration;
    const tick = () => {
      const left = base - (performance.now() - started) / 1000;
      if (left <= 0) {
        shown = 0;
        paintClock(0, duration);
        dispatch({ type: "timer_end" });
        return;
      }
      shown = left;
      paintClock(left, duration);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return;
  }
  shown = state.timer.remaining;
  paintClock(shown, state.timer.duration);
}

function toggleTimer() {
  if (!isLive()) return;
  const state = current();
  if (!TIMED.has(state.phase.type)) return;
  if (state.timer.running) dispatch({ type: "pause", remaining: shown });
  else if (state.timer.remaining > 0) dispatch({ type: "resume" });
}

function clockHtml() {
  return `<button class="clock" id="clock" data-act="timer" type="button" aria-label="Таймер">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="track" cx="60" cy="60" r="54"></circle>
      <circle class="value" id="clock-ring" cx="60" cy="60" r="54"></circle>
    </svg>
    <span class="clock-num" id="clock-num">60</span>
  </button>`;
}

function metersHtml() {
  const counts = roleCounts(draft);
  const need = { town: 6, mafia: 2, don: 1, sheriff: 1 };
  const order = ["town", "mafia", "don", "sheriff"];
  return order
    .map((role) => {
      const ok = counts[role] === need[role];
      return `<div class="meter ${ok ? "ok" : "bad"}"><span>${e(ROLE_LABEL[role])}</span><b>${counts[role]}/${need[role]}</b></div>`;
    })
    .join("");
}

function paintDock() {
  const dock = document.getElementById("dock-meters");
  const hint = document.getElementById("dock-hint");
  const start = document.getElementById("start");
  if (!dock || !hint || !start) return;
  dock.innerHTML = metersHtml();
  const ready = validRoster(draft);
  hint.textContent = ready ? "6 мирных, 2 мафии, дон и шериф. Можно открывать день." : "Пока состав не сходится — день закрыт.";
  start.disabled = !ready || !isLive();
}

function setupHtml() {
  const cards = draft
    .map((person) => {
      const roles = ["town", "mafia", "don", "sheriff"]
        .map(
          (role) =>
            `<button type="button" data-act="role" data-seat="${person.seat}" data-role="${role}" class="${person.role === role ? "on" : ""}" ${isLive() ? "" : "disabled"}>${ROLE_LABEL[role]}</button>`,
        )
        .join("");
      return `<article class="place" data-role="${person.role}">
        <div class="place-no">${String(person.seat).padStart(2, "0")}</div>
        <input data-name="${person.seat}" value="${e(person.name)}" placeholder="Имя" maxlength="22" autocomplete="off" ${isLive() ? "" : "disabled"} />
        <div class="roles">${roles}</div>
      </article>`;
    })
    .join("");
  return `<section class="setup">
    <header class="setup-head">
      <div class="brand"><span class="brand-kicker">Пульт ведущего</span><span class="brand-name">Мафия</span></div>
      <div class="setup-actions">
        <span class="live"><i></i> эфир</span>
        <button class="ghost" type="button" data-act="demo" ${isLive() ? "" : "disabled"}>Посадить пример</button>
      </div>
    </header>
    <div class="setup-scroll">
      <div class="setup-copy">
        <p class="kicker">Первая ночь</p>
        <h1>Десять мест,<br>четыре роли.</h1>
        <p class="muted" style="margin-top:12px;max-width:520px">Мирный стоит по умолчанию. День откроется только при шести мирных, двух мафиях, доне и шерифе.</p>
      </div>
      <div class="setup-grid">${cards}</div>
    </div>
    <footer class="dock">
      <div class="meters" id="dock-meters">${metersHtml()}</div>
      <div class="dock-actions">
        <button class="gold" id="start" type="button" data-act="start" ${validRoster(draft) && isLive() ? "" : "disabled"}>Открыть первый день</button>
        <span class="faint" id="dock-hint">${validRoster(draft) ? "Состав сходится." : "Состав ещё не сходится."}</span>
      </div>
    </footer>
  </section>`;
}

function pips(state) {
  return state.players
    .map((person) => {
      if (!person.alive) return `<i class="pip dead"></i>`;
      if (ui.hideTableRoles) return `<i class="pip town"></i>`;
      return `<i class="pip ${person.role}"></i>`;
    })
    .join("");
}

function seatHtml(state) {
  const focus = focusSeat(state);
  const nominated = new Map(state.nominations.map((seat, index) => [seat, index + 1]));
  return `<div class="seats-grid">${state.players
    .map((person) => {
      const classes = ["seat-card"];
      if (!person.alive) classes.push("dead");
      if (person.seat === focus) classes.push("speaking");
      const order = nominated.get(person.seat);
      const role = ui.hideTableRoles ? "" : `<span class="seat-role">${e(ROLE_LABEL[person.role])}</span>`;
      return `<button type="button" class="${classes.join(" ")}" data-act="seat" data-seat="${person.seat}">
        ${order ? `<span class="seat-ord">${order}</span>` : ""}
        <span class="seat-no">№${String(person.seat).padStart(2, "0")}</span>
        <span class="seat-name">${e(name(state, person.seat))}</span>
        ${role}
      </button>`;
    })
    .join("")}</div>`;
}

function seatPoint(index) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / 10;
  const radius = 43;
  return { left: 50 + Math.cos(angle) * radius, top: 50 + Math.sin(angle) * radius };
}

function orbHtml(state) {
  const phase = state.phase;
  if (phase.type === "speech" || phase.type === "tie_speech" || phase.type === "farewell" || phase.type === "night_farewell") {
    const seat = focusSeat(state);
    const kicker =
      phase.type === "speech"
        ? `Речь ${phase.index + 1} из ${phase.order.length}`
        : phase.type === "tie_speech"
          ? `30 секунд · ${phase.index + 1} из ${phase.seats.length}`
          : phase.type === "night_farewell"
            ? "Прощальная минута"
            : phase.queue.length > 1
              ? `Подъём ${phase.index + 1} из ${phase.queue.length}`
              : "Последнее слово";
    return `<div class="orb"><p class="kicker">${kicker}</p><h2>${e(name(state, seat))}</h2><p class="orb-sub">${ui.hideTableRoles ? "" : e(ROLE_LABEL[player(state, seat).role])}</p></div>`;
  }
  if (phase.type === "vote") {
    return `<div class="orb"><div class="sun"></div><p class="kicker">${phase.revote ? "Только они" : "Урна"}</p><h2>${phase.revote ? "Переголос" : "Голосование"}</h2><p class="orb-sub">${state.nominations.length} ${state.nominations.length === 1 ? "кандидат" : "кандидата"}</p></div>`;
  }
  if (phase.type === "tie_choice") {
    return `<div class="orb"><div class="sun"></div><p class="kicker">Вторая ничья</p><h2>Те же<br>номера</h2></div>`;
  }
  if (phase.type === "morning") {
    return `<div class="orb"><div class="sun"></div><p class="kicker">Рассвет</p><h2>${phase.killed ? "Есть тело" : "Пустая ночь"}</h2><p class="orb-sub">${phase.killed ? "№" + phase.killed + " " + e(name(state, phase.killed)) : "Отстрела не было"}</p></div>`;
  }
  if (phase.type === "best") {
    return `<div class="orb"><div class="sun"></div><p class="kicker">Перед уходом</p><h2>${e(name(state, phase.killed))}</h2><p class="orb-sub">оставляет три номера</p></div>`;
  }
  const step = phase.type === "night_shot" ? "Отстрел" : phase.type === "night_don" ? "Дон" : "Шериф";
  return `<div class="orb"><div class="moon"></div><p class="kicker">Ночь ${state.night}</p><h2>${step}</h2></div>`;
}

function keys(state, { dead = false, except = null, selected = [], order = [] } = {}) {
  return state.players
    .map((person) => {
      const closed = !person.alive && !dead;
      const banned = person.seat === except;
      const on = selected.includes(person.seat);
      const badge = order.indexOf(person.seat);
      return `<button type="button" class="numkey ${on ? "on" : ""}" data-act="num" data-seat="${person.seat}" ${(closed || banned) && !on ? "disabled" : ""}>${badge >= 0 ? `<small>${badge + 1}</small>` : ""}${person.seat}</button>`;
    })
    .join("");
}

function voteTally(state) {
  const tally = Object.fromEntries(state.nominations.map((seat) => [seat, 0]));
  for (const person of state.players) {
    if (!person.alive) continue;
    const choice = state.votes[person.seat];
    if (typeof choice === "number" && tally[choice] != null) tally[choice] += 1;
  }
  return tally;
}

function panelHtml(state) {
  const phase = state.phase;
  if (phase.type === "over") return overPanel(state);
  return `<section class="card">${panelBody(state)}</section>`;
}

function panelBody(state) {
  const phase = state.phase;
  if (phase.type === "speech") return speechPanel(state);
  if (phase.type === "vote") return votePanel(state);
  if (phase.type === "farewell") return farewellPanel(state);
  if (phase.type === "tie_speech") return tieSpeechPanel(state);
  if (phase.type === "tie_choice") return tieChoicePanel(state);
  if (phase.type === "night_shot") return ui.missOpen ? missPanel(state) : shotPanel(state);
  if (phase.type === "night_don" || phase.type === "night_sheriff") return checkPanel(state);
  if (phase.type === "best") return bestPanel(state);
  if (phase.type === "night_farewell") return nightFarewellPanel(state);
  if (phase.type === "morning") return morningPanel(state);
  return "";
}

function timerButtons(primaryAct, primaryLabel) {
  const state = current();
  const paused = !state.timer.running;
  const atZero = state.timer.remaining <= 0 && paused;
  const pauseLabel = state.timer.running ? "Пауза" : "Продолжить";
  return `<div class="row" style="margin-top:12px">
    <button class="ghost" type="button" data-act="timer" ${atZero ? "disabled" : ""}>${pauseLabel}</button>
    <button class="gold" type="button" data-act="${primaryAct}">${primaryLabel}</button>
  </div>
  <p class="faint">Пробел ставит таймер на паузу. На нуле он останавливается сам и ждёт вас.</p>`;
}

function speechPanel(state) {
  const phase = state.phase;
  const seat = phase.order[phase.index];
  const last = phase.index + 1 >= phase.order.length;
  const nextLabel = last ? (state.nominations.length ? "К голосованию" : "В ночь") : "Дальше";
  const list = state.nominations.length
    ? state.nominations
        .map((nom, index) => {
          return `<div class="nom"><b>${index + 1}</b><span>№${nom} ${e(name(state, nom))}</span><span class="nom-actions">
            <button class="tiny" type="button" data-act="up" data-seat="${nom}" ${index === 0 ? "disabled" : ""}>↑</button>
            <button class="tiny" type="button" data-act="down" data-seat="${nom}" ${index === state.nominations.length - 1 ? "disabled" : ""}>↓</button>
            <button class="tiny" type="button" data-act="withdraw" data-seat="${nom}">×</button>
          </span></div>`;
        })
        .join("")
    : `<p class="faint">Пока пусто. Нажмите живое место за столом — кандидат встанет в конец списка.</p>`;
  return `<p class="kicker">День ${state.day} · говорит №${seat}</p>
    <h2>${e(name(state, seat))}</h2>
    <p class="faint">${phase.index + 1} из ${phase.order.length}. День открыл №${phase.order[0] === starter(state.players, state.day) ? starter(state.players, state.day) : phase.order[0]}.</p>
    ${timerButtons("next", nextLabel)}
    <h3 style="margin-top:16px">Кандидаты</h3>
    <p class="faint">Порядок выставления сохранится на голосовании.</p>
    <div class="stack" style="margin-top:8px">${list}</div>
    <button class="ghost wide" style="margin-top:10px" type="button" data-act="skip">Пропустить оставшиеся речи</button>`;
}

function votePanel(state) {
  const tally = voteTally(state);
  const alive = state.players.filter((person) => person.alive);
  const ready = alive.every((person) => state.votes[person.seat] != null);

  const columns = state.nominations
    .map((seat) => {
      const votesFor = tally[seat] || 0;
      const cells = state.players
        .map((person) => {
          const disabled = !person.alive;
          const on = state.votes[person.seat] === seat;
          return `<button type="button" class="vote-num ${on ? "on" : ""}" data-act="vote-num" data-voter="${person.seat}" data-candidate="${seat}" ${disabled ? "disabled" : ""}>${person.seat}</button>`;
        })
        .join("");
      return `<div class="vote-col">
        <div class="vote-col-head"><span class="vote-num-label">№${seat}</span><span>${e(name(state, seat))}</span><span class="vote-count">${votesFor}</span></div>
        <div class="vote-nums">${cells}</div>
      </div>`;
    })
    .join("");

  const votedList = alive
    .map((person) => {
      const choice = state.votes[person.seat];
      return `<div class="vote-row"><span class="vote-voter">№${person.seat} ${e(name(state, person.seat))}</span><span class="vote-voter-choice">${choice != null ? `→ №${choice}` : "—"}</span></div>`;
    })
    .join("");

  return `<p class="kicker">${state.phase.revote ? "Переголосование" : "Голосование"}</p>
    <h2>${state.phase.revote ? "Только эти номера" : "Кто за кого"}</h2>
    <p class="faint">Все голоса изначально отданы последней кандидатуре. Нажмите номер игрока под другой кандидатурой, чтобы переложить его голос. Мертвые не голосуют.</p>
    <div class="vote-grid">${columns}</div>
    <div class="vote-stack" style="margin-top:12px">${votedList}</div>
    <button class="gold wide" style="margin-top:10px" type="button" data-act="lock" ${ready ? "" : "disabled"}>${ready ? "Закрыть голосование" : "Подождите, не все проголосовали"}</button>`;
}

function resultList(state) {
  const seats = state.nominations.length ? state.nominations : Object.keys(state.tally).map(Number);
  return `<ul class="tally">${seats
    .map((seat) => `<li><span>№${seat} ${e(name(state, seat))}</span><b>${state.tally[seat] || 0}</b></li>`)
    .join("")}</ul>`;
}

function farewellPanel(state) {
  const phase = state.phase;
  const many = phase.queue.length > 1;
  return `<p class="kicker">${many ? "Подъём" : "Больше всех голосов"}</p>
    <h2>${e(name(state, phase.seat))}</h2>
    <p class="faint">№${phase.seat}${many ? ` · ${phase.index + 1} из ${phase.queue.length}` : ""}. После слова игрок покидает стол.</p>
    ${resultList(state)}
    ${timerButtons("end", "Считать выбывшим")}`;
}

function tieSpeechPanel(state) {
  const phase = state.phase;
  const last = phase.index + 1 >= phase.seats.length;
  const line = phase.seats.map((seat) => `№${seat} ${e(name(state, seat))}`).join(", ");
  return `<p class="kicker">Голоса разошлись</p>
    <h2>${e(name(state, phase.seats[phase.index]))}</h2>
    <p class="faint">Каждому из ничьи — 30 секунд, затем переголосование только между ними: ${line}.</p>
    ${timerButtons("end", last ? "К переголосованию" : "Следующие 30 сек")}`;
}

function tieChoicePanel(state) {
  const line = state.phase.seats.map((seat) => `<div class="nom"><b>№${seat}</b><span>${e(name(state, seat))}</span></div>`).join("");
  return `<p class="kicker">Снова те же игроки</p>
    <h2>Ничья повторилась</h2>
    <p class="faint">Между этими номерами голоса разошлись второй раз подряд. Можно поднять всех или оставить всех.</p>
    <div class="stack" style="margin:10px 0">${line}</div>
    <div class="stack">
      <button class="danger wide" type="button" data-act="raise">Поднять всех</button>
      <button class="ghost wide" type="button" data-act="keep">Оставить всех и открыть ночь</button>
    </div>`;
}

function nightSteps(state) {
  const don = state.players.some((person) => person.alive && person.role === "don") || state.checks.don;
  const sheriff = state.players.some((person) => person.alive && person.role === "sheriff") || state.checks.sheriff;
  const items = [
    ["shot", "Отстрел"],
    don ? ["don", "Дон"] : null,
    sheriff ? ["sheriff", "Шериф"] : null,
  ].filter(Boolean);
  const currentStep = state.phase.type === "night_shot" ? "shot" : state.phase.type === "night_don" ? "don" : "sheriff";
  const order = items.map(([id]) => id);
  const pos = order.indexOf(currentStep);
  return `<ol class="steps">${items
    .map(([id, label], index) => `<li class="${index < pos ? "done" : index === pos ? "now" : ""}">${label}</li>`)
    .join("")}</ol>`;
}

function shotPanel(state) {
  return `${nightSteps(state)}
    <p class="kicker">Мафия</p>
    <h2>Один отстрел</h2>
    <p class="faint">Общий номер на всю семью. Промах откроет отдельный список: номер для каждой живой мафии и дона.</p>
    <div class="numgrid" style="margin-top:10px">${keys(state, { selected: ui.pick ? [ui.pick] : [] })}</div>
    <div class="stack" style="margin-top:10px">
      <button class="gold wide" type="button" data-act="confirm-shot" ${ui.pick ? "" : "disabled"}>${ui.pick ? `Подтвердить №${ui.pick}` : "Выберите номер"}</button>
      <button class="ghost wide" type="button" data-act="open-miss">Промах</button>
    </div>`;
}

function missPanel(state) {
  const blacks = state.players.filter((person) => person.alive && (person.role === "mafia" || person.role === "don"));
  const rows = blacks
    .map((person) => {
      const picked = ui.miss[person.seat];
      return `<div><h3>№${person.seat} ${e(person.name || name(state, person.seat))} · ${ROLE_LABEL[person.role]}</h3>
        <div class="numgrid" style="margin:8px 0 12px">${state.players
          .map((target) => {
            const on = picked === target.seat;
            return `<button type="button" class="numkey ${on ? "on" : ""}" data-act="miss-pick" data-mafia="${person.seat}" data-seat="${target.seat}" ${target.alive ? "" : "disabled"}>${target.seat}</button>`;
          })
          .join("")}</div></div>`;
    })
    .join("");
  const ready = blacks.every((person) => ui.miss[person.seat]);
  return `${nightSteps(state)}
    <p class="kicker">Промах</p>
    <h2>Кого считала семья</h2>
    <p class="faint">Тела нет. Запишите номер на каждого живого чёрного игрока.</p>
    ${rows}
    <div class="stack">
      <button class="gold wide" type="button" data-act="confirm-miss" ${ready ? "" : "disabled"}>Записать промах</button>
      <button class="ghost wide" type="button" data-act="close-miss">Назад к отстрелу</button>
    </div>`;
}

function checkPanel(state) {
  const kind = state.phase.type === "night_don" ? "don" : "sheriff";
  const actor = state.players.find((person) => person.alive && person.role === kind);
  const target = ui.pick ? player(state, ui.pick) : null;
  const reveal = target
    ? `№${target.seat} ${e(name(state, target.seat))} · ${ROLE_LABEL[target.role]}`
    : "Номер ещё не выбран";
  return `${nightSteps(state)}
    <p class="kicker">${kind === "don" ? "Проверка дона" : "Проверка шерифа"}</p>
    <h2>${actor ? e(name(state, actor.seat)) : ""}</h2>
    <p class="faint">№${actor ? actor.seat : "—"} смотрит любой номер от 1 до 10 (живой или мертвый). Результат виден ведущему.</p>
    <div class="numgrid" style="margin-top:10px">${keys(state, { dead: true, selected: ui.pick ? [ui.pick] : [] })}</div>
    <div class="reveal">${reveal}</div>
    <div class="row" style="margin-top:8px">
      <button class="gold wide" type="button" data-act="confirm-check" ${ui.pick ? "" : "disabled"}>Записать проверку</button>
      <button class="ghost wide" type="button" data-act="check-skip">Не проверять</button>
    </div>`;
}

function bestPanel(state) {
  const killed = state.phase.killed;
  return `<p class="kicker">Первый день без подъёма</p>
    <h2>Три номера</h2>
    <p class="faint">${e(name(state, killed))} уходит с отстрела и оставляет троих. Потом — прощальная минута.</p>
    <div class="numgrid" style="margin:10px 0">${keys(state, { except: killed, selected: ui.best, order: ui.best })}</div>
    <button class="gold wide" type="button" data-act="confirm-best" ${ui.best.length === 3 ? "" : "disabled"}>${ui.best.length === 3 ? "К прощальной минуте" : `Выбрано ${ui.best.length} из 3`}</button>`;
}

function nightFarewellPanel(state) {
  const picks = state.bestPicks.map((seat) => `№${seat}`).join(", ");
  return `<p class="kicker">Прощальная минута</p>
    <h2>${e(name(state, state.phase.seat))}</h2>
    <p class="faint">${picks ? `Оставлены ${picks}.` : ""}Таймер запущен автоматически. По истечении минуты игрок считается выбывшим.</p>
    <button class="gold wide" type="button" data-act="end">Завершить прощание досрочно</button>`;
}

function morningPanel(state) {
  const killed = state.phase.killed;
  const don = state.checks.don;
  const sheriff = state.checks.sheriff;
  const lines = [];
  if (state.shot === "miss") {
    const bits = Object.keys(state.missPicks)
      .map(Number)
      .sort((a, b) => a - b)
      .map((seat) => `${e(name(state, seat))} → №${state.missPicks[seat]}`);
    lines.push(`Промах. ${bits.join(", ")}`);
  }
  if (don) lines.push(`Дон смотрел №${don} ${e(name(state, don))} — ${ROLE_LABEL[player(state, don).role]}`);
  if (sheriff) lines.push(`Шериф смотрел №${sheriff} ${e(name(state, sheriff))} — ${ROLE_LABEL[player(state, sheriff).role]}`);
  if (state.bestPicks.length) lines.push(`Тройка: ${state.bestPicks.map((seat) => "№" + seat).join(" ")}`);
  const next = starter(state.players, state.day + 1);
  const { mafia, town } = sideCounts(state);
  return `<p class="kicker">Утро ${state.night}</p>
    <h2>${killed ? e(name(state, killed)) : "Никого"}</h2>
    <p class="faint">${killed ? `№${killed} больше нет за столом.` : "Ночь прошла без тела."} Город ${town}, мафия ${mafia}.</p>
    <ul class="tally">${lines.map((line) => `<li><span>${line}</span></li>`).join("")}</ul>
    <button class="gold wide" type="button" data-act="morning">День ${state.day + 1} · начинает №${next}</button>`;
}

function overPanel(state) {
  const rows = state.players
    .map((person) => {
      return `<div class="roster-row"><span class="vn">${String(person.seat).padStart(2, "0")}</span><span class="who">${e(name(state, person.seat))}</span><span class="tag ${person.role}">${ROLE_LABEL[person.role]}${person.alive ? "" : " · выбыл"}</span></div>`;
    })
    .join("");
  return `<section class="card"><p class="kicker">Роли стола</p>${rows}</section>`;
}

function posterHtml(state) {
  const townWin = state.winner === "town";
  const { mafia, town } = sideCounts(state);
  return `<div class="poster">
    <p class="kicker">${townWin ? "Победа города" : "Победа мафии"}</p>
    <h1>${townWin ? "Город<br>выстоял" : "Мафия<br>взяла стол"}</h1>
    <p>${townWin ? "Чёрных игроков за столом не осталось." : `Мафия ${mafia} против города ${town}.`}</p>
  </div>`;
}

function playHtml(state) {
  const counts = sideCounts(state);
  const past = !isLive();
  const score = ui.hideTableRoles ? `за столом ${counts.alive}` : `город ${counts.town} · мафия ${counts.mafia}`;
  const clock = TIMED.has(state.phase.type) ? clockHtml() : "";
  return `<section class="play ${past ? "is-past" : ""}">
    <header class="top">
      <div class="brand"><span class="brand-kicker">Пульт ведущего</span><span class="brand-name">Мафия</span></div>
      <div class="phase-chip">${e(phaseLabel(state))}</div>
      <div class="top-actions">
        <span class="balance" title="${e(score)}">${pips(state)}</span>
        ${isLive() ? `<span class="live"><i></i> эфир</span>` : ""}
        <button class="ghost" type="button" data-act="roles">${ui.hideTableRoles ? "Показать роли" : "Скрыть роли"}</button>
        <button class="ghost" type="button" data-act="protocol">Протокол</button>
      </div>
    </header>
    ${past ? `<div class="scrub"><span>Это уже прошедший ход. Стрелки ← → листают ленту.</span><span class="row"><button class="ghost" type="button" data-act="to-live">К эфиру</button><button class="gold" type="button" data-act="cut">Продолжить отсюда</button></span></div>` : ""}
    <div class="play-body">
      <div class="stage">
        ${state.phase.type === "over" ? posterHtml(state) : `
          <div class="center-stage">
            <div class="timer-wrap">${clock}</div>
            <div class="orb">${orbHtml(state)}</div>
            <div class="seats-wrap">${seatHtml(state)}</div>
          </div>
        `}
      </div>
      <aside class="panel">${panelHtml(state)}</aside>
    </div>
  </section>`;
}

function timelineHtml() {
  let state = replay([]);
  const ticks = [`<button type="button" class="tick ${cursor === 0 ? "now" : ""}" data-act="scrub" data-i="0"><i>00</i><span>Посадка</span></button>`];
  events.forEach((event, index) => {
    const label = caption(event, state);
    state = apply(state, event);
    const at = index + 1;
    const cls = at === cursor ? "now" : at > cursor ? "future" : "";
    ticks.push(`<button type="button" class="tick ${cls}" data-act="scrub" data-i="${at}"><i>${String(at).padStart(2, "0")}</i><span>${e(label)}</span></button>`);
  });
  return `<div class="timeline"><div class="timeline-note">Ход линейный. Нажмите шаг, чтобы отмотать назад.</div>${ticks.join("")}</div>`;
}

function protocolHtml() {
  if (!ui.protocol) return "";
  let state = replay([]);
  const lines = [];
  events.slice(0, cursor).forEach((event, index) => {
    lines.push(`${index + 1}. ${prose(event, state)}`);
    state = apply(state, event);
  });
  const text = lines.length ? lines.join("\n") : "Партия ещё не началась.";
  const json = JSON.stringify({ version: 1, events: events.slice(0, cursor) }, null, 2);
  return `<div class="modal" data-act="sheet">
    <article class="sheet">
      <p class="kicker">Лента для эфира</p>
      <h2>Протокол стола</h2>
      <p>Каждое действие уже лежит отдельным событием. Позже эту же ленту можно отдавать наружу по мере игры.</p>
      <pre id="protocol-text">${e(text)}</pre>
      <pre class="json" id="protocol-json">${e(json)}</pre>
      <div class="sheet-actions">
        <button class="gold" type="button" data-act="copy-text">Копировать текст</button>
        <button class="ghost" type="button" data-act="copy-json">Копировать JSON</button>
        <button class="ghost" type="button" data-act="protocol-close">Закрыть</button>
      </div>
    </article>
  </div>`;
}

function render() {
  const state = current();
  document.body.dataset.mood = mood(state);
  const pastClass = !isLive() && state.phase.type === "setup" ? "is-past" : "";
  app.innerHTML = `<div class="${pastClass}" style="display:flex;flex-direction:column;min-height:0;flex:1">${state.phase.type === "setup" ? setupHtml() : playHtml(state)}</div>${timelineHtml()}${protocolHtml()}${ui.toast ? `<div class="toast">${e(ui.toast)}</div>` : ""}${problems.length ? `<div class="toast">Ошибка правил: ${e(problems[0])}</div>` : ""}`;
  if (follow) document.querySelector(".tick.now")?.scrollIntoView({ inline: "center", block: "nearest" });
  follow = false;
  syncClock();
}

function flash(message) {
  ui.toast = message;
  render();
  setTimeout(() => {
    ui.toast = "";
    const toast = document.querySelector(".toast");
    if (toast) toast.remove();
  }, 2200);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  flash("Скопировано");
}

function onClick(event) {
  const button = event.target.closest("[data-act]");
  if (!button || button.disabled) return;
  const act = button.dataset.act;
  const free = new Set(["scrub", "to-live", "cut", "protocol", "protocol-close", "copy-text", "copy-json", "roles", "sheet"]);
  if (!isLive() && !free.has(act)) return;
  const state = current();

  if (act === "scrub") scrub(Number(button.dataset.i));
  else if (act === "to-live") scrub(events.length);
  else if (act === "cut") cutFuture();
  else if (act === "roles") {
    ui.hideTableRoles = !ui.hideTableRoles;
    render();
  } else if (act === "protocol") {
    ui.protocol = true;
    render();
  } else if (act === "protocol-close" || act === "sheet") {
    if (act === "sheet" && event.target !== button) return;
    ui.protocol = false;
    render();
  } else if (act === "copy-text") copyText(document.getElementById("protocol-text")?.textContent || "");
  else if (act === "copy-json") copyText(document.getElementById("protocol-json")?.textContent || "");
  else if (act === "demo") {
    DEMO.forEach((person, index) => {
      draft[index].name = person.name;
      draft[index].role = person.role;
    });
    render();
  } else if (act === "role") {
    draft[Number(button.dataset.seat) - 1].role = button.dataset.role;
    render();
  } else if (act === "start") dispatch({ type: "start", players: draft.map((person) => ({ ...person })) });
  else if (act === "timer") toggleTimer();
  else if (act === "next") dispatch({ type: "next" });
  else if (act === "skip") dispatch({ type: "skip_speeches" });
  else if (act === "up") dispatch({ type: "move_nom", seat: Number(button.dataset.seat), dir: -1 });
  else if (act === "down") dispatch({ type: "move_nom", seat: Number(button.dataset.seat), dir: 1 });
  else if (act === "withdraw") dispatch({ type: "withdraw", seat: Number(button.dataset.seat) });
  else if (act === "seat") onSeat(state, Number(button.dataset.seat));
  else if (act === "voter") {
    ui.voter = Number(button.dataset.seat);
    render();
  } else if (act === "choice") onChoice(state, button.dataset.choice === "skip" ? "skip" : Number(button.dataset.choice));
  else if (act === "vote-num") dispatch({ type: "vote", voter: Number(button.dataset.voter), choice: Number(button.dataset.candidate) });
  else if (act === "lock") dispatch({ type: "lock" });
  else if (act === "end") dispatch({ type: "end_speech" });
  else if (act === "raise") dispatch({ type: "raise" });
  else if (act === "keep") dispatch({ type: "keep" });
  else if (act === "num") onNumber(state, Number(button.dataset.seat));
  else if (act === "confirm-shot") dispatch({ type: "shot", seat: ui.pick });
  else if (act === "open-miss") {
    ui.missOpen = true;
    ui.pick = null;
    render();
  } else if (act === "close-miss") {
    ui.missOpen = false;
    render();
  } else if (act === "miss-pick") {
    ui.miss[Number(button.dataset.mafia)] = Number(button.dataset.seat);
    render();
  } else if (act === "confirm-miss") dispatch({ type: "miss", picks: { ...ui.miss } });
  else if (act === "confirm-check") {
    dispatch(state.phase.type === "night_don" ? { type: "don", seat: ui.pick } : { type: "sheriff", seat: ui.pick });
  } else if (act === "check-skip") {
    dispatch(state.phase.type === "night_don" ? { type: "don", seat: "skip" } : { type: "sheriff", seat: "skip" });
  } else if (act === "confirm-best") dispatch({ type: "best", seats: ui.best.slice() });
  else if (act === "morning") dispatch({ type: "morning" });
}

function onSeat(state, seat) {
  const person = player(state, seat);
  if (!person?.alive) return;
  if (state.phase.type === "speech") {
    if (state.nominations.includes(seat)) dispatch({ type: "withdraw", seat });
    else dispatch({ type: "nominate", seat });
    return;
  }
  onNumber(state, seat);
}

function onNumber(state, seat) {
  const person = player(state, seat);
  if (state.phase.type === "night_shot" && !ui.missOpen) {
    if (!person?.alive) return;
    ui.pick = seat;
    render();
    return;
  }
  if (state.phase.type === "night_don" || state.phase.type === "night_sheriff") {
    if (!person?.alive) return;
    ui.pick = seat;
    render();
    return;
  }
  if (state.phase.type === "best") {
    if (seat === state.phase.killed) return;
    const index = ui.best.indexOf(seat);
    if (index >= 0) ui.best.splice(index, 1);
    else if (ui.best.length < 3) ui.best.push(seat);
    render();
  }
}

function onChoice(state, choice) {
  const alive = state.players.filter((person) => person.alive);
  const voter = alive.some((person) => person.seat === ui.voter) ? ui.voter : alive[0].seat;
  const preview = { ...state.votes, [voter]: choice };
  ui.voter = alive.find((person) => preview[person.seat] == null)?.seat ?? voter;
  dispatch({ type: "vote", voter, choice });
}

function onInput(event) {
  const input = event.target.closest("[data-name]");
  if (!input || !isLive()) return;
  draft[Number(input.dataset.name) - 1].name = input.value;
  paintDock();
}

function onKey(event) {
  if (event.target.matches("input, textarea")) return;
  if (event.code === "Space") {
    event.preventDefault();
    toggleTimer();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    scrub(cursor - 1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    scrub(cursor + 1);
  } else if (event.key === "Escape" && ui.protocol) {
    ui.protocol = false;
    render();
  }
}

app.addEventListener("click", onClick);
app.addEventListener("input", onInput);
window.addEventListener("keydown", onKey);
render();
