// 육각 칸의 위치 계산 (q, r 두 숫자로 칸을 가리킨다)
const Hex = {
  // 6방향
  directions: [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]],

  // 지금 화면에 그리는 판의 크기
  radius: 4,
  size: 25,
  use(mapId) {
    const map = CONFIG.maps[mapId] || CONFIG.maps.standard;
    this.radius = map.radius;
    this.size = map.size;
  },

  // 칸 이름표: 'q,r'
  key(q, r) {
    return `${q},${r}`;
  },

  // 판에 있는 모든 칸 목록
  allCells(radius) {
    const cells = [];
    for (let r = -radius; r <= radius; r++) {
      for (let q = -radius; q <= radius; q++) {
        if (Math.abs(q + r) <= radius) cells.push({ q, r, key: this.key(q, r) });
      }
    }
    return cells;
  },

  // 두 칸 사이의 거리(몇 칸 떨어졌는지)
  distance(a, b) {
    const [q1, r1] = a.split(',').map(Number);
    const [q2, r2] = b.split(',').map(Number);
    const dq = q1 - q2;
    const dr = r1 - r2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  },

  // 칸 중심의 화면 좌표
  toPixel(q, r) {
    const s = this.size;
    return {
      x: CONFIG.width / 2 + s * Math.sqrt(3) * (q + r / 2),
      y: CONFIG.boardCenterY + s * 1.5 * r,
    };
  },
};
