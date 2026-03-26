// Spotlight — Figma Plugin
// Creates a dark overlay on a frame with a cutout in the shape of a selected object.

figma.showUI(__html__, { width: 280, height: 200 });

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------

figma.ui.onmessage = (msg: { type: string; opacity?: number }) => {
  if (msg.type === 'create-spotlight') {
    handleCreateSpotlight(msg.opacity ?? 0.5);
  }
};

// ---------------------------------------------------------------------------
// Core: Create Spotlight
// ---------------------------------------------------------------------------

function handleCreateSpotlight(opacity: number): void {
  const selection = figma.currentPage.selection;

  // --- Validate selection ---------------------------------------------------

  if (selection.length === 0) {
    return sendError('Select an object inside a frame first.');
  }

  if (selection.length > 1) {
    return sendError('Select a single object.');
  }

  const selectedNode = selection[0];

  // --- Find the outermost parent frame --------------------------------------

  const targetFrame = findParentFrame(selectedNode);

  if (!targetFrame) {
    return sendError('The selected object must be inside a frame.');
  }

  if (selectedNode === targetFrame) {
    return sendError('Cannot spotlight the frame itself. Select an object inside it.');
  }

  // --- Build the spotlight ---------------------------------------------------

  const createdNodes: SceneNode[] = [];

  try {
    // 1. Calculate position relative to the target frame
    const frameBounds = targetFrame.absoluteBoundingBox;
    const nodeBounds = (selectedNode as SceneNode & { absoluteBoundingBox: Rect }).absoluteBoundingBox;

    if (!frameBounds || !nodeBounds) {
      return sendError('Cannot read bounding box of the selection.');
    }

    if (nodeBounds.width === 0 || nodeBounds.height === 0) {
      return sendError('The selected object has no area.');
    }

    const relativeX = nodeBounds.x - frameBounds.x;
    const relativeY = nodeBounds.y - frameBounds.y;

    // 2. Create the overlay rectangle (covers the entire frame)
    const overlay = figma.createRectangle();
    overlay.name = '_spotlight-overlay';
    overlay.resize(targetFrame.width, targetFrame.height);
    overlay.x = 0;
    overlay.y = 0;
    overlay.fills = [];
    targetFrame.appendChild(overlay);
    createdNodes.push(overlay);

    // 3. Clone the selected object and flatten it to a vector path
    const clone = selectedNode.clone();
    targetFrame.appendChild(clone);
    clone.x = relativeX;
    clone.y = relativeY;
    createdNodes.push(clone);

    const flatNodes = figma.flatten([clone], targetFrame);
    // After flatten, clone is consumed — replace it in our tracking array
    createdNodes.pop();
    createdNodes.push(flatNodes);

    flatNodes.x = relativeX;
    flatNodes.y = relativeY;

    // 4. Subtract: cutout shape is removed from the overlay
    //    First element = base shape, subsequent elements = subtracted shapes
    const spotlight = figma.subtract([overlay, flatNodes], targetFrame);

    // After subtract, overlay and flatNodes are consumed — clear tracking
    createdNodes.length = 0;
    createdNodes.push(spotlight);

    // 5. Style the result
    spotlight.name = 'Spotlight Effect';
    spotlight.fills = [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0 },
        opacity: opacity,
      },
    ];

    // 6. Move to top of the frame's layer stack
    targetFrame.insertChild(targetFrame.children.length - 1, spotlight);

    // 7. Select the result and notify
    figma.currentPage.selection = [spotlight];
    figma.ui.postMessage({ type: 'success', message: 'Spotlight created!' });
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
