// 두 기기를 연결하는 부분 (PeerJS 사용). 게임 규칙은 모른다
// handlers: onWaiting(방 열림), onOpen(연결됨), onData(상대가 보낸 것), onClose(끊김), onError(오류 종류)
const Net = {
  peer: null,
  conn: null,
  prefix: 'hexland-', // 다른 서비스의 이름과 겹치지 않게 붙이는 앞글자

  // 추측하기 어려운 방 번호 만들기
  newCode() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => chars[n % chars.length]).join('');
  },

  // 들어온 사람을 알아보는 표시 (이 브라우저에 저장, 저장이 막히면 매번 새로 만듦)
  guestId() {
    try {
      const saved = localStorage.getItem('hexlandGuest') || this.newCode();
      localStorage.setItem('hexlandGuest', saved);
      return saved;
    } catch { return this.newCode(); }
  },

  // 방 만들기: 상대가 들어오기를 기다린다
  host(code, handlers) {
    this.peer = new Peer(this.prefix + code);
    this.peer.on('open', () => handlers.onWaiting());
    this.peer.on('connection', (conn) => {
      const old = this.conn;
      // 이미 두 명이면 거절. 단, 같은 상대가 다시 들어온 것이면 옛 연결을 버리고 받는다
      if (old?.open && old.metadata?.id !== conn.metadata?.id) { conn.on('open', () => conn.close()); return; }
      this.bind(conn, handlers);
      old?.close();
    });
    this.watch(handlers);
  },

  // 초대받은 방에 들어가기
  join(code, handlers) {
    this.peer = new Peer();
    this.peer.on('open', () => {
      if (this.conn) return;
      const options = { reliable: true, metadata: { id: this.guestId() } };
      this.bind(this.peer.connect(this.prefix + code, options), handlers);
    });
    this.watch(handlers);
  },

  // 오류 알림, 연결 서버와 끊기면 잠시 뒤 다시 연결
  watch(handlers) {
    const peer = this.peer;
    peer.on('error', (e) => handlers.onError(e.type));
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
    conn.on('open', () => handlers.onOpen());
    conn.on('data', (data) => {
      if (this.conn !== conn) return;
      if (data?.type === 'bye') { closed(); conn.close(); } else handlers.onData(data);
    });
    conn.on('close', closed);
  },

  send(message) {
    if (this.conn?.open) this.conn.send(message);
  },
};

// 창을 닫거나 새로고침하면 상대에게 바로 알린다
window.addEventListener('pagehide', () => Net.send({ type: 'bye' }));
