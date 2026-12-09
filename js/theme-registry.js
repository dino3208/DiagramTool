/**
 * Manages owner definitions, dynamic CSS rules, Mermaid classDefs,
 * and node inheritance/metadata resolution from the loaded JSON spec.
 */

function hexToRgba(hex, alpha) {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return `rgba(148, 163, 184, ${alpha})`;
  }
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class ThemeRegistry {
  constructor(data) {
    this.meta = data.meta || {};
    this.ownersList = Array.isArray(data.owners) ? data.owners : [];
    this.ownersMap = new Map(this.ownersList.map((o) => [o.id, o]));
    this.rawNodes = data.nodes || {};
    this.resolvedNodes = new Map();
    this.theme = {
      canvasBg: this.meta.theme?.canvasBg || '#15171b',
      clusterBg: this.meta.theme?.clusterBg || '#1c1e24',
      panelBg: this.meta.theme?.panelBg || '#181a20'
    };

    this._resolveAllNodes();
  }

  _resolveNode(id, visiting = new Set()) {
    if (this.resolvedNodes.has(id)) return this.resolvedNodes.get(id);
    const raw = this.rawNodes[id];
    if (!raw) return null;

    if (visiting.has(id)) {
      return { ...raw, id };
    }
    visiting.add(id);

    let base = {};
    if (raw.extends && this.rawNodes[raw.extends]) {
      base = this._resolveNode(raw.extends, visiting) || {};
    }

    const merged = {
      ...base,
      ...raw,
      id,
      ownerIds: Array.isArray(raw.ownerIds) ? raw.ownerIds : (base.ownerIds || [])
    };
    this.resolvedNodes.set(id, merged);
    return merged;
  }

  _resolveAllNodes() {
    for (const id of Object.keys(this.rawNodes)) {
      this._resolveNode(id);
    }
  }

  applyCssTheme(styleEl) {
    const root = document.documentElement;
    root.style.setProperty('--canvas-bg', this.theme.canvasBg);
    root.style.setProperty('--cluster-bg', this.theme.clusterBg);
    root.style.setProperty('--panel-bg', this.theme.panelBg);

    const rules = [];
    for (const owner of this.ownersList) {
      const id = owner.id;
      const c = owner.colors || {};
      const fill = c.fill || '#1a1c23';
      const stroke = c.stroke || '#64748b';
      const badgeText = c.badgeText || c.text || '#f3f4f6';
      const borderStyle = (c.dashed || owner.isPending) ? '1.2px dashed' : '1.5px solid';

      rules.push(`
        button.legend-chip[data-filter="${id}"].active {
          background: ${fill};
          border-color: ${stroke};
          box-shadow: 0 0 0 1px ${hexToRgba(stroke, 0.35)};
        }
        .swatch.owner-${id} {
          background: ${fill};
          border: ${borderStyle} ${stroke};
        }
        .dp-badge.owner-${id} {
          background: ${fill};
          border-color: ${stroke};
          color: ${badgeText};
        }
      `);
    }

    if (styleEl) {
      styleEl.textContent = rules.join('\n');
    }
  }

  getOwner(id) {
    return this.ownersMap.get(id) || null;
  }

  getNode(id) {
    return this.resolvedNodes.get(id) || null;
  }

  getAllNodeIdsSorted() {
    return Array.from(this.resolvedNodes.keys()).sort((a, b) => b.length - a.length);
  }

  getPrimaryOwner(ownerIds) {
    if (!Array.isArray(ownerIds) || !ownerIds.length) return null;
    return this.getOwner(ownerIds[0]);
  }

  isNodePending(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return false;
    if (typeof node.isPending === 'boolean') return node.isPending;
    return (node.ownerIds || []).some((oid) => this.getOwner(oid)?.isPending);
  }

  hasAnyPending() {
    if (this.ownersList.some((o) => o.isPending)) return true;
    for (const id of this.resolvedNodes.keys()) {
      if (this.isNodePending(id)) return true;
    }
    return false;
  }

  getNodeFilterTags(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return [];
    const tags = new Set(node.ownerIds || []);
    if (this.isNodePending(nodeId)) {
      for (const o of this.ownersList) {
        if (o.isPending) tags.add(o.id);
      }
    }
    return Array.from(tags);
  }

  getNodeBorderOwnerLabel(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return '';
    if (node.borderOwnerLabel) return node.borderOwnerLabel;
    const names = (node.ownerIds || [])
      .map((oid) => {
        const o = this.getOwner(oid);
        return o ? (o.shortLabel || o.label) : oid;
      })
      .filter(Boolean);
    return names.join(' · ');
  }

  getNodeBorderOwnerColor(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return '#cbd5e1';
    const primary = this.getPrimaryOwner(node.ownerIds);
    return primary?.colors?.borderLabel || primary?.colors?.stroke || '#cbd5e1';
  }

  getNodeBadgeInfo(nodeId) {
    const node = this.getNode(nodeId);
    if (!node) return { label: 'Unknown', ownerId: null };
    const primary = this.getPrimaryOwner(node.ownerIds);
    const label = (node.ownerIds || [])
      .map((oid) => this.getOwner(oid)?.label || oid)
      .join(' · ') || 'Default';
    return { label, ownerId: primary?.id || null };
  }

  getSymbolBadgeInfo(sym) {
    if (!sym) return { label: '', ownerId: null };
    const ownerIds = Array.isArray(sym.ownerIds) ? sym.ownerIds : [];
    const primary = this.getPrimaryOwner(ownerIds);
    const label = sym.ownerLabel
      || ownerIds.map((oid) => this.getOwner(oid)?.shortLabel || this.getOwner(oid)?.label || oid).join(' · ')
      || primary?.label
      || '';
    return { label, ownerId: primary?.id || null };
  }

  buildMermaidCode(view) {
    const raw = Array.isArray(view.mermaidCode)
      ? view.mermaidCode.join('\n')
      : String(view.mermaidCode || '');

    if (view.autoInjectClassDefs === false) return raw;

    const lines = raw.split(/\r?\n/);
    const headerIdx = lines.findIndex((ln) => /^\s*(flowchart|graph)\b/.test(ln));
    if (headerIdx < 0) return raw;

    const existingDefs = new Set();
    for (const ln of lines) {
      const m = ln.match(/^\s*classDef\s+([A-Za-z0-9_-]+)/);
      if (m) existingDefs.add(m[1]);
    }

    const injected = [];
    for (const owner of this.ownersList) {
      if (existingDefs.has(owner.id)) continue;
      const c = owner.colors || {};
      const fill = c.fill || '#1a1c23';
      const stroke = c.stroke || '#64748b';
      const text = c.text || '#f3f4f6';
      const width = (c.dashed || owner.isPending) ? '1.2px' : '1.5px';
      const dash = (c.dashed || owner.isPending) ? ',stroke-dasharray:4 4' : '';
      injected.push(`    classDef ${owner.id} fill:${fill},stroke:${stroke},stroke-width:${width}${dash},color:${text}`);
    }

    if (!injected.length) return raw;
    return [
      ...lines.slice(0, headerIdx + 1),
      ...injected,
      ...lines.slice(headerIdx + 1)
    ].join('\n');
  }
}
