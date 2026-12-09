---
name: diagramtool
description: DiagramTool 인터랙티브 아키텍처 다이어그램 뷰어용 JSON(`architecture.json`)을 생성·검증하고 Vercel 웹 뷰어로 여는 전용 스킬. 사용자가 `DiagramTool`, `diagramtool`, `architecture.json`, `인터랙티브 뷰어`, `웹 다이어그램`, `단일 HTML 다이어그램`을 명시적으로 요청할 때만 사용합니다. When NOT to use: 일반 채팅에서 간단한 텍스트 요약이나 단순 Mermaid 코드 블록 설명만 물어볼 때는 이 스킬을 사용하지 마세요.
---

# DiagramTool — Architecture Diagram JSON Generator

현재 작업 중인 코드베이스를 직접 탐색해 `DiagramTool` 스키마(`architecture.schema.json`)에 맞는 `architecture.json`을 생성하고, 필요 시 배포된 DiagramTool 웹 뷰어(`https://diagram-tool-rho.vercel.app`)로 바로 엽니다.

## 사용 조건 (Triggers)
- **사용할 때:** `DiagramTool`, `diagramtool`, `architecture.json`, `인터랙티브 뷰어`, `웹 다이어그램`, `단일 HTML 다이어그램` 생성·갱신 요청 (슬래시 `/` 없이 자연어 호출 지원)
- **사용하지 않을 때 (When NOT to use):** 일반 대화에서 코드 구조의 간단한 텍스트 설명이나 채팅용 단일 Mermaid 블록만 요청한 경우

---

## 증분 갱신 모드 (`DiagramTool로 아키텍처 JSON 갱신해줘`)
프로젝트에 이미 `docs/architecture.json`(또는 `architecture.json`)이 있고 사용자가 **"갱신 / 업데이트 / 최신화"**를 요청하면, 전체를 처음부터 재생성하지 말고 아래 **1단계 증분 갱신 절차**를 자동 실행합니다:
1. **변경 파일 파악:** 기존 `architecture.json`을 읽고 `git status --short` 및 `git diff --name-only` (git 미사용 환경이면 최근 수정 시각 기준)로 추가·수정·삭제된 소스 파일만 추립니다.
2. **최소 범위 수정:** 변경된 파일만 읽어 기존 JSON에서 영향받는 `nodes`, `symbols`, `views`만 수정·추가·제거합니다. (`owners`는 기존 `id`를 그대로 재사용하며 동의어·약어 중복 생성을 금지합니다.)
3. **검증 & 직접 덮어쓰기:** Phase 4 무결성 검증을 통과한 뒤 기존 `architecture.json` 파일에 **직접 덮어쓰기 저장**합니다(사용자에게 수동 복붙을 요구하지 않습니다).
4. **웹 뷰어 오픈:** 사용자가 *"웹으로 열어줘"*를 명시했다면 아래 로컬 브리지로 Vercel 웹 뷰어를 즉시 열고, 명시하지 않았다면 마지막 줄에 **"갱신된 JSON을 DiagramTool 웹 뷰어로 바로 열까요?"**라고 1줄만 묻습니다.

---

## 절대 원칙
1. **실제 코드 근거만 기록**: 파일 경로, 클래스/인터페이스명, 함수 시그니처, 프로퍼티는 반드시 파일을 실제로 읽고 확인한 내용만 적습니다. 추측으로 심볼을 만들지 마세요.
2. **컨텍스트 효율**: 전체 파일을 통째로 읽지 말고 디렉터리 구조 → 진입점/헤더/인터페이스 → 핵심 구현부 순으로 검색(`rg`, 파일 목록) 후 필요한 부분만 읽습니다.
3. **시인성 우선**: 한 뷰에 노드가 14개를 넘지 않도록 Overview + 세부 흐름 탭으로 나눕니다.

---

## 실행 절차 (4단계)

### Phase 1: 코드베이스 프로파일링 & `owners` / `syntax` 결정
1. 루트 구조와 빌드/설정 파일(`*.uproject`, `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `*.csproj` 등)을 확인해 기술 스택을 파악합니다.
2. `references/schema-summary.md`를 참고해 적절한 `syntax.preset`을 고르고, 프로젝트 특유의 접두사/접미사(예: `Auth_`, `Service`, `UseCase`, `Controller`, `BP_`)를 `syntax.rules`에 정의합니다.
3. `CODEOWNERS`, 최근 커밋 이력, 모듈 구조를 바탕으로 2~6개의 `owners` 그룹을 정합니다(필요 시 사용자에게 담당자 매핑을 확인). 아직 미구현이거나 예정된 모듈이 있다면 `isPending: true` owner를 하나 둡니다.
   - **배타성 · 중복 금지 원칙:** 모든 `owners`는 서로 완전히 배타적이어야 하며, 같은 도메인/시스템을 영어 약어와 풀네임·한글 번역으로 중복 생성하지 마세요(예: `GAS`와 `게임플레이 어빌리티 시스템`, `UI`와 `사용자 인터페이스`/`UMG`, `Net`과 `네트워크`, `AI`와 `인공지능`은 반드시 하나의 owner로 통합).
   - 부분 갱신 시에는 가능하면 기존 `owners`의 `id`를 그대로 재사용하고, 완전히 새로운 도메인이 추가된 경우에만 새 owner를 만듭니다.

### Phase 2: 뷰(탭) 및 그래프 설계
1. 최소 2개 이상의 `views`를 구성합니다:
   - `overview`: 시스템 전체 모듈과 경계 (`subgraph` 2~4개 활용)
   - 세부 흐름 뷰 1~3개: 핵심 런타임 파이프라인, 상태 머신, 데이터 흐름 등
2. 모든 Mermaid 노드는 아래 형식을 엄수합니다:
   - **반드시 2줄 이상** (`"제목<br/>요약1<br/>요약2"`): 1번째 줄이 상단 테두리 제목으로 올라갑니다.
   - 노드 본문은 2~4줄, 한 줄 22자 이내로 간결하게 유지합니다.
   - 노드 끝에 `:::ownerId`를 붙입니다.
   - 라벨 내부에 큰따옴표 `"`를 쓰지 않습니다.
   - 엣지는 `-->`, `<-->`, `-.->`, `<-.->`만 사용합니다.

### Phase 3: 노드 상세(`nodes`) 및 심볼 사전(`symbols`) 추출
1. 각 Mermaid 노드 ID와 **1:1로 일치**하는 키를 `nodes`에 작성합니다.
   - 다른 탭에 동일 모듈을 다른 ID로 재등장시킬 때는 `"extends": "원본노드ID"`를 사용합니다.
   - 세부 탭이 있는 주요 노드는 `jumpView`를 연결합니다.
2. `nodes[].sections[].items`에서 핵심 심볼은 백틱(`` `SymbolName` ``)으로 감쌉니다.
3. 아키텍처 경계 역할을 하는 핵심 심볼(노드당 3~8개)을 골라 `symbols`에 등록합니다:
   - `kind`: 종류 (`Class`, `Interface`, `Service`, `Function`, `RPC`, `Event`, `Struct`, `Asset` 등)
   - `file`: 실제 확인한 파일 경로(`path/to/file:line`)
   - `sig`: 실제 선언/시그니처 1줄
   - `how`: 실제 동작 원리 1~3줄 (백틱으로 연관 심볼 언급 가능)
   - `related`: 함께 탐색할 연관 심볼 키 배열 (가급적 `symbols`에 정의된 키 사용)

### Phase 4: 검증 · 웹 뷰어 자동 오픈

#### A. 무결성 검증
로컬에 `DiagramTool` 레포가 있다면 검증 스크립트를 실행해 오류 0건을 확인합니다:
```bash
node <DiagramToolPath>/tools/validate.mjs <output-json-path> --strict
```
로컬 `validate.mjs`가 없다면 JSON 저장 직전 아래 항목을 반드시 자체 점검합니다:
- [ ] **유효한 JSON 문법**: RFC-8259 준수 (trailing comma 없음, 문자열 내부 큰따옴표 `\"` 이스케이프 완료)
- [ ] **노드 키 1:1 일치**: 모든 `views[].mermaidCode`에 등장하는 노드 ID가 `nodes` 객체에 1:1로 정의됨 (타 탭 재등장 시 `"extends": "원본ID"`, `subgraph` ID 충돌 금지)
- [ ] **노드 라벨 2줄 이상**: 모든 노드 라벨에 `<br/>`가 1개 이상 포함됨 (내부 큰따옴표 `"` 금지)
- [ ] **소유자 클래스 필수 & 중복 없음**: 모든 노드 선언이 `owners[].id`에 존재하는 `:::ownerId`로 끝나며, `owners`에 영어 약어/한글 번역 등 동의어 중복이 없음
- [ ] **표준 엣지 문법**: `-->`, `<-->`, `-.->`, `<-.->`만 사용

#### B. 브라우저 자동 오픈 규칙 (2갈래)
1. **사용자가 웹 오픈을 명시한 경우** (예: `"DiagramTool로 이 프로젝트 분석해서 웹으로 열어줘"`, `"DiagramTool 웹으로 열어줘"`):
   - JSON 생성·검증 직후 아래 1회용 로컬 브리지로 Vercel 웹 뷰어(`https://diagram-tool-rho.vercel.app`)를 자동으로 엽니다. (로드 즉시 브라우저 `IndexedDB`에 자동 저장되므로 임시 브리지 서버 종료 후 새로고침해도 유지됩니다.)
2. **단순히 JSON 생성만 요청한 경우**:
   - 파일 생성·검증 완료 후 마지막 줄에 **"방금 만든 JSON을 DiagramTool 웹 뷰어로 바로 열까요?"** 라고 1줄 확인을 묻습니다.

#### C. 로컬 JSON → Vercel 웹 뷰어 1회용 브리지 실행 방법
- **`DiagramTool` 레포가 로컬에 있는 경우:**
  ```bash
  node <DiagramToolPath>/tools/open-in-web.mjs <output-json-path>
  ```
- **스킬 파일(`SKILL.md`)만 설치한 경우 (자급자족 Node 원라이너 브리지):**
  ```bash
  node -e "const http=require('http'),fs=require('fs'),cp=require('child_process');const buf=fs.readFileSync(process.argv[1]);const h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Private-Network':'true','Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-store'};const s=http.createServer((q,r)=>{if(q.method==='OPTIONS'){r.writeHead(204,h);return r.end();}r.writeHead(200,{...h,'Content-Type':'application/json'});r.end(buf);setTimeout(()=>s.close(()=>process.exit(0)),3000);});s.listen(0,'127.0.0.1',()=>{const u='https://diagram-tool-rho.vercel.app/?data='+encodeURIComponent('http://127.0.0.1:'+s.address().port+'/architecture.json');console.log(u);const p=process.platform;cp.spawn(p==='win32'?'cmd':(p==='darwin'?'open':'xdg-open'),p==='win32'?['/c','start','',u]:[u],{detached:true,stdio:'ignore'}).unref();setTimeout(()=>s.close(()=>process.exit(0)),60000);});" <output-json-path>
  ```
- **수동 활용:** 생성된 `architecture.json`을 `https://diagram-tool-rho.vercel.app`에 직접 드래그 앤 드롭하고, 필요 시 **`코드 구조 탐색기` → `로컬 폴더 연결`** 및 **`HTML 내보내기`**로 저장·공유합니다.
