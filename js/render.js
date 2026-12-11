// 화면 그리기만 담당 (규칙은 바꾸지 않는다)
const Render = {
  // 육각형 하나 (뾰족한 쪽이 위)
  hex(ctx, x, y, size, fill, stroke, lineWidth) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 90);
      ctx.lineTo(x + size * Math.cos(a), y + size * Math.sin(a));
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  },

  // 가운데 정렬 글자
  text(ctx, str, x, y, size, color) {
    ctx.font = `bold ${size}px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  },

  // 위쪽: 점수와 차례 안내
  header(ctx, state, mySide) {
    const count = Rules.count(state);
    CONFIG.players.forEach((p, i) => {
      const x = i === 0 ? 80 : CONFIG.width - 80;
      const active = !state.over && state.turn === i;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = active || state.over ? 1 : 0.35; // 차례가 아니면 흐리게
      ctx.fillRect(x - 60, 14, 120, 44);
      ctx.globalAlpha = 1;
      this.text(ctx, `${p.name} ${count[i]}`, x, 37, 22, '#fff');
    });

    const turnName = CONFIG.players[state.turn].name;
    let line = `${turnName} 차례`;
    if (mySide !== null) line = state.turn === mySide ? `내 차례 (${turnName})` : `상대 차례 (${turnName})`;
    let band = CONFIG.players[state.turn].color; // 띠 색: 지금 차례인 색
    if (state.over) {
      const w = Rules.winner(state);
      line = w < 0 ? '무승부!' : `${CONFIG.players[w].name} 승리!`;
      band = w < 0 ? '#4a5263' : CONFIG.players[w].color; // 끝나면 이긴 색
    }
    // 눈에 띄도록 가로로 긴 색 띠 위에 흰 글씨
    ctx.fillStyle = band;
    ctx.fillRect(20, 64, CONFIG.width - 40, 34);
    this.text(ctx, line, CONFIG.width / 2, 82, 22, '#fff');
    if (state.message) this.text(ctx, state.message, CONFIG.width / 2, 111, 14, '#ffd866');
  },

  // 유닛 얼굴: 레벨 이모지 + 가진 아이템은 오른쪽 아래에 작게
  face(ctx, x, y, level, item) {
    this.text(ctx, CONFIG.emojis[level - 1], x, y + 1, 22, '#fff');
    if (item) this.text(ctx, CONFIG.items[item].icon, x + Hex.size * 0.4, y + Hex.size * 0.4, 14, '#fff');
  },

  // 바뀐 유닛의 움직임. before: 바뀌기 전 모습, t: 진행 정도(0~1)
  animatedUnit(ctx, x, y, now, before, t) {
    let shown = now;
    let scaleX = 1;
    let scale = 1;
    let shift = 0;
    if (before.owner !== now.owner) {            // 색 바뀜: 카드처럼 뒤집기
      scaleX = Math.max(0.05, Math.abs(1 - 2 * t));
      if (t < 0.5) shown = before;
    } else if (now.level < before.level || (now.level === before.level && before.item === 'shield')) { // 방어: 좌우로 흔들기
      shift = Math.sin(t * Math.PI * 6) * 4 * (1 - t);
    } else {                                     // 합치기(레벨 증가): 커졌다 돌아오기
      scale = 1 + 0.3 * Math.sin(t * Math.PI);
    }
    ctx.save();
    ctx.translate(x + shift, y);
    ctx.scale(scaleX * scale, scale);
    this.hex(ctx, 0, 0, Hex.size - 1.5, CONFIG.players[shown.owner].color, '#fff', 2);
    this.face(ctx, 0, 0, shown.level, shown.item);
    ctx.restore();
  },

  // 마지막 수 표시: 출발 칸에는 작은 점, 도착 칸에는 점선 테두리
  lastMove(ctx, last) {
    const center = (key) => Hex.toPixel(...key.split(',').map(Number));
    const to = center(last.to);
    const from = center(last.from);
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 90);
      ctx.lineTo(to.x + (Hex.size - 3) * Math.cos(a), to.y + (Hex.size - 3) * Math.sin(a));
    }
    ctx.closePath();
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(from.x, from.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe27a';
    ctx.fill();
  },

  // 옮겨 가는 중인 유닛 (점프는 살짝 떠서 이동)
  slidingUnit(ctx, state, anim) {
    const { from, to, type } = anim.move;
    const a = Hex.toPixel(...from.split(',').map(Number));
    const b = Hex.toPixel(...to.split(',').map(Number));
    const p = anim.slide;
    const lift = type === 'jump' ? Math.sin(p * Math.PI) * 28 : 0;
    const unit = state.board[to];
    const level = type === 'merge' ? unit.level - 1 : unit.level; // 합치기 전 레벨로 이동
    const x = a.x + (b.x - a.x) * p;
    const y = a.y + (b.y - a.y) * p - lift;
    this.hex(ctx, x, y, Hex.size - 1.5, CONFIG.players[unit.owner].color, '#fff', 2);
    // 방금 주운 아이템은 도착한 뒤에 보인다
    const item = type === 'merge' || anim.pickup ? null : unit.item;
    this.face(ctx, x, y, level, item);
  },

  // 게임 결과 카드
  result(ctx, state, mySide) {
    const w = Rules.winner(state);
    const count = Rules.count(state);
    let title = w < 0 ? '무승부!' : `${CONFIG.players[w].name} 승리!`;
    if (mySide !== null && w >= 0) title = w === mySide ? '내가 이겼어요!' : '아쉽게 졌어요';
    ctx.fillStyle = 'rgba(10,13,18,0.9)';
    ctx.fillRect(50, 200, CONFIG.width - 100, 200);
    ctx.strokeStyle = w < 0 ? '#8b96a8' : CONFIG.players[w].color;
    ctx.lineWidth = 6;
    ctx.strokeRect(50, 200, CONFIG.width - 100, 200);
    this.text(ctx, w < 0 ? '🤝' : '🏆', CONFIG.width / 2, 245, 44, '#fff');
    this.text(ctx, title, CONFIG.width / 2, 300, 30, '#fff');
    this.text(ctx, `${CONFIG.players[0].name} ${count[0]} : ${count[1]} ${CONFIG.players[1].name}`, CONFIG.width / 2, 340, 20, '#ffd866');
    this.text(ctx, '판을 누르면 결과를 닫거나 다시 봅니다', CONFIG.width / 2, 376, 13, '#8b96a8');
  },

  // 화면 전체 (selected: 고른 유닛의 칸, anim: 진행 중인 애니메이션. 없으면 null)
  draw(ctx, state, selected, anim, mySide, showResult) {
    Hex.use(state.map); // 고른 판에 맞춰 크기 설정
    ctx.fillStyle = '#1d2430';
    ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);
    this.header(ctx, state, mySide);

    // 고른 유닛이 갈 수 있는 칸: 칸 이름표 → 거리
    const reach = new Map(selected ? Rules.targets(state, selected).map((t) => [t.key, t.distance]) : []);
    for (const c of Hex.allCells(Hex.radius)) {
      const { x, y } = Hex.toPixel(c.q, c.r);
      const u = state.board[c.key];
      if (u === undefined) { // 막힌 칸: 어둡게 칠하고 작은 바위 표시
        this.hex(ctx, x, y, Hex.size - 1.5, '#10141b', '#262d3a', 1.5);
        this.text(ctx, CONFIG.maps[state.map].icon || '🪨', x, y + 1, 18, '#fff');
        continue;
      }
      const d = reach.get(c.key);
      const moving = anim?.changes.has(c.key); // 움직이는 칸은 바닥을 빈 칸 색으로
      let fill = u && !moving ? CONFIG.players[u.owner].color : '#2b3546';
      if (d === 1) fill = '#4d7a4f'; // 1칸: 복제(초록)
      if (d >= 2) fill = '#7a6a35'; // 2~3칸: 점프(노랑)
      let stroke = '#4a5568';
      let width = 1.5;
      if (selected && Rules.canMerge(state, selected, c.key)) { stroke = '#ffd866'; width = 4; } // 합칠 수 있는 유닛
      if (c.key === selected) { stroke = '#fff'; width = 4; }
      this.hex(ctx, x, y, Hex.size - 1.5, fill, stroke, width);
      // 아직 도착하지 않은 칸은 비워서 그림
      const arriving = anim && anim.slide < 1 && c.key === anim.move.to && !moving;
      if (arriving) this.hex(ctx, x, y, Hex.size - 1.5, '#2b3546', '#4a5568', 1.5);
      else if (u && !moving) this.face(ctx, x, y, u.level, u.item);

      // 아이템 칸 (주워 가는 중이면 도착할 때까지 남겨 둠)
      const item = state.items[c.key] || (arriving && anim.pickup);
      if (item) {
        ctx.setLineDash([3, 3]);
        this.hex(ctx, x, y, Hex.size - 5, 'rgba(255,216,102,0.18)', '#ffd866', 1.5);
        ctx.setLineDash([]);
        this.text(ctx, CONFIG.items[item].icon, x, y + 1, 18, '#fff');
      }
    }

    // 움직이는 유닛은 모든 칸을 그린 뒤 맨 위에 (옆 칸에 잘리지 않게)
    if (anim) {
      for (const [key, before] of anim.changes) {
        const [q, r] = key.split(',').map(Number);
        const { x, y } = Hex.toPixel(q, r);
        // 유닛이 도착하기 전에는 바뀌기 전 모습 그대로
        if (anim.slide < 1) this.animatedUnit(ctx, x, y, before, before, 0);
        else this.animatedUnit(ctx, x, y, state.board[key], before, anim.t);
      }
      if (anim.slide < 1) this.slidingUnit(ctx, state, anim);
    } else if (state.last) {
      this.lastMove(ctx, state.last);
    }

    // 아래쪽 안내
    if (!state.over) {
      const waiting = mySide !== null && state.turn !== mySide;
      this.text(ctx, selected ? '초록: 복제 · 노랑: 점프 · 노란 테두리: 합치기' : waiting ? '상대가 두기를 기다리는 중' : '내 유닛을 누르세요',
        CONFIG.width / 2, CONFIG.height - 18, 14, '#8b96a8');
      // 고른 유닛의 능력 설명, 고르기 전에는 아이템 안내
      const item = selected && CONFIG.items[state.board[selected]?.item];
      const help = item ? `${item.icon} ${item.name}: ${item.help}`
        : Object.values(CONFIG.items).map((i) => `${i.icon}${i.name}`).join('  ');
      this.text(ctx, help, CONFIG.width / 2, CONFIG.height - 42, 13, item ? '#ffd866' : '#8b96a8');
    } else if (showResult && !anim) {
      this.result(ctx, state, mySide);
    }
  },
};
