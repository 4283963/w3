const state = {
  image1: null,
  image2: null,
  serverPort: null,
  isAnalyzing: false,
  isPinned: false,
  currentTaskId: null,
  progressPolling: null,
  centerOfMass: null,
  boundingBox: null,
};

const elements = {
  btnPin: document.getElementById('btn-pin'),
  btnMinimize: document.getElementById('btn-minimize'),
  btnClose: document.getElementById('btn-close'),
  slot1: document.getElementById('slot-1'),
  slot2: document.getElementById('slot-2'),
  preview1: document.querySelector('.slot-preview[data-slot="1"]'),
  preview2: document.querySelector('.slot-preview[data-slot="2"]'),
  btnSelect1: document.querySelector('.btn-select[data-slot="1"]'),
  btnSelect2: document.querySelector('.btn-select[data-slot="2"]'),
  overlayBase: document.getElementById('overlay-base'),
  opacity: document.getElementById('opacity'),
  opacityValue: document.getElementById('opacity-value'),
  viewMode: document.getElementById('view-mode'),
  btnAnalyze: document.getElementById('btn-analyze'),
  displayPlaceholder: document.getElementById('display-placeholder'),
  displayContent: document.getElementById('display-content'),
  baseImage: document.getElementById('base-image'),
  overlayImage: document.getElementById('overlay-image'),
  statsBar: document.getElementById('stats-bar'),
  progressOverlay: null,
  centerOverlay: null,
};

async function init() {
  state.serverPort = await window.api.getServerPort();
  createProgressOverlay();
  createCenterOverlay();
  bindEvents();
}

function createProgressOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'progress-overlay';
  overlay.id = 'progress-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.7);
    display: none;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  `;
  overlay.innerHTML = `
    <div class="progress-container" style="
      background: rgba(40, 40, 48, 0.95);
      border-radius: 12px;
      padding: 24px 32px;
      min-width: 280px;
      text-align: center;
    ">
      <div class="progress-title" style="
        font-size: 14px;
        color: #e8e8e8;
        margin-bottom: 16px;
        font-weight: 500;
      ">分析进度</div>
      <div class="progress-bar" style="
        width: 100%;
        height: 8px;
        background: rgba(255, 255, 255, 0.1);
        border-radius: 4px;
        overflow: hidden;
        margin-bottom: 12px;
      ">
        <div class="progress-fill" id="progress-fill" style="
          height: 100%;
          background: linear-gradient(90deg, #64b4ff, #5090ff);
          border-radius: 4px;
          width: 0%;
          transition: width 0.3s ease;
        "></div>
      </div>
      <div class="progress-text" id="progress-text" style="
        font-size: 12px;
        color: #8a8a92;
      ">准备中...</div>
    </div>
  `;
  document.body.appendChild(overlay);
  elements.progressOverlay = overlay;
}

function createCenterOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'center-overlay';
  overlay.id = 'center-overlay';
  overlay.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    pointer-events: none;
    display: none;
    z-index: 10;
  `;
  overlay.innerHTML = `
    <svg class="center-svg" id="center-svg" style="
      width: 100%;
      height: 100%;
      position: absolute;
      top: 0;
      left: 0;
    ">
      <line id="center-line-h" class="center-line center-line-h" />
      <line id="center-line-v" class="center-line center-line-v" />
      <circle id="center-dot-1" class="center-dot center-dot-1" r="6" />
      <circle id="center-dot-2" class="center-dot center-dot-2" r="6" />
      <line id="offset-line" class="offset-line" />
      <polygon id="offset-arrow" class="offset-arrow" />
      <text id="offset-label" class="offset-label"></text>
    </svg>
  `;

  const imageStack = document.getElementById('image-stack');
  if (imageStack) {
    imageStack.appendChild(overlay);
  }
  elements.centerOverlay = overlay;
}

function bindEvents() {
  elements.btnPin.addEventListener('click', togglePin);
  elements.btnMinimize.addEventListener('click', () => window.api.minimizeWindow());
  elements.btnClose.addEventListener('click', () => window.api.closeWindow());

  elements.preview1.addEventListener('click', () => selectImage(1));
  elements.preview2.addEventListener('click', () => selectImage(2));
  elements.btnSelect1.addEventListener('click', () => selectImage(1));
  elements.btnSelect2.addEventListener('click', () => selectImage(2));

  elements.opacity.addEventListener('input', (e) => {
    elements.opacityValue.textContent = `${Math.round(e.target.value * 100)}%`;
    if (state.overlayPath) {
      updateOverlayOpacity(e.target.value);
    }
  });

  elements.viewMode.addEventListener('change', updateViewMode);
  elements.overlayBase.addEventListener('change', () => {
    if (state.overlayPath) {
      reanalyze();
    }
  });

  elements.btnAnalyze.addEventListener('click', analyze);
}

async function selectImage(slot) {
  const imagePath = await window.api.selectImage();
  if (!imagePath) return;

  if (slot === 1) {
    state.image1 = imagePath;
    updatePreview(elements.preview1, imagePath);
  } else {
    state.image2 = imagePath;
    updatePreview(elements.preview2, imagePath);
  }

  updateAnalyzeButton();
}

function updatePreview(previewEl, imagePath) {
  previewEl.classList.add('has-image');
  previewEl.innerHTML = '';

  const img = document.createElement('img');
  img.src = `http://localhost:${state.serverPort}/api/image?path=${encodeURIComponent(imagePath)}`;
  previewEl.appendChild(img);
}

function updateAnalyzeButton() {
  elements.btnAnalyze.disabled = !(state.image1 && state.image2) || state.isAnalyzing;
}

function updateOverlayOpacity(opacity) {
  if (state.overlayPath) {
    elements.overlayImage.style.opacity = opacity;
  }
}

function updateViewMode() {
  const mode = elements.viewMode.value;
  elements.overlayImage.style.display = 'block';
  elements.baseImage.style.display = 'block';

  const overlayOnly = document.getElementById('overlay-only');

  switch (mode) {
    case 'overlay':
      elements.overlayImage.style.mixBlendMode = 'multiply';
      elements.overlayImage.style.position = 'absolute';
      elements.overlayImage.style.left = '50%';
      elements.overlayImage.style.top = '50%';
      elements.overlayImage.style.transform = 'translate(-50%, -50%)';
      elements.baseImage.style.position = 'relative';
      if (overlayOnly) overlayOnly.remove();
      break;
    case 'side-by-side':
      elements.overlayImage.style.mixBlendMode = 'normal';
      elements.overlayImage.style.position = 'relative';
      elements.overlayImage.style.left = 'auto';
      elements.overlayImage.style.top = 'auto';
      elements.overlayImage.style.transform = 'none';
      elements.baseImage.style.position = 'relative';
      elements.overlayImage.style.display = 'none';
      if (!overlayOnly) {
        const newOverlay = elements.baseImage.cloneNode();
        newOverlay.id = 'overlay-only';
        newOverlay.src = elements.overlayImage.src;
        elements.baseImage.parentNode.insertBefore(newOverlay, elements.baseImage.nextSibling);
      } else {
        overlayOnly.src = elements.overlayImage.src;
      }
      break;
    case 'heatmap-only':
      elements.overlayImage.style.mixBlendMode = 'normal';
      elements.overlayImage.style.position = 'absolute';
      elements.overlayImage.style.left = '50%';
      elements.overlayImage.style.top = '50%';
      elements.overlayImage.style.transform = 'translate(-50%, -50%)';
      elements.baseImage.style.display = 'none';
      if (overlayOnly) overlayOnly.remove();
      break;
  }

  if (state.centerOfMass) {
    updateCenterOverlay();
  }
}

async function reanalyze() {
  if (!state.image1 || !state.image2 || state.isAnalyzing) return;
  await analyze();
}

function showProgress(show) {
  if (elements.progressOverlay) {
    elements.progressOverlay.style.display = show ? 'flex' : 'none';
  }
}

function updateProgress(progress, message) {
  const fill = document.getElementById('progress-fill');
  const text = document.getElementById('progress-text');
  if (fill) fill.style.width = `${progress}%`;
  if (text) text.textContent = message || `${progress}%`;
}

async function pollProgress(taskId) {
  try {
    const response = await fetch(
      `http://localhost:${state.serverPort}/api/progress/${taskId}`
    );

    if (!response.ok) {
      throw new Error('获取进度失败');
    }

    const progress = await response.json();

    if (progress.stage === 'error') {
      throw new Error(progress.error || '分析失败');
    }

    updateProgress(progress.progress, progress.message);

    if (progress.stage === 'complete') {
      return await getResult(taskId);
    }

    await new Promise(resolve => setTimeout(resolve, 200));
    return await pollProgress(taskId);
  } catch (error) {
    throw error;
  }
}

async function getResult(taskId) {
  const response = await fetch(
    `http://localhost:${state.serverPort}/api/result/${taskId}`
  );

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || '获取结果失败');
  }

  return await response.json();
}

async function analyze() {
  if (!state.image1 || !state.image2 || state.isAnalyzing) return;

  state.isAnalyzing = true;
  updateAnalyzeButton();
  showProgress(true);
  updateProgress(0, '准备分析...');

  try {
    const startResponse = await fetch(
      `http://localhost:${state.serverPort}/api/analyze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image1: state.image1,
          image2: state.image2,
          options: {
            overlayOn: elements.overlayBase.value,
            opacity: parseFloat(elements.opacity.value),
          },
        }),
      }
    );

    if (!startResponse.ok) {
      const error = await startResponse.json();
      throw new Error(error.error || '启动分析失败');
    }

    const { taskId } = await startResponse.json();
    state.currentTaskId = taskId;

    const result = await pollProgress(taskId);
    state.heatmapPath = result.heatmapPath;
    state.overlayPath = result.overlayPath;
    state.centerOfMass = result.centerOfMass;
    state.boundingBox = result.boundingBox;

    displayResult(result);
  } catch (error) {
    alert('分析失败: ' + error.message);
  } finally {
    state.isAnalyzing = false;
    state.currentTaskId = null;
    showProgress(false);
    updateAnalyzeButton();
  }
}

function updateCenterOverlay() {
  if (!state.centerOfMass || !elements.centerOverlay) return;

  const svg = document.getElementById('center-svg');
  if (!svg) return;

  const imageStack = document.getElementById('image-stack');
  const containerRect = imageStack.getBoundingClientRect();

  const displayImg = elements.baseImage.offsetParent
    ? elements.baseImage
    : document.getElementById('overlay-only') || elements.overlayImage;

  const imgRect = displayImg.getBoundingClientRect();

  const offsetX = imgRect.left - containerRect.left;
  const offsetY = imgRect.top - containerRect.top;
  const imgWidth = imgRect.width;
  const imgHeight = imgRect.height;

  svg.setAttribute('viewBox', `0 0 ${containerRect.width} ${containerRect.height}`);

  const { image1, image2, offset } = state.centerOfMass;

  const x1 = offsetX + image1.normalizedX * imgWidth;
  const y1 = offsetY + image1.normalizedY * imgHeight;
  const x2 = offsetX + image2.normalizedX * imgWidth;
  const y2 = offsetY + image2.normalizedY * imgHeight;

  const lineH = document.getElementById('center-line-h');
  const lineV = document.getElementById('center-line-v');
  const dot1 = document.getElementById('center-dot-1');
  const dot2 = document.getElementById('center-dot-2');
  const offsetLine = document.getElementById('offset-line');
  const offsetArrow = document.getElementById('offset-arrow');
  const offsetLabel = document.getElementById('offset-label');

  if (lineH) {
    lineH.setAttribute('x1', offsetX);
    lineH.setAttribute('y1', y1);
    lineH.setAttribute('x2', offsetX + imgWidth);
    lineH.setAttribute('y2', y1);
    lineH.setAttribute('class', 'center-line center-line-h');
  }

  if (lineV) {
    lineV.setAttribute('x1', x1);
    lineV.setAttribute('y1', offsetY);
    lineV.setAttribute('x2', x1);
    lineV.setAttribute('y2', offsetY + imgHeight);
    lineV.setAttribute('class', 'center-line center-line-v');
  }

  if (dot1) {
    dot1.setAttribute('cx', x1);
    dot1.setAttribute('cy', y1);
  }

  if (dot2) {
    dot2.setAttribute('cx', x2);
    dot2.setAttribute('cy', y2);
  }

  if (offsetLine) {
    offsetLine.setAttribute('x1', x1);
    offsetLine.setAttribute('y1', y1);
    offsetLine.setAttribute('x2', x2);
    offsetLine.setAttribute('y2', y2);
  }

  if (offsetArrow) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const arrowSize = 8;
    const arrowX1 = x2 - arrowSize * Math.cos(angle - Math.PI / 6);
    const arrowY1 = y2 - arrowSize * Math.sin(angle - Math.PI / 6);
    const arrowX2 = x2 - arrowSize * Math.cos(angle + Math.PI / 6);
    const arrowY2 = y2 - arrowSize * Math.sin(angle + Math.PI / 6);
    offsetArrow.setAttribute('points', `${x2},${y2} ${arrowX1},${arrowY1} ${arrowX2},${arrowY2}`);
  }

  if (offsetLabel) {
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    offsetLabel.setAttribute('x', midX);
    offsetLabel.setAttribute('y', midY - 12);

    const offsetXPercent = (offset.normalizedX * 100).toFixed(1);
    const offsetYPercent = (offset.normalizedY * 100).toFixed(1);
    const distancePercent = ((offset.distance / Math.sqrt(
      (state.centerOfMass.image1.x || 1) ** 2 +
      (state.centerOfMass.image1.y || 1) ** 2
    )) * 100).toFixed(1);

    offsetLabel.textContent = `位移: ${offsetXPercent}%, ${offsetYPercent}%`;
  }

  elements.centerOverlay.style.display = 'block';
}

function displayResult(result) {
  elements.displayPlaceholder.style.display = 'none';
  elements.displayContent.style.display = 'flex';

  const baseImagePath =
    elements.overlayBase.value === 'image2' ? state.image2 : state.image1;
  elements.baseImage.src = `http://localhost:${state.serverPort}/api/image?path=${encodeURIComponent(baseImagePath)}`;
  elements.overlayImage.src = `http://localhost:${state.serverPort}/api/image?path=${encodeURIComponent(result.overlayPath)}`;
  elements.overlayImage.style.opacity = elements.opacity.value;

  const changedPercent = (result.changedRatio * 100).toFixed(1);

  let sizeInfo = `${result.width} × ${result.height}`;
  if (result.originalWidth && result.originalWidth !== result.width) {
    sizeInfo += ` (原图: ${result.originalWidth} × ${result.originalHeight})`;
  }

  let centerInfo = '';
  if (result.centerOfMass) {
    const { offset } = result.centerOfMass;
    const offsetXPercent = (offset.normalizedX * 100).toFixed(1);
    const offsetYPercent = (offset.normalizedY * 100).toFixed(1);
    centerInfo = `
      <div class="stat-item">
        <span>重心偏移:</span>
        <span class="stat-value">${offsetXPercent > 0 ? '→' : offsetXPercent < 0 ? '←' : ''} ${Math.abs(offsetXPercent)}% ${offsetYPercent > 0 ? '↓' : offsetYPercent < 0 ? '↑' : ''} ${Math.abs(offsetYPercent)}%</span>
      </div>
    `;
  }

  elements.statsBar.innerHTML = `
    <div class="stat-item">
      <span>尺寸:</span>
      <span class="stat-value">${sizeInfo}</span>
    </div>
    <div class="stat-item">
      <span>改动幅度:</span>
      <span class="stat-value">${changedPercent}%</span>
    </div>
    ${centerInfo}
    <div class="stat-item legend">
      <span>热力图图例:</span>
      <div class="legend-gradient"></div>
      <span>小 → 大</span>
    </div>
  `;

  updateViewMode();

  setTimeout(updateCenterOverlay, 100);
  setTimeout(updateCenterOverlay, 500);
}

async function togglePin() {
  state.isPinned = !state.isPinned;
  elements.btnPin.classList.toggle('active', state.isPinned);
  elements.btnPin.textContent = state.isPinned ? '🔓' : '📌';
  await window.api.toggleTransparency(state.isPinned);

  if (state.isPinned) {
    elements.btnPin.title = '解除穿透';
  } else {
    elements.btnPin.title = '锁定/穿透';
  }
}

window.addEventListener('resize', () => {
  if (state.centerOfMass) {
    updateCenterOverlay();
  }
});

init();
