const sharp = require('sharp');

const HEATMAP_BLOCK_HEIGHT = 512;

function diffToColor(diff) {
  let r, g, b;
  if (diff < 0.25) {
    r = 0;
    g = Math.floor(diff * 4 * 255);
    b = 255;
  } else if (diff < 0.5) {
    r = 0;
    g = 255;
    b = Math.floor((0.5 - diff) * 4 * 255);
  } else if (diff < 0.75) {
    r = Math.floor((diff - 0.5) * 4 * 255);
    g = 255;
    b = 0;
  } else {
    r = 255;
    g = Math.floor((1 - diff) * 4 * 255);
    b = 0;
  }
  return { r, g, b };
}

async function generateHeatmap(result, outputPath, options = {}) {
  const { onProgress } = options;
  const { width, height, diffMap } = result;

  const rawData = Buffer.alloc(width * height * 4);

  const totalBlocks = Math.ceil(height / HEATMAP_BLOCK_HEIGHT);

  for (let blockIdx = 0; blockIdx < totalBlocks; blockIdx++) {
    const blockTop = blockIdx * HEATMAP_BLOCK_HEIGHT;
    const blockHeight = Math.min(HEATMAP_BLOCK_HEIGHT, height - blockTop);

    for (let y = 0; y < blockHeight; y++) {
      const globalY = blockTop + y;
      for (let x = 0; x < width; x++) {
        const idx = (globalY * width + x) * 4;
        const diff = diffMap[globalY][x];

        const { r, g, b } = diffToColor(diff);
        const alpha = Math.floor(diff * 255);

        rawData[idx] = r;
        rawData[idx + 1] = g;
        rawData[idx + 2] = b;
        rawData[idx + 3] = alpha;
      }
    }

    if (onProgress) {
      const progress = Math.round(((blockIdx + 1) / totalBlocks) * 100);
      onProgress({
        stage: 'heatmap',
        progress,
        message: `生成热力图 ${progress}%`,
      });
    }

    await new Promise(resolve => setImmediate(resolve));
  }

  return sharp(rawData, {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toFile(outputPath);
}

async function generateOverlayImage(
  baseImagePath,
  heatmapPath,
  overlayImagePath,
  opacity = 0.5,
  options = {}
) {
  const { onProgress } = options;

  const base = sharp(baseImagePath);
  const heatmap = sharp(heatmapPath);

  const meta = await base.metadata();
  const w = meta.width;
  const h = meta.height;

  const resizedHeatmap = await heatmap
    .resize(w, h)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const baseBuf = await base.ensureAlpha().raw().toBuffer();
  const heatBuf = resizedHeatmap.data;

  const output = Buffer.alloc(w * h * 4);

  const OVERLAY_BLOCK_SIZE = 1024 * 1024;
  const totalPixels = w * h;
  let processedPixels = 0;

  while (processedPixels < totalPixels) {
    const blockEnd = Math.min(processedPixels + OVERLAY_BLOCK_SIZE, totalPixels);

    for (let i = processedPixels; i < blockEnd; i++) {
      const bi = i * 4;

      const br = baseBuf[bi];
      const bg = baseBuf[bi + 1];
      const bb = baseBuf[bi + 2];
      const ba = baseBuf[bi + 3];

      const hr = heatBuf[bi];
      const hg = heatBuf[bi + 1];
      const hb = heatBuf[bi + 2];
      const ha = heatBuf[bi + 3] / 255;

      const blend = ha * opacity;

      output[bi] = Math.floor(br * (1 - blend) + hr * blend);
      output[bi + 1] = Math.floor(bg * (1 - blend) + hg * blend);
      output[bi + 2] = Math.floor(bb * (1 - blend) + hb * blend);
      output[bi + 3] = ba;
    }

    processedPixels = blockEnd;

    if (onProgress) {
      const progress = Math.round((processedPixels / totalPixels) * 100);
      onProgress({
        stage: 'overlay',
        progress,
        message: `合成叠加图 ${progress}%`,
      });
    }

    await new Promise(resolve => setImmediate(resolve));
  }

  return sharp(output, {
    raw: {
      width: w,
      height: h,
      channels: 4,
    },
  })
    .png()
    .toFile(overlayImagePath);
}

module.exports = { generateHeatmap, generateOverlayImage };
