// 게임 규칙만 담당 (화면 그리기와 분리)
// state.board['q,r'] 는 빈 칸이면 null, 유닛이 있으면 { owner, level }
const Rules = {
  // 새 게임: 판의 바깥 꼭짓점 6곳에 두 색을 번갈아 놓는다
  // 막힌 칸은 board에 아예 넣지 않는다 (놓을 수 없고, 점프로 넘어가는 것은 가능)
  newState(mapId = 'standard') {
    const map = CONFIG.maps[mapId];
    const board = {};
    for (const c of Hex.allCells(map.radius)) if (!map.blocked.includes(c.key)) board[c.key] = null;
    Hex.directions.forEach(([q, r], i) => {
      board[Hex.key(q * map.radius, r * map.radius)] = { owner: i % 2, level: 1 };
    });
    return { map: mapId, board, turn: 0, turnCount: 0, over: false, message: '', last: null }; // last: 마지막 수
  },

  // from 유닛이 갈 수 있는 빈 칸 목록 [{ key, distance }]  (1칸=복제, 2칸=점프)
  targets(state, from) {
    if (!state.board[from]) return [];
    return Object.keys(state.board)
      .filter((key) => state.board[key] === null)
      .map((key) => ({ key, distance: Hex.distance(from, key) }))
      .filter((t) => t.distance <= CONFIG.maxMove);
  },

  // 두 유닛을 합칠 수 있는지: 맞닿은 같은 편, 같은 레벨, 최고 레벨 미만
  canMerge(state, from, to) {
    const a = state.board[from];
    const b = state.board[to];
    return !!a && !!b && a.owner === b.owner && a.level === b.level &&
      a.level < CONFIG.emojis.length && Hex.distance(from, to) === 1;
  },

  // 현재 차례의 머지: from이 to 자리로 합쳐지고 from은 빈다 (색 변환 없음)
  merge(state, from, to) {
    if (state.over || state.board[from]?.owner !== state.turn || !this.canMerge(state, from, to)) return false;
    state.board[to] = { owner: state.turn, level: state.board[to].level + 1 };
    state.board[from] = null;
    state.last = { from, to, type: 'merge' };
    this.endTurn(state);
    return true;
  },

  // player가 할 수 있는 행동(이동 또는 머지)이 하나라도 있는지
  canAct(state, player) {
    const keys = Object.keys(state.board);
    return keys.some((key) =>
      state.board[key]?.owner === player &&
      (this.targets(state, key).length > 0 || keys.some((other) => this.canMerge(state, key, other))));
  },

  // 현재 차례의 유닛을 from → to 로 이동. 성공하면 true
  move(state, from, to) {
    const unit = state.board[from];
    if (state.over || !unit || unit.owner !== state.turn) return false;
    const target = this.targets(state, from).find((t) => t.key === to);
    if (!target) return false;

    if (target.distance === 1) {
      state.board[to] = { owner: unit.owner, level: 1 }; // 복제: 원래 유닛은 남음
    } else {
      state.board[to] = unit;                            // 점프: 원래 칸은 비움
      state.board[from] = null;
    }
    this.attack(state, to);
    state.last = { from, to, type: target.distance === 1 ? 'clone' : 'jump' };
    this.endTurn(state);
    return true;
  },

  // 도착한 칸에 맞닿은 상대 유닛: Lv1은 색이 바뀌고, Lv2 이상은 레벨만 1 감소
  attack(state, at) {
    const [q, r] = at.split(',').map(Number);
    for (const [dq, dr] of Hex.directions) {
      const u = state.board[Hex.key(q + dq, r + dr)];
      if (!u || u.owner === state.turn) continue;
      if (u.level > 1) u.level--;
      else u.owner = state.turn;
    }
  },

  // 차례 넘기기: 자동 패스와 종료 판정
  endTurn(state) {
    state.turnCount++;
    state.message = '';
    const next = 1 - state.turn;
    const count = this.count(state);
    if (count[next] === 0 || state.turnCount >= CONFIG.turnLimit) {
      state.over = true; // 상대 유닛이 모두 없어졌거나 턴 제한
    } else if (this.canAct(state, next)) {
      state.turn = next;
    } else if (this.canAct(state, state.turn)) {
      state.message = `${CONFIG.players[next].name}: 할 수 있는 행동이 없어 패스`;
    } else {
      state.over = true;
    }
  },

  // 타일 수 [파랑, 빨강]
  count(state) {
    const n = [0, 0];
    for (const u of Object.values(state.board)) if (u) n[u.owner]++;
    return n;
  },

  // 승자 번호 (무승부면 -1)
  winner(state) {
    const [a, b] = this.count(state);
    return a === b ? -1 : a > b ? 0 : 1;
  },
};
