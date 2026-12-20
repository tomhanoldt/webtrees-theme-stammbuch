/*
 * Familienbuch pedigree chart: a compact layout for an ancestor tree.
 *
 * webtrees gives every ancestor a fixed slot of a full binary tree, so unknown
 * ancestors leave holes and the chart grows with 2^generations. Here each
 * person's ancestors form a subtree that is pushed as close to its neighbour
 * as their outlines allow (Reingold-Tilford): per generation we keep the
 * outline [lo, hi] of a subtree and separate father and mother by the largest
 * overlap of their outlines. A child sits midway between its parents, a single
 * known parent sits level with the child.
 *
 * pedigreeLayout() is pure (tested with node:test); layoutChart() applies it
 * to the boxes the server rendered.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FbPedigree = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HORIZONTAL = { right: true, left: true, up: false, down: false };

  function generationOf(sosa) {
    return Math.floor(Math.log2(sosa));
  }

  function format(v) {
    return String(Math.round(v * 100) / 100);
  }

  /**
   * @param {Object<number,{w:number,h:number}>} boxes  box sizes by Sosa-Stradonitz number
   * @param {{orientation:string, gap:number, columnGap:number, radius?:number,
   *          siblings?:Object<number,{before:string[], after:string[]}>}} options  sibling keys index `boxes` too
   * @return {{nodes:Object<number,{x,y,w,h}>, width:number, height:number, lines:Array<{child,parent,d}|{sibling,of,d}>}}
   */
  function pedigreeLayout(boxes, options) {
    const orientation = options.orientation;
    const horizontal = HORIZONTAL[orientation];
    const gap = options.gap;
    const columnGap = options.columnGap;
    const radius = options.radius === undefined ? 8 : options.radius;

    // Breadth runs along a generation, depth from the root towards the ancestors.
    const breadth = s => (horizontal ? boxes[s].h : boxes[s].w);
    const depth = s => (horizontal ? boxes[s].w : boxes[s].h);

    /* ---- breadth: contour packing ---- */

    // Siblings of an ancestor stack beside them in the same generation, older
    // ones before and younger ones after; they belong to the ancestor's outline.
    const siblings = options.siblings || {};
    const generation = {};

    function build(sosa) {
      if (!boxes[sosa]) return null;
      const half = breadth(sosa) / 2;
      const group = [];
      let lo = -half;
      let hi = half;
      const before = (siblings[sosa] && siblings[sosa].before) || [];
      const after = (siblings[sosa] && siblings[sosa].after) || [];
      for (let i = before.length - 1; i >= 0; i--) {
        const key = before[i];
        lo -= gap + breadth(key);
        group.push({ key, offset: lo + breadth(key) / 2 });
      }
      for (const key of after) {
        hi += gap + breadth(key);
        group.push({ key, offset: hi - breadth(key) / 2 });
      }
      for (const key of [sosa, ...before, ...after]) generation[key] = generationOf(sosa);

      const father = build(2 * sosa);
      const mother = build(2 * sosa + 1);
      const contour = [{ lo, hi }];
      const parents = [];

      if (father && mother) {
        let separation = -Infinity;
        const common = Math.min(father.contour.length, mother.contour.length);
        for (let k = 0; k < common; k++) {
          separation = Math.max(separation, father.contour[k].hi - mother.contour[k].lo + gap);
        }
        father.offset = -separation / 2;
        mother.offset = separation / 2;
      } else if (father) {
        father.offset = 0;
      } else if (mother) {
        mother.offset = 0;
      }

      for (const parent of [father, mother]) {
        if (!parent) continue;
        parents.push(parent);
        parent.contour.forEach((c, k) => {
          const lo = c.lo + parent.offset;
          const hi = c.hi + parent.offset;
          const at = contour[k + 1];
          contour[k + 1] = at ? { lo: Math.min(at.lo, lo), hi: Math.max(at.hi, hi) } : { lo, hi };
        });
      }

      return { sosa, contour, parents, group, offset: 0 };
    }

    const tree = build(1);
    if (!tree) return { nodes: {}, width: 0, height: 0, lines: [] };

    const centre = {};
    (function place(node, at) {
      centre[node.sosa] = at;
      for (const sibling of node.group) centre[sibling.key] = at + sibling.offset;
      for (const parent of node.parents) place(parent, at + parent.offset);
    })(tree, 0);

    const keys = Object.keys(centre);
    const top = Math.min(...keys.map(k => centre[k] - breadth(k) / 2));
    const totalBreadth = Math.max(...keys.map(k => centre[k] + breadth(k) / 2)) - top;

    /* ---- depth: one column per generation ---- */

    const columnSize = [];
    for (const k of keys) {
      const g = generation[k];
      columnSize[g] = Math.max(columnSize[g] || 0, depth(k));
    }
    const columnStart = [];
    let run = 0;
    for (let g = 0; g < columnSize.length; g++) {
      columnStart[g] = run;
      run += (columnSize[g] || 0) + columnGap;
    }
    const totalDepth = run - columnGap;

    /* ---- map (depth, breadth) to the screen ---- */

    const point = (d, b) => {
      switch (orientation) {
        case 'left': return [totalDepth - d, b];
        case 'down': return [b, d];
        case 'up': return [b, totalDepth - d];
        default: return [d, b];
      }
    };

    const nodes = {};
    const abstract = {};
    for (const s of keys) {
      const g = generation[s];
      const d = columnStart[g] + (columnSize[g] - depth(s)) / 2;
      const b = centre[s] - breadth(s) / 2 - top;
      abstract[s] = { d, b, depth: depth(s), breadth: breadth(s) };

      const [x0, y0] = point(d, b);
      const [x1, y1] = point(d + depth(s), b + breadth(s));
      nodes[s] = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: boxes[s].w, h: boxes[s].h };
    }

    /* ---- lines: child edge, elbow in the column gap, parent edge ---- */

    const lines = [];
    const xy = (d, b) => point(d, b).map(format).join(',');

    const elbow = (d0, b0, j, b1) => {
      const sign = b1 > b0 ? 1 : -1;
      const r = Math.min(radius, Math.abs(b1 - b0) / 2, columnGap / 2);
      return `M${xy(d0, b0)} L${xy(j - r, b0)} Q${xy(j, b0)} ${xy(j, b0 + sign * r)} L${xy(j, b1 - sign * r)}`;
    };

    for (const key of keys) {
      if (!/^\d+$/.test(key)) continue; // siblings are drawn with their ancestor
      const s = Number(key);
      const c = abstract[s];
      const d0 = c.d + c.depth;
      const b0 = c.b + c.breadth / 2;
      const j = columnStart[generationOf(s) + 1] - columnGap / 2;
      let hasParent = false;

      for (const p of [2 * s, 2 * s + 1]) {
        if (centre[p] === undefined) continue;
        hasParent = true;
        const q = abstract[p];
        const b1 = q.b + q.breadth / 2;
        const path = b0 === b1
          ? `M${xy(d0, b0)} L${xy(q.d, b1)}`
          : `${elbow(d0, b0, j, b1)} Q${xy(j, b1)} ${xy(j + Math.min(radius, Math.abs(b1 - b0) / 2, columnGap / 2), b1)} L${xy(q.d, b1)}`;
        lines.push({ child: s, parent: p, d: path });
      }

      // Siblings join the parents' line where it leaves the ancestor.
      if (!hasParent) continue;
      const before = (siblings[s] && siblings[s].before) || [];
      const after = (siblings[s] && siblings[s].after) || [];
      for (const k of [...before, ...after]) {
        const n = abstract[k];
        lines.push({ sibling: k, of: s, d: `${elbow(n.d + n.depth, n.b + n.breadth / 2, j, b0)} L${xy(j, b0)}` });
      }
    }

    return {
      nodes,
      width: horizontal ? totalDepth : totalBreadth,
      height: horizontal ? totalBreadth : totalDepth,
      lines,
    };
  }

  /* ---------------------------------------------------------------- DOM */

  const SVG = 'http://www.w3.org/2000/svg';

  /**
   * Measures the boxes of a rendered chart, arranges them and draws the lines.
   * Siblings take part only when the chart shows them (.fb-pedigree-with-siblings).
   */
  function layoutChart(chart) {
    const orientation = chart.dataset.orientation;
    const style = getComputedStyle(chart);
    const gap = parseFloat(style.getPropertyValue('--fb-pedigree-gap')) || 8;
    const columnGap = parseFloat(style.getPropertyValue('--fb-pedigree-column-gap')) || 32;
    const withSiblings = chart.classList.contains('fb-pedigree-with-siblings');

    const elements = {};
    const boxes = {};
    const siblings = {};
    for (const node of chart.querySelectorAll(':scope > .fb-pedigree-node')) {
      const key = node.dataset.key;
      if (node.dataset.of) {
        if (!withSiblings) continue;
        const group = siblings[node.dataset.of] || (siblings[node.dataset.of] = { before: [], after: [] });
        group[node.dataset.side === 'before' ? 'before' : 'after'].push(key);
      }
      elements[key] = node;
      boxes[key] = { w: node.offsetWidth, h: node.offsetHeight };
    }

    const result = pedigreeLayout(boxes, { orientation, gap, columnGap, siblings });

    for (const key in result.nodes) {
      const n = result.nodes[key];
      elements[key].style.transform = `translate(${n.x}px, ${n.y}px)`;
    }

    let svg = chart.querySelector(':scope > svg.fb-pedigree-lines');
    if (!svg) {
      svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', 'fb-pedigree-lines');
      svg.setAttribute('aria-hidden', 'true');
      chart.prepend(svg);
    }
    svg.setAttribute('width', result.width);
    svg.setAttribute('height', result.height);
    svg.replaceChildren(...result.lines.map(line => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', line.d);
      if (line.sibling) path.setAttribute('class', 'fb-pedigree-line-sibling');
      return path;
    }));

    chart.style.width = `${result.width}px`;
    chart.style.height = `${result.height}px`;
    chart.classList.add('fb-pedigree-ready');
  }

  return { pedigreeLayout, layoutChart };
});
