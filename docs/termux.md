# 在 Android Termux 上运行 Build Standalone

Termux 运行本机 API 和管理页。真实生成需要同一台手机上的浏览器加载 `extensions/build-browser-bridge`。浏览器需要支持加载解压缩的 Manifest V3 扩展和 `chrome.debugger`，例如使用 Termux:X11 运行的桌面 Chromium。Google 登录在浏览器中完成。

在 Termux 的家目录安装：

```sh
pkg install git
git clone https://github.com/qiwu622/build-standalone.git ~/build-standalone
cd ~/build-standalone
bash scripts/install-termux.sh
npm run start:background
```

在运行连接器的浏览器打开启动命令显示的本机地址。首次按 [浏览器接入说明](browser-extension.md) 安装扩展和配对。服务初始化后，可在 Termux 用 `cat data/credentials.json` 查看本机密钥。

更新时，从原来的克隆目录运行：

```sh
cd ~/build-standalone
node scripts/control.mjs stop --if-idle &&
  git pull --ff-only &&
  bash scripts/install-termux.sh &&
  npm run start:background
```

有请求正在执行或排队时，停止命令会退出，等待请求结束后再运行。更新沿用原目录中的账号和配置。Termux 安装入口和依赖可以通过离线测试核对，Android 真机的浏览器配对与 Google 生成需要单独验收。
