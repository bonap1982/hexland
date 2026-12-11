// 게임 진행 총괄: 상태 보관, 입력 연결, 온라인 대전, 화면 크기 맞추기
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const resetBtn = document.getElementById('resetBtn');
  const onlineBtn = document.getElementById('onlineBtn');
  const onlineBox = document.getElementById('onlineBox');
  const netStatus = document.getElementById('netStatus');
  const linkRow = document.getElementById('linkRow');
  const linkInput = document.getElementById('link');
  const copyBtn = document.getElementById('copyBtn');

  let state = Rules.newState();
  let selected = null; // 지금 고른 유닛의 칸
  let anim = null;     // 진행 중인 애니메이션 { changes, t }
  let mySide = null;   // 온라인에서 내 색 (0 파랑, 1 빨강). 한 기기 대전이면 null
  let connected = false;
  let showResult = true; // 게임이 끝났을 때 결과 카드를 보일지
  const soundBtn = document.getElementById('soundBtn');
  const mapSelect = document.getElementById('mapSelect');

  const redraw = () => Render.draw(ctx, state, selected, anim, mySide, showResult);

  // 지금 이 기기에서 조작해도 되는지
  const myTurn = () => mySide === null || (connected && state.turn === mySide);

  // 행동(이동·머지) 전후를 비교해 바뀐 유닛만 움직여 보여준다. 성공하면 true
  function act(action) {
    const before = new Map(Object.entries(state.board).map(([k, u]) => [k, u && { ...u }]));
    const itemsBefore = { ...state.items };
    if (!action()) return false;
    const changes = new Map();
    for (const [key, old] of before) {
      const u = state.board[key];
      const brokeShield = old?.item === 'shield' && u && u.item !== 'shield';
      if (old && u && (old.owner !== u.owner || old.level !== u.level || brokeShield)) changes.set(key, old);
    }
    // slide: 옮겨 가는 정도, t: 뒤집히는 정도 (0~1)
    const pickup = itemsBefore[state.last.to]; // 이번 수에 주운 아이템
    const current = { changes, move: state.last, pickup, slide: 0, t: 0 };
    const finished = state.over; // 이 수로 게임이 끝났는지
    anim = current;
    showResult = true;
    Sound.play(current.move.type);

    const start = performance.now();
    const duration = CONFIG.slideMs + (changes.size ? CONFIG.animationMs : 0);
    let impact = false;
    const step = () => {
      if (anim !== current) return; // 새 게임이나 다음 수가 오면 중단
      const passed = performance.now() - start;
      current.slide = Math.min(1, passed / CONFIG.slideMs);
      current.t = Math.min(1, Math.max(0, passed - CONFIG.slideMs) / CONFIG.animationMs);
      if (!impact && current.slide === 1) {
        impact = true;
        hit(changes);
        if (pickup) Sound.play('item');
      }
      if (passed >= duration) {
        anim = null;
        if (finished) Sound.play('win');
      }
      redraw();
      if (anim) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    redraw();
    return true;
  }

  // 도착 순간: 상대를 뒤집었는지, 방어에 막혔는지에 따라 소리와 진동
  function hit(changes) {
    const list = [...changes];
    if (list.some(([key, old]) => old.owner !== state.board[key].owner)) {
      Sound.play('capture');
      Sound.vibrate([40, 40, 40]);
    } else if (list.some(([key, old]) => state.board[key].level < old.level || (old.item === 'shield' && !state.board[key].item))) {
      Sound.play('shield');
      Sound.vibrate(80);
    } else {
      Sound.vibrate(25);
    }
  }

  // 내 수를 두고, 성공하면 상대에게도 보낸다
  function play(type, from, to) {
    const turnCount = state.turnCount;
    if (act(() => Rules[type](state, from, to)) && mySide !== null) {
      Net.send({ type, from, to, turnCount });
    }
  }

  function restart() {
    state = Rules.newState(mapSelect.value);
    selected = null;
    anim = null;
    showResult = true;
    redraw();
  }

  Input.setup(canvas, (key) => {
    if (state.over) { showResult = !showResult; redraw(); return; } // 결과 카드 닫기/다시 보기
    if (anim || !myTurn()) return;
    const from = selected;
    if (from && Rules.canMerge(state, from, key)) {
      selected = null;
      play('merge', from, key);                       // 같은 레벨의 맞닿은 내 유닛: 합치기
    } else if (state.board[key]?.owner === state.turn) {
      selected = from === key ? null : key;           // 내 유닛: 고르기 / 다시 누르면 취소
    } else {
      selected = null;
      if (from) play('move', from, key);              // 갈 수 없는 칸이면 아무 일 없음
    }
    redraw();
  });

  // 게임 중에 잘못 눌러 판이 날아가지 않게 한 번 확인하고 새로 시작
  function newGame() {
    if (state.turnCount > 0 && !state.over && !confirm('지금 판을 버리고 새로 시작할까요?')) return false;
    restart();
    Net.send({ type: 'sync', state });
    return true;
  }
  resetBtn.addEventListener('click', newGame);

  // 판 고르기: 고르면 바로 그 판으로 새 게임 (취소하면 원래 판 이름으로 되돌림)
  for (const [id, map] of Object.entries(CONFIG.maps)) mapSelect.add(new Option(map.name, id));
  mapSelect.addEventListener('change', () => {
    if (!newGame()) mapSelect.value = state.map;
  });

  // ── 온라인 대전 ──────────────────────────────

  function showStatus(text, link) {
    onlineBox.hidden = false;
    netStatus.textContent = text;
    linkRow.hidden = !link;
    if (link) linkInput.value = link;
    resize();
  }

  // 상대가 보낸 것 처리
  function receive(data) {
    if (data?.type === 'sync' && mySide === 1) {
      // 방 만든 쪽의 판을 그대로 받는다 (입장, 새 게임)
      state = data.state;
      mapSelect.value = state.map; // 방 만든 사람이 고른 판 이름 표시
      selected = null;
      anim = null;
      showResult = true;
    } else if ((data?.type === 'move' || data?.type === 'merge') &&
      // 상대 차례이고 순서가 맞을 때만, 규칙 검사를 거쳐 적용
      state.turn !== mySide && data.turnCount === state.turnCount &&
      Object.hasOwn(state.board, data.from) && Object.hasOwn(state.board, data.to)) {
      act(() => Rules[data.type](state, data.from, data.to));
    }
    redraw();
  }

  function setConnected(value) {
    connected = value;
    selected = null;
    redraw();
  }

  const handlers = (link) => ({
    onWaiting() {
      if (!connected) showStatus('아래 링크를 상대에게 보내고 기다려 주세요', link);
    },
    onOpen() {
      setConnected(true);
      if (mySide === 0) Net.send({ type: 'sync', state }); // 상대에게 현재 판 보내기
      showStatus(`연결됨 · 나는 ${CONFIG.players[mySide].name}`);
    },
    onData: receive,
    onClose() {
      setConnected(false);
      if (mySide === 0) showStatus('상대 연결이 끊겼습니다. 같은 링크로 다시 들어오면 이어서 합니다', link);
      else showStatus('연결이 끊겼습니다. 받은 링크를 다시 열어 주세요');
    },
    onError(type) {
      if (connected) return; // 이미 연결된 뒤의 연결 서버 오류는 게임에 영향 없음
      showStatus(type === 'peer-unavailable'
        ? '방을 찾을 수 없습니다. 방을 만든 사람의 화면이 켜져 있는지 확인해 주세요'
        : `연결에 실패했습니다. 인터넷이나 회사망 차단을 확인해 주세요 (${type})`);
    },
  });

  // 온라인 시작 준비 (side: 0 방 만든 사람, 1 들어온 사람)
  function goOnline(side) {
    mySide = side;
    connected = false;
    restart();
    onlineBtn.textContent = '온라인 끝내기';
    if (side === 1) { resetBtn.hidden = true; mapSelect.disabled = true; } // 새 게임·판 선택은 방 만든 사람만
  }

  onlineBtn.addEventListener('click', () => {
    if (mySide !== null) {
      if (confirm('온라인 대전을 끝낼까요?')) location.href = location.pathname;
      return;
    }
    if (typeof Peer === 'undefined') return showStatus('연결 파일(peerjs)을 불러오지 못했습니다');
    if (state.turnCount > 0 && !state.over && !confirm('지금 판을 버리고 온라인 방을 만들까요?')) return;
    const code = Net.newCode();
    const link = `${location.href.split(/[?#]/)[0]}?room=${code}`;
    goOnline(0);
    showStatus('방을 만드는 중…');
    Net.host(code, handlers(link));
  });

  copyBtn.addEventListener('click', async () => {
    linkInput.select();
    try { await navigator.clipboard.writeText(linkInput.value); } catch { document.execCommand('copy'); }
    copyBtn.textContent = '복사됨';
    setTimeout(() => (copyBtn.textContent = '복사'), 1500);
  });

  // 기기 화면에 맞춰 비율을 유지하며 크기 조절(글자가 흐려지지 않게 배율 적용)
  function resize() {
    // 버튼이 두 줄이 될 수 있어 실제 높이를 잰다
    const buttonsHeight = document.getElementById('buttons').offsetHeight;
    const reserved = buttonsHeight + 24 + (onlineBox.hidden ? 0 : onlineBox.offsetHeight + 8);
    const scale = Math.min((window.innerWidth - 8) / CONFIG.width, (window.innerHeight - reserved) / CONFIG.height);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${CONFIG.width * scale}px`;
    canvas.style.height = `${CONFIG.height * scale}px`;
    canvas.width = Math.round(CONFIG.width * scale * dpr);
    canvas.height = Math.round(CONFIG.height * scale * dpr);
    ctx.setTransform(canvas.width / CONFIG.width, 0, 0, canvas.height / CONFIG.height, 0, 0);
    redraw();
  }

  // 소리: 처음 누를 때 허용받고, 버튼으로 켜고 끈다
  Sound.load();
  const soundLabel = () => (soundBtn.textContent = Sound.muted ? '🔇' : '🔊');
  soundLabel();
  window.addEventListener('pointerdown', () => Sound.unlock(), true);
  window.addEventListener('pointerup', () => Sound.unlock(), true);
  soundBtn.addEventListener('click', () => {
    Sound.toggle();
    soundLabel();
    Sound.play('clone'); // 켰을 때 확인음
  });

  window.addEventListener('resize', resize);
  resize();

  // 초대 링크로 들어온 경우 바로 접속
  const room = new URLSearchParams(location.search).get('room');
  if (room && typeof Peer !== 'undefined') {
    goOnline(1);
    showStatus('방에 접속하는 중…');
    Net.join(room, handlers());
  }
})();
