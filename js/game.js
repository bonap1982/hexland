// 게임 진행 총괄: 상태 보관, 입력 연결, 온라인 대전, 화면 크기 맞추기
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const resetBtn = document.getElementById('resetBtn');
  const onlineBtn = document.getElementById('onlineBtn');
  const onlineBox = document.getElementById('onlineBox');
  const netStatus = document.getElementById('netStatus');
  const lobby = document.getElementById('lobby');
  const lobbyStatus = document.getElementById('lobbyStatus');
  const roomList = document.getElementById('roomList');
  const passwordInput = document.getElementById('password');
  const createBtn = document.getElementById('createBtn');
  const refreshBtn = document.getElementById('refreshBtn');
  const closeBtn = document.getElementById('closeBtn');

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
    // 한 수라도 둔 판 다음에는 먼저 두는 색을 바꾼다 (판만 바꿔 고를 때는 그대로)
    const first = state.turnCount > 0 ? 1 - state.first : state.first;
    state = Rules.newState(mapSelect.value, first);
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

  function showStatus(text) {
    onlineBox.hidden = false;
    netStatus.textContent = text;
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

  // 온라인 중에는 화면이 자동으로 꺼지지 않게 한다 (지원하지 않는 브라우저는 그냥 넘어감)
  async function keepAwake() {
    if (mySide === null || document.visibilityState !== 'visible') return;
    try { await navigator.wakeLock?.request('screen'); } catch { /* 절전 모드 등에서는 거절됨 */ }
  }
  document.addEventListener('visibilitychange', keepAwake); // 화면에 돌아올 때마다 다시 요청

  // 온라인 시작 준비 (side: 0 방 만든 사람, 1 들어온 사람)
  function goOnline(side) {
    mySide = side;
    connected = false;
    restart();
    lobby.hidden = true;
    keepAwake();
    onlineBtn.textContent = '온라인 끝내기';
    if (side === 1) { resetBtn.hidden = true; mapSelect.disabled = true; } // 새 게임·판 선택은 방 만든 사람만
  }

  // 방 만들기
  createBtn.addEventListener('click', () => {
    const password = passwordInput.value.trim();
    if (password && !/^\d{4}$/.test(password)) return (lobbyStatus.textContent = '비밀번호는 숫자 4자리이거나 비워 두세요');
    if (state.turnCount > 0 && !state.over && !confirm('지금 판을 버리고 온라인 방을 만들까요?')) return;
    goOnline(0);
    showStatus('방을 만드는 중…');
    let room = 0;
    const waiting = () => `${room}번 방${password ? ' 🔒' : ''}`;
    Net.host({
      onWaiting(slot) {
        room = slot;
        if (!connected) showStatus(`${waiting()}에서 상대를 기다리는 중 · 이 화면을 켜 두세요`);
      },
      onOpen(newOpponent) {
        if (newOpponent) restart(); // 다른 사람이 들어오면 새 판
        setConnected(true);
        Net.send({ type: 'sync', state }); // 상대에게 현재 판 보내기
        showStatus(`${waiting()} 연결됨 · 나는 ${CONFIG.players[0].name}`);
      },
      onData: receive,
      onClose() {
        setConnected(false);
        showStatus(`상대 연결이 끊겼습니다. ${waiting()}에서 기다리는 중`);
      },
      onReject() {},
      onError(type) {
        if (connected) return; // 이미 연결된 뒤의 연결 서버 오류는 게임에 영향 없음
        showStatus(type === 'rooms-full' ? '빈 방이 없습니다. 잠시 뒤 다시 해 주세요'
          : `연결에 실패했습니다. 인터넷이나 회사망 차단을 확인해 주세요 (${type})`);
      },
    }, () => ({ map: state.map, password }));
  });

  // 방에 들어가기: 첫 판을 받아야 입장이 끝난 것
  function joinRoom(room) {
    let password = '';
    if (room.locked && !room.mine) {
      password = (prompt(`${room.slot}번 방의 비밀번호 4자리를 입력하세요`) || '').trim();
      if (!password) return;
    }
    let joined = false;
    const fail = (message) => {
      Net.close();
      clearTimeout(timer);
      lobbyStatus.textContent = message;
      createBtn.disabled = false;
    };
    const timer = setTimeout(() => fail('접속에 실패했습니다. 목록을 새로고침해 주세요'), 15000);
    createBtn.disabled = true;
    roomList.textContent = '';
    lobbyStatus.textContent = `${room.slot}번 방에 접속하는 중…`;
    Net.join(room.slot, password, {
      onData(data) {
        if (!joined && data?.type === 'sync') {
          joined = true;
          clearTimeout(timer);
          goOnline(1);
          connected = true;
          showStatus(`${room.slot}번 방 연결됨 · 나는 ${CONFIG.players[1].name}`);
        }
        if (joined) receive(data);
      },
      onReject(reason) {
        fail(reason === 'password' ? '비밀번호가 다릅니다. 새로고침 후 다시 해 주세요' : '이미 두 명이 있는 방입니다');
      },
      onClose() {
        if (!joined) return fail('방이 닫혔습니다. 새로고침해 주세요');
        setConnected(false);
        showStatus("연결이 끊겼습니다. '온라인 끝내기' 후 같은 방에 다시 들어가세요");
      },
      onError(type) {
        if (!joined) fail(type === 'peer-unavailable' ? '방이 닫혔습니다. 새로고침해 주세요' : `접속에 실패했습니다 (${type})`);
      },
    });
  }

  // 방 목록 새로 만들기
  let listing = 0;
  function refreshRooms() {
    const ticket = ++listing; // 늦게 도착한 이전 결과는 버림
    roomList.textContent = '';
    lobbyStatus.textContent = '방을 찾는 중… (몇 초 걸립니다)';
    refreshBtn.disabled = true;
    Net.list((rooms, error) => {
      if (ticket !== listing) return;
      refreshBtn.disabled = false;
      lobbyStatus.textContent = error ? `방 목록을 가져오지 못했습니다 (${error})`
        : rooms.length ? '' : '열린 방이 없습니다. 방을 만들어 보세요';
      for (const room of rooms) {
        const item = document.createElement('li');
        const label = document.createElement('span');
        const status = room.mine ? '두던 방' : room.busy ? '대국 중' : '대기 중';
        label.textContent = `${room.slot}번 방 · ${CONFIG.maps[room.map]?.name || '?'}${room.locked ? ' 🔒' : ''} · ${status}`;
        const button = document.createElement('button');
        button.textContent = room.mine ? '이어하기' : '입장';
        button.disabled = room.busy && !room.mine;
        button.addEventListener('click', () => joinRoom(room));
        item.append(label, button);
        roomList.append(item);
      }
    });
  }
  refreshBtn.addEventListener('click', refreshRooms);

  closeBtn.addEventListener('click', () => {
    listing++;
    Net.close(); // 접속 시도 중이었다면 취소
    lobby.hidden = true;
  });

  onlineBtn.addEventListener('click', () => {
    if (mySide !== null) {
      if (confirm('온라인 대전을 끝낼까요?')) location.href = location.pathname;
      return;
    }
    lobby.hidden = false;
    createBtn.disabled = false;
    if (typeof Peer === 'undefined') return (lobbyStatus.textContent = '연결 파일(peerjs)을 불러오지 못했습니다');
    refreshRooms();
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
})();
