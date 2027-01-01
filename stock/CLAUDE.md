# 홍한나 주식 (stock/) 작업 규칙

- 사용자(한나)의 상시 지시: 이 앱을 고치면 **PR을 만들고, 브라우저 테스트가 통과하면 머지까지 바로** 한다. 따로 "머지해"를 기다리지 않는다. 머지 후 GitHub Pages 배포 성공까지 확인하고 알린다.
- 앱 주소: https://danmi0709-collab.github.io/gagyebu/stock/
- 기록은 사용자 폰의 브라우저 저장소(localStorage `hanna_stock_v1`)에만 있다. 지난 날의 주가가 바뀌지 않게, 규칙을 바꿀 때는 그날 기록에 저장된 값(target, coreIds 등)을 기준으로 계산한다.
- 코드를 바꾸면 `sw.js`의 캐시 이름 버전(`hanna-stock-vN`)을 올린다.
- 노션 주간 리포트·미래의 한나 코멘트는 루틴(trig_01W2WwrKmWfCwJQr4ABBdSS3)이 담당한다. 리포트 형식(`weekReport`)을 바꾸면 루틴 지시문과 맞는지 확인한다.
- 하루 요약(아침 비서 브리핑용)은 두 군데에 남는다: 중계 스크립트의 `DAILY_SNAPSHOT` 속성(doGet으로 읽음)과 저장소 `snapshot` 가지의 `stock/daily.json`. 브리핑은 깃허브 파일을 먼저 읽고, 없거나 낡았으면 doGet 주소를 쓴다. doGet 주소를 외부 읽기 도구로 읽다가 실패하는 일이 있어서 파일 쪽을 주 경로로 둔 것이다(2026-11-05).
- `stock/daily.json`은 `main`에 두지 않는다. `snapshot` 가지에만 두어서 앱 배포(GitHub Pages)가 하루에 몇 번씩 다시 돌지 않게 한다.
- 하루 요약의 `플래너` 칸(오늘·어제 PLAN/DO/독서/카테고리)은 밤 예약 작업 "하루 플래너 요약 노션 기록"(trig_01AQjJz9Uin8UxGyfBdgdJtU, 매일 23:47)이 `stock/daily.json`(snapshot 가지)을 raw.githubusercontent로 읽어 노션 "하루 플래너 기록" 페이지에 한 줄씩 쌓는다. 형식을 바꾸면 그 지시문도 맞춘다.
- ✅ 할일 점수: 비서앱·플래너 `todos`(읽기만)에서 완료한 할일 1개당 그날 +1점(`done['todo_<id>']`). 완료일은 `doneDate`, 새벽 3시 전 완료는 전날. `S.todoPtsSince`(기능 켠 날)부터만 반영해서 그 전 주가는 안 바뀐다. 하루 목표 점수는 그대로라 할일을 하면 주가가 더 오르는 구조.
- 🏝️ 시세 탭 블록 섬: 그리기는 `stock/voxisland.js`(VoxIsland). 같은 파일이 claude-work 저장소 `voxisland.js`(하루 플래너·비서앱)에도 있으니 고치면 둘 다 맞춘다. three.js r128을 cdnjs에서 시세 탭을 열 때만 불러오고, 못 불러오면 카드를 숨긴다. 사람 = 오늘 점수/목표(한 칸씩 올라감), 깃발 = 목표 달성, 나무 = 이번 배당 주기 연속일(다 채우면 벚꽃), 꽃잎 = 배당 받은 날, 금화 = 받은 배당 수, 하늘 = 오늘 등락(하락이면 회색), ☀️/🌙 = 밤 풍경(`voxNight`, 기기마다). 데이터는 읽기만 한다.
- 🐷 실적 탭 돼지 저금통(`pigCard`/`pigMount`, VoxIsland 'piggy'): 올해 저축 합계 ÷ (월 목표 × 12)만큼 배 속 금화, 새로 기록하면 동전이 떨어짐, 목표 채운 달 수 = 바깥 금화 더미. 섬과 같은 VOX 로드 상태를 쓴다(실패하면 두 카드 다 숨김).
