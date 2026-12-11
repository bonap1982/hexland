// 수치 모음: 여기만 바꾸면 판 크기, 색, 이모지가 달라진다
const CONFIG = {
  // 화면 기준 크기(기기에 맞춰 자동으로 늘거나 줄어든다)
  width: 400,
  height: 520,

  // 판
  boardRadius: 4,   // 가운데에서 가장자리까지 칸 수 (4면 61칸)
  hexSize: 25,      // 육각형 크기(중심에서 꼭짓점까지)
  boardCenterY: 300,

  // 게임
  maxMove: 2,       // 한 번에 갈 수 있는 최대 칸 수
  turnLimit: 120,   // 이 턴 수가 되면 종료

  // 플레이어 (0번이 먼저)
  players: [
    { name: '파랑', color: '#3b76d6' },
    { name: '빨강', color: '#d64f4f' },
  ],

  // 애니메이션 시간(밀리초, 1000이 1초)
  animationMs: 400,

  // 레벨별 이모지 (Lv1, Lv2, Lv3)
  emojis: ['🙂', '😎', '👑'],
};
