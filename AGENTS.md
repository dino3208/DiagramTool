# DiagramTool Workspace Rules

## 브라우저 검증(`chrome-devtools-mcp`) 사용 규칙 (토큰 절약)

1. **CLI 검증 우선:** 구현·수정 중간에는 `node tools/validate.mjs`, `node tools/bundle-html.mjs`, `node --check` 등 가벼운 CLI 검증만 실행하고 `chrome-devtools-mcp`는 호출하지 않는다.
2. **최종·예외 시에만 최소 호출:** 다음 두 경우에만 사용한다.
   - 기능 구현 완료 후 **최종 동작 확인 (1~2회)**
   - CLI만으로 추적할 수 없는 **런타임 콘솔 에러, API/CORS 오류, SVG 렌더 깨짐** 디버깅
3. **테스트 대상 분리:** 순수 뷰어·SVG·클릭 UX 확인은 `dist/*.html` 또는 경량 정적 서버로 확인하고, `/api/generate` 연동 검증이 필요할 때만 `vercel dev`를 사용한다.
4. **경량 신호 우선 · 단발 `evaluate`:** 아래 순서로 최소 데이터만 조회한다.
   - `Console` 에러 유무 확인
   - `Network`는 **실패 요청(`status >= 400`, CORS)과 `/api/` 상태 코드만** 확인 (대용량 JS/SVG/SSE 응답 본문 덤프 금지)
   - 핵심 UI·상태 검증은 여러 번 나누지 말고 **`evaluate` 1회**로 짧은 요약 JSON(예: `{ svgOk, nodeCount, borderTitles, detailOpened, flowWires }`)만 반환받는다.
5. **대용량 덤프 · 과도한 캡처 금지:**
   - Mermaid `<svg>`가 렌더링된 페이지에서는 **`take_snapshot`(접근성 트리)**, 전체 DOM 스냅샷, `<svg>` `innerHTML` 전체 조회를 절대 수행하지 않는다.
   - 스크린샷은 시각적 레이아웃·겹침 확인이 꼭 필요할 때 **최종 1장만** 찍는다.
6. **BYOK API 키 안전:** 브라우저 검증 시 실제 유료 API 키를 입력하거나 콘솔/네트워크에 노출하지 말고, **AI 미사용(정적 스캔)** 모드와 API 유효성·에러 응답(400/405 등) 검증을 우선한다.
