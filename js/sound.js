// 효과음과 진동 (소리 파일 없이 브라우저가 직접 만들어 낸다)
const Sound = {
  ctx: null,
  muted: false,

  // 저장해 둔 소리 끄기 설정 읽기 (저장이 막힌 브라우저는 켠 상태로 시작)
  load() {
    try { this.muted = localStorage.getItem('hexlandMuted') === '1'; } catch { /* 무시 */ }
  },

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('hexlandMuted', this.muted ? '1' : '0'); } catch { /* 무시 */ }
  },

  // 브라우저는 사용자가 한 번 누른 뒤에야 소리를 허용한다
  unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    this.ctx = this.ctx || new Audio();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },

  // 음 목록 [[높이(Hz), 시작(초), 길이(초)], ...] 연주
  play(name) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    for (const [freq, start, length] of CONFIG.sounds[name]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const at = this.ctx.currentTime + start;
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(CONFIG.volume, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length); // 부드럽게 사라짐
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(at);
      osc.stop(at + length);
    }
  },

  // 휴대폰 진동 (아이폰은 지원하지 않아 아무 일 없음). 소리를 끄면 진동도 끔
  vibrate(pattern) {
    if (!this.muted && navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(pattern);
  },
};
