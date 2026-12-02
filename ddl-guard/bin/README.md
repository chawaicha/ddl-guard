# bin/ · 第三方二进制

这个目录放的是**别人的程序**，不是我们的代码。放进来是因为「拉人监督」要靠它把本机的只读监督口挂到公网上。

## cloudflared.exe

| | |
|---|---|
| 版本 | `2026.11.0`（built 2026-11-12T03:21 UTC） |
| 大小 | 52.8 MB |
| 来源 | https://github.com/cloudflare/cloudflared/releases |
| 下载地址 | https://github.com/cloudflare/cloudflared/releases/download/2026.11.0/cloudflared-windows-amd64.exe |
| SHA256 | `D5C1D82031DA6253DCDCFF64C944CD0FE063016EDEB2E4FD088075FC9BD52D0A` |
| 用途 | `scripts/tunnel.mjs` 里 `BIN` 指向它；把 `127.0.0.1:47824`（只读监督口）挂成临时公网地址 |
| 许可 | Apache-2.0（Cloudflare 官方发布） |

### 怎么确认手里这个没被换过

```powershell
Get-FileHash bin\cloudflared.exe -Algorithm SHA256
```

对不上就重新从上面的下载地址取一份。

### 怎么升级

1. 从 release 页下载新的 `cloudflared-windows-amd64.exe`，覆盖本文件；
2. 把本页的「版本 / 大小 / SHA256」三行改成新的；
3. 跑一次 `node .opencode/skills/ddl-guard/scripts/tunnel.mjs start` 确认还能建起来（`cloudflared --version` 也能对版本）。

### 两个已知的坑

- **它是 53 MB**。技能包体积基本就是它。要不要进版本库想清楚：不进，新机器上「拉人监督」就用不了；进，克隆会变慢。`tunnel.mjs` 在文件缺失时会明确报「找不到 cloudflared」并给出路径，不会静默失败。
- **连法要指定**。校园网/公司网常挡 QUIC（UDP 7844）和 IPv6，表现是域名分到了但边缘一律回 530。`tunnel.mjs` 现在默认先用 `--protocol http2 --edge-ip-version 4`，失败再退回默认，细节见技能里 `SKILL.md` 的「绕不开的坑」。

```bash
# 看现在这把还能不能用
cloudflared.exe --version
```
