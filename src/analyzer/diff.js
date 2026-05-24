const sharp = require('sharp');

const MAX_DIMENSION = 4096;
const BLOCK_HEIGHT = 256;

function getResizeDimensions(width, height) {
  const maxDim = Math.max(width, height);
  if (maxDim <= MAX_DIMENSION) {
    return { width, height, scale: 1 };
  }
  const scale = MAX_DIMENSION / maxDim;
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    scale,
  };
}

function calculateVisualCenter(buf, width, height) {
  let totalWeight = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      const a = buf[idx + 3] / 255;

      const brightness = (r + g + b) / 3 / 255;
      const darkness = (1 - brightness) * a;

      const weight = Math.pow(darkness, 1.5);

      totalWeight += weight;
      weightedX += x * weight;
      weightedY += y * weight;
    }
  }

  if (totalWeight < 0.001) {
    return {
      x: width / 2,
      y: height / 2,
      totalWeight: 0,
    };
  }

  return {
    x: weightedX / totalWeight,
    y: weightedY / totalWeight,
    totalWeight,
  };
}

function calculateContentBoundingBox(buf, width, height, threshold = 0.15) {
  let minX = width, minY = height, maxX = 0, maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      const a = buf[idx + 3] / 255;

      const brightness = (r + g + b) / 3 / 255;
      const darkness = (1 - brightness) * a;

      if (darkness > threshold) {
        found = true;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  if (!found) {
    return {
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
    };
  }

  return {
    left: minX,
    top: minY,
    right: maxX,
    bottom: maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

async function analyzeDiff(imagePath1, imagePath2, options = {}) {
  const { onProgress } = options;

  const [meta1, meta2] = await Promise.all([
    sharp(imagePath1).metadata(),
    sharp(imagePath2).metadata(),
  ]);

  const origWidth = Math.min(meta1.width, meta2.width);
  const origHeight = Math.min(meta1.height, meta2.height);
  const { width, height, scale } = getResizeDimensions(origWidth, origHeight);

  if (onProgress) {
    onProgress({ stage: 'resizing', progress: 0, message: '正在加载图片...' });
  }

  let buf1, buf2;
  const loadPromises = [];

  if (scale < 1) {
    loadPromises.push(
      sharp(imagePath1).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    );
    loadPromises.push(
      sharp(imagePath2).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    );
  } else {
    loadPromises.push(
      sharp(imagePath1).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    );
    loadPromises.push(
      sharp(imagePath2).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    );
  }

  const results = await Promise.all(loadPromises);
  buf1 = results[0].data;
  buf2 = results[1].data;

  if (onProgress) {
    onProgress({ stage: 'center', progress: 10, message: '计算视觉重心...' });
  }

  const center1 = calculateVisualCenter(buf1, width, height);
  const center2 = calculateVisualCenter(buf2, width, height);
  const bbox1 = calculateContentBoundingBox(buf1, width, height);
  const bbox2 = calculateContentBoundingBox(buf2, width, height);

  const diffMap = new Float32Array(width * height);
  let totalDiff = 0;
  let processedPixels = 0;
  const totalPixels = width * height;

  const totalBlocks = Math.ceil(height / BLOCK_HEIGHT);

  for (let blockIdx = 0; blockIdx < totalBlocks; blockIdx++) {
    const blockTop = blockIdx * BLOCK_HEIGHT;
    const blockHeight = Math.min(BLOCK_HEIGHT, height - blockTop);
    const blockPixels = width * blockHeight;

    for (let i = 0; i < blockPixels; i++) {
      const localIdx = (blockTop * width + i) * 4;

      const r1 = buf1[localIdx];
      const g1 = buf1[localIdx + 1];
      const b1 = buf1[localIdx + 2];
      const a1 = buf1[localIdx + 3];

      const r2 = buf2[localIdx];
      const g2 = buf2[localIdx + 1];
      const b2 = buf2[localIdx + 2];
      const a2 = buf2[localIdx + 3];

      const dr = Math.abs(r1 - r2);
      const dg = Math.abs(g1 - g2);
      const db = Math.abs(b1 - b2);
      const da = Math.abs(a1 - a2);

      const diff = (dr + dg + db) / 3 * (Math.max(a1, a2) / 255) + da * 0.3;
      const normalizedDiff = Math.min(diff / 255, 1);

      diffMap[blockTop * width + i] = normalizedDiff;
      totalDiff += normalizedDiff;
    }

    processedPixels += blockPixels;

    if (onProgress) {
      const progress = Math.round(10 + (processedPixels / totalPixels) * 80);
      onProgress({
        stage: 'analyzing',
        progress,
        message: `分析中 ${Math.round((processedPixels / totalPixels) * 100)}%`,
      });
    }

    await new Promise(resolve => setImmediate(resolve));
  }

  buf1 = null;
  buf2 = null;

  const avgDiff = totalDiff / totalPixels;

  const diffMap2D = [];
  for (let y = 0; y < height; y++) {
    const row = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      row[x] = diffMap[y * width + x];
    }
    diffMap2D.push(row);
  }

  if (onProgress) {
    onProgress({ stage: 'complete', progress: 100, message: '分析完成' });
  }

  return {
    width,
    height,
    originalWidth: origWidth,
    originalHeight: origHeight,
    scale,
    diffMap: diffMap2D,
    avgDiff,
    totalPixels,
    changedPixels: totalDiff,
    centerOfMass: {
      image1: {
        x: center1.x,
        y: center1.y,
        normalizedX: center1.x / width,
        normalizedY: center1.y / height,
      },
      image2: {
        x: center2.x,
        y: center2.y,
        normalizedX: center2.x / width,
        normalizedY: center2.y / height,
      },
      offset: {
        x: center2.x - center1.x,
        y: center2.y - center1.y,
        normalizedX: (center2.x - center1.x) / width,
        normalizedY: (center2.y - center1.y) / height,
        distance: Math.sqrt(
          Math.pow(center2.x - center1.x, 2) + Math.pow(center2.y - center1.y, 2)
        ),
      },
    },
    boundingBox: {
      image1: {
        ...bbox1,
        normalizedLeft: bbox1.left / width,
        normalizedTop: bbox1.top / height,
        normalizedWidth: bbox1.width / width,
        normalizedHeight: bbox1.height / height,
      },
      image2: {
        ...bbox2,
        normalizedLeft: bbox2.left / width,
        normalizedTop: bbox2.top / height,
        normalizedWidth: bbox2.width / width,
        normalizedHeight: bbox2.height / height,
      },
    },
  };
}

module.exports = { analyzeDiff };
