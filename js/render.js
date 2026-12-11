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

  // 바뀐 유닛의 움직임. before: 바뀌기 전 모습, t: 진행 정도(0~1)
  animatedUnit(ctx, x, y, now, before, t) {
    let shown = now;
    let scaleX = 1;
    let scale = 1;
    let shift = 0;
    if (before.owner !== now.owner) {            // 색 바뀜: 카드처럼 뒤집기
      scaleX = Math.max(0.05, Math.abs(1 - 2 * t));
      if (t < 0.5) shown = before;
    } else if (now.level < before.level) {       // 방어(레벨 감소): 좌우로 흔들기
      shift = Math.sin(t * Math.PI * 6) * 4 * (1 - t);
    } else {                                     // 합치기(레벨 증가): 커졌다 돌아오기
      scale = 1 + 0.3 * Math.sin(t * Math.PI);
    }
    ctx.save();
    ctx.translate(x + shift, y);
    ctx.scale(scaleX * scale, scale);
    this.hex(ctx, 0, 0, CONFIG.hexSize - 1.5, CONFIG.players[shown.owner].color, '#fff', 2);
    this.text(ctx, CONFIG.emojis[shown.level - 1], 0, 1, 22, '#fff');
    ctx.restore();
  },

  // 화면 전체 (selected: 고른 유닛의 칸, anim: 진행 중인 애니메이션. 없으면 null)
  draw(ctx, state, selected, anim, mySide) {
    ctx.fillStyle = '#1d2430';
    ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);
    this.header(ctx, state, mySide);

    // 고른 유닛이 갈 수 있는 칸: 칸 이름표 → 거리
    const reach = new Map(selected ? Rules.targets(state, selected).map((t) => [t.key, t.distance]) : []);
    for (const c of Hex.allCells(CONFIG.boardRadius)) {
      const { x, y } = Hex.toPixel(c.q, c.r);
      const u = state.board[c.key];
      const d = reach.get(c.key);
      const moving = anim?.changes.has(c.key); // 움직이는 칸은 바닥을 빈 칸 색으로
      let fill = u && !moving ? CONFIG.players[u.owner].color : '#2b3546';
      if (d === 1) fill = '#4d7a4f'; // 1칸: 복제(초록)
      if (d === 2) fill = '#7a6a35'; // 2칸: 점프(노랑)
      let stroke = '#4a5568';
      let width = 1.5;
      if (selected && Rules.canMerge(state, selected, c.key)) { stroke = '#ffd866'; width = 4; } // 합칠 수 있는 유닛
      if (c.key === selected) { stroke = '#fff'; width = 4; }
      this.hex(ctx, x, y, CONFIG.hexSize - 1.5, fill, stroke, width);
      if (u && !moving) this.text(ctx, CONFIG.emojis[u.level - 1], x, y + 1, 22, '#fff');
    }

    // 움직이는 유닛은 모든 칸을 그린 뒤 맨 위에 (옆 칸에 잘리지 않게)
    if (anim) {
      for (const [key, before] of anim.changes) {
        const [q, r] = key.split(',').map(Number);
        const { x, y } = Hex.toPixel(q, r);
        this.animatedUnit(ctx, x, y, state.board[key], before, anim.t);
      }
    }

    // 아래쪽 안내
    if (!state.over) {
      const waiting = mySide !== null && state.turn !== mySide;
      this.text(ctx, selected ? '초록: 복제 · 노랑: 점프 · 노란 테두리: 합치기' : waiting ? '상대가 두기를 기다리는 중' : '내 유닛을 누르세요',
        CONFIG.width / 2, CONFIG.height - 22, 14, '#8b96a8');
    }
  },
};
