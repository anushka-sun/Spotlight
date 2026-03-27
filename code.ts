// Spotlight — Figma Plugin
// Creates a dark overlay on a frame with a cutout in the shape of selected objects.

const BASE_HEIGHT = 180;
const ANNOTATIONS_HEIGHT = 320;

figma.showUI(__html__, { width: 280, height: BASE_HEIGHT });

const DEFAULT_COLOR: RGB = { r: 0.839, g: 0.204, b: 0.518 }; // #D63384
const ANNOTATION_GAP = 24;
const ANNOTATION_DOT_SIZE = 6;
const ANNOTATION_TEXT_WIDTH = 180;

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------

type PluginMessage = {
  type: string;
  opacity?: number;
  padding?: number;
  annotate?: boolean;
  direction?: DirectionOption;
  color?: string; // hex
};

figma.ui.onmessage = (msg: PluginMessage) => {
  if (msg.type === 'create-spotlight') {
    const color = msg.color ? hexToRgb(msg.color) : DEFAULT_COLOR;
    handleCreateSpotlight(
      msg.opacity ?? 0.5,
      msg.padding ?? 0,
      msg.annotate ?? false,
      msg.direction ?? 'auto',
      color,
    );
  } else if (msg.type === 'change-direction') {
    handleChangeDirection(msg.direction ?? 'auto', msg.color ? hexToRgb(msg.color) : DEFAULT_COLOR);
  } else if (msg.type === 'resize') {
    figma.ui.resize(280, (msg as any).height);
  }
};

// Listen for selection changes to detect annotation groups
figma.on('selectionchange', () => {
  const sel = figma.currentPage.selection;
  if (sel.length === 1 && sel[0].type === 'GROUP' && sel[0].name.startsWith('Annotation ')) {
    const data = sel[0].getPluginData('annotationMeta');
    if (data) {
      figma.ui.postMessage({ type: 'annotation-selected', id: sel[0].id });
      return;
    }
  }
  figma.ui.postMessage({ type: 'annotation-deselected' });
});

// ---------------------------------------------------------------------------
// Core: Create Spotlight
// ---------------------------------------------------------------------------

type DirectionOption = 'auto' | 'top' | 'bottom' | 'left' | 'right';
type Direction = 'top' | 'bottom' | 'left' | 'right';

function handleCreateSpotlight(
  opacity: number,
  paddingPx: number,
  annotate: boolean,
  directionOption: DirectionOption,
  annotationColor: RGB,
): void {
  const selection = figma.currentPage.selection;

  if (selection.length === 0) {
    return sendError('Select one or more objects inside a frame first.');
  }

  const targetFrame = findParentFrame(selection[0]);

  if (!targetFrame) {
    return sendError('The selected objects must be inside a frame.');
  }

  for (const node of selection) {
    if (node === targetFrame) {
      return sendError('Cannot spotlight the frame itself. Select objects inside it.');
    }
    const nodeFrame = findParentFrame(node);
    if (nodeFrame !== targetFrame) {
      return sendError('All selected objects must be inside the same frame.');
    }
  }

  const createdNodes: SceneNode[] = [];

  try {
    const frameBounds = targetFrame.absoluteBoundingBox;
    const frameTransform = targetFrame.absoluteTransform;

    if (!frameBounds) {
      return sendError('Cannot read bounding box of the frame.');
    }

    // 1. Create the overlay rectangle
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
      const nodeBounds = getAbsoluteBounds(selectedNode);

      if (!nodeBounds || nodeBounds.width === 0 || nodeBounds.height === 0) {
        continue;
      }

      const nodeTransform = getAbsoluteTransform(selectedNode);
      const relativeX = nodeTransform[0][2] - frameTransform[0][2];
      const relativeY = nodeTransform[1][2] - frameTransform[1][2];

      let cutoutSource: SceneNode;
      const isContainer =
        selectedNode.type === 'FRAME' ||
        selectedNode.type === 'COMPONENT' ||
        selectedNode.type === 'INSTANCE' ||
        selectedNode.type === 'COMPONENT_SET';

      if (isContainer) {
        const proxy = createFrameOutlineProxy(selectedNode as FrameNode);
        proxy.relativeTransform = computeRelativeTransform(targetFrame.absoluteTransform, nodeTransform);
        cutoutSource = proxy;
      } else {
        cutoutSource = selectedNode.clone();
      }

      targetFrame.appendChild(cutoutSource);
      createdNodes.push(cutoutSource);

      if (targetFrame.layoutMode !== 'NONE' && 'layoutPositioning' in cutoutSource) {
        (cutoutSource as SceneNode & { layoutPositioning: string }).layoutPositioning = 'ABSOLUTE';
      }

      if (!isContainer) {
        cutoutSource.x = relativeX;
        cutoutSource.y = relativeY;
      }

      const flat = figma.flatten([cutoutSource], targetFrame);
      const padded = applyUniformPaddingToCutout(flat, paddingPx, targetFrame);
      createdNodes[createdNodes.length - 1] = padded;
    }

    // 3. Subtract
    const allNodes = createdNodes.slice();
    const spotlight = figma.subtract(allNodes, targetFrame);

    createdNodes.length = 0;
    createdNodes.push(spotlight);

    // 4. Style
    spotlight.name = 'Spotlight Effect';
    spotlight.fills = [
      { type: 'SOLID', color: { r: 0, g: 0, b: 0 }, opacity: opacity },
    ];

    // 5. Move to top
    targetFrame.insertChild(targetFrame.children.length - 1, spotlight);

    // 6. Annotations
    if (annotate) {
      figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' }).then(() => {
        for (let i = 0; i < selection.length; i++) {
          const nodeBounds = getAbsoluteBounds(selection[i]);
          if (!nodeBounds || nodeBounds.width === 0 || nodeBounds.height === 0) continue;

          const dir = directionOption === 'auto'
            ? detectDirection(frameBounds, nodeBounds)
            : directionOption;

          createAnnotation(frameBounds, nodeBounds, i + 1, dir, paddingPx, annotationColor);
        }
      });
    }

    figma.currentPage.selection = [spotlight];
    const count = selection.length;
    figma.ui.postMessage({
      type: 'success',
      message: count === 1 ? 'Spotlight created!' : `Spotlight created for ${count} objects!`,
    });
  } catch (err) {
    for (const node of createdNodes) {
      if (node.parent) node.remove();
    }
    sendError(`Something went wrong: ${err}`);
  }
}

// ---------------------------------------------------------------------------
// Change direction of an existing annotation
// ---------------------------------------------------------------------------

function handleChangeDirection(directionOption: DirectionOption, color: RGB): void {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1 || sel[0].type !== 'GROUP' || !sel[0].name.startsWith('Annotation ')) {
    return sendError('Select an annotation group first.');
  }

  const group = sel[0] as GroupNode;
  const dataStr = group.getPluginData('annotationMeta');
  if (!dataStr) {
    return sendError('This group is not a Spotlight annotation.');
  }

  const meta = JSON.parse(dataStr) as {
    frameBounds: Rect;
    nodeBounds: Rect;
    index: number;
    paddingPx: number;
  };

  const dir = directionOption === 'auto'
    ? detectDirection(meta.frameBounds, meta.nodeBounds)
    : directionOption;

  group.remove();

  figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' }).then(() => {
    createAnnotation(
      meta.frameBounds,
      meta.nodeBounds,
      meta.index,
      dir,
      meta.paddingPx ?? 0,
      color,
    );
    const newGroups = figma.currentPage.children.filter(
      (n) => n.type === 'GROUP' && n.name === `Annotation ${meta.index}`,
    );
    if (newGroups.length > 0) {
      figma.currentPage.selection = [newGroups[newGroups.length - 1]];
    }
    figma.ui.postMessage({ type: 'success', message: 'Direction updated!' });
  });
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function getAbsoluteBounds(node: SceneNode): Rect | null {
  return (node as SceneNode & { absoluteBoundingBox: Rect | null }).absoluteBoundingBox;
}

function getAbsoluteTransform(node: SceneNode): Transform {
  return (node as SceneNode & { absoluteTransform: Transform }).absoluteTransform;
}

function safeNum(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16) / 255,
    g: parseInt(h.substring(2, 4), 16) / 255,
    b: parseInt(h.substring(4, 6), 16) / 255,
  };
}

function applyUniformPaddingToCutout(cutout: SceneNode, paddingPx: number, parent: FrameNode): SceneNode {
  if (paddingPx <= 0) return cutout;
  if (cutout.type !== 'VECTOR') return cutout;

  const base = cutout as VectorNode;
  const expandedSource = base.clone();
  parent.appendChild(expandedSource);

  expandedSource.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }];
  expandedSource.strokes = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1 }];
  expandedSource.strokeAlign = 'OUTSIDE';
  expandedSource.strokeWeight = paddingPx;

  const expanded = figma.flatten([expandedSource], parent);
  if (base.parent) base.remove();
  return expanded;
}

function createFrameOutlineProxy(frame: FrameNode): RectangleNode {
  const proxy = figma.createRectangle();
  proxy.resize(frame.width, frame.height);

  const cr = frame.cornerRadius;
  if (typeof cr === 'number') {
    proxy.cornerRadius = cr;
  } else {
    proxy.topLeftRadius = safeNum(frame.topLeftRadius, 0);
    proxy.topRightRadius = safeNum(frame.topRightRadius, 0);
    proxy.bottomLeftRadius = safeNum(frame.bottomLeftRadius, 0);
    proxy.bottomRightRadius = safeNum(frame.bottomRightRadius, 0);
  }

  const fills = frame.fills;
  if (Array.isArray(fills)) proxy.fills = fills;
  else proxy.fills = [];

  const strokes = frame.strokes;
  if (Array.isArray(strokes)) proxy.strokes = strokes;
  else proxy.strokes = [];

  const sw = frame.strokeWeight;
  if (typeof sw === 'number') proxy.strokeWeight = sw;

  const sa = frame.strokeAlign;
  if (typeof sa === 'string') proxy.strokeAlign = sa as typeof proxy.strokeAlign;

  return proxy;
}

function computeRelativeTransform(parentAbs: Transform, nodeAbs: Transform): Transform {
  return multiplyTransform(invertTransform(parentAbs), nodeAbs);
}

function multiplyTransform(a: Transform, b: Transform): Transform {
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
  const a = t[0][0], c = t[0][1], e = t[0][2];
  const b = t[1][0], d = t[1][1], f = t[1][2];
  const det = a * d - b * c;
  if (det === 0) return [[1, 0, 0], [0, 1, 0]];
  const invDet = 1 / det;
  return [
    [d * invDet, -c * invDet, -(d * invDet * e + -c * invDet * f)],
    [-b * invDet, a * invDet, -(-b * invDet * e + a * invDet * f)],
  ];
}

// ---------------------------------------------------------------------------
// Annotations
// ---------------------------------------------------------------------------

function detectDirection(frameBounds: Rect, nodeBounds: Rect): Direction {
  const cx = nodeBounds.x + nodeBounds.width / 2;
  const cy = nodeBounds.y + nodeBounds.height / 2;

  const distTop = cy - frameBounds.y;
  const distBottom = (frameBounds.y + frameBounds.height) - cy;
  const distLeft = cx - frameBounds.x;
  const distRight = (frameBounds.x + frameBounds.width) - cx;

  const min = Math.min(distTop, distBottom, distLeft, distRight);
  if (min === distTop) return 'top';
  if (min === distBottom) return 'bottom';
  if (min === distLeft) return 'left';
  return 'right';
}

/**
 * Create an annotation as an auto-layout frame containing:
 *   - Filled circle dot at the object edge
 *   - Straight line to the frame boundary
 *   - Numbered text label (grows vertically for multiline)
 *
 * Everything is center-aligned along the annotation axis.
 * Padding is accounted for in the line start position.
 */
function createAnnotation(
  frameBounds: Rect,
  nodeBounds: Rect,
  index: number,
  direction: Direction,
  paddingPx: number,
  color: RGB,
): void {
  const page = figma.currentPage;
  const r = ANNOTATION_DOT_SIZE / 2;
  const paint: SolidPaint = { type: 'SOLID', color };

  const cx = nodeBounds.x + nodeBounds.width / 2;
  const cy = nodeBounds.y + nodeBounds.height / 2;

  // Anchor = edge of object + padding offset; End = frame edge + gap outside
  let anchorX: number, anchorY: number, endX: number, endY: number;

  switch (direction) {
    case 'top':
      anchorX = cx;
      anchorY = nodeBounds.y - paddingPx;
      endX = cx;
      endY = frameBounds.y - ANNOTATION_GAP;
      break;
    case 'bottom':
      anchorX = cx;
      anchorY = nodeBounds.y + nodeBounds.height + paddingPx;
      endX = cx;
      endY = frameBounds.y + frameBounds.height + ANNOTATION_GAP;
      break;
    case 'left':
      anchorX = nodeBounds.x - paddingPx;
      anchorY = cy;
      endX = frameBounds.x - ANNOTATION_GAP;
      endY = cy;
      break;
    case 'right':
      anchorX = nodeBounds.x + nodeBounds.width + paddingPx;
      anchorY = cy;
      endX = frameBounds.x + frameBounds.width + ANNOTATION_GAP;
      endY = cy;
      break;
  }

  const isVertical = direction === 'top' || direction === 'bottom';
  const textGap = 4;

  // --- Dot at the object anchor ---
  const dot = figma.createEllipse();
  dot.name = ' ';
  dot.resize(ANNOTATION_DOT_SIZE, ANNOTATION_DOT_SIZE);
  dot.x = anchorX - r;
  dot.y = anchorY - r;
  dot.fills = [paint];
  dot.strokes = [];
  page.appendChild(dot);

  // --- Line from anchor to end ---
  const lineVec = figma.createVector();
  lineVec.name = ' ';
  lineVec.vectorPaths = [{
    windingRule: 'NONE',
    data: `M ${anchorX} ${anchorY} L ${endX} ${endY}`,
  }];
  lineVec.strokes = [paint];
  lineVec.strokeWeight = 1.5;
  lineVec.strokeCap = 'ROUND';
  lineVec.fills = [];
  page.appendChild(lineVec);

  // --- Text label (fixed width, grows height) ---
  const text = figma.createText();
  text.name = ' ';
  text.fontName = { family: 'Inter', style: 'Semi Bold' };
  text.fontSize = 14;
  text.characters = `${index}. Annotation`;
  text.fills = [paint];
  text.resize(ANNOTATION_TEXT_WIDTH, text.height);
  text.textAutoResize = 'HEIGHT';

  if (isVertical) {
    text.textAlignHorizontal = 'CENTER';
  }

  page.appendChild(text);

  // Position text outside the frame, centered on the line endpoint
  switch (direction) {
    case 'top':
      text.x = endX - ANNOTATION_TEXT_WIDTH / 2;
      text.y = endY - text.height - textGap;
      break;
    case 'bottom':
      text.x = endX - ANNOTATION_TEXT_WIDTH / 2;
      text.y = endY + textGap;
      break;
    case 'left':
      text.x = endX - ANNOTATION_TEXT_WIDTH - textGap;
      text.y = endY - text.height / 2;
      break;
    case 'right':
      text.x = endX + textGap;
      text.y = endY - text.height / 2;
      break;
  }

  // Group into a clean annotation — groups don't show name badges on canvas
  const group = figma.group([dot, lineVec, text], page);
  group.name = `Annotation ${index}`;

  // Store metadata for direction changes
  group.setPluginData('annotationMeta', JSON.stringify({
    frameBounds,
    nodeBounds,
    index,
    paddingPx,
  }));
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

function findParentFrame(node: SceneNode): FrameNode | null {
  let current: BaseNode | null = node.parent;
  let lastFrame: FrameNode | null = null;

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
