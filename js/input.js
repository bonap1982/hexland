// 터치와 마우스 클릭을 같은 방식으로 받는다
const Input = {
  // 화면 위치에서 가장 가까운 칸 이름표 (판 밖이면 null)
  findCell(x, y) {
    for (const c of Hex.allCells(CONFIG.boardRadius)) {
      const p = Hex.toPixel(c.q, c.r);
      if (Math.hypot(p.x - x, p.y - y) <= CONFIG.hexSize * 0.87) return c.key;
    }
    return null;
  },

  setup(canvas, onTap) {
    canvas.addEventListener('pointerup', (e) => {
      if (!e.isPrimary) return; // 두 번째 손가락은 무시
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * CONFIG.width;
      const y = ((e.clientY - rect.top) / rect.height) * CONFIG.height;
      const key = this.findCell(x, y);
      if (key) onTap(key);
    });
  },
};
