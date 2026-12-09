# GitHub Actions 자동 아키텍처 갱신 키트

코드가 `main` 브랜치에 푸시될 때마다 레포지토리의 `docs/architecture.json`을 자동으로 최신화하고, Vercel 웹 뷰어(`https://diagram-tool-rho.vercel.app`)에서 별도 파일 업로드 없이 **항상 최신 아키텍처와 코드 구조**를 열람할 수 있게 해주는 워크플로 키트입니다.

---

## 1. 설치 방법 (30초)

1. 이 폴더의 [`update-architecture.yml`](./update-architecture.yml) 파일을 대상 레포지토리의 `.github/workflows/update-architecture.yml` 경로에 복사합니다.
2. (선택) DiagramTool을 본인 계정에 포크했다면 대상 레포지토리의 **Settings → Secrets and variables → Actions → Variables**에 `DIAGRAM_TOOL_REPO` (`owner/DiagramTool`)를 등록합니다.
3. (선택 — AI 부분 갱신 활성화) 파일 추가/삭제 또는 심볼·import 구조가 바뀔 때 다이어그램 노드·설명을 AI로 최소 토큰 부분 갱신하려면 **Secrets**에 아래 중 하나를 등록합니다.
   - `AI_API_KEY` (+ Variables에 `AI_PROVIDER`: `openai` | `anthropic` | `gemini` | `openrouter` | `groq`, `AI_MODEL`: 선택)
   - 키를 등록하지 않아도 **정적 코드 구조(`codeIndex`, 파일 연결도, 내부 구조도, 함수 호출 흐름)와 스니펫은 0 토큰으로 자동 갱신**됩니다.

---

## 2. Vercel 웹 뷰어에서 바로 열기

커밋된 `docs/architecture.json`은 GitHub Raw URL로 바로 열 수 있습니다.

1. 웹 뷰어(`https://diagram-tool-rho.vercel.app`) 우측 상단의 **`[GitHub / URL 열기]`** 버튼을 클릭합니다.
2. 아래 형식 중 아무거나 입력합니다.
   - `owner/repo` → 자동으로 `main` 브랜치의 `docs/architecture.json` 로드
   - `owner/repo@develop` → `develop` 브랜치의 `docs/architecture.json` 로드
   - `https://github.com/owner/repo/blob/main/docs/architecture.json` → Raw URL 자동 변환
   - `https://raw.githubusercontent.com/owner/repo/main/docs/architecture.json`
3. 로드되면 브라우저 주소창에 `?data=<raw-url>`이 자동 반영되므로, 해당 링크를 팀원에게 공유하거나 북마크해두면 매번 최신 아키텍처가 열립니다. (직접 `https://diagram-tool-rho.vercel.app/?github=owner/repo` 또는 `?github=owner/repo@develop` 주소로 바로 접속할 수도 있습니다.)

---

## 3. 로컬 CLI로 직접 실행하기

CI 없이 로컬 터미널에서도 동일하게 실행할 수 있습니다.

```bash
# 정적 코드 구조만 0 토큰으로 최신화
node tools/ci-update.mjs --repo /path/to/your-project --json docs/architecture.json

# 구조 변경 시 AI 최소 토큰 부분 갱신까지 수행
AI_API_KEY=sk-... AI_PROVIDER=openai node tools/ci-update.mjs --repo /path/to/your-project --json docs/architecture.json --ai

# 단일 공유용 HTML까지 함께 생성
node tools/ci-update.mjs --repo /path/to/your-project --json docs/architecture.json --bundle-html docs/architecture.html
```
