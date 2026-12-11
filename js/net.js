// 두 기기를 연결하는 부분 (PeerJS 사용). 게임 규칙은 모른다
// 방은 1번부터 CONFIG.rooms번까지 정해져 있고, 목록은 각 번호에 말을 걸어 보고 만든다
// handlers: onWaiting(방 번호), onOpen(새 상대인지), onData, onClose, onReject(이유), onError(종류)
const Net = {
  peer: null,
  conn: null,
  lastGuest: null, // (방 만든 쪽) 마지막으로 들어온 상대
  prefix: 'hexland-room-', // 다른 서비스의 이름과 겹치지 않게 붙이는 앞글자

  // 들어온 사람을 알아보는 표시 (이 브라우저에 저장, 저장이 막히면 매번 새로 만듦)
  guestId() {
    const make = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => (n % 36).toString(36)).join('');
    try {
      const saved = localStorage.getItem('hexlandGuest') || make();
      localStorage.setItem('hexlandGuest', saved);
      return saved;
    } catch { return make(); }
  },

  // 방 만들기: 비어 있는 번호를 1번부터 찾는다. info()는 { map, password }
  host(handlers, info, slot = 1) {
    const peer = new Peer(this.prefix + slot);
    let opened = false;
    this.peer = peer;
    this.hosting = { handlers, info, slot }; // 다시 등록할 때 사용
    peer.on('open', () => { opened = true; handlers.onWaiting(slot); });
    peer.on('connection', (conn) => this.greet(conn, handlers, info));
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !opened) { // 이미 쓰는 번호: 다음 번호
        peer.destroy();
        if (slot < CONFIG.rooms) this.host(handlers, info, slot + 1);
        else handlers.onError('rooms-full');
      } else handlers.onError(e.type);
    });
    this.keepAlive(peer);
  },

  // 휴대폰에서 다른 앱에 다녀오면 연결이 말없이 끊길 수 있어, 상대가 없으면 방을 새로 등록
  rehost() {
    if (!this.hosting || this.conn?.open) return;
    const { handlers, info, slot } = this.hosting;
    this.peer?.destroy();
    this.host(handlers, info, slot);
  },

  // 찾아온 연결의 첫 말을 듣고 처리: 목록 확인(probe) 또는 입장(hello)
  greet(conn, handlers, info) {
    conn.once('data', (data) => {
      const returning = data?.id === this.lastGuest; // 방금까지 두던 상대
      const { map, password } = info();
      const reply = (message) => { conn.send(message); setTimeout(() => conn.close(), 1000); };
      if (data?.type === 'probe') {
        // 비밀번호 자체는 보내지 않고, 잠겼는지만 알린다
        reply({ type: 'info', map, locked: !!password, busy: !!this.conn?.open, mine: returning });
      } else if (data?.type !== 'hello') {
        conn.close();
      } else if (this.conn?.open && !returning) {
        reply({ type: 'reject', reason: 'full' });
      } else if (password && !returning && data.password !== password) {
        reply({ type: 'reject', reason: 'password' });
      } else {
        const old = this.conn;
        const newOpponent = this.lastGuest !== null && !returning;
        this.lastGuest = data.id;
        this.bind(conn, handlers);
        old?.close();
        handlers.onOpen(newOpponent);
      }
    });
  },

  // 방에 들어가기
  join(slot, password, handlers) {
    const peer = new Peer();
    this.peer = peer;
    peer.on('open', () => {
      if (this.conn) return;
      const conn = peer.connect(this.prefix + slot, { reliable: true });
      this.bind(conn, handlers);
      conn.on('open', () => conn.send({ type: 'hello', id: this.guestId(), password }));
    });
    peer.on('error', (e) => handlers.onError(e.type));
    this.keepAlive(peer);
  },

  // 열린 방 목록 [{ slot, map, locked, busy, mine }]. 끝나면 done(목록, 오류)
  list(done) {
    const peer = new Peer();
    const rooms = [];
    let left = CONFIG.rooms;
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      peer.destroy();
      done(rooms.sort((a, b) => a.slot - b.slot), error);
    };
    const answered = () => { if (--left === 0) finish(); };
    const timer = setTimeout(() => finish(), CONFIG.listWaitMs);
    peer.on('open', () => {
      for (let slot = 1; slot <= CONFIG.rooms; slot++) {
        const conn = peer.connect(this.prefix + slot, { reliable: true });
        conn.on('open', () => conn.send({ type: 'probe', id: this.guestId() }));
        conn.on('data', (data) => {
          if (data?.type !== 'info') return;
          rooms.push({ ...data, slot });
          answered();
        });
      }
    });
    // 'peer-unavailable'은 빈 번호라는 뜻
    peer.on('error', (e) => (e.type === 'peer-unavailable' ? answered() : finish(e.type)));
  },

  // 연결 서버와 끊기면 잠시 뒤 다시 연결
  keepAlive(peer) {
    peer.on('disconnected', () => setTimeout(() => {
      if (!peer.destroyed && peer.disconnected) peer.reconnect();
    }, 3000));
  },

  // 상대와의 연결에 반응 달기
  bind(conn, handlers) {
    this.conn = conn;
    const closed = () => {
      if (this.conn !== conn) return;
      this.conn = null;
      handlers.onClose();
    };
    conn.on('data', (data) => {
      if (this.conn !== conn) return;
      if (data?.type === 'bye') { closed(); conn.close(); }
      else if (data?.type === 'reject') { this.close(); handlers.onReject(data.reason); }
      else handlers.onData(data);
    });
    conn.on('close', closed);
  },

  send(message) {
    if (this.conn?.open) this.conn.send(message);
  },

  // 연결을 모두 정리 (끊김 알림 없이)
  close() {
    this.hosting = null;
    this.conn = null;
    this.peer?.destroy();
    this.peer = null;
  },
};

// 게임 화면으로 돌아오면 방을 다시 등록
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') Net.rehost();
});

// 창을 닫거나 새로고침하면 상대에게 바로 알린다
window.addEventListener('pagehide', () => Net.send({ type: 'bye' }));
