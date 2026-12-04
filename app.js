/**
 * Real-Time Collaborative Whiteboard - Phase 6: Global Clear, Rooms & Final Polish
 * Focus: Synchronized Clear Actions, Responsive Canvas Scaling, Room Support, and Deployment Readiness.
 */

// 1. DOM Elements
const pagesViewport = document.getElementById('pagesViewport');
const pagesStack = document.getElementById('pagesStack');

const penToolBtn = document.getElementById('penToolBtn');
const eraserToolBtn = document.getElementById('eraserToolBtn');
const undoBtn = document.getElementById('undoBtn');
const eraserCursorRing = document.getElementById('eraserCursorRing');

const colorPicker = document.getElementById('colorPicker');
const colorButtons = document.querySelectorAll('.color-btn');
const brushSizeSlider = document.getElementById('brushSize');
const brushSizeLabel = document.getElementById('brushSizeLabel');
const sizePreviewDot = document.getElementById('sizePreviewDot');
const paperStyleSelect = document.getElementById('paperStyleSelect');

const prevPageBtn = document.getElementById('prevPageBtn');
const pageIndicator = document.getElementById('pageIndicator');
const nextPageBtn = document.getElementById('nextPageBtn');
const addPageBtn = document.getElementById('addPageBtn');
const deletePageBtn = document.getElementById('deletePageBtn');
const orientationBtn = document.getElementById('orientationBtn');
const orientationLabel = document.getElementById('orientationLabel');

const saveBtn = document.getElementById('saveBtn');
const openBtn = document.getElementById('openBtn');
const openFileInput = document.getElementById('openFileInput');
const exportPdfBtn = document.getElementById('exportPdfBtn');
const clearBtn = document.getElementById('clearBtn');
const clearBoardBtn = document.getElementById('clearBoardBtn');

const connectionStatusBadge = document.getElementById('connectionStatusBadge');
const connectionStatusText = document.getElementById('connectionStatusText');
const serverTargetSelect = document.getElementById('serverTargetSelect');
const serverSettingsBtn = document.getElementById('serverSettingsBtn');
const serverPopover = document.getElementById('serverPopover');
const renderUrlForm = document.getElementById('renderUrlForm');
const renderUrlInput = document.getElementById('renderUrlInput');
const serverUrlHint = document.getElementById('serverUrlHint');
const roomForm = document.getElementById('roomForm');
const roomCodeInput = document.getElementById('roomCodeInput');
const copyRoomLinkBtn = document.getElementById('copyRoomLinkBtn');
const roomStatusHint = document.getElementById('roomStatusHint');

// 2. Constants & Notebook State
const PAGE_DIMENSIONS = {
  portrait: { width: 768, height: 1024 },
  landscape: { width: 1024, height: 768 }
};

const VALID_PAPER_STYLES = ['blank', 'dots', 'ruled'];
const DEFAULT_PEN_SIZE = 4;
const DEFAULT_ERASER_SIZE = 20;
const MAX_UNDO_HISTORY = 100;

function generateUniqueId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function generatePageId() {
  return generateUniqueId('page');
}

function generateStrokeId() {
  return generateUniqueId('stroke');
}

function createPage(orientation = 'portrait', id = null) {
  return {
    id: typeof id === 'string' && id ? id : generatePageId(),
    orientation: orientation === 'landscape' ? 'landscape' : 'portrait',
    strokes: []
  };
}

// Use a deterministic ID for the initial page so independent tabs start aligned on Page 1.
let pages = [createPage('portrait', 'page-1')];
let pageCanvases = []; // Array of { sheet, canvas, ctx, footer }
let currentPageIndex = 0;
let paperStyle = paperStyleSelect && VALID_PAPER_STYLES.includes(paperStyleSelect.value)
  ? paperStyleSelect.value
  : 'blank';

let currentTool = 'pen'; // 'pen' | 'eraser'
let currentColor = colorPicker ? colorPicker.value : '#1e293b';
const toolSizes = {
  pen: brushSizeSlider ? parseInt(brushSizeSlider.value, 10) : DEFAULT_PEN_SIZE,
  eraser: DEFAULT_ERASER_SIZE
};
let currentSize = toolSizes.pen;

let isDrawing = false;
let drawingPageIndex = 0;
let activePointerId = null;
let activeStrokeId = null;
let lastX = 0;
let lastY = 0;

// Per-machine local undo stack: stores only strokes created on this client.
let undoStack = [];
let hoveredEraserCanvas = null;
let lastEraserClientPos = null;

let scrollRafId = null;
let ignoreScrollUntil = 0;

// 3. Coordinate Helper
// Converts screen/client coordinates to the target canvas internal coordinate grid.
// Because CSS scales the sheet responsively, rect.width/height often differ from canvas.width/height;
// multiplying by (internal / rendered) keeps all clients drawing in the exact same logical space.
function getCanvasCoordinates(event, targetCanvas) {
  const rect = targetCanvas.getBoundingClientRect();
  const scaleX = targetCanvas.width / rect.width;
  const scaleY = targetCanvas.height / rect.height;

  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY
  };
}

// 4. Drawing Core Function
// Modularized so Phase 4/5 can reuse this exact function when rendering remote strokes.
function drawLine(x0, y0, x1, y1, color, size, isEraser = false, targetCtx = null) {
  const drawCtx = targetCtx || pageCanvases[currentPageIndex]?.ctx;
  if (!drawCtx) return;

  drawCtx.save();
  // Set lineCap/lineJoin on every draw because resizing canvas resets context defaults
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
  drawCtx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';

  const strokeColor = isEraser ? '#000' : color;

  // Fix single-click dot bug: zero-length lineTo renders nothing in Chromium
  if (Math.hypot(x1 - x0, y1 - y0) < 0.01) {
    drawCtx.fillStyle = strokeColor;
    drawCtx.beginPath();
    drawCtx.arc(x0, y0, size / 2, 0, Math.PI * 2);
    drawCtx.fill();
  } else {
    drawCtx.strokeStyle = strokeColor;
    drawCtx.lineWidth = size;
    drawCtx.beginPath();
    drawCtx.moveTo(x0, y0);
    drawCtx.lineTo(x1, y1);
    drawCtx.stroke();
  }

  drawCtx.restore();
}

// Draws locally on the specified page and records the segment.
function recordAndDrawSegment(pageIndex, x0, y0, x1, y1, color, size, isEraser, strokeId = null) {
  const page = pages[pageIndex];
  const entry = pageCanvases[pageIndex];
  if (!page || !entry) return;

  drawLine(x0, y0, x1, y1, color, size, isEraser, entry.ctx);

  page.strokes.push({
    ...(strokeId ? { strokeId } : {}),
    x0,
    y0,
    x1,
    y1,
    color,
    size,
    isEraser
  });

  emitSocketEvent('draw:segment', {
    pageId: page.id,
    ...(strokeId ? { strokeId } : {}),
    x0,
    y0,
    x1,
    y1,
    color,
    size,
    isEraser: Boolean(isEraser)
  });
}

// 5. Tool & Visual Indicator Helpers
function updateUndoButton() {
  if (undoBtn) {
    undoBtn.disabled = undoStack.length === 0;
  }
}

function pruneUndoStackForPage(pageId) {
  if (!pageId) return;
  undoStack = undoStack.filter((entry) => entry.pageId !== pageId);
  updateUndoButton();
}

function clearUndoStack() {
  undoStack = [];
  updateUndoButton();
}

function removeStrokeSegments(pageId, strokeId) {
  if (!pageId || !strokeId) return;
  const pageIndex = pages.findIndex((p) => p.id === pageId);
  if (pageIndex === -1) return;

  const page = pages[pageIndex];
  const prevLength = page.strokes.length;
  page.strokes = page.strokes.filter((s) => s.strokeId !== strokeId);
  if (page.strokes.length !== prevLength) {
    replayPageStrokes(pageIndex);
  }
}

function undoLastLocalAction() {
  if (isDrawing || undoStack.length === 0) return;

  const lastAction = undoStack.pop();
  updateUndoButton();
  if (!lastAction) return;

  removeStrokeSegments(lastAction.pageId, lastAction.strokeId);
  emitSocketEvent('draw:undo', {
    pageId: lastAction.pageId,
    strokeId: lastAction.strokeId
  });
}

function hideEraserCursorRing() {
  hoveredEraserCanvas = null;
  lastEraserClientPos = null;
  if (eraserCursorRing) {
    eraserCursorRing.hidden = true;
  }
}

function updateEraserCursorRing(event, pageCanvas) {
  if (!eraserCursorRing) return;
  if (currentTool !== 'eraser' || !pageCanvas) {
    hideEraserCursorRing();
    return;
  }

  hoveredEraserCanvas = pageCanvas;
  if (event && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
    lastEraserClientPos = { x: event.clientX, y: event.clientY };
  }
  if (!lastEraserClientPos) return;

  const rect = pageCanvas.getBoundingClientRect();
  const scale = rect.width > 0 ? rect.width / pageCanvas.width : 1;
  const diameter = Math.max(4, currentSize * scale);

  eraserCursorRing.style.width = `${diameter}px`;
  eraserCursorRing.style.height = `${diameter}px`;
  eraserCursorRing.style.left = `${lastEraserClientPos.x}px`;
  eraserCursorRing.style.top = `${lastEraserClientPos.y}px`;
  eraserCursorRing.hidden = false;
}

function updateBrushPreview() {
  if (brushSizeLabel) {
    brushSizeLabel.textContent = `${currentSize}px`;
  }
  if (sizePreviewDot) {
    sizePreviewDot.style.width = `${currentSize}px`;
    sizePreviewDot.style.height = `${currentSize}px`;
    sizePreviewDot.style.backgroundColor = currentTool === 'eraser' ? '#94a3b8' : currentColor;
  }
  if (currentTool === 'eraser' && hoveredEraserCanvas && lastEraserClientPos) {
    updateEraserCursorRing(null, hoveredEraserCanvas);
  }
}

function setTool(tool) {
  currentTool = tool === 'eraser' ? 'eraser' : 'pen';
  currentSize = toolSizes[currentTool];

  if (brushSizeSlider) {
    brushSizeSlider.value = String(currentSize);
  }

  if (penToolBtn) {
    penToolBtn.classList.toggle('active', currentTool === 'pen');
    penToolBtn.setAttribute('aria-pressed', String(currentTool === 'pen'));
  }
  if (eraserToolBtn) {
    eraserToolBtn.classList.toggle('active', currentTool === 'eraser');
    eraserToolBtn.setAttribute('aria-pressed', String(currentTool === 'eraser'));
  }

  pageCanvases.forEach(({ canvas }) => {
    canvas.classList.toggle('eraser-cursor', currentTool === 'eraser');
  });

  if (currentTool !== 'eraser') {
    hideEraserCursorRing();
  }

  updateBrushPreview();
}

function applyPaperStyle(style) {
  paperStyle = VALID_PAPER_STYLES.includes(style) ? style : 'blank';

  pageCanvases.forEach(({ canvas }) => {
    canvas.classList.remove('paper-blank', 'paper-dots', 'paper-ruled');
    canvas.classList.add(`paper-${paperStyle}`);
  });

  if (paperStyleSelect && paperStyleSelect.value !== paperStyle) {
    paperStyleSelect.value = paperStyle;
  }
}

function syncColorButtons(selectedColor) {
  const normalized = selectedColor.toLowerCase();
  colorButtons.forEach((btn) => {
    const btnColor = (btn.getAttribute('data-color') || '').toLowerCase();
    btn.classList.toggle('active', btnColor === normalized);
  });
}

// 6. Multi-Page Continuous Scroll & Orientation Management
function updatePageControls() {
  const currentPage = pages[currentPageIndex];
  if (!currentPage) return;

  if (pageIndicator) {
    pageIndicator.textContent = `${currentPageIndex + 1} / ${pages.length}`;
  }
  if (prevPageBtn) {
    prevPageBtn.disabled = currentPageIndex <= 0;
  }
  if (nextPageBtn) {
    nextPageBtn.disabled = currentPageIndex >= pages.length - 1;
  }
  if (deletePageBtn) {
    deletePageBtn.disabled = pages.length <= 1;
  }
  if (orientationLabel) {
    orientationLabel.textContent = currentPage.orientation === 'landscape' ? 'Landscape' : 'Portrait';
  }
}

function setActivePage(index) {
  if (index < 0 || index >= pages.length) return;

  currentPageIndex = index;
  pageCanvases.forEach((entry, i) => {
    entry.sheet.classList.toggle('active-page', i === currentPageIndex);
  });
  updatePageControls();
}

function replayPageStrokes(index) {
  const page = pages[index];
  const entry = pageCanvases[index];
  if (!page || !entry) return;

  // Vector replay: resizing canvas.width/height resets the bitmap and context state,
  // so we redraw every recorded stroke in order to preserve ink losslessly.
  const dims = PAGE_DIMENSIONS[page.orientation] || PAGE_DIMENSIONS.portrait;
  if (entry.canvas.width !== dims.width) {
    entry.canvas.width = dims.width;
  }
  if (entry.canvas.height !== dims.height) {
    entry.canvas.height = dims.height;
  }

  entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);

  for (const stroke of page.strokes) {
    drawLine(
      stroke.x0,
      stroke.y0,
      stroke.x1,
      stroke.y1,
      stroke.color,
      stroke.size,
      Boolean(stroke.isEraser),
      entry.ctx
    );
  }
}

function attachCanvasPointerListeners(pageCanvas) {
  const getPageIndex = () => Number(pageCanvas.dataset.pageIndex);
  pageCanvas.addEventListener('pointerenter', (e) => {
    if (currentTool === 'eraser' && e.pointerType !== 'touch') {
      updateEraserCursorRing(e, pageCanvas);
    }
  });
  pageCanvas.addEventListener('pointermove', (e) => {
    if (currentTool === 'eraser' && (e.pointerType !== 'touch' || isDrawing)) {
      updateEraserCursorRing(e, pageCanvas);
    }
    draw(e, getPageIndex(), pageCanvas);
  });
  pageCanvas.addEventListener('pointerleave', () => {
    if (!isDrawing) {
      hideEraserCursorRing();
    }
  });
  pageCanvas.addEventListener('pointerdown', (e) => startDrawing(e, getPageIndex(), pageCanvas));
  pageCanvas.addEventListener('pointerup', (e) => stopDrawing(e, pageCanvas));
  pageCanvas.addEventListener('pointercancel', (e) => stopDrawing(e, pageCanvas));
}

function createPageDomEntry(page, index) {
  const sheet = document.createElement('div');
  sheet.className = 'page-sheet';
  if (index === currentPageIndex) {
    sheet.classList.add('active-page');
  }
  sheet.dataset.pageIndex = String(index);

  const pageCanvas = document.createElement('canvas');
  // Vector replay: resizing canvas.width/height resets the bitmap and context state,
  // so we redraw every recorded stroke in order to preserve ink losslessly.
  const dims = PAGE_DIMENSIONS[page.orientation] || PAGE_DIMENSIONS.portrait;
  pageCanvas.width = dims.width;
  pageCanvas.height = dims.height;
  pageCanvas.className = `page-canvas paper-${paperStyle}`;
  if (currentTool === 'eraser') {
    pageCanvas.classList.add('eraser-cursor');
  }
  pageCanvas.dataset.pageIndex = String(index);

  const pageCtx = pageCanvas.getContext('2d');

  const footer = document.createElement('div');
  footer.className = 'page-footer';
  footer.textContent = `Page ${index + 1}`;

  sheet.appendChild(pageCanvas);
  sheet.appendChild(footer);

  attachCanvasPointerListeners(pageCanvas);

  return {
    sheet,
    canvas: pageCanvas,
    ctx: pageCtx,
    footer
  };
}

function syncPageDomIndices() {
  pageCanvases.forEach((entry, index) => {
    entry.sheet.dataset.pageIndex = String(index);
    entry.canvas.dataset.pageIndex = String(index);
    entry.sheet.classList.toggle('active-page', index === currentPageIndex);
    entry.footer.textContent = `Page ${index + 1}`;
  });
}

function renderAllPages() {
  if (!pagesStack) return;

  pagesStack.innerHTML = '';
  pageCanvases = [];

  pages.forEach((page, index) => {
    const entry = createPageDomEntry(page, index);
    pagesStack.appendChild(entry.sheet);
    pageCanvases.push(entry);
    replayPageStrokes(index);
  });

  updatePageControls();
}

function scrollToPage(index, smooth = true) {
  if (index < 0 || index >= pages.length) return;

  setActivePage(index);
  const entry = pageCanvases[index];
  if (entry && entry.sheet) {
    if (smooth) {
      ignoreScrollUntil = performance.now() + 600;
    }
    entry.sheet.scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
      block: 'start'
    });
  }
}

function addPage() {
  const currentOrientation = pages[currentPageIndex]?.orientation || 'portrait';
  const newPage = createPage(currentOrientation);
  pages.push(newPage);
  currentPageIndex = pages.length - 1;
  emitSocketEvent('page:add', {
    pageId: newPage.id,
    orientation: newPage.orientation,
    index: currentPageIndex
  });
  renderAllPages();
  scrollToPage(currentPageIndex, true);
}

function deletePage() {
  if (pages.length <= 1) {
    pages[0].strokes = [];
    pruneUndoStackForPage(pages[0].id);
    replayPageStrokes(0);
    updatePageControls();
    emitSocketEvent('clear', { pageId: pages[0].id });
    return;
  }

  const deletedPage = pages[currentPageIndex];
  pages.splice(currentPageIndex, 1);
  currentPageIndex = Math.min(currentPageIndex, pages.length - 1);
  if (deletedPage) {
    pruneUndoStackForPage(deletedPage.id);
    emitSocketEvent('page:delete', {
      pageId: deletedPage.id
    });
  }
  renderAllPages();
  scrollToPage(currentPageIndex, false);
}

function toggleOrientation() {
  const currentPage = pages[currentPageIndex];
  if (!currentPage) return;

  currentPage.orientation = currentPage.orientation === 'portrait' ? 'landscape' : 'portrait';
  emitSocketEvent('page:orientation', {
    pageId: currentPage.id,
    orientation: currentPage.orientation
  });
  replayPageStrokes(currentPageIndex);
  updatePageControls();
}

function handleViewportScroll() {
  // Throttle scroll work to at most once per animation frame (~60fps) to avoid layout thrashing.
  if (scrollRafId !== null) return;

  scrollRafId = requestAnimationFrame(() => {
    scrollRafId = null;

    // Skip scroll-spy updates while actively drawing or during programmatic smooth-scroll animations.
    if (isDrawing || performance.now() < ignoreScrollUntil) return;
    if (!pagesViewport || pageCanvases.length === 0) return;

    const viewportRect = pagesViewport.getBoundingClientRect();
    const viewportCenterY = viewportRect.top + viewportRect.height / 2;

    let closestIndex = currentPageIndex;
    let closestDistance = Infinity;

    for (let i = 0; i < pageCanvases.length; i++) {
      const sheetRect = pageCanvases[i].sheet.getBoundingClientRect();
      const sheetCenterY = sheetRect.top + sheetRect.height / 2;
      const distance = Math.abs(sheetCenterY - viewportCenterY);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = i;
      }
    }

    if (closestIndex !== currentPageIndex) {
      setActivePage(closestIndex);
    }
  });
}

// 7. Pointer Event Handlers (Handles Mouse, Pen, and Touch)
function startDrawing(e, pageIndex, pageCanvas) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  setActivePage(pageIndex);

  isDrawing = true;
  drawingPageIndex = pageIndex;
  activePointerId = e.pointerId;
  activeStrokeId = generateStrokeId();

  // Lock this pointer to the canvas so fast drags outside the sheet edge still fire pointerup.
  try {
    pageCanvas.setPointerCapture(e.pointerId);
  } catch (_) {
    // Ignore if pointer capture is unsupported or pointer is no longer active
  }

  if (currentTool === 'eraser') {
    updateEraserCursorRing(e, pageCanvas);
  }

  const { x, y } = getCanvasCoordinates(e, pageCanvas);
  lastX = x;
  lastY = y;

  const page = pages[drawingPageIndex];
  const isEraser = currentTool === 'eraser';
  recordAndDrawSegment(drawingPageIndex, lastX, lastY, x, y, currentColor, currentSize, isEraser, activeStrokeId);

  if (page) {
    undoStack.push({ pageId: page.id, strokeId: activeStrokeId });
    if (undoStack.length > MAX_UNDO_HISTORY) {
      undoStack.shift();
    }
    updateUndoButton();
  }
}

function draw(e, pageIndex, pageCanvas) {
  if (!isDrawing || e.pointerId !== activePointerId || pageIndex !== drawingPageIndex) return;

  const { x, y } = getCanvasCoordinates(e, pageCanvas);
  const isEraser = currentTool === 'eraser';

  recordAndDrawSegment(drawingPageIndex, lastX, lastY, x, y, currentColor, currentSize, isEraser, activeStrokeId);

  lastX = x;
  lastY = y;
}

function stopDrawing(e, pageCanvas) {
  if (!isDrawing) return;
  if (e && activePointerId !== null && e.pointerId !== activePointerId) return;

  isDrawing = false;
  activeStrokeId = null;

  if (e && e.pointerId !== undefined && pageCanvas) {
    try {
      if (pageCanvas.hasPointerCapture(e.pointerId)) {
        pageCanvas.releasePointerCapture(e.pointerId);
      }
    } catch (_) {
      // Ignore release errors if capture was already dropped
    }
  }

  if (e && e.pointerType === 'touch') {
    hideEraserCursorRing();
  }

  activePointerId = null;
}

// 8. Save, Open, Multi-Page PDF Export & Clear Actions
function saveNotesToJson() {
  const payload = {
    version: 1,
    paperStyle,
    currentPageIndex,
    pages
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'whiteboard-notes.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function sanitizePagesPayload(rawPages) {
  return rawPages.map((page) => ({
    id: typeof page?.id === 'string' && page.id ? page.id : generatePageId(),
    orientation: page?.orientation === 'landscape' ? 'landscape' : 'portrait',
    strokes: Array.isArray(page?.strokes)
      ? page.strokes
          .filter(
            (s) =>
              s &&
              typeof s.x0 === 'number' &&
              typeof s.y0 === 'number' &&
              typeof s.x1 === 'number' &&
              typeof s.y1 === 'number' &&
              typeof s.size === 'number'
          )
          .map((s) => ({
            ...(typeof s.strokeId === 'string' && s.strokeId ? { strokeId: s.strokeId } : {}),
            x0: s.x0,
            y0: s.y0,
            x1: s.x1,
            y1: s.y1,
            color: typeof s.color === 'string' ? s.color : '#1e293b',
            size: s.size,
            isEraser: Boolean(s.isEraser)
          }))
      : []
  }));
}

function handleOpenFile(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);

      if (
        !data ||
        typeof data !== 'object' ||
        !Array.isArray(data.pages) ||
        data.pages.length === 0 ||
        !data.pages.every((page) => page && Array.isArray(page.strokes))
      ) {
        throw new Error('Invalid notebook format');
      }

      pages = sanitizePagesPayload(data.pages);

      const targetIndex = Number.isInteger(data.currentPageIndex) ? data.currentPageIndex : 0;
      currentPageIndex = Math.max(0, Math.min(targetIndex, pages.length - 1));

      paperStyle = VALID_PAPER_STYLES.includes(data.paperStyle) ? data.paperStyle : 'blank';
      if (paperStyleSelect) {
        paperStyleSelect.value = paperStyle;
      }

      isDrawing = false;
      activePointerId = null;
      activeStrokeId = null;
      clearUndoStack();
      renderAllPages();
      scrollToPage(currentPageIndex, false);
    } catch (_) {
      alert('Unable to open file. Please choose a valid whiteboard-notes.json file.');
    }
  };

  reader.onerror = () => {
    alert('Failed to read the selected file.');
  };

  reader.readAsText(file);
}

function drawPaperPattern(targetCtx, width, height, style) {
  targetCtx.fillStyle = '#ffffff';
  targetCtx.fillRect(0, 0, width, height);

  if (style === 'dots') {
    targetCtx.fillStyle = '#cbd5e1';
    for (let y = 24; y < height; y += 24) {
      for (let x = 24; x < width; x += 24) {
        targetCtx.beginPath();
        targetCtx.arc(x, y, 1.25, 0, Math.PI * 2);
        targetCtx.fill();
      }
    }
  } else if (style === 'ruled') {
    targetCtx.fillStyle = '#e2e8f0';
    for (let y = 31; y < height; y += 32) {
      targetCtx.fillRect(0, y, width, 1);
    }
  }
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Zero-dependency pure-JS PDF 1.4 generator exporting all pages into whiteboard-notes.pdf.
function exportAllPagesAsPdf() {
  if (pageCanvases.length === 0) return;

  const encoder = new TextEncoder();
  const chunks = [];
  let byteLength = 0; // Running byte cursor used to record exact xref offsets for each PDF object.

  function pushBytes(bytes) {
    chunks.push(bytes);
    byteLength += bytes.length;
  }

  function pushAscii(str) {
    pushBytes(encoder.encode(str));
  }

  // Render each page with white background + paper pattern + ink into JPEG bytes.
  // PDF uses points (72 pt/in) while HTML5 canvas uses CSS pixels (96 px/in), hence the 72/96 = 0.75 scale.
  const renderedPages = pageCanvases.map(({ canvas: pageCanvas }) => {
    const pxW = pageCanvas.width;
    const pxH = pageCanvas.height;

    const offscreen = document.createElement('canvas');
    offscreen.width = pxW;
    offscreen.height = pxH;

    const offCtx = offscreen.getContext('2d');
    drawPaperPattern(offCtx, pxW, pxH, paperStyle);
    offCtx.drawImage(pageCanvas, 0, 0);

    const jpegBytes = dataUrlToUint8Array(offscreen.toDataURL('image/jpeg', 0.92));
    const ptW = +(pxW * 0.75).toFixed(2);
    const ptH = +(pxH * 0.75).toFixed(2);

    return { pxW, pxH, ptW, ptH, jpegBytes };
  });

  // PDF 1.4 Header + 4-byte high-bit binary comment marker (signals binary content to transfer tools).
  pushAscii('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object ID layout: 1 = Catalog, 2 = Pages tree, then 3 consecutive objects per page (Page, Content, Image).
  const pageCount = renderedPages.length;
  const totalObjects = 3 + pageCount * 3;
  const offsets = new Array(totalObjects);
  const kidRefs = renderedPages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');

  // Object 1: Catalog (root entry point of the PDF object graph)
  offsets[1] = byteLength;
  pushAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages Tree (lists every page object ID in order)
  offsets[2] = byteLength;
  pushAscii(`2 0 obj\n<< /Type /Pages /Kids [${kidRefs}] /Count ${pageCount} >>\nendobj\n`);

  // Objects 3..N: Page, Content Stream, Image XObject per page
  renderedPages.forEach((p, i) => {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;

    offsets[pageObjId] = byteLength;
    pushAscii(
      `${pageObjId} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.ptW} ${p.ptH}] ` +
      `/Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\n` +
      `endobj\n`
    );

    // PDF content stream: save graphics state (q), scale unit square to page points (cm), draw /Im0 (Do), restore (Q).
    const contentStream = `q\n${p.ptW} 0 0 ${p.ptH} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[contentObjId] = byteLength;
    pushAscii(`${contentObjId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushAscii('endstream\nendobj\n');

    // Embed raw JPEG bytes directly using /DCTDecode so no external compression library is needed.
    offsets[imageObjId] = byteLength;
    pushAscii(
      `${imageObjId} 0 obj\n` +
      `<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\n` +
      `stream\n`
    );
    pushBytes(p.jpegBytes);
    pushAscii('\nendstream\nendobj\n');
  });

  // Cross-reference table: fixed-width 20-byte entries enabling O(1) random access to any object.
  const xrefOffset = byteLength;
  pushAscii(`xref\n0 ${totalObjects}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let objId = 1; objId < totalObjects; objId++) {
    const paddedOffset = String(offsets[objId]).padStart(10, '0');
    pushAscii(`${paddedOffset} 00000 n \n`);
  }

  // Trailer
  pushAscii(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`
  );

  const pdfBlob = new Blob(chunks, { type: 'application/pdf' });
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'whiteboard-notes.pdf';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function clearCurrentPage() {
  const page = pages[currentPageIndex];
  const entry = pageCanvases[currentPageIndex];
  if (!page || !entry) return;

  page.strokes = [];
  pruneUndoStackForPage(page.id);
  entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
  emitSocketEvent('clear', { pageId: page.id });
}

function resetNotebookToBlankPage() {
  pages = [createPage('portrait', 'page-1')];
  currentPageIndex = 0;
  isDrawing = false;
  activePointerId = null;
  activeStrokeId = null;
  clearUndoStack();
  renderAllPages();
}

function clearAllPages() {
  const hasContent = pages.length > 1 || pages.some((p) => p.strokes.length > 0);
  if (hasContent && !confirm('Clear all pages for everyone in this room?')) {
    return;
  }

  resetNotebookToBlankPage();
  emitSocketEvent('clear', { all: true });
}

// 8b. Phase 3–6: WebSocket Connection, Rooms & Environment Switching
const LOCAL_SERVER_URL = 'http://localhost:3000';
const DEFAULT_RENDER_URL = 'https://collaborative-notes-board.onrender.com';
const DEFAULT_ROOM_ID = 'main';
const STORAGE_KEYS = {
  serverTarget: 'whiteboard.serverTarget',
  renderUrl: 'whiteboard.renderUrl'
};

let socket = null;
let serverTarget = 'local';
let renderServerUrl = DEFAULT_RENDER_URL;
let currentRoomId = DEFAULT_ROOM_ID;
let connectedClientsCount = 0;

function sanitizeRoomId(rawRoom) {
  if (typeof rawRoom !== 'string') return DEFAULT_ROOM_ID;
  const cleaned = rawRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return cleaned || DEFAULT_ROOM_ID;
}

function readInitialRoomFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    return sanitizeRoomId(params.get('room'));
  } catch {
    return DEFAULT_ROOM_ID;
  }
}

function syncRoomUrlParam(roomId) {
  try {
    const url = new URL(window.location.href);
    if (roomId === DEFAULT_ROOM_ID) {
      url.searchParams.delete('room');
    } else {
      url.searchParams.set('room', roomId);
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions on restricted contexts.
  }
}

function updateRoomUi() {
  if (roomCodeInput) {
    roomCodeInput.value = currentRoomId;
  }
  if (roomStatusHint) {
    roomStatusHint.textContent = `Active room: ${currentRoomId}`;
  }
}

function readStorage(key, fallback = '') {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy-mode errors; app still works in memory.
  }
}

function normalizeServerUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

function getEndpointUrl(target) {
  return target === 'render' ? renderServerUrl : LOCAL_SERVER_URL;
}

function setConnectionUiState(state, label, tooltip) {
  if (connectionStatusBadge) {
    connectionStatusBadge.classList.remove('status-connected', 'status-connecting', 'status-disconnected');
    connectionStatusBadge.classList.add(`status-${state}`);
    connectionStatusBadge.title = tooltip || label;
  }
  if (connectionStatusText) {
    connectionStatusText.textContent = label;
  }
}

function renderConnectedStatus(endpointUrl, socketId) {
  const countSuffix = connectedClientsCount > 0 ? ` (${connectedClientsCount})` : '';
  const clientsInfo = connectedClientsCount > 0 ? ` | Active clients: ${connectedClientsCount}` : '';
  setConnectionUiState(
    'connected',
    `Live${countSuffix}`,
    `Connected to ${endpointUrl} | Room: ${currentRoomId} | Socket ID: ${socketId}${clientsInfo}`
  );
}

function setServerPopoverOpen(isOpen) {
  if (!serverPopover || !serverSettingsBtn) return;

  serverPopover.hidden = !isOpen;
  serverSettingsBtn.setAttribute('aria-expanded', String(isOpen));

  if (isOpen) {
    updateRoomUi();
    if (renderUrlInput) {
      renderUrlInput.value = renderServerUrl;
      renderUrlInput.focus();
    }
  }
}

function disconnectActiveSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
  connectedClientsCount = 0;
}

function emitSocketEvent(eventName, payload) {
  if (!socket || !socket.connected) return false;
  socket.emit(eventName, payload);
  return true;
}

// Phase 5: Apply incoming remote strokes and page updates without re-emitting
function applyRemotePageAdd(data) {
  if (!data || typeof data.pageId !== 'string' || !data.pageId) return;
  if (pages.some((p) => p.id === data.pageId)) return;

  const insertIndex = Number.isInteger(data.index)
    ? Math.min(Math.max(data.index, 0), pages.length)
    : pages.length;

  const newPage = createPage(data.orientation, data.pageId);
  pages.splice(insertIndex, 0, newPage);

  if (pagesStack) {
    const entry = createPageDomEntry(newPage, insertIndex);
    const referenceSheet = pageCanvases[insertIndex]?.sheet || null;
    pagesStack.insertBefore(entry.sheet, referenceSheet);
    pageCanvases.splice(insertIndex, 0, entry);
  }

  // Shift local page indices if a collaborator inserts a page at or before our current position.
  if (insertIndex <= currentPageIndex) {
    currentPageIndex += 1;
  }
  if (isDrawing && insertIndex <= drawingPageIndex) {
    drawingPageIndex += 1;
  }

  syncPageDomIndices();
  updatePageControls();
}

function applyRemotePageDelete(data) {
  if (!data || typeof data.pageId !== 'string' || !data.pageId) return;
  const targetIndex = pages.findIndex((p) => p.id === data.pageId);
  if (targetIndex === -1) return;

  if (pages.length <= 1) {
    pages[0].strokes = [];
    pruneUndoStackForPage(pages[0].id);
    replayPageStrokes(0);
    updatePageControls();
    return;
  }

  pruneUndoStackForPage(data.pageId);
  const removedEntry = pageCanvases[targetIndex];
  if (removedEntry?.sheet) {
    removedEntry.sheet.remove();
  }

  pages.splice(targetIndex, 1);
  pageCanvases.splice(targetIndex, 1);

  if (targetIndex < currentPageIndex) {
    currentPageIndex -= 1;
  } else {
    currentPageIndex = Math.min(currentPageIndex, pages.length - 1);
  }

  if (isDrawing) {
    if (targetIndex === drawingPageIndex) {
      isDrawing = false;
      activePointerId = null;
    } else if (targetIndex < drawingPageIndex) {
      drawingPageIndex -= 1;
    }
  }

  syncPageDomIndices();
  updatePageControls();
}

function applyRemotePageOrientation(data) {
  if (!data || typeof data.pageId !== 'string' || !data.pageId) return;
  const targetIndex = pages.findIndex((p) => p.id === data.pageId);
  if (targetIndex === -1) return;

  pages[targetIndex].orientation = data.orientation === 'landscape' ? 'landscape' : 'portrait';
  replayPageStrokes(targetIndex);
  updatePageControls();
}

function applyRemoteDrawSegment(segment) {
  if (
    !segment ||
    typeof segment.pageId !== 'string' ||
    !segment.pageId ||
    typeof segment.x0 !== 'number' ||
    typeof segment.y0 !== 'number' ||
    typeof segment.x1 !== 'number' ||
    typeof segment.y1 !== 'number' ||
    typeof segment.size !== 'number'
  ) {
    return;
  }

  let pageIndex = pages.findIndex((p) => p.id === segment.pageId);
  if (pageIndex === -1) {
    applyRemotePageAdd({ pageId: segment.pageId, orientation: 'portrait' });
    pageIndex = pages.findIndex((p) => p.id === segment.pageId);
  }

  const page = pages[pageIndex];
  const entry = pageCanvases[pageIndex];
  if (!page || !entry) return;

  const color = typeof segment.color === 'string' ? segment.color : '#1e293b';
  const isEraser = Boolean(segment.isEraser);

  drawLine(segment.x0, segment.y0, segment.x1, segment.y1, color, segment.size, isEraser, entry.ctx);

  page.strokes.push({
    ...(typeof segment.strokeId === 'string' && segment.strokeId ? { strokeId: segment.strokeId } : {}),
    x0: segment.x0,
    y0: segment.y0,
    x1: segment.x1,
    y1: segment.y1,
    color,
    size: segment.size,
    isEraser
  });
}

function applyRemoteDrawUndo(data) {
  if (!data || typeof data.pageId !== 'string' || typeof data.strokeId !== 'string') return;
  removeStrokeSegments(data.pageId, data.strokeId);
}

function applyRemoteClear(data) {
  if (!data || typeof data !== 'object') return;

  if (data.all === true) {
    resetNotebookToBlankPage();
    return;
  }

  if (typeof data.pageId !== 'string' || !data.pageId) return;
  const targetIndex = pages.findIndex((p) => p.id === data.pageId);
  if (targetIndex === -1) return;

  const page = pages[targetIndex];
  const entry = pageCanvases[targetIndex];
  if (!page || !entry) return;

  page.strokes = [];
  pruneUndoStackForPage(data.pageId);
  entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
}

function applyBoardSync(payload) {
  if (!payload || !Array.isArray(payload.pages) || payload.pages.length === 0) return;

  pages = sanitizePagesPayload(payload.pages);
  currentPageIndex = 0;
  isDrawing = false;
  activePointerId = null;
  activeStrokeId = null;
  clearUndoStack();
  renderAllPages();
}

function connectToServer(target = serverTarget) {
  serverTarget = target === 'render' ? 'render' : 'local';
  writeStorage(STORAGE_KEYS.serverTarget, serverTarget);

  if (serverTargetSelect && serverTargetSelect.value !== serverTarget) {
    serverTargetSelect.value = serverTarget;
  }

  disconnectActiveSocket();

  if (typeof io !== 'function') {
    console.warn('[Socket.io] Client library not loaded; running in local-only mode.');
    setConnectionUiState('disconnected', 'Offline', 'Socket.io client failed to load. Local drawing still works.');
    return;
  }

  const endpointUrl = getEndpointUrl(serverTarget);
  if (!endpointUrl) {
    setConnectionUiState('disconnected', 'Needs URL', 'Set your Render server URL via the gear icon to connect.');
    setServerPopoverOpen(true);
    return;
  }

  setConnectionUiState(
    'connecting',
    serverTarget === 'render' ? 'Waking...' : 'Connecting...',
    `Connecting to ${endpointUrl}`
  );

  // Use WebSocket first with polling fallback and 20s timeout for Render free-tier cold starts.
  socket = io(endpointUrl, {
    query: { room: currentRoomId },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
    timeout: 20000
  });

  // Capture this specific socket instance so late events from a replaced/disconnected socket are ignored.
  const activeSocket = socket;

  activeSocket.on('connect', () => {
    if (socket !== activeSocket) return;
    console.log(`[Socket.io] Connected to ${endpointUrl} (socketId=${activeSocket.id})`);
    renderConnectedStatus(endpointUrl, activeSocket.id);
  });

  activeSocket.on('server:welcome', (payload) => {
    if (socket !== activeSocket) return;
    console.log('[Socket.io] Server welcome:', payload);
    if (typeof payload?.connectedClients === 'number') {
      connectedClientsCount = payload.connectedClients;
      renderConnectedStatus(endpointUrl, activeSocket.id);
    }
  });

  activeSocket.on('board:sync', (payload) => {
    if (socket !== activeSocket) return;
    applyBoardSync(payload);
  });

  activeSocket.on('server:clients', (payload) => {
    if (socket !== activeSocket || !activeSocket.connected) return;
    if (typeof payload?.count === 'number') {
      connectedClientsCount = payload.count;
      renderConnectedStatus(endpointUrl, activeSocket.id);
    }
  });

  // Phase 5: Receive broadcast stroke & page events from other connected clients
  activeSocket.on('draw:segment', (segment) => {
    if (socket !== activeSocket) return;
    applyRemoteDrawSegment(segment);
  });

  activeSocket.on('draw:undo', (data) => {
    if (socket !== activeSocket) return;
    applyRemoteDrawUndo(data);
  });

  activeSocket.on('page:add', (data) => {
    if (socket !== activeSocket) return;
    applyRemotePageAdd(data);
  });

  activeSocket.on('page:delete', (data) => {
    if (socket !== activeSocket) return;
    applyRemotePageDelete(data);
  });

  activeSocket.on('page:orientation', (data) => {
    if (socket !== activeSocket) return;
    applyRemotePageOrientation(data);
  });

  // Phase 6: Receive global clear events (single page or full board)
  activeSocket.on('clear', (data) => {
    if (socket !== activeSocket) return;
    applyRemoteClear(data);
  });

  activeSocket.io.on('reconnect_attempt', (attempt) => {
    if (socket !== activeSocket) return;
    console.log(`[Socket.io] Reconnect attempt ${attempt} -> ${endpointUrl}`);
    setConnectionUiState(
      'connecting',
      serverTarget === 'render' ? `Waking (${attempt})...` : `Retry (${attempt})...`,
      `Retrying connection to ${endpointUrl} (attempt ${attempt})`
    );
  });

  activeSocket.io.on('reconnect_failed', () => {
    if (socket !== activeSocket) return;
    setConnectionUiState(
      'disconnected',
      'Offline',
      `Could not reach ${endpointUrl}. Click to retry.`
    );
  });

  activeSocket.on('connect_error', (err) => {
    if (socket !== activeSocket) return;
    console.warn(`[Socket.io] Connection error (${endpointUrl}):`, err.message);
    if (!activeSocket.active) {
      setConnectionUiState(
        'disconnected',
        'Offline',
        `Could not reach ${endpointUrl} (${err.message}). Click to retry.`
      );
    }
  });

  activeSocket.on('disconnect', (reason) => {
    if (socket !== activeSocket) return;
    connectedClientsCount = 0;
    console.log(`[Socket.io] Disconnected from ${endpointUrl}: ${reason}`);
    setConnectionUiState(
      'disconnected',
      'Offline',
      `Disconnected (${reason}). Click to reconnect to ${endpointUrl}.`
    );
  });
}

function initWebSocketConnection() {
  currentRoomId = readInitialRoomFromUrl();
  updateRoomUi();

  const savedRenderUrl = normalizeServerUrl(readStorage(STORAGE_KEYS.renderUrl, DEFAULT_RENDER_URL));
  renderServerUrl = savedRenderUrl || normalizeServerUrl(DEFAULT_RENDER_URL);

  const isLocalHost = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
  const fallbackTarget = !isLocalHost && renderServerUrl ? 'render' : 'local';
  const savedTarget = readStorage(STORAGE_KEYS.serverTarget, fallbackTarget);
  serverTarget = savedTarget === 'render' ? 'render' : 'local';

  if (serverTargetSelect) {
    serverTargetSelect.value = serverTarget;
  }
  if (renderUrlInput) {
    renderUrlInput.value = renderServerUrl;
  }

  connectToServer(serverTarget);
}

// 9. Event Listeners
if (pagesViewport) {
  pagesViewport.addEventListener('scroll', () => {
    if (!isDrawing) {
      hideEraserCursorRing();
    }
    handleViewportScroll();
  }, { passive: true });
  pagesViewport.addEventListener('scrollend', () => {
    ignoreScrollUntil = 0;
  });
}

if (penToolBtn) {
  penToolBtn.addEventListener('click', () => setTool('pen'));
}
if (eraserToolBtn) {
  eraserToolBtn.addEventListener('click', () => setTool('eraser'));
}
if (undoBtn) {
  undoBtn.addEventListener('click', undoLastLocalAction);
}

if (colorPicker) {
  colorPicker.addEventListener('input', (e) => {
    currentColor = e.target.value;
    syncColorButtons(currentColor);
    if (currentTool === 'eraser') {
      setTool('pen');
    } else {
      updateBrushPreview();
    }
  });
}

colorButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const color = btn.getAttribute('data-color');
    if (!color) return;

    currentColor = color;
    if (colorPicker) {
      colorPicker.value = currentColor;
    }
    syncColorButtons(currentColor);

    if (currentTool === 'eraser') {
      setTool('pen');
    } else {
      updateBrushPreview();
    }
  });
});

if (brushSizeSlider) {
  brushSizeSlider.addEventListener('input', (e) => {
    currentSize = parseInt(e.target.value, 10);
    toolSizes[currentTool] = currentSize;
    updateBrushPreview();
  });
}

if (paperStyleSelect) {
  paperStyleSelect.addEventListener('change', (e) => {
    applyPaperStyle(e.target.value);
  });
}

if (prevPageBtn) {
  prevPageBtn.addEventListener('click', () => {
    if (currentPageIndex > 0) {
      scrollToPage(currentPageIndex - 1, true);
    }
  });
}
if (nextPageBtn) {
  nextPageBtn.addEventListener('click', () => {
    if (currentPageIndex < pages.length - 1) {
      scrollToPage(currentPageIndex + 1, true);
    }
  });
}
if (addPageBtn) {
  addPageBtn.addEventListener('click', addPage);
}
if (deletePageBtn) {
  deletePageBtn.addEventListener('click', deletePage);
}
if (orientationBtn) {
  orientationBtn.addEventListener('click', toggleOrientation);
}

if (saveBtn) {
  saveBtn.addEventListener('click', saveNotesToJson);
}
if (openBtn && openFileInput) {
  openBtn.addEventListener('click', () => {
    openFileInput.value = '';
    openFileInput.click();
  });
  openFileInput.addEventListener('change', handleOpenFile);
}
if (exportPdfBtn) {
  exportPdfBtn.addEventListener('click', exportAllPagesAsPdf);
}
if (clearBtn) {
  clearBtn.addEventListener('click', clearCurrentPage);
}
if (clearBoardBtn) {
  clearBoardBtn.addEventListener('click', clearAllPages);
}

if (roomForm) {
  roomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nextRoom = sanitizeRoomId(roomCodeInput ? roomCodeInput.value : '');
    currentRoomId = nextRoom;
    syncRoomUrlParam(currentRoomId);
    updateRoomUi();
    setServerPopoverOpen(false);
    connectToServer(serverTarget);
  });
}

if (copyRoomLinkBtn) {
  copyRoomLinkBtn.addEventListener('click', async () => {
    const shareUrl = new URL(window.location.href);
    if (currentRoomId === DEFAULT_ROOM_ID) {
      shareUrl.searchParams.delete('room');
    } else {
      shareUrl.searchParams.set('room', currentRoomId);
    }

    try {
      await navigator.clipboard.writeText(shareUrl.toString());
      if (roomStatusHint) {
        roomStatusHint.textContent = `Copied invite link for room "${currentRoomId}"`;
      }
    } catch {
      if (roomStatusHint) {
        roomStatusHint.textContent = `Share URL: ${shareUrl.toString()}`;
      }
    }
  });
}

if (serverTargetSelect) {
  serverTargetSelect.addEventListener('change', (e) => {
    setServerPopoverOpen(false);
    connectToServer(e.target.value);
  });
}

if (connectionStatusBadge) {
  connectionStatusBadge.addEventListener('click', () => {
    if (socket && socket.connected) {
      // Re-verify or open Render URL config if desired; when offline/connecting, retry immediately.
      return;
    }
    connectToServer(serverTarget);
  });
}

if (serverSettingsBtn) {
  serverSettingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isCurrentlyHidden = serverPopover ? serverPopover.hidden : true;
    setServerPopoverOpen(isCurrentlyHidden);
  });
}

if (renderUrlForm) {
  renderUrlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const normalized = normalizeServerUrl(renderUrlInput ? renderUrlInput.value : '');
    if (!normalized) {
      if (serverUrlHint) {
        serverUrlHint.textContent = 'Enter a valid http:// or https:// URL (e.g., https://your-service.onrender.com).';
      }
      return;
    }

    renderServerUrl = normalized;
    writeStorage(STORAGE_KEYS.renderUrl, renderServerUrl);
    if (serverUrlHint) {
      serverUrlHint.textContent = 'Free-tier Render services may take 30–50s to wake from sleep.';
    }
    setServerPopoverOpen(false);
    connectToServer('render');
  });
}

document.addEventListener('click', (e) => {
  if (!serverPopover || serverPopover.hidden) return;
  if (serverPopover.contains(e.target) || serverSettingsBtn?.contains(e.target)) return;
  setServerPopoverOpen(false);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && serverPopover && !serverPopover.hidden) {
    setServerPopoverOpen(false);
    return;
  }

  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
    const tagName = document.activeElement?.tagName;
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return;
    e.preventDefault();
    undoLastLocalAction();
  }
});

// 10. Initialize App State
renderAllPages();
setTool('pen');
applyPaperStyle(paperStyle);
syncColorButtons(currentColor);
updateBrushPreview();
updateUndoButton();
initWebSocketConnection();
