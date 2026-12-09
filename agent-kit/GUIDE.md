# 범용 아키텍처 JSON 생성 가이드 (팀 · AI 에이전트 공용)

이 문서는 **다른 팀의 개발자 또는 AI 에이전트**가 자기 코드베이스를 분석해 `DiagramTool` 뷰어용 `architecture.json`을 생성·검증·공유하는 표준 절차를 정리합니다.

---

## 1. 팀 온보딩 3단계

1. **스킬 설치**: `agent-kit/skill/` 폴더를 대상 프로젝트의 `.agents/skills/generate-architecture-diagram/`(또는 에이전트 규칙 경로)에 복사합니다.
2. **JSON 생성**: AI 에이전트에게 *"이 코드베이스를 분석해서 `docs/architecture.json`을 생성해줘"*라고 요청합니다.
3. **검증 및 뷰어 확인**:
   ```bash
   node tools/validate.mjs docs/architecture.json
   # 단일 HTML로 공유하려면:
   node tools/bundle-html.mjs docs/architecture.json docs/architecture.html
   ```

---

## 2. 핵심 설계 규칙 (UX 품질 유지)

### 2.1 뷰(탭) 분할 원칙
- **한 장에 다 넣지 않기**: 노드가 15개를 넘으면 시인성이 급락합니다.
- **권장 구성**:
  1. `overview` 탭: 전체 모듈/레이어 관계 (6~12개 노드, `subgraph` 2~4개)
  2. 기능별 흐름 탭 1~3개: 핵심 파이프라인, 상태 머신, 인증/결제/네트워크 동기화 등 (뷰당 5~10개 노드)
- **상호 점프 연결**: Overview 노드의 `jumpView`를 통해 세부 탭으로 바로 이동할 수 있게 연결합니다.

### 2.2 Mermaid 노드 라벨 작성법 (매우 중요)
뷰어는 **노드의 첫 번째 줄을 상단 테두리(`--- 제목 ---`)로 자동 분리**하고, 나머지 줄만 박스 본문에 표시합니다.

**좋은 예 (2줄 이상, 간결함):**
```mermaid
ORD["Order Service<br/>주문 생성 · 상태 머신<br/>Idempotency 보장"]:::commerce
```
- 첫 줄 `Order Service` → 상단 테두리에 배치
- 2~3번째 줄 → 본문 영역에 배치
- `:::commerce` → `owners`에서 정의한 색상 적용 및 하단 테두리(`--- Backend ---`) 자동 표시

**나쁜 예 (피해야 함):**
- `ORD["Order Service"]:::commerce` → 1줄뿐이라 테두리 제목 분리가 작동하지 않음
- 라벨 안에 큰따옴표 `"` 또는 괄호 없는 긴 문장 남발 → Mermaid 파싱 오류 유발

### 2.3 Mermaid 엣지 문법
블루프린트 흐름 추적기(`flow-highlighter.js`)가 정확히 파싱할 수 있도록 표준 엣지 문법만 사용합니다.
- `A -->|"라벨"| B` (단방향)
- `A <-->|"라벨"| B` (양방향)
- `A -.->|"라벨"| B` (점선 / 비동기 / 예정 / 콜백)
- `A <-.->|"라벨"| B` (양방향 점선)

### 2.4 `owners` 및 `pending` 설계
- 팀원, 모듈 레이어, 도메인 중 **2~6개**로 색상을 구분합니다.
- 아직 구현되지 않았거나 계획 단계인 모듈은 `isPending: true`, `colors.dashed: true`인 owner(예: `planned`)를 할당하면 상단 **"예정: 표시/숨김"** 토글이 자동으로 활성화됩니다.

### 2.5 `syntax` 구문 강조 설정
코드베이스의 주 언어에 맞춰 `syntax.preset`을 선택하고, 팀 고유의 접두사/접미사를 `syntax.rules`에 추가합니다.
- `agent-kit/presets/` 참고:
  - `cpp-unreal.json` (Unreal C++)
  - `unity-csharp.json` (Unity C#)
  - `typescript-web.json` (TS/React/NestJS)
  - `python-backend.json` (Python/FastAPI/AI 파이프라인)
  - 뷰어 내장 추가 프리셋: `go`, `rust`, `generic`

### 2.6 `nodes` · `symbols` 작성 규칙
- `nodes[ID].sections[].items`와 `symbols[KEY].how` 안에서 코드 심볼은 백틱(`` `SymbolName` ``)으로 감쌉니다.
- 백틱 안의 이름이 `symbols` 사전에 정의되어 있으면 **자동으로 밑줄 링크**가 생겨 클릭 시 우측 패널에서 드릴다운(`← 뒤로` 스택 포함)됩니다.
- 모든 사소한 유틸리티를 다 넣기보다 **노드당 3~8개의 핵심 클래스·인터페이스·함수·이벤트**를 `symbols`에 등록하는 것이 가장 읽기 좋습니다.
- 다른 탭에서 같은 컴포넌트를 다른 노드 ID(`ORD2`)로 재등장시킬 때는 `extends: "ORD"`를 사용하면 중복 작성을 피할 수 있습니다.
