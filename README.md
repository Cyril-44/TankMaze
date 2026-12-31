# TankMaze · 坦克迷宫

[打开游戏](https://wdwsy.github.io/TankMaze/) · [下载联机后端](https://github.com/wdwsy/TankMaze/releases/latest) · [构建与部署](https://github.com/wdwsy/TankMaze/actions/workflows/publish.yml)

在随机迷宫里驾驶坦克，利用墙壁反弹命中对手。支持单人陪练、同屏双人和 2–16 人联机。单人和同屏双人打开网页就能玩，联机需要一台运行后端的电脑。

## 开始游戏

| 模式 | 移动与转向 | 开火 |
| --- | --- | --- |
| 单人、联机 | W / S 前后，A / D 转向，或用方向键 | 空格或 M |
| 同屏双人 · 薄荷 | E / D 前后，S / F 转向 | Q |
| 同屏双人 · 珊瑚 | 方向键 | M |

主页和设置里的昵称会保存在当前浏览器。设置中可改键。按 **Esc** 打开菜单，本地对局暂停，联机继续。按 **R** 换图，联机需全员同意。

进入「多人游戏」后，展开服务器即可查看公开房间。在服务器下方创建房间或输入六位邀请码。也可通过「直接连接」填写域名，例如 `game.example.com/server1`。公开房间每 5 秒刷新，私密房间可从暂停菜单复制邀请链接。

- **Tab** 按住查看排名、击杀、死亡和 K/D。最后存活者得 1 分，全灭为平局。混战限时 90 秒，离房清空个人统计。
- **T** 打开聊天，Enter 发送，Esc 收起并保留草稿。左下角的圆圈数字表示排队消息数。
- **B** 打开无线电，按 1–8 发送，按 B、0 或 Esc 取消。

### 房间语音

在主页或 **Esc** 菜单中打开「设置」，选择麦克风模式。当前浏览器会记住选择。语音和游戏音效独立。

| 模式 | 发言方式 |
| --- | --- |
| 静音（默认） | 只收听，不请求麦克风权限 |
| 按住 V | 按住时发言，松开、切到聊天或窗口失焦时关闭发言 |
| 常开 | 检测到声音时自动发言，安静后自动静音 |

- 有人说话时，坦克上方会亮起绿色声波。按住 **Tab** 查看发言者，点击玩家旁的喇叭可单独静音，再点恢复。只影响自己，换图保留，离房清除。
- 开启调试模式（反引号键）后，按住 **Tab** 查看 **P2P** 列。它显示你与每位玩家的语音直连状态，静音后仍可查看。双方都只收听时可能显示「未建连」，这是正常的。
- **F8** 临时关闭所有房间语音，包括自己的麦克风。再按恢复，原来的单人静音设置仍然有效。
- 发言需要 HTTPS 或本机页面，以及浏览器的麦克风授权。同房有其他语音用户时才会申请。拒绝权限后仍可收听，重新授权后在设置里点一次所选模式即可重试。
- 语音采用 WebRTC 直连，其他语音用户可能获知你的 IP。要完全关闭，可在多人列表取消勾选「语音直连」。

前后端均需 v1.2.0 或更新版本才能使用语音。游戏服务器通过现有 WebSocket 校验房间成员并转发信令。浏览器使用 [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/#service-address-and-ports)（`stun.cloudflare.com:3478/UDP`）探测地址，音频在玩家之间传输，不经过花生壳，无需额外映射端口。每位发言者的上行用量会随收听人数增加。

没有 TURN 备用线路。若网络阻止直连，Tab 中对应玩家的喇叭会提示连接失败。可更换网络后重新进房，游戏、文字聊天和无线电仍可用。

## 联机开服

每个子服最多 400 人在线，最多同时开放 200 个房间，每间容纳 2–16 人。不同子服独立计数。实际可流畅对战的人数取决于主机性能、上行带宽和隧道限速。

安装 Node.js 22.18 或更新版本。从 [Releases](https://github.com/wdwsy/TankMaze/releases/latest) 下载 [host.mjs](https://github.com/wdwsy/TankMaze/releases/latest/download/host.mjs) 到可写目录，直接运行即可，无需安装 npm 依赖。

```sh
node host.mjs --proxy https://wdwsy.github.io
```

这个命令允许来自本站的浏览器连接。自建前端请替换为它的来源，只写协议、域名和非默认端口，**不要加 `/TankMaze/`**。服务端按子服校验 WebSocket 握手的 `Origin`。

终端会输出本机管理链接。打开它可创建子服、修改来源、查看实时对局、踢人和管理封禁。链接包含管理令牌，重启后会变化。**不要分享管理链接，也不要将管理端口 4174 映射到公网。**

### 花生壳与子服

1. 在后端电脑上打开 `http://127.0.0.1:4173/healthz`，确认返回 `ok`。在 WSL 中开服时，也要从运行花生壳的 Windows 端检查。
2. 配置 HTTPS 映射，内网用 HTTP 转到 `127.0.0.1:4173`，保留请求路径、`Origin` 和 WebSocket Upgrade。公网入口负责 TLS。
3. 在外网访问 `https://你的域名/healthz`。确认返回 `ok` 后，在游戏里填写域名。网页使用 HTTPS 时，浏览器通过 WSS 联机。
4. 如需多个子服，在管理台新增路径并设置各自的前端来源。所有子服共用同一条映射，房间和封禁名单独立。

| 游戏中填写 | WebSocket 路径 | 健康检查 |
| --- | --- | --- |
| `game.example.com` | `/ws` | `/healthz` |
| `game.example.com/server1` | `/server1/ws` | `/server1/healthz` |

握手返回 403 时核对来源，返回 404 时核对子服路径和启用状态。只映射普通网页、无法升级 WebSocket 的隧道不能用于对战。

### 管理与升级

- 已有 `tank-server.json` 时，保存的配置优先于启动参数。升级请保留它，并在所需子服的来源列表中加入 `https://wdwsy.github.io`。默认配置文件与 `host.mjs` 同目录，可用 `TANK_CONFIG` 指定其他路径。请勿公开此文件。
- 启动命令追加 `--tui` 可打开终端控制台，可再加 `--no-gui` 关闭网页管理。使用 `add /server1 混战服 https://wdwsy.github.io` 新建子服，`use /server1` 切换，`room ABC234` 进入房间管理。
- 使用 `--proxy` 时仅允许 HTTPS 来源，默认不按代理 IP 封禁。需要同时接受本地 HTTP 来源时去掉 `--proxy` 及其来源参数，然后在管理台添加来源。重启服务会结束当前对局。

### Linux 与 WSL 常驻

将最新版的 `host.mjs` 和 [tankmaze.service](https://github.com/wdwsy/TankMaze/releases/latest/download/tankmaze.service) 下载到同一目录，在该目录执行下列命令。也可在源码构建后的 `dist/backend/` 中执行。先确认 4173、4174 端口空闲，Node.js 位于 `~/.local/bin`、`/usr/local/bin` 或 `/usr/bin`。

```sh
install -Dm644 host.mjs ~/.local/share/tankmaze/host.mjs
install -Dm644 tankmaze.service ~/.config/systemd/user/tankmaze.service
systemctl --user daemon-reload
systemctl --user enable --now tankmaze.service
systemctl --user status tankmaze.service
cat "$XDG_RUNTIME_DIR/tankmaze/startup.log"
```

服务默认以 `--proxy` 启动，配置保存在 `~/.local/share/tankmaze/tank-server.json`。更新文件后执行 `systemctl --user restart tankmaze`。需要退出登录后仍运行时，可执行 `loginctl enable-linger "$USER"`。WSL 实例关闭后服务也会停止。

## 源码与开发

```sh
git clone https://github.com/wdwsy/TankMaze.git
cd TankMaze
npm ci
npm run build
npm test
npm run test:online
npm run test:ui
```

在仓库根目录开两个终端，分别运行 `npm run dev` 和 `npm run serve`，访问 [本地前端](http://127.0.0.1:5173/) 并选择「本机服务器」。开发后端默认监听 4173。如果该端口已被常驻服务占用，可运行 `PORT=5175 npm run serve` 并直接连接 `127.0.0.1:5175`。

- `apps/web/` 包含浏览器界面，`servers.json` 定义推荐服务器。
- `server/` 包含联机后端、终端和网页管理台。共享规则与数据包在 `packages/core/`。按反引号键可查看联机流量，运行 `node scripts/measure-packets.mjs` 可比较换图与战斗数据量。
- 构建产物位于 `dist/frontend/` 和 `dist/backend/`。自建静态站点时发布 `dist/frontend/` 的内容即可。

## 自动部署与版本

[GitHub Actions](.github/workflows/publish.yml) 在合并到 `main` 后构建并测试，测试通过后将前端发布到 GitHub Pages。后端按 `host.mjs` 和 `tankmaze.service` 的 SHA-256 与最近一次发布比较。两者均未变时跳过 Release。需要新版本号时同步更新 `package.json`、锁文件和首页版本。已使用的版本号会附加提交短哈希，旧发布保留。

历史提交由存档源码和本地快照重建。版本标签记录源码，自 0.5.0 起按后端变化提供下载。

## 早期更新日志

[wdwsy](https://github.com/wdwsy) 的 24 个版本记录了从同屏双人原型到 Pages 联机的演进。v0.1.0 至 v0.4.3 的记录整理自 2026 年 12 月 16 日的项目主档，之后六版依据各版随附说明补齐。点击版本号可查看详细改动和当时的测试记录。

<details>
<summary>展开 v0.1.0 至 v0.4.8-preview.1 的更新记录</summary>

| 版本 | 日期 | 主要改动 |
| --- | --- | --- |
| [v0.4.8-preview.1](https://github.com/wdwsy/TankMaze/commit/1f3592621c783e9a6191db7e3db2275333e9d36d) | 2026-12-16 | 支持 GitHub Pages 托管前端和精简地图同步 |
| [v0.4.7-preview.1](https://github.com/wdwsy/TankMaze/commit/65827ced1da093549f7e76101c11b6c6a7992114) | 2026-12-16 | 在三平台启动入口加入 HTTPS 代理模式 |
| [v0.4.6-preview.2](https://github.com/wdwsy/TankMaze/commit/5adb550497d0ef0e0c55672e0c0aad17cb1f33ad) | 2026-12-16 | 修复追踪弹锁定后在墙角反复弹回 |
| [v0.4.6-preview.1](https://github.com/wdwsy/TankMaze/commit/37ee0875b5733a5b988d63daecbdb30bb04ef28c) | 2026-12-16 | 恢复平滑绘制，改进激光闪避和地雷引爆 |
| [v0.4.5](https://github.com/wdwsy/TankMaze/commit/b9c698d6f5aba4f33433186d1d92cf24707afe34) | 2026-12-16 | 调整车头碰撞、受击轮廓和单人箱池 |
| [v0.4.4](https://github.com/wdwsy/TankMaze/commit/7a19234e8a16f66a0fcc2b3716daeafb3ffd9ea6) | 2026-12-16 | 放大战场，避免道具箱遮住炮弹 |
| [v0.4.3](https://github.com/wdwsy/TankMaze/commit/03bc348888b97bc0ae0e4f7315c279c313c6e1bc) | 2026-12-16 | 随机化地图与出生点，校准移动和武器规则 |
| [v0.4.2](https://github.com/wdwsy/TankMaze/commit/e19cdb772952b094c658789d3828ed3351317366) | 2026-12-16 | 陪练用满五发炮弹后主动寻找掩体 |
| [v0.4.1](https://github.com/wdwsy/TankMaze/commit/07b668e204336e5c9fcaefc249afbdf642c24646) | 2026-12-16 | 取消固定贴墙减速，改善墙角转向 |
| [v0.4.0](https://github.com/wdwsy/TankMaze/commit/afa014ce363a6168a2d95ef2d83eedc1f889657d) | 2026-12-16 | 增加离线单人陪练 |
| [v0.3.2](https://github.com/wdwsy/TankMaze/commit/e93e90bb665f39c60936b83edf7380286a9790a3) | 2026-12-15 | 统一车身碰撞轮廓和三平台启动方式 |
| [v0.3.1](https://github.com/wdwsy/TankMaze/commit/4e99b748d3a617a95b60b7cc7d7397d13f518d50) | 2026-12-15 | 让追踪弹绕墙，加入激光预瞄和 Windows 启动入口 |
| [v0.3.0](https://github.com/wdwsy/TankMaze/commit/02c8962f34511acd26ede521c986c38964c4da4f) | 2026-12-15 | 加入七种常规武器与道具箱 |
| [v0.2.3](https://github.com/wdwsy/TankMaze/commit/ddd15a2dc0a6fac8a71dd421606d14c84d12228e) | 2026-12-15 | 首辆坦克被击毁后保留 3 秒结算窗口 |
| [v0.2.2](https://github.com/wdwsy/TankMaze/commit/95fa3bf6fe5116219f15e54ba78e4b15b7433b28) | 2026-12-15 | 按 Flash v4.03 校准车速、弹速和点射 |
| [v0.2.1](https://github.com/wdwsy/TankMaze/commit/52883e4fd5c4d5e540da02d1f5fc13b304cb69a6) | 2026-12-15 | 统一两个联机席位的操作和提示 |
| [v0.2.0](https://github.com/wdwsy/TankMaze/commit/5bbde772641ba5327c46d33d6176b73df49bef53) | 2026-12-15 | 加入随机迷宫和六位邀请码联机 |
| [v0.1.6](https://github.com/wdwsy/TankMaze/commit/00f4e4744307cf142c318acfaef06de144229dde) | 2026-12-15 | 将基础炮开火间隔缩至 0.10 秒 |
| [v0.1.5](https://github.com/wdwsy/TankMaze/commit/c62603a5ff333a39c31ce2d655f0c3ddec615cf7) | 2026-12-15 | 将基础炮开火间隔缩至 11 步 |
| [v0.1.4](https://github.com/wdwsy/TankMaze/commit/5d18c4884667bc661ab033c437d56c0056226f5c) | 2026-12-15 | 提高车速，给横向躲弹留出时间 |
| [v0.1.3](https://github.com/wdwsy/TankMaze/commit/1a094792d2240b170dcd939f4e9eef39db32fca2) | 2026-12-15 | 调整坦克与墙体比例，移除出生圈 |
| [v0.1.2](https://github.com/wdwsy/TankMaze/commit/34f863e802210f263e984e1b15efbecff02b5085) | 2026-12-15 | 调整同屏双人的默认键位 |
| [v0.1.1](https://github.com/wdwsy/TankMaze/commit/5a04b7979bfe1d0d4c276822f264eb581876cb15) | 2026-12-15 | 重绘浅色街机风战场和结算界面 |
| [v0.1.0](https://github.com/wdwsy/TankMaze/commit/3ea7c76db0b2357c4ef8e30ddae6cecd559b7688) | 2026-12-15 | 发布本地双人原型 |

</details>

## 许可证

TankMaze 使用 [GNU GPL v3.0](LICENSE)。第三方组件保留各自的许可声明，见 [Phaser](licenses/PHASER-LICENSE.txt) 和 [ws](licenses/WS-LICENSE.txt)。
