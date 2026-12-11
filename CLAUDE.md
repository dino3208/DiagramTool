@AGENTS.md

# DiagramTool — Claude Code 작업 가이드

범용 아키텍처 다이어그램 뷰어 + 코드 구조 탐색기 + 웹 스튜디오. 템플릿 뷰어와 `architecture.json` 데이터를 분리한 구조이며, 의존성 0개의 ES Module 프로젝트(빌드 단계와 `npm install` 없음, Node >= 20)입니다.

- 운영: https://diagram-tool-rho.vercel.app (Vercel 프로젝트는 `.vercel/`에 연결됨)
- 저장소: https://github.com/dino3208/DiagramTool (`main` 브랜치에 직접 커밋하고 푸시)
- 이전 작업은 Antigravity로 진행했고, 마지막 커밋 `a7d554a`(IDE (Source) 트리 모드)까지 푸시와 배포를 마쳤습니다.

## 명령어 (CLI 검증 우선)
```powershell
node --check js/<file>.js                                   # 수정한 JS 문법 검사
node tools/validate.mjs data/sample.architecture.json --strict
node tools/bundle-html.mjs data/sample.architecture.json dist/sample.html   # 단일 HTML 순수 뷰어 (dist/는 gitignore)
python -m http.server 8080                                  # 로컬 뷰어 실행 (/api 불필요할 때)
npx vercel dev                                              # /api/generate 연동 검증이 필요할 때만
npx vercel --prod                                           # 프로덕션 배포 (사용자가 요청했을 때만)
```
변경 후 기본 검증 순서: `node --check` → `validate --strict` → `bundle-html`. 브라우저 검증은 위 AGENTS.md 규칙을 따릅니다.

## 구조
- `index.html`, `css/viewer.css`(뷰어 및 코드 탐색기), `css/studio.css`(스튜디오 및 모달)
- 뷰어 코어: `js/main.js`, `js/diagram-renderer.js`(Mermaid v11 + svg-pan-zoom), `js/detail-panel.js`, `js/flow-highlighter.js`, `js/code-explorer.js`(가장 큰 모듈: 트리, F12 정의 이동, 참조 찾기, IDE 트리 모드)
- 하이라이트와 호버: `js/syntax-highlighter.js`(VS Dark+), `js/hover-glossary.js`(UE5/C++ 사전)
- 스튜디오: `js/generate-modal.js`(3-카드 생성 모달과 설치 마법사), `js/studio.js`(BYOK 스트리밍과 자동 보정), `js/project-scanner.js`(브라우저 정적 분석), `js/folder-store.js`(IndexedDB), `js/url-loader.js`(GitHub/URL 로드)
- Node와 브라우저 공용: `js/shared/validator.js`, `js/shared/html-bundler.js`
- 서버리스: `api/generate.js`(무저장 BYOK AI 프록시, `vercel.json`에서 maxDuration 300)
- 스키마: `schemas/architecture.schema.json`, 샘플: `data/sample.architecture.json`
- 도구: `tools/validate.mjs`, `bundle-html.mjs`, `ci-update.mjs`, `open-in-web.mjs`, `install-skill.mjs`(`npx github:dino3208/DiagramTool` 진입점)

## 규칙
- **스킬은 두 곳에 같은 내용으로 존재합니다:** `skills/diagramtool/`와 `agent-kit/skill/`. 한쪽을 고치면 다른 쪽도 같이 고칩니다(웹은 `agent-kit/skill/SKILL.md`를 fetch함).
- 스키마나 필드를 바꾸면 `schemas/`, `js/shared/validator.js`, 두 스킬의 `references/schema-summary.md`, 샘플 JSON을 함께 맞춥니다.
- 단일 HTML 번들(`file://`)에서도 동작해야 합니다. 외부 CDN 폰트나 새 런타임 의존성을 추가하지 않습니다.
- UI 톤: 모던 다크 프로덕트 툴(Linear/VS Code 계열). 이모지, 그라데이션, 네온 글로우는 쓰지 않습니다. UI 문구는 짧은 한국어 실무 용어로 씁니다.
- 디자인 시스템은 `DESIGN.md`가 기준입니다. 색, 글자 크기, 반경은 `css/viewer.css :root` 토큰을 쓰고 하드코딩하지 않습니다. 유리 효과는 떠 있는 요소(메뉴, 팝오버, 캔버스 컨트롤, 모달, 투어 컨트롤)에만 씁니다.
- BYOK 키는 브라우저 저장소에만 둡니다. 서버 저장, 로그 출력, 커밋을 하지 않습니다.
- 커밋 메시지: 영어 conventional 스타일 한 줄(`feat: ...`, `fix: ...`). 커밋, 푸시, 배포는 사용자가 요청했을 때만 합니다.
- 사용자와의 대화는 한국어로 합니다.
