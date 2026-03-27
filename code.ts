// Spotlight — Figma Plugin
// Creates a dark overlay on a frame with a cutout in the shape of selected objects.

figma.showUI(__html__, { width: 280, height: 200 });

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------

figma.ui.onmessage = (msg: { type: string; opacity?: number; padding?: number }) => {
  if (msg.type === 'create-spotlight') {
    handleCreateSpotlight(msg.opacity ?? 0.5, msg.padding ?? 0);
  }
};

// ---------------------------------------------------------------------------
// Core: Create Spotlight
// ---------------------------------------------------------------------------

function handleCreateSpotlight(opacity: number, paddingPx: number): void {
  const selection = figma.currentPage.selection;

  // --- Validate selection ---------------------------------------------------

  if (selection.length === 0) {
    return sendError('Select one or more objects inside a frame first.');
  }

  // --- Find the outermost parent frame (use the first selected node) --------

  const targetFrame = findParentFrame(selection[0]);

  if (!targetFrame) {
    return sendError('The selected objects must be inside a frame.');
  }

  // Validate all selected nodes are inside the same outermost frame
  for (const node of selection) {
    if (node === targetFrame) {
      return sendError('Cannot spotlight the frame itself. Select objects inside it.');
    }
    const nodeFrame = findParentFrame(node);
    if (nodeFrame !== targetFrame) {
      return sendError('All selected objects must be inside the same frame.');
    }
  }

  // --- Build the spotlight ---------------------------------------------------

  const createdNodes: SceneNode[] = [];

  try {
    const frameBounds = targetFrame.absoluteBoundingBox;
    const frameTransform = targetFrame.absoluteTransform;

    if (!frameBounds) {
      return sendError('Cannot read bounding box of the frame.');
    }

    // 1. Create the overlay rectangle (covers the entire frame)
    const overlay = figma.createRectangle();
    overlay.name = '_spotlight-overlay';
    overlay.resize(targetFrame.width, targetFrame.height);
    overlay.x = 0;
    overlay.y = 0;
    overlay.fills = [];
    targetFrame.appendChild(overlay);
    createdNodes.push(overlay);

    // 2. Create a cutout for each selected object
    for (const selectedNode of selection) {
      const nodeBounds = (selectedNode as SceneNode & { absoluteBoundingBox: Rect }).absoluteBoundingBox;

      if (!nodeBounds || nodeBounds.width === 0 || nodeBounds.height === 0) {
        continue; // skip zero-area nodes
      }

      // Use absoluteTransform for precise positioning (handles rotation)
      const nodeTransform = (selectedNode as SceneNode & { absoluteTransform: Transform }).absoluteTransform;
      const relativeX = nodeTransform[0][2] - frameTransform[0][2];
      const relativeY = nodeTransform[1][2] - frameTransform[1][2];

      // Clone and position within the target frame.
      // Special case: for frames (including auto-layout frames), we want the frame's own outline
      // (including stroke + corner radii), not the outlines of its children.
      let cutoutSource: SceneNode;
      if (selectedNode.type === 'FRAME') {
        const proxy = createFrameOutlineProxy(selectedNode as FrameNode);
        // Preserve rotation/shear by applying the selected frame's transform relative to targetFrame.
        proxy.relativeTransform = computeRelativeTransform(targetFrame.absoluteTransform, nodeTransform);
        cutoutSource = proxy;
      } else {
        cutoutSource = selectedNode.clone();
      }

      targetFrame.appendChild(cutoutSource);
      createdNodes.push(cutoutSource);

      // Ensure auto-layout doesn't reposition the clone
      if (targetFrame.layoutMode !== 'NONE' && 'layoutPositioning' in cutoutSource) {
        (cutoutSource as SceneNode & { layoutPositioning: string }).layoutPositioning = 'ABSOLUTE';
      }

      // For non-frames, existing positioning via x/y is sufficient (rotation is preserved on the clone).
      // For frame proxies, we set relativeTransform above and should not override it via x/y.
      if (selectedNode.type !== 'FRAME') {
        cutoutSource.x = relativeX;
        cutoutSource.y = relativeY;
      }

      // Flatten to a single vector path (works for any node type)
      const flat = figma.flatten([cutoutSource], targetFrame);
      // cutoutSource is consumed by flatten — update tracking
      const padded = applyUniformPaddingToCutout(flat, paddingPx, targetFrame);
      createdNodes[createdNodes.length - 1] = padded;
    }

    // 3. Subtract all cutouts from the overlay
    //    First element = base shape, rest = subtracted
    const allNodes = createdNodes.slice(); // overlay + all flat cutouts
    const spotlight = figma.subtract(allNodes, targetFrame);

    // After subtract, all input nodes are consumed
    createdNodes.length = 0;
    createdNodes.push(spotlight);

    // 4. Style the result
    spotlight.name = 'Spotlight Effect';
    spotlight.fills = [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0 },
        opacity: opacity,
      },
    ];

    // 5. Move to top of the frame's layer stack
    targetFrame.insertChild(targetFrame.children.length - 1, spotlight);

    // 6. Select the result and notify
    figma.currentPage.selection = [spotlight];
    const count = selection.length;
    figma.ui.postMessage({
      type: 'success',
      message: count === 1 ? 'Spotlight created!' : `Spotlight created for ${count} objects!`,
    });
  } catch (err) {
    // Clean up any partially-created nodes
    for (const node of createdNodes) {
      if (node.parent) {
        node.remove();
      }
    }
    sendError(`Something went wrong: ${err}`);
  }
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function applyUniformPaddingToCutout(cutout: SceneNode, paddingPx: number, parent: FrameNode): SceneNode {
  if (paddingPx <= 0) return cutout;

  // `figma.flatten` returns a VectorNode.
  if (cutout.type !== 'VECTOR') return cutout;

  const base = cutout as VectorNode;

  // Expand outward by adding an OUTSIDE stroke and flattening.
  // Many nodes default to INSIDE stroke alignment, which doesn't grow the outside edge.
  const expandedSource = base.clone();
  parent.appendChild(expandedSource);

  // Ensure the geometry exists even if the base had no fill.
  expandedSource.fills = [
    {
      type: 'SOLID',
      color: { r: 1, g: 1, b: 1 },
      opacity: 1,
    },
  ];

  expandedSource.strokes = [
    {
      type: 'SOLID',
      color: { r: 1, g: 1, b: 1 },
      opacity: 1,
    },
  ];
  expandedSource.strokeAlign = 'OUTSIDE';
  expandedSource.strokeWeight = paddingPx;

  const expanded = figma.flatten([expandedSource], parent);
  if (base.parent) base.remove();
  return expanded;
}

function createFrameOutlineProxy(frame: FrameNode): RectangleNode {
  const proxy = figma.createRectangle();
  proxy.resize(frame.width, frame.height);

  // Copy corner radii (mixed radii supported by RectangleNode).
  if ('cornerRadius' in frame && typeof frame.cornerRadius === 'number') {
    proxy.cornerRadius = frame.cornerRadius;
  }
  if ('topLeftRadius' in frame) proxy.topLeftRadius = (frame as any).topLeftRadius;
  if ('topRightRadius' in frame) proxy.topRightRadius = (frame as any).topRightRadius;
  if ('bottomLeftRadius' in frame) proxy.bottomLeftRadius = (frame as any).bottomLeftRadius;
  if ('bottomRightRadius' in frame) proxy.bottomRightRadius = (frame as any).bottomRightRadius;

  // Copy paints so the flattened outline includes stroke thickness.
  if ('fills' in frame) proxy.fills = (frame as any).fills;
  if ('strokes' in frame) proxy.strokes = (frame as any).strokes;
  if ('strokeWeight' in frame) proxy.strokeWeight = (frame as any).strokeWeight;
  if ('strokeAlign' in frame) proxy.strokeAlign = (frame as any).strokeAlign;
  if ('strokeCap' in frame) proxy.strokeCap = (frame as any).strokeCap;
  if ('strokeJoin' in frame) proxy.strokeJoin = (frame as any).strokeJoin;
  if ('dashPattern' in frame) proxy.dashPattern = (frame as any).dashPattern;

  return proxy;
}

function computeRelativeTransform(parentAbs: Transform, nodeAbs: Transform): Transform {
  return multiplyTransform(invertTransform(parentAbs), nodeAbs);
}

function multiplyTransform(a: Transform, b: Transform): Transform {
  // 2x3 affine multiply: a ∘ b
  return [
    [
      a[0][0] * b[0][0] + a[0][1] * b[1][0],
      a[0][0] * b[0][1] + a[0][1] * b[1][1],
      a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2],
    ],
    [
      a[1][0] * b[0][0] + a[1][1] * b[1][0],
      a[1][0] * b[0][1] + a[1][1] * b[1][1],
      a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2],
    ],
  ];
}

function invertTransform(t: Transform): Transform {
  // Invert 2x3 affine matrix [[a,c,e],[b,d,f]]
  const a = t[0][0];
  const c = t[0][1];
  const e = t[0][2];
  const b = t[1][0];
  const d = t[1][1];
  const f = t[1][2];

  const det = a * d - b * c;
  if (det === 0) {
    return [
      [1, 0, 0],
      [0, 1, 0],
    ];
  }

  const invDet = 1 / det;
  const na = d * invDet;
  const nc = -c * invDet;
  const nb = -b * invDet;
  const nd = a * invDet;
  const ne = -(na * e + nc * f);
  const nf = -(nb * e + nd * f);

  return [
    [na, nc, ne],
    [nb, nd, nf],
  ];
}

/**
 * Walk up the node tree to find the outermost FRAME ancestor
 * (the one directly under the page). Returns null if the node
 * is not inside any frame.
 */
function findParentFrame(node: SceneNode): FrameNode | null {
  let current: BaseNode | null = node.parent;
  let lastFrame: FrameNode | null = null;

  // If the node itself is a top-level frame, return it
  if (node.type === 'FRAME' && node.parent?.type === 'PAGE') {
    return node as FrameNode;
  }

  while (current && current.type !== 'PAGE') {
    if (current.type === 'FRAME') {
      lastFrame = current as FrameNode;
    }
    current = current.parent;
  }

  return lastFrame;
}

function sendError(message: string): void {
  figma.ui.postMessage({ type: 'error', message });
}
