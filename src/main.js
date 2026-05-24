const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { analyzeDiff } = require('./analyzer/diff');
const { generateHeatmap, generateOverlayImage } = require('./analyzer/heatmap');

let mainWindow = null;
let serverInstance = null;
const PORT = 38472;

const progressStore = new Map();

function resolveImagePath(inputPath) {
  if (path.isAbsolute(inputPath)) {
    return inputPath;
  }
  return path.resolve(process.cwd(), inputPath);
}

function cleanupOldProgress() {
  const now = Date.now();
  for (const [key, value] of progressStore.entries()) {
    if (now - value.timestamp > 5 * 60 * 1000) {
      progressStore.delete(key);
    }
  }
}

function startServer() {
  const server = express();
  server.use(express.json({ limit: '50mb' }));
  server.use(express.urlencoded({ extended: true, limit: '50mb' }));

  server.use((req, res, next) => {
    cleanupOldProgress();
    next();
  });

  server.post('/api/analyze', async (req, res) => {
    const taskId = `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    progressStore.set(taskId, {
      stage: 'starting',
      progress: 0,
      message: '准备分析...',
      timestamp: Date.now(),
      result: null,
      error: null,
    });

    res.json({ success: true, taskId });

    try {
      const { image1: rawImage1, image2: rawImage2, options = {} } = req.body;

      if (!rawImage1 || !rawImage2) {
        throw new Error('需要两张图片路径');
      }

      const image1 = resolveImagePath(rawImage1);
      const image2 = resolveImagePath(rawImage2);

      if (!fs.existsSync(image1)) {
        throw new Error(`图片不存在: ${image1}`);
      }
      if (!fs.existsSync(image2)) {
        throw new Error(`图片不存在: ${image2}`);
      }

      const onProgress = (progress) => {
        progressStore.set(taskId, {
          ...progressStore.get(taskId),
          ...progress,
          timestamp: Date.now(),
        });
      };

      const result = await analyzeDiff(image1, image2, { onProgress });

      progressStore.set(taskId, {
        ...progressStore.get(taskId),
        stage: 'generating',
        progress: 60,
        message: '生成热力图...',
        timestamp: Date.now(),
      });

      const tempDir = path.join(os.tmpdir(), 'draft-compare');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      const heatmapPath = path.join(tempDir, `heatmap-${Date.now()}.png`);
      await generateHeatmap(result, heatmapPath, { onProgress });

      progressStore.set(taskId, {
        ...progressStore.get(taskId),
        stage: 'overlaying',
        progress: 80,
        message: '合成叠加图...',
        timestamp: Date.now(),
      });

      const overlayPath = path.join(tempDir, `overlay-${Date.now()}.png`);
      const overlayOnBase = options.overlayOn === 'image2' ? image2 : image1;
      await generateOverlayImage(
        overlayOnBase,
        heatmapPath,
        overlayPath,
        options.opacity || 0.5,
        { onProgress }
      );

      const finalResult = {
        success: true,
        width: result.width,
        height: result.height,
        originalWidth: result.originalWidth,
        originalHeight: result.originalHeight,
        scale: result.scale,
        avgDiff: result.avgDiff,
        changedRatio: result.avgDiff,
        heatmapPath,
        overlayPath,
        centerOfMass: result.centerOfMass,
        boundingBox: result.boundingBox,
      };

      progressStore.set(taskId, {
        stage: 'complete',
        progress: 100,
        message: '分析完成',
        timestamp: Date.now(),
        result: finalResult,
        error: null,
      });
    } catch (error) {
      console.error('分析错误:', error);
      progressStore.set(taskId, {
        stage: 'error',
        progress: 0,
        message: error.message,
        timestamp: Date.now(),
        result: null,
        error: error.message,
      });
    }
  });

  server.get('/api/progress/:taskId', (req, res) => {
    const { taskId } = req.params;
    const progress = progressStore.get(taskId);

    if (!progress) {
      return res.status(404).json({ error: '任务不存在' });
    }

    res.json(progress);
  });

  server.get('/api/result/:taskId', (req, res) => {
    const { taskId } = req.params;
    const progress = progressStore.get(taskId);

    if (!progress) {
      return res.status(404).json({ error: '任务不存在' });
    }

    if (progress.stage === 'error') {
      return res.status(500).json({ error: progress.error });
    }

    if (progress.stage !== 'complete' || !progress.result) {
      return res.status(202).json({ message: '分析尚未完成', stage: progress.stage });
    }

    res.json(progress.result);

    setTimeout(() => {
      progressStore.delete(taskId);
    }, 60000);
  });

  server.get('/api/image', (req, res) => {
    const { path: imagePath } = req.query;
    if (!imagePath) {
      return res.status(400).json({ error: '缺少图片路径' });
    }

    const resolvedPath = resolveImagePath(imagePath);
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({ error: '图片不存在' });
    }

    res.sendFile(resolvedPath);
  });

  serverInstance = server.listen(PORT, 'localhost', () => {
    console.log(`分析服务已启动: http://localhost:${PORT}`);
  });

  return serverInstance;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 480,
    minHeight: 360,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.setVisibleOnAllWorkspaces(true);

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('select-image', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择草稿图片',
    filters: [
      { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

ipcMain.handle('get-server-port', () => {
  return PORT;
});

ipcMain.handle('toggle-transparency', (_, enabled) => {
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(enabled, { forward: true });
  }
  return enabled;
});

ipcMain.handle('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('close-window', () => {
  if (mainWindow) mainWindow.close();
});

app.whenReady().then(() => {
  startServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (serverInstance) {
    serverInstance.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (serverInstance) {
    serverInstance.close();
  }
});
