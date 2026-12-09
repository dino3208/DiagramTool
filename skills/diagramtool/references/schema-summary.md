# Schema & Mermaid Quick Reference

## 최상위 JSON 골격
```json
{
  "schemaVersion": "1.0",
  "meta": {
    "title": "프로젝트 아키텍처",
    "subtitle": "탭 전환 · 박스 클릭 상세/흐름 · 휠 확대/드래그",
    "revision": "v1.0 · main",
    "exportPrefix": "my-arch",
    "defaultFlowMode": "chain",
    "pendingToggle": { "enabled": true, "showText": "예정: 표시", "hideText": "예정: 숨김" }
  },
  "owners": [
    {
      "id": "core",
      "label": "Core 팀",
      "shortLabel": "Core",
      "isPending": false,
      "colors": {
        "fill": "#1b263b",
        "stroke": "#60a5fa",
        "text": "#eff6ff",
        "borderLabel": "#93c5fd",
        "badgeText": "#dbeafe",
        "dashed": false
      }
    }
  ],
  "syntax": {
    "preset": "typescript",
    "showLegend": true,
    "rules": {
      "func": { "prefixes": ["handle", "create"] },
      "class": { "suffixes": ["Service", "Controller"] }
    }
  },
  "views": [
    {
      "id": "overview",
      "tabLabel": "① 전체 개요",
      "filename": "arch-overview",
      "mermaidCode": [
        "flowchart LR",
        "    subgraph SG_Core[\"코어\"]",
        "        API[\"API Gateway<br/>라우팅 · 인증\"]:::core",
        "    end"
      ]
    }
  ],
  "nodes": {
    "API": {
      "title": "API Gateway",
      "ownerIds": ["core"],
      "meta": "apps/gateway",
      "path": "apps/gateway/src/",
      "summary": "요청 라우팅 및 인증을 처리합니다.",
      "sections": [
        { "title": "핵심 심볼", "items": ["`GatewayRouter` · `verifyToken`"] }
      ]
    }
  },
  "symbols": {
    "GatewayRouter": {
      "kind": "Class",
      "ownerIds": ["core"],
      "file": "apps/gateway/src/router.ts:12",
      "sig": "export class GatewayRouter",
      "how": ["들어오는 HTTP 요청을 도메인 서비스로 전달합니다."],
      "related": ["verifyToken"]
    }
  }
}
```

## 색상 팔레트 추천 (다크 테마 조화)
| 용도 | `fill` | `stroke` | `text` | `borderLabel` | `badgeText` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Blue | `#1b263b` | `#60a5fa` | `#eff6ff` | `#93c5fd` | `#dbeafe` |
| Emerald | `#142b25` | `#10b981` | `#ecfdf5` | `#6ee7b7` | `#d1fae5` |
| Purple | `#2b1f36` | `#a855f7` | `#f5f3ff` | `#d8b4fe` | `#ede9fe` |
| Amber | `#2d2214` | `#f59e0b` | `#fffbeb` | `#fcd34d` | `#fef3c7` |
| Rose | `#331924` | `#f43f5e` | `#fff1f2` | `#fda4af` | `#ffe4e6` |
| Cyan | `#132a33` | `#06b6d4` | `#ecfeff` | `#67e8f9` | `#cffafe` |
| Pending | `#1a1c23` | `#64748b` | `#e2e8f0` | `#cbd5e1` | `#d1d5db` |

## Mermaid 체크리스트
- [ ] 모든 노드가 2줄 이상(`제목<br/>본문`)인가?
- [ ] 모든 노드에 `:::ownerId` 클래스가 붙어 있는가?
- [ ] 모든 Mermaid 노드 ID가 `nodes` 객체 키와 정확히 일치하는가?
- [ ] `subgraph` ID(`SG_*`)와 노드 ID가 겹치지 않는가?
- [ ] 엣지는 `-->`, `<-->`, `-.->`, `<-.->` 형태만 사용했는가?
