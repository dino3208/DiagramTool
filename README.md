# DiagramTool

범용 아키텍처 다이어그램 & 코드 구조 탐색기(템플릿 뷰어 + JSON 분리형 + 웹 스튜디오)입니다.  
Mermaid v11 `flowchart`와 `svg-pan-zoom`을 기반으로 하며, **아키텍처 다이어그램**(테두리 제목/담당자 라벨 · 입력(파랑)/출력(노랑) 점선 흐름 애니메이션 · 다중 선택 칩 · 범례 필터 · 캔버스 우측 상단 보기 컨트롤)과 **코드 구조 탐색기**(솔루션 탐색기 계층 트리 · 파일 연결도/내부 구조도/함수 호출 흐름 · 중요도 정렬 · 레이아웃 패널 토글 · 전체 소스 미리보기 · 언리얼/C++ 대규모 IDE 호버 사전 & 정의 이동)를 함께 제공합니다.

- **라이브 웹 뷰어:** https://diagram-tool-rho.vercel.app

---

## AI 스킬 설치 & 사용법 (Antigravity · Claude Code · Cursor · Codex)

### 1) 터미널 1줄 원스톱 설치·실행 마법사 (가장 쉬움 · 권장)
```bash
npx github:dino3208/DiagramTool
```
> AI 앱 안이 아니라 **프로젝트 폴더의 일반 터미널(PowerShell/터미널)**에서 실행하세요.  
> PC에 설치된 AI CLI(`codex`, `claude`, `agy`)를 자동 감지해 도구(`Codex` / `Claude Code` / `Antigravity` / `Cursor` / `전체 공통`) 설치 직후 분석 및 웹 뷰어 오픈까지 한 번에 진행합니다.  
*(또는 `npx skills add dino3208/DiagramTool`, 또는 웹 뷰어 `새 다이어그램 → 내 AI 에이전트에 설치`에서도 안내 및 수동 다운로드 가능)*

### 2) AI 에이전트 직접 호출 예시 (Codex · Claude · Antigravity · Cursor 공통)
슬래시(`/`) 없이 프로젝트가 열린 AI 에이전트 채팅창에 아래처럼 입력하세요:
- 최초 생성: **`DiagramTool로 이 프로젝트 분석해서 웹으로 열어줘`**
- 코드 수정 후 갱신: **`DiagramTool로 아키텍처 JSON 갱신해줘`** *(변경된 파일만 분석해 기존 `architecture.json`에 자동 덮어쓰기)*

에이전트가 코드베이스를 분석해 `architecture.json`을 생성·검증한 뒤 1회용 로컬 브리지로 Vercel 웹 뷰어를 자동으로 열어주며, 브라우저 `IndexedDB`에 자동 저장되어 새로고침(F5)해도 작업 상태가 유지됩니다.

---

## 주요 기능

### 1. 아키텍처 다이어그램 + 코드 구조 탐색기
- **아키텍처 다이어그램:** 노드 클릭으로 상세 패널·연결 흐름을 켜고, 여러 노드를 합쳐 보거나 `예정: 표시`/`흐름: 이어지는 체인`을 캔버스 우측 상단에서 바로 전환합니다.
- **코드 구조 탐색기:** `Source` / `Plugins` 등 상위 폴더로 묶이는 솔루션 탐색기 트리, 드래그 가능한 3단 스플리터, 레이아웃 패널 개별 토글, 파일 연결도·내부 구조도·함수 호출 흐름(블루프린트 점선 흐름 애니메이션), 함수 중요도 순 정렬, **`로컬 폴더 연결`**(IndexedDB 자동 재연결 + 파일 스냅샷 변경분 감지)을 지원합니다.
- **IDE 호버 사전 & 정의 이동:** UE5/C++20 매크로·리플렉션 지정자·GAS·Enhanced Input·UMG/Slate·AI/BT·`#include` 엔진/표준 헤더·`*.generated.h`·`TCHAR` 등 플랫폼 타입과 내 프로젝트 주석/심볼/헤더까지 마우스 호버로 바로 확인하고 클릭해 정의로 이동합니다.

### 2. 3-카드 간편 생성 모달 (`새 다이어그램`)
- **로컬 즉시 분석 (무료 · 로컬):** API 키 없이 로컬 프로젝트 폴더만 선택하면 브라우저 내부에서 정적 분석으로 다이어그램 + 코드 구조 탐색기를 즉시 생성합니다.
- **구독 AI 연동 (구독 계정):**
  - `코딩 에이전트 (Antigravity · Claude Code · Cursor)`: `SKILL.md` 복사/다운로드 및 1회용 지시서 제공
  - `웹 채팅 (ChatGPT · Claude · Gemini)`: 웹 채팅용 프롬프트 복사 + JSON 붙여넣기 검증·반영
- **API 키 자동 생성 (BYOK):** OpenAI, Anthropic, Gemini, OpenRouter(원클릭 OAuth), Groq, Custom 엔드포인트를 SSE 스트리밍 + 자동 검증/보정(최대 2회)으로 연동하며, **기존 JSON 부분 갱신(Update)** 모드로 변경된 파일만 최소 토큰으로 패치합니다.

### 3. GitHub 연동 & 자동 갱신
- **웹 뷰어에서 바로 열기:** 상단 **`GitHub / URL`** 버튼 또는 URL 파라미터로 저장소의 최신 `docs/architecture.json`을 즉시 열람합니다.
  - `?github=owner/repo` 또는 `?github=owner/repo@develop`
  - `?data=https://github.com/owner/repo/blob/main/docs/architecture.json`
  - `?data=https://raw.githubusercontent.com/owner/repo/main/docs/architecture.json`
- **GitHub Actions 자동 갱신:** [`agent-kit/github-action/update-architecture.yml`](./agent-kit/github-action/update-architecture.yml)을 대상 저장소에 복사하면 `push`마다 `tools/ci-update.mjs`가 변경분을 감지해 정적 `codeIndex` 갱신(0토큰) 및 선택적 AI 최소 토큰 부분 갱신·검증·커밋을 자동 수행합니다. (상세: [`agent-kit/github-action/README.md`](./agent-kit/github-action/README.md))

---

## 빠른 시작 (로컬 & CLI)

### 1) 로컬 웹서버로 실행
```powershell
python -m http.server 8080
# 또는 npx serve .
```
- 기본 샘플: `http://localhost:8080/`
- 로컬 JSON 지정: `http://localhost:8080/?data=./data/my-project.json`
- GitHub 저장소 바로 열기: `http://localhost:8080/?github=owner/repo`

### 2) 단일 HTML 파일로 번들링 (오프라인 · 팀 공유용)
```powershell
node tools/bundle-html.mjs data/sample.architecture.json dist/sample.html
```
생성된 `dist/sample.html`은 스튜디오·API UI를 제거한 **순수 뷰어 HTML**로, 서버 없이 더블클릭(`file://`)으로 바로 열립니다. (웹 상단의 **`HTML 내보내기`** 버튼으로도 동일하게 저장 가능)

### 3) JSON 무결성 검증 · CI 자동 갱신 · 웹 뷰어 자동 오픈 브리지
```powershell
node tools/validate.mjs data/sample.architecture.json --strict
node tools/ci-update.mjs --repo . --json docs/architecture.json
node tools/open-in-web.mjs data/sample.architecture.json
```

### 4) Vercel 배포
저장소를 Vercel에 연결하면 추가 환경 변수 없이(BYOK 키는 브라우저 `sessionStorage`/`localStorage`에만 보관) 바로 배포됩니다. [`vercel.json`](./vercel.json)에 `api/generate.js` 타임아웃(`maxDuration: 300`)이 설정되어 있습니다.

---

## 폴더 구조
- [`index.html`](./index.html), [`css/viewer.css`](./css/viewer.css), [`css/studio.css`](./css/studio.css): 범용 뷰어 + 스튜디오 UI
- [`js/main.js`](./js/main.js), [`js/code-explorer.js`](./js/code-explorer.js), [`js/detail-panel.js`](./js/detail-panel.js), [`js/diagram-renderer.js`](./js/diagram-renderer.js): 순수 뷰어 코어 모듈
- [`js/hover-glossary.js`](./js/hover-glossary.js), [`js/syntax-highlighter.js`](./js/syntax-highlighter.js): UE5/C++20/STL/`#include` 대규모 호버 사전 & VS Dark+ 하이라이터
- [`js/shared/validator.js`](./js/shared/validator.js), [`js/shared/html-bundler.js`](./js/shared/html-bundler.js): Node·브라우저 공용 검증기 및 순수 HTML 번들러
- [`js/project-scanner.js`](./js/project-scanner.js), [`js/folder-store.js`](./js/folder-store.js), [`js/url-loader.js`](./js/url-loader.js): 로컬 폴더 스캐너, 주석/심볼 추출, 스냅샷 Diff, IndexedDB 핸들 저장, GitHub URL 정규화
- [`js/generate-modal.js`](./js/generate-modal.js), [`js/studio.js`](./js/studio.js): 3-카드 생성 모달, AI 스킬 셰어, BYOK 스트리밍 + 자동 보정 루프
- [`api/generate.js`](./api/generate.js), [`vercel.json`](./vercel.json): Vercel Serverless 무저장 BYOK AI 프록시
- [`tools/validate.mjs`](./tools/validate.mjs), [`tools/bundle-html.mjs`](./tools/bundle-html.mjs), [`tools/ci-update.mjs`](./tools/ci-update.mjs), [`tools/open-in-web.mjs`](./tools/open-in-web.mjs): CLI 검증·번들링·CI 자동 갱신·Vercel 1회용 로컬 브리지 도구
- [`skills/diagramtool/`](./skills/diagramtool/SKILL.md), [`agent-kit/skill/`](./agent-kit/skill/SKILL.md), [`agent-kit/github-action/`](./agent-kit/github-action/README.md): 표준 AI 스킬 및 GitHub Actions 자동 갱신 키트
