#!/usr/bin/env node

/**
 * Cloudflare 优选 IP 本地扫描工具
 * 
 * 功能：
 * 1. Web 界面配置参数
 * 2. 实时显示扫描进度
 * 3. 支持取消扫描
 */

const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { URL } = require('url');

// ============ 默认参数 ============

const DEFAULT_PARAMS = {
  tll: '80',     // 最低延迟 (ms)
  tl: '220',     // 最高延迟 (ms)
  tlr: '0',      // 丢包容忍 (%)
  sl: '2',       // 最低下载速度 (MB/s)
  dn: '10',      // 下载测速数量
  dt: '10',      // 下载测速时间 (秒)
  tp: '443',     // 测速端口
};

// ============ 配置 ============

const CONFIG = {
  cfstPath: path.join(__dirname, '..', 'cfst', 'cfst.exe'),
  port: 8899,
  projectRoot: path.join(__dirname, '..'),
};

// ============ 全局状态 ============

let currentProcess = null;  // 当前运行的子进程
let sseClients = [];        // SSE 客户端列表

// ============ 工具函数 ============

function log(msg) {
  const time = new Date().toLocaleTimeString('zh-CN');
  console.log(`[${time}] ${msg}`);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * 向所有 SSE 客户端发送消息
 */
function broadcastSSE(data) {
  const message = `data: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach(client => {
    client.write(message);
  });
}

/**
 * 构建命令行参数（空值不添加）
 */
function buildArgs(params) {
  const args = [];
  
  if (params.tll) args.push('-tll', params.tll);
  if (params.tl) args.push('-tl', params.tl);
  if (params.tlr) args.push('-tlr', params.tlr);
  if (params.sl) args.push('-sl', params.sl);
  if (params.dn) args.push('-dn', params.dn);
  if (params.dt) args.push('-dt', params.dt);
  if (params.tp) args.push('-tp', params.tp);
  
  args.push('-o', 'result.csv');
  return args;
}

// ============ 核心功能 ============

/**
 * 运行 CloudflareSpeedTest
 */
function runScan(params) {
  return new Promise((resolve, reject) => {
    const cfstDir = path.dirname(CONFIG.cfstPath);
    const csvPath = path.join(cfstDir, 'result.csv');
    const args = buildArgs(params);
    
    // 清理旧的 CSV
    if (fs.existsSync(csvPath)) {
      fs.unlinkSync(csvPath);
    }
    
    log('开始扫描...');
    log(`参数: ${args.join(' ')}`);
    broadcastSSE({ type: 'start', args });
    
    const child = spawn(CONFIG.cfstPath, args, {
      cwd: cfstDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    
    currentProcess = child;
    
    // 捕获输出并转发到 SSE
    let buffer = '';
    
    child.stdout.on('data', (data) => {
      const text = data.toString();
      buffer += text;
      
      // 按行处理输出
      const lines = buffer.split('\n');
      buffer = lines.pop(); // 保留最后不完整的行
      
      lines.forEach(line => {
        if (line.trim()) {
          broadcastSSE({ type: 'progress', message: line.trim() });
        }
      });
    });
    
    child.stderr.on('data', (data) => {
      const text = data.toString().trim();
      if (text) {
        broadcastSSE({ type: 'error', message: text });
      }
    });
    
    // 关闭 stdin，让程序自动退出
    child.stdin.end();
    
    child.on('close', (code) => {
      currentProcess = null;
      
      // 处理最后的 buffer
      if (buffer.trim()) {
        broadcastSSE({ type: 'progress', message: buffer.trim() });
      }
      
      if (code !== 0 && code !== null) {
        const err = new Error(`CloudflareSpeedTest 退出，退出码: ${code}`);
        broadcastSSE({ type: 'error', message: err.message });
        reject(err);
        return;
      }
      
      if (fs.existsSync(csvPath)) {
        broadcastSSE({ type: 'csvReady', path: csvPath });
        resolve(csvPath);
      } else {
        reject(new Error('测速失败，未生成 result.csv 文件'));
      }
    });
    
    child.on('error', (err) => {
      currentProcess = null;
      broadcastSSE({ type: 'error', message: err.message });
      reject(new Error(`无法启动 CloudflareSpeedTest: ${err.message}`));
    });
  });
}

/**
 * 取消扫描
 */
function cancelScan() {
  if (currentProcess) {
    currentProcess.kill('SIGTERM');
    currentProcess = null;
    broadcastSSE({ type: 'cancelled' });
    log('扫描已取消');
    return true;
  }
  return false;
}

/**
 * 解析 CSV 文件
 */
function parseCSV(csvPath) {
  log('解析 CSV 文件...');
  
  const content = fs.readFileSync(csvPath, 'utf-8');
  const lines = content.trim().split('\n');
  
  if (lines.length < 2) {
    throw new Error('CSV 文件无有效数据');
  }
  
  const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
  const results = [];
  
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',').map(v => v.trim().replace(/"/g, ''));
    
    if (values.length >= headers.length) {
      const row = {};
      headers.forEach((header, idx) => {
        row[header] = values[idx];
      });
      
      const ip = row['IP'] || row['ip'] || values[0];
      const sent = row['Send'] || row['send'] || values[1] || '0';
      const recv = row['Recv'] || row['recv'] || values[2] || '0';
      const loss = row['Loss'] || row['loss'] || values[3] || '0';
      const delay = row['AvgDelay'] || row['delay'] || values[4] || '0';
      const speed = row['Download'] || row['speed'] || values[5] || '0';
      const region = row['Region'] || row['region'] || values[6] || '';
      
      const regionMap = {
        'HK': '香港', 'HKG': '香港',
        'JP': '日本', 'NRT': '日本', 'KIX': '日本',
        'SG': '新加坡', 'SIN': '新加坡',
        'TW': '台湾', 'TPE': '台湾',
        'KR': '韩国', 'ICN': '韩国',
        'US': '美国', 'LAX': '美国', 'SFO': '美国', 'SEA': '美国', 'SJC': '美国',
        'DE': '德国', 'FRA': '德国',
        'FR': '法国', 'CDG': '法国',
        'GB': '英国', 'LHR': '英国',
        'NL': '荷兰', 'AMS': '荷兰',
      };
      
      results.push({
        ip, sent, recv, loss, delay, speed, region,
        regionCn: regionMap[region] || region,
      });
    }
  }
  
  log(`解析完成，共 ${results.length} 条数据`);
  return results;
}

/**
 * 保存结果为 JSON
 */
function saveResults(results) {
  const dataDir = path.join(CONFIG.projectRoot, 'data');
  ensureDir(dataDir);
  
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  const time = now.toTimeString().split(' ')[0].replace(/:/g, '');
  const fileName = `result-${date}-${time}.json`;
  const filePath = path.join(dataDir, fileName);
  
  const data = {
    updateTime: now.toLocaleString('zh-CN'),
    date: date,
    totalResults: results.length,
    results: results,
  };
  
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  log(`结果已保存: ${filePath}`);
  
  // 更新索引
  const indexFile = path.join(dataDir, 'index.json');
  const files = fs.readdirSync(dataDir)
    .filter(f => f.startsWith('result-') && f.endsWith('.json'))
    .sort().reverse();
  fs.writeFileSync(indexFile, JSON.stringify(files, null, 2), 'utf-8');
  
  return filePath;
}

// ============ HTTP 服务器 ============

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url, `http://localhost:${CONFIG.port}`);
      const pathname = urlObj.pathname;
      
      // CORS 头
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      
      if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
      }
      
      // ===== API 路由 =====
      
      // GET /api/default-params - 获取默认参数
      if (pathname === '/api/default-params' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(DEFAULT_PARAMS));
        return;
      }
      
      // POST /api/scan - 开始扫描
      if (pathname === '/api/scan' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
          try {
            const params = JSON.parse(body);
            const csvPath = await runScan(params);
            const results = parseCSV(csvPath);
            saveResults(results);
            
            // 清理 CSV
            fs.unlinkSync(csvPath);
            
            broadcastSSE({ type: 'complete', results });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, count: results.length }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
        });
        return;
      }
      
      // POST /api/cancel - 取消扫描
      if (pathname === '/api/cancel' && req.method === 'POST') {
        const cancelled = cancelScan();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: cancelled }));
        return;
      }
      
      // GET /api/progress - SSE 实时进度
      if (pathname === '/api/progress') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        });
        
        sseClients.push(res);
        
        // 发送连接成功消息
        res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
        
        req.on('close', () => {
          sseClients = sseClients.filter(c => c !== res);
        });
        return;
      }
      
      // ===== 静态文件 =====
      
      let filePath = pathname === '/' ? '/index.html' : pathname;
      let fullPath;
      
      if (filePath.startsWith('/data/')) {
        fullPath = path.join(CONFIG.projectRoot, filePath);
      } else {
        fullPath = path.join(CONFIG.projectRoot, 'public', filePath);
      }
      
      // 安全检查
      const normalizedPath = path.normalize(fullPath);
      if (!normalizedPath.startsWith(CONFIG.projectRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      
      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(err.code === 'ENOENT' ? 404 : 500);
          res.end(err.code === 'ENOENT' ? 'Not Found' : 'Error');
          return;
        }
        
        const ext = path.extname(fullPath).toLowerCase();
        const mimeTypes = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.ico': 'image/x-icon',
        };
        
        res.writeHead(200, {
          'Content-Type': mimeTypes[ext] || 'text/plain; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });
    
    server.listen(CONFIG.port, () => {
      log(`服务器已启动: http://localhost:${CONFIG.port}`);
      resolve(server);
    });
  });
}

/**
 * 打开浏览器
 */
function openBrowser(url) {
  const cmd = `start "" "${url}"`;
  exec(cmd, (err) => {
    if (err) {
      log(`请手动打开: ${url}`);
    } else {
      log('浏览器已打开');
    }
  });
}

// ============ 主流程 ============

async function main() {
  console.log('========================================');
  console.log('  Cloudflare 优选 IP 扫描工具');
  console.log('========================================');
  
  if (!fs.existsSync(CONFIG.cfstPath)) {
    console.error(`错误: CloudflareSpeedTest.exe 不存在: ${CONFIG.cfstPath}`);
    process.exit(1);
  }
  
  const server = await startServer();
  const url = `http://localhost:${CONFIG.port}`;
  openBrowser(url);
  
  console.log('');
  log('按 Ctrl+C 停止服务器');
  
  process.on('SIGINT', () => {
    console.log('');
    cancelScan();
    server.close(() => {
      log('服务器已关闭');
      process.exit(0);
    });
  });
}

main();
