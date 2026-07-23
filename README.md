# Cloudflare 优选 IP 扫描工具

本地扫描 Cloudflare 优选节点，Web 界面配置参数，实时显示进度。

基于 [CloudflareSpeedTest](https://github.com/XIU2/CloudflareSpeedTest) 开发。

## 功能

- Web 界面配置扫描参数
- 实时显示扫描进度
- 支持取消扫描
- 历史记录切换查看
- 一键复制 IP 地址
- 响应式页面，手机也能用

## 环境要求

- **Node.js** 14+ (推荐 18+)
- **Windows** 系统（CloudflareSpeedTest 为 Windows 版本）

### 检查 Node.js 版本

```bash
node -v
```

如果未安装 Node.js，请访问 https://nodejs.org/ 下载安装。

## 运行

```bash
node local/scan.js
```

或者双击 `启动扫描.bat`

自动打开浏览器：`http://localhost:8899`

## 使用方式

1. 在页面上方设置扫描参数（留空使用默认值）
2. 点击「开始扫描」
3. 等待扫描完成，查看结果
4. 点击「复制」获取最优 IP
5. 在 v2rayN / Clash 中编辑节点，把**地址**改成优选 IP

## 默认参数

| 参数 | 说明 | 默认值 |
|------|------|--------|
| -tll | 最低延迟 | 80ms |
| -tl | 最高延迟 | 220ms |
| -tlr | 丢包容忍 | 0% |
| -sl | 最低下载速度 | 2 MB/s |
| -dn | 下载测速数量 | 10 |
| -dt | 下载测速时间 | 10秒 |
| -tp | 测速端口 | 443 |

参数留空时不添加该参数，使用 CloudflareSpeedTest 的默认值。

## CloudflareSpeedTest 参数说明

详细参数说明请参考：https://github.com/XIU2/CloudflareSpeedTest

| 参数 | 说明 | 默认值 |
|------|------|--------|
| -n | 延迟测速线程 | 200 |
| -t | 延迟测速次数 | 4 |
| -dn | 下载测速数量 | 10 |
| -dt | 下载测速时间（秒） | 10 |
| -tp | 测速端口 | 443 |
| -tll | 平均延迟下限 | 0 ms |
| -tl | 平均延迟上限 | 9999 ms |
| -tlr | 丢包几率上限 | 1.00 |
| -sl | 下载速度下限 | 0 MB/s |
| -dd | 禁用下载测速 | 否 |
| -allip | 测速全部 IP | 否 |

## 目录结构

```
cloudflare-speedtest/
├── local/
│   └── scan.js       # 扫描脚本
├── cfst/             # CloudflareSpeedTest 程序
│   └── cfst.exe
├── public/
│   └── index.html    # Web 页面
├── data/             # 扫测结果（自动生成）
├── 启动扫描.bat      # 启动脚本
└── README.md
```

## 相关链接

- CloudflareSpeedTest: https://github.com/XIU2/CloudflareSpeedTest
- CloudflareSpeedTest 文档: https://github.com/XIU2/CloudflareSpeedTest#参数说明
