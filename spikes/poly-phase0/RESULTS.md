# Phase 0 spike：結果（2026-12-10）

`docs/PLAN-poly-3d.md` Phase 0 的決策關卡。這裡的程式碼是 spike：不是 package，不會發布，也不在 `npm test` 裡。
等〈待決事項〉的「放在哪裡」和「名稱」決定之後，Phase 1 再寫成正式的 TypeScript package。

```sh
node spikes/poly-phase0/run.mjs            # Node：決定性與效能
node spikes/poly-phase0/run.mjs --record   # 重新記錄 expected.json（改了場景之後）
node spikes/poly-phase0/build.mjs          # 瀏覽器 demo → spikes/poly-phase0/dist/demo.html
```

## 做了什麼

| 檔案 | 內容 |
| --- | --- |
| `gte.mjs` | 4.12 fixed-point 旋轉矩陣（用 core 的 `fixedSin`/`fixedCos`）、矩陣乘法、`rotTransPers`（整數除法投影）、`normalClip` 背面剔除 |
| `raster.mjs` | BGR555 framebuffer；flat、gouraud（4×4 dithering 到 5 bit）、affine 貼圖、貼圖乘頂點色（/128，同 PS1）；ordering table（不用 Z-buffer，同一 bucket 照加入順序） |
| `scene.mjs` | 原創場景：繞圈的材質箱子（程式產生的 64×64、16 色 CLUT 貼圖）加 12×12 gouraud 地面；near plane 直接剔除 |
| `run.mjs` | 600 幀的畫面 hash chain（決定性）、整幀成本、各種大小三角形的 raster 吞吐量 |
| `demo.html` / `demo.mjs` | 瀏覽器版：60 Hz 畫面、方塊數滑桿、量測、同一條 hash chain |

## 驗收結果

量測機器：Apple M1 Pro。Node v20.19.0；瀏覽器是 Claude 桌面 app 內建的 Chromium。

### 1. 效能：目標每幀 2,000 個以上的貼圖三角形，維持 60fps

| 情境 | 三角形（實際畫出） | 每幀 |
| --- | --- | --- |
| Node，3 個方塊加地面 | 260 | 0.37 ms |
| Node，150 個方塊 | 1,179 | 2.3 ms |
| Node，300 個方塊 | 2,112（填了 32 萬像素，約 4 倍畫面） | 4.1 ms |
| Chromium，300 個方塊（含轉 RGBA 和 `putImageData`） | 2,136 | 4.4 ms 中位數，5.4 ms p95 |

純 raster 吞吐量（Node，以 16.7 ms 換算成每幀三角形數）：

| 三角形邊長 | 貼圖 × 頂點色 | 只有貼圖 | gouraud |
| --- | --- | --- | --- |
| 16 px | 約 12,000 | | |
| 32 px | 約 4,700 | 約 8,700 | 約 6,300 |
| 64 px | 約 1,470 | | |

**及格**：2,000 多個貼圖三角形只用了不到三分之一的幀預算，剩下的時間夠遊戲邏輯和 GPU 混色模式使用。瓶頸在填充率，而不是三角形數量：4 倍 overdraw 時大約 4 ms。

### 2. 決定性：同一段輸入在 Node 和各瀏覽器得到相同的畫面 hash

- Node：600 幀的 hash chain `6c056ca9`（`expected.json`），每次執行都相同。
- Chromium：demo 頁的「Check determinism」得到 `6c056ca9`，和 Node 一致（336 ms）。
- **Firefox、Safari：尚未量測。** 全部都是整數運算（`Math.trunc` 除法、位移、`Math.imul` 雜湊），沒有用到 `Math.sin` 這類函數，所以預期會一致，但這一項要等實際在兩個瀏覽器上打開 `dist/demo.html` 比對 hash 才算通過。

### 3. 畫面：看得出 affine 扭曲、頂點抖動、排序穿插

- 排序穿插：**在畫面上看到了。** 300 個方塊互相重疊時，ordering table 以平均 Z 排序，會出現「後面的方塊蓋到前面」的 PS1 典型錯誤。
- 頂點抖動與 affine 扭曲：**設計上一定會發生**（頂點投影到整數像素；UV 在螢幕空間線性內插，沒有透視校正），但這個場景的方塊離鏡頭太遠、面太小，截圖上不明顯。Phase 1 要加一個靠近鏡頭的大斜面，才能在畫面上確認。

## 結論與建議

- **繼續做 Phase 1**，採用 software rasterizer。不需要改成 WebGL 加 shader 的備案。
- Phase 1 要注意：
  - 目前一幀的 snapshot 只有 framebuffer。換成 1024×512 VRAM 之後，dirty-region snapshot 是必要的，這和計畫的判斷一致。
  - near plane 目前直接剔除，地面靠近鏡頭的格子會突然消失。待決事項 5 需要決定 subdivision 還是剔除。
  - 要在中階筆電和手機上再量一次：M1 Pro 不算中階（待決事項 4）。
- 決策前還缺的：Firefox 和 Safari 的 hash 比對、在畫面上確認 affine 扭曲，以及〈待決事項〉1、2（放哪個 repo、package 名稱）。
