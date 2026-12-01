/** Host-side rules for a 10-seat mafia table. Pure events, so the UI can replay any prefix. */

export const ROLES = ["town", "mafia", "don", "sheriff"];

export const ROLE_LABEL = {
  town: "Мирный",
  mafia: "Мафия",
  don: "Дон",
  sheriff: "Шериф",
};

export const DEMO = [
  { seat: 1, name: "Алиса", role: "town" },
  { seat: 2, name: "Борис", role: "town" },
  { seat: 3, name: "Вера", role: "mafia" },
  { seat: 4, name: "Глеб", role: "sheriff" },
  { seat: 5, name: "Дина", role: "town" },
  { seat: 6, name: "Егор", role: "town" },
  { seat: 7, name: "Жанна", role: "mafia" },
  { seat: 8, name: "Илья", role: "town" },
  { seat: 9, name: "Кира", role: "don" },
  { seat: 10, name: "Лев", role: "town" },
];

export function emptyRoster() {
  return Array.from({ length: 10 }, (_, i) => ({
    seat: i + 1,
    name: "",
    role: "town",
  }));
}

export function roleCounts(players) {
  const counts = { town: 0, mafia: 0, don: 0, sheriff: 0 };
  for (const player of players) counts[player.role] += 1;
  return counts;
}

export function validRoster(players) {
  if (!players || players.length !== 10) return false;
  const counts = roleCounts(players);
  return counts.town === 6 && counts.mafia === 2 && counts.don === 1 && counts.sheriff === 1;
}

export function displayName(players, seat) {
  const player = players.find((item) => item.seat === seat);
  const name = player?.name?.trim();
  return name || `Игрок ${seat}`;
}

function fresh() {
  return {
    players: emptyRoster().map((player) => ({ ...player, alive: true })),
    phase: { type: "setup" },
    day: 0,
    night: 0,
    nominations: [],
    votes: {},
    tally: {},
    tieSet: null,
    dayEliminations: 0,
    timer: { running: false, remaining: 60, duration: 60 },
    shot: null,
    missPicks: {},
    checks: { don: null, sheriff: null },
    bestPicks: [],
    lastNight: null,
    winner: null,
  };
}

function clone(state) {
  return structuredClone(state);
}

function living(state) {
  return state.players.filter((player) => player.alive);
}

function livingSeats(state) {
  return living(state).map((player) => player.seat);
}

function playerBySeat(state, seat) {
  return state.players.find((player) => player.seat === seat);
}

export function sideCounts(state) {
  const alive = living(state);
  const mafia = alive.filter((player) => player.role === "mafia" || player.role === "don").length;
  const town = alive.filter((player) => player.role === "town" || player.role === "sheriff").length;
  return { mafia, town, alive: alive.length };
}

function winnerOf(state) {
  const { mafia, town } = sideCounts(state);
  if (mafia === 0 && town > 0) return "town";
  if (mafia > 0 && mafia >= town) return "mafia";
  return null;
}

function speechOrder(state, day) {
  const start = ((day - 1) % 10) + 1;
  const alive = new Set(livingSeats(state));
  const order = [];
  for (let step = 0; step < 10; step += 1) {
    const seat = ((start - 1 + step) % 10) + 1;
    if (alive.has(seat)) order.push(seat);
  }
  return order;
}

function setTimer(state, duration, running) {
  state.timer = { running, remaining: duration, duration };
}

function beginDay(state) {
  if (state.night > 0) state.lastNight = snapshotNight(state);
  state.day += 1;
  state.nominations = [];
  state.votes = {};
  state.tally = {};
  state.tieSet = null;
  state.dayEliminations = 0;
  const order = speechOrder(state, state.day);
  state.phase = { type: "speech", order, index: 0 };
  setTimer(state, 60, true);
}

function snapshotNight(state) {
  return {
    night: state.night,
    shot: state.shot,
    missPicks: { ...state.missPicks },
    checks: { ...state.checks },
    bestPicks: [...state.bestPicks],
    killed: typeof state.shot === "number" ? state.shot : null,
  };
}

function openVote(state, revote) {
  state.votes = {};
  state.tally = {};
  state.phase = { type: "vote", revote };
  setTimer(state, revote ? 30 : 60, false);
  if (state.nominations.length > 0) {
    const last = state.nominations[state.nominations.length - 1];
    for (const p of living(state)) state.votes[p.seat] = last;
  }
}

function finishSpeeches(state) {
  if (state.nominations.length === 0) enterNight(state);
  else openVote(state, false);
}

function enterNight(state) {
  state.night = state.day;
  state.shot = null;
  state.missPicks = {};
  state.checks = { don: null, sheriff: null };
  state.bestPicks = [];
  state.phase = { type: "night_shot" };
  setTimer(state, 60, false);
}

function livingBlack(state) {
  return living(state).filter((player) => player.role === "mafia" || player.role === "don");
}

function afterShot(state) {
  if (living(state).some((player) => player.role === "don")) {
    state.phase = { type: "night_don" };
    return;
  }
  afterDon(state);
}

function afterDon(state) {
  if (living(state).some((player) => player.role === "sheriff")) {
    state.phase = { type: "night_sheriff" };
    return;
  }
  enterMorning(state);
}

function enterMorning(state) {
  const killed = typeof state.shot === "number" ? state.shot : null;
  const mercy = state.night === 1 && state.dayEliminations === 0 && killed != null;
  if (mercy) {
    state.phase = { type: "best", killed };
    setTimer(state, 60, false);
    return;
  }
  if (killed != null) {
    const player = playerBySeat(state, killed);
    if (player) player.alive = false;
    const winner = winnerOf(state);
    if (winner) {
      closeGame(state, winner);
      return;
    }
    state.phase = { type: "night_farewell", seat: killed };
    setTimer(state, 60, true);
    return;
  }
  const winner = winnerOf(state);
  if (winner) {
    closeGame(state, winner);
    return;
  }
  state.phase = { type: "morning", killed };
  setTimer(state, 60, false);
}

function closeGame(state, winner) {
  state.winner = winner;
  state.phase = { type: "over" };
  state.timer.running = false;
  if (state.night > 0) state.lastNight = snapshotNight(state);
}

function startFarewell(state, queue) {
  state.phase = { type: "farewell", queue: [...queue], index: 0, seat: queue[0] };
  setTimer(state, 60, true);
}

function finishFarewell(state) {
  const { queue, index } = state.phase;
  const player = playerBySeat(state, queue[index]);
  if (player) player.alive = false;
  state.dayEliminations += 1;
  const winner = winnerOf(state);
  if (winner) {
    closeGame(state, winner);
    return;
  }
  if (index + 1 < queue.length) {
    state.phase = { type: "farewell", queue, index: index + 1, seat: queue[index + 1] };
    setTimer(state, 60, true);
    return;
  }
  enterNight(state);
}

function timed(type) {
  return type === "speech" || type === "tie_speech" || type === "farewell" || type === "night_farewell";
}

function leadersFrom(state) {
  const tally = {};
  for (const seat of state.nominations) tally[seat] = 0;
  for (const seat of livingSeats(state)) {
    const choice = state.votes[seat];
    if (typeof choice === "number" && tally[choice] != null) tally[choice] += 1;
  }
  let max = -1;
  for (const seat of state.nominations) max = Math.max(max, tally[seat]);
  const leaders = state.nominations.filter((seat) => tally[seat] === max);
  return { tally, leaders };
}

function tieKey(seats) {
  return seats.slice().sort((a, b) => a - b).join(",");
}

function lockVote(state) {
  const alive = livingSeats(state);
  if (!alive.every((seat) => state.votes[seat] != null)) return false;
  const { tally, leaders } = leadersFrom(state);
  state.tally = tally;
  if (leaders.length === 0) return false;
  const key = tieKey(leaders);
  if (leaders.length === 1) {
    state.tieSet = null;
    startFarewell(state, leaders);
    return true;
  }
  if (state.tieSet && state.tieSet === key) {
    state.phase = { type: "tie_choice", seats: leaders };
    setTimer(state, 30, false);
    return true;
  }
  state.tieSet = key;
  state.phase = { type: "tie_speech", seats: leaders, index: 0 };
  setTimer(state, 30, true);
  return true;
}

function advanceTie(state) {
  const { seats, index } = state.phase;
  if (index + 1 < seats.length) {
    state.phase = { type: "tie_speech", seats, index: index + 1 };
    setTimer(state, 30, true);
    return;
  }
  state.nominations = seats.slice();
  openVote(state, true);
}

function aliveSeat(state, seat) {
  const player = playerBySeat(state, seat);
  return Boolean(player && player.alive && seat >= 1 && seat <= 10);
}

export function apply(state, event) {
  switch (event.type) {
    case "start": {
      if (state.phase.type !== "setup" || !validRoster(event.players)) return state;
      const next = clone(state);
      for (const incoming of event.players) {
        const player = playerBySeat(next, incoming.seat);
        player.name = String(incoming.name || "");
        player.role = incoming.role;
        player.alive = true;
      }
      beginDay(next);
      return next;
    }
    case "pause": {
      if (!timed(state.phase.type) || !state.timer.running) return state;
      const next = clone(state);
      next.timer.running = false;
      next.timer.remaining = Math.max(0, Number(event.remaining) || 0);
      return next;
    }
    case "resume": {
      if (!timed(state.phase.type) || state.timer.running || state.timer.remaining <= 0) return state;
      const next = clone(state);
      next.timer.running = true;
      return next;
    }
    case "timer_end": {
      if (!timed(state.phase.type) || !state.timer.running) return state;
      const next = clone(state);
      next.timer.running = false;
      next.timer.remaining = 0;
      if (next.phase.type === "night_farewell") {
        const player = playerBySeat(next, next.phase.seat);
        if (player) player.alive = false;
        const winner = winnerOf(next);
        if (winner) closeGame(next, winner);
        else {
          next.phase = { type: "morning", killed: next.phase.seat };
          setTimer(next, 60, false);
        }
        return next;
      }
      if (next.phase.type === "farewell") {
        return finishFarewell(next);
      }
      return next;
    }
    case "next": {
      if (state.phase.type !== "speech") return state;
      const next = clone(state);
      const { order, index } = next.phase;
      if (index + 1 < order.length) {
        next.phase = { type: "speech", order, index: index + 1 };
        setTimer(next, 60, true);
      } else finishSpeeches(next);
      return next;
    }
    case "skip_speeches": {
      if (state.phase.type !== "speech") return state;
      const next = clone(state);
      finishSpeeches(next);
      return next;
    }
    case "nominate": {
      if (state.phase.type !== "speech" || !aliveSeat(state, event.seat)) return state;
      if (state.nominations.includes(event.seat)) return state;
      const next = clone(state);
      next.nominations.push(event.seat);
      return next;
    }
    case "withdraw": {
      if (state.phase.type !== "speech") return state;
      if (!state.nominations.includes(event.seat)) return state;
      const next = clone(state);
      next.nominations = next.nominations.filter((seat) => seat !== event.seat);
      return next;
    }
    case "move_nom": {
      if (state.phase.type !== "speech") return state;
      const index = state.nominations.indexOf(event.seat);
      const target = index + event.dir;
      if (index < 0 || target < 0 || target >= state.nominations.length) return state;
      const next = clone(state);
      const [item] = next.nominations.splice(index, 1);
      next.nominations.splice(target, 0, item);
      return next;
    }
    case "vote": {
      if (state.phase.type !== "vote" || !aliveSeat(state, event.voter)) return state;
      const choice = event.choice;
      const legal = typeof choice === "number" && state.nominations.includes(choice) && aliveSeat(state, choice);
      if (!legal) return state;
      const next = clone(state);
      next.votes[event.voter] = choice;
      return next;
    }
    case "lock": {
      if (state.phase.type !== "vote") return state;
      const next = clone(state);
      if (!lockVote(next)) return state;
      return next;
    }
    case "end_speech": {
      if (state.phase.type === "farewell") {
        const next = clone(state);
        finishFarewell(next);
        return next;
      }
      if (state.phase.type === "tie_speech") {
        const next = clone(state);
        advanceTie(next);
        return next;
      }
      if (state.phase.type === "night_farewell") {
        const next = clone(state);
        const player = playerBySeat(next, next.phase.seat);
        if (player) player.alive = false;
        const winner = winnerOf(next);
        if (winner) closeGame(next, winner);
        else {
          next.phase = { type: "morning", killed: next.phase.seat };
          setTimer(next, 60, false);
        }
        return next;
      }
      return state;
    }
    case "raise": {
      if (state.phase.type !== "tie_choice" || state.phase.seats.length < 2) return state;
      const next = clone(state);
      startFarewell(next, next.phase.seats);
      return next;
    }
    case "keep": {
      if (state.phase.type !== "tie_choice") return state;
      const next = clone(state);
      enterNight(next);
      return next;
    }
    case "shot": {
      if (state.phase.type !== "night_shot" || !aliveSeat(state, event.seat)) return state;
      const next = clone(state);
      next.shot = event.seat;
      afterShot(next);
      return next;
    }
    case "miss": {
      if (state.phase.type !== "night_shot") return state;
      const blacks = livingBlack(state);
      const keys = Object.keys(event.picks || {}).map(Number).sort((a, b) => a - b);
      const need = blacks.map((player) => player.seat).sort((a, b) => a - b);
      const same = keys.length === need.length && keys.every((seat, index) => seat === need[index]);
      if (!same) return state;
      if (keys.some((seat) => !aliveSeat(state, event.picks[seat]))) return state;
      const next = clone(state);
      next.shot = "miss";
      next.missPicks = {};
      for (const seat of keys) next.missPicks[seat] = event.picks[seat];
      afterShot(next);
      return next;
    }
    case "don": {
      if (state.phase.type !== "night_don") return state;
      const next = clone(state);
      if (event.seat == null || event.seat === "skip") {
        next.checks.don = null;
        afterDon(next);
        return next;
      }
      const seat = Number(event.seat);
      if (!Number.isInteger(seat) || seat < 1 || seat > 10) return state;
      next.checks.don = seat;
      afterDon(next);
      return next;
    }
    case "sheriff": {
      if (state.phase.type !== "night_sheriff") return state;
      const next = clone(state);
      if (event.seat == null || event.seat === "skip") {
        next.checks.sheriff = null;
        enterMorning(next);
        return next;
      }
      const seat = Number(event.seat);
      if (!Number.isInteger(seat) || seat < 1 || seat > 10) return state;
      next.checks.sheriff = seat;
      enterMorning(next);
      return next;
    }
    case "best": {
      if (state.phase.type !== "best" || !Array.isArray(event.seats) || event.seats.length !== 3) return state;
      const unique = new Set(event.seats);
      if (unique.size !== 3) return state;
      if (event.seats.some((seat) => seat === state.phase.killed || seat < 1 || seat > 10)) return state;
      const next = clone(state);
      next.bestPicks = event.seats.slice();
      next.phase = { type: "night_farewell", seat: state.phase.killed };
      setTimer(next, 60, true);
      return next;
    }
    case "morning": {
      if (state.phase.type !== "morning") return state;
      const next = clone(state);
      beginDay(next);
      return next;
    }
    default:
      return state;
  }
}

export function replay(events) {
  return events.reduce(apply, fresh());
}

function person(state, seat) {
  return `№${seat} ${displayName(state.players, seat)}`;
}

export function caption(event, state) {
  switch (event.type) {
    case "start":
      return "День открыт";
    case "pause":
      return `Пауза ${Math.max(0, Math.ceil(event.remaining))}`;
    case "resume":
      return "Продолжить";
    case "timer_end":
      return "Время вышло";
    case "next": {
      if (state.phase.type !== "speech") return "Дальше";
      const { order, index } = state.phase;
      if (index + 1 < order.length) return `Речь ${person(state, order[index + 1])}`;
      return state.nominations.length ? "К голосованию" : "В ночь";
    }
    case "skip_speeches":
      return state.nominations.length ? "К голосованию" : "В ночь";
    case "nominate":
      return `Выставлен ${person(state, event.seat)}`;
    case "withdraw":
      return `Снят ${person(state, event.seat)}`;
    case "move_nom":
      return event.dir < 0 ? "Кандидат выше" : "Кандидат ниже";
    case "vote":
      return event.choice === "skip"
        ? `${person(state, event.voter)} молчит`
        : `${person(state, event.voter)} → №${event.choice}`;
    case "lock":
      return "Голоса закрыты";
    case "end_speech":
      if (state.phase.type === "tie_speech") {
        const last = state.phase.index + 1 >= state.phase.seats.length;
        return last ? "К переголосованию" : "Следующие 30 сек";
      }
      if (state.phase.type === "night_farewell") return "Прощание окончено";
      return "Игрок выбывает";
    case "raise":
      return "Поднять всех";
    case "keep":
      return "Оставить всех";
    case "shot":
      return `Отстрел ${person(state, event.seat)}`;
    case "miss":
      return "Промах";
    case "don":
      return `Дон → ${person(state, event.seat)}`;
    case "sheriff":
      return `Шериф → ${person(state, event.seat)}`;
    case "best":
      return `Тройка ${event.seats.map((seat) => "№" + seat).join(" ")}`;
    case "morning":
      return `День ${state.day + 1}`;
    default:
      return "Событие";
  }
}

export function prose(event, state) {
  const short = caption(event, state);
  if (event.type === "start") return "Первая ночь закрыта. Состав подтверждён, открыт день 1.";
  if (event.type === "miss") {
    const bits = Object.keys(event.picks)
      .map(Number)
      .sort((a, b) => a - b)
      .map((seat) => `${displayName(state.players, seat)} → №${event.picks[seat]}`);
    return `Промах. Названные номера: ${bits.join(", ")}.`;
  }
  if (event.type === "don" || event.type === "sheriff") {
    const target = playerBySeat(state, event.seat);
    const who = event.type === "don" ? "Дон" : "Шериф";
    return `${who} проверяет ${person(state, event.seat)}. Роль: ${ROLE_LABEL[target.role]}.`;
  }
  if (event.type === "best") {
    return `Игрок №${state.phase.killed} оставляет ${event.seats.map((seat) => "№" + seat).join(", ")}.`;
  }
  if (event.type === "shot") return `Мафия стреляет в ${person(state, event.seat)}.`;
  if (event.type === "raise") return "Повторная ничья между теми же игроками. Ведущий поднимает всех.";
  if (event.type === "keep") return "Повторная ничья между теми же игроками. Все остаются, наступает ночь.";
  return short + ".";
}

export function selfCheck() {
  const errors = [];
  const assert = (cond, message) => {
    if (!cond) errors.push(message);
  };

  assert(!validRoster(emptyRoster()), "empty roster is not valid");
  assert(validRoster(DEMO), "demo roster is valid");

  let state = replay([{ type: "start", players: DEMO }]);
  assert(state.day === 1 && state.phase.type === "speech", "start opens day 1 speeches");
  assert(state.phase.order[0] === 1, "day 1 starts at seat 1");
  assert(state.timer.running && state.timer.duration === 60, "speech timer is 60");

  state = apply(state, { type: "nominate", seat: 3 });
  state = apply(state, { type: "nominate", seat: 8 });
  state = apply(state, { type: "move_nom", seat: 8, dir: -1 });
  assert(state.nominations.join() === "8,3", "nomination order can be swapped");

  state = apply(state, { type: "skip_speeches" });
  assert(state.phase.type === "vote", "skip opens the vote");
  for (const seat of livingSeats(state)) state = apply(state, { type: "vote", voter: seat, choice: 8 });
  state = apply(state, { type: "lock" });
  assert(state.phase.type === "farewell" && state.phase.seat === 8, "plurality gets the last word");
  state = apply(state, { type: "end_speech" });
  assert(!playerBySeat(state, 8).alive && state.phase.type === "night_shot", "player leaves and night starts");

  state = apply(state, { type: "shot", seat: 1 });
  assert(state.phase.type === "night_don", "don still checks after the shot is chosen");
  state = apply(state, { type: "don", seat: 4 });
  assert(state.checks.don === 4 && state.phase.type === "night_sheriff", "sheriff check follows the don");
  state = apply(state, { type: "sheriff", seat: 3 });
  assert(state.phase.type === "night_farewell" && state.phase.seat === 1 && !playerBySeat(state, 1).alive, "night killing leads to farewell");
  state = apply(state, { type: "end_speech" });
  assert(state.phase.type === "morning" && !playerBySeat(state, 1).alive, "after farewell comes morning");

  state = replay([{ type: "start", players: DEMO }, { type: "skip_speeches" }]);
  assert(state.phase.type === "night_shot" && state.dayEliminations === 0, "empty ballot goes to night");
  state = apply(state, { type: "shot", seat: 2 });
  assert(state.phase.type === "night_don", "shot goes to don check when don is alive");
  state = apply(state, { type: "don", seat: 4 });
  state = apply(state, { type: "sheriff", seat: 3 });
  assert(state.phase.type === "best" && state.phase.killed === 2, "first day without a leaving player opens the three names");
  state = apply(state, { type: "best", seats: [1, 4, 5] });
  assert(state.phase.type === "night_farewell" && state.timer.duration === 60, "farewell minute follows the three names");
  state = apply(state, { type: "end_speech" });
  assert(!playerBySeat(state, 2).alive && state.phase.type === "morning", "speaker leaves after the farewell");
  state = apply(state, { type: "morning" });
  assert(state.day === 2 && state.phase.order[0] === 3, "next day starts at the next living seat");

  state = replay([{ type: "start", players: DEMO }]);
  state = apply(state, { type: "nominate", seat: 1 });
  state = apply(state, { type: "nominate", seat: 5 });
  state = apply(state, { type: "skip_speeches" });
  for (const seat of livingSeats(state)) {
    state = apply(state, { type: "vote", voter: seat, choice: seat % 2 ? 1 : 5 });
  }
  state = apply(state, { type: "lock" });
  assert(state.phase.type === "tie_speech" && state.timer.duration === 30, "a split gives 30 seconds");
  state = apply(state, { type: "end_speech" });
  state = apply(state, { type: "end_speech" });
  assert(state.phase.type === "vote" && state.phase.revote, "revote is only between the tied seats");
  for (const seat of livingSeats(state)) state = apply(state, { type: "vote", voter: seat, choice: seat % 2 ? 1 : 5 });
  state = apply(state, { type: "lock" });
  assert(state.phase.type === "tie_choice", "the same tie asks to raise or keep");
  const kept = apply(state, { type: "keep" });
  assert(kept.phase.type === "night_shot" && playerBySeat(kept, 1).alive, "keeping everyone starts the night");
  const raised = apply(state, { type: "raise" });
  assert(raised.phase.type === "farewell" && raised.phase.queue.join() === "1,5", "raising uses the farewell queue");

  state = replay([{ type: "start", players: DEMO }, { type: "skip_speeches" }]);
  const miss = { 3: 1, 7: 2, 9: 4 };
  state = apply(state, { type: "miss", picks: miss });
  assert(state.shot === "miss" && state.phase.type === "night_don", "a miss records one number per black player");
  state = apply(state, { type: "don", seat: 1 });
  state = apply(state, { type: "sheriff", seat: 5 });
  assert(state.phase.type === "morning" && state.phase.killed == null, "a miss leaves the table intact");
  assert(playerBySeat(state, 1).alive, "no body on a miss");

  const townWipe = [
    { type: "start", players: DEMO },
    { type: "nominate", seat: 1 },
    { type: "skip_speeches" },
  ];
  state = replay(townWipe);
  for (const seat of livingSeats(state)) state = apply(state, { type: "vote", voter: seat, choice: 1 });
  state = apply(state, { type: "lock" });
  state = apply(state, { type: "end_speech" });
  assert(sideCounts(state).town === 6 && sideCounts(state).mafia === 3, "after one citizen leaves, 6 vs 3");

  return errors;
}
