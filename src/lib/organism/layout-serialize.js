export function serializeLayout(layout) {
  const nodes = layout.nodes;
  const position = new Map();
  nodes.forEach((d, i) => position.set(d, i));

  return {
    nodes: nodes.map((d) => ({
      path: d.path,
      depth: d.depth,
      ghost: !!d.ghost,
      collapsed: !!d.collapsed,
      hidden: d.hidden || 0,
      x: d.x,
      y: d.y,
      r: d.r,
      polar: d.polar,
      pangle: d.pangle,
      angle: d.angle,
      delay: d.delay || 0,
      parent: d.parent ? position.get(d.parent) : -1,
      children: d.children.map((c) => position.get(c)),
      ghostNode: d.ghost ? { ...d.node } : null,
    })),
    edges: layout.edges,
    radii: layout.radii,
    maxDepth: layout.maxDepth,
    bounds: layout.bounds,
  };
}

export function hydrateLayout(data, index) {
  const nodes = data.nodes.map((s) => {
    let node = s.ghost ? s.ghostNode : index.get(s.path);
    if (!node) {
      node = {
        path: s.path,
        name: s.path.slice(s.path.lastIndexOf("/") + 1) || "?",
        type: "file",
        category: "other",
        children: [],
      };
    }
    return {
      path: s.path,
      node,
      depth: s.depth,
      ghost: s.ghost,
      collapsed: s.collapsed,
      hidden: s.hidden,
      x: s.x,
      y: s.y,
      r: s.r,
      polar: s.polar,
      pangle: s.pangle,
      angle: s.angle,
      delay: s.delay,
      parent: null,
      children: [],
    };
  });

  data.nodes.forEach((s, i) => {
    const d = nodes[i];
    d.parent = s.parent >= 0 ? nodes[s.parent] : null;
    d.children = s.children.map((j) => nodes[j]);
  });

  const byPath = new Map();
  for (const d of nodes) byPath.set(d.path, d);

  return {
    top: nodes[0],
    nodes,
    edges: data.edges,
    byPath,
    radii: data.radii,
    maxDepth: data.maxDepth,
    bounds: data.bounds,
  };
}
