# Moonlit Gallery：32-bit 時代 3D 限制展示

狀態（2026-12-13）：第一版完成，放在 `demos/moonlit-gallery/`（純 JS，跟 harbor-night 同樣的結構）。

## 定位

`firefly-night` 是 NES 限制的展示；這個 demo 是同一個想法搬到 32-bit 時代的 3D。一座夜間美術館，九個展區排成一列，每區展示一種限制。玩家用自由鏡頭走動，每區可以切換模式，也可以開分割畫面，左邊目前模式、右邊下一個模式，同一個畫面直接比較。畫面全部用實驗版 `@rosie-engine/poly` 畫，原創內容。

## 操作

| 按鍵                      | 作用                         |
| ------------------------- | ---------------------------- |
| 方向鍵 / WASD             | 前進後退、左右轉             |
| Q / E                     | 側移                         |
| R / F（PageUp / PageDown）| 抬頭、低頭                   |
| Space / M                 | 這個展區的下一個模式         |
| X / V                     | 分割畫面開關                 |
| Enter / N                 | 下一個展區（跳到最佳位置）   |
| Backspace / P             | 上一個展區                   |

手把：A 模式、X 分割、Start / Select 換展區、L / R 側移、左搖桿類比轉向與行走。走過門口進入別的展區，目前展區也會跟著換。

畫面上方是展區編號、名稱和即時計數（三角形數、填了多少像素，以及背面／太近／畫面外三種被剔除的面數），下方是模式名稱和兩行說明。

## 每個展區看什麼

1. **仿射貼圖**（MOSAIC FLOOR）：整片地板是一個大面，加一個斜坡和一面牆。AFFINE 時棋盤格沿對角線彎折；SUBDIVIDED 用 `near: 'subdivide'`、16 像素、4 層，彎折幾乎不見。
2. **頂點對齊**（WOBBLE ROOM）：慢慢轉的三層方塊和細長的吊飾。WHOLE PIXELS 是 poly 原本的整數像素投影；HALF PIXELS 用兩倍大的畫面、兩倍焦距畫，再每隔一點取回來，等於頂點落在半像素上，邊緣不會變糊。差別在動態時才明顯（量過輪廓抖動約少兩成），靜態截圖幾乎一樣。
3. **沒有深度緩衝**（CROSSED SLABS）：兩根交叉成 X、深度也交錯的板子（不管怎麼排都是一根整根蓋過另一根），一根磚柱穿過一塊牌子，還有一組由近到遠交給 ordering table 的方塊。三種模式：1024×4（預設）、16×256（同一格內照加入順序畫，遠的蓋過近的）、4096×1。
4. **近平面**（THE LONG WALL）：整片地板和一面沿西側的長磚牆都是單一大面，會伸到鏡頭後面。DROP 時兩者整個消失；CLIP 精確裁切；SUBDIVIDE 只丟掉前面的小塊，洞變小（細分會留下 T 型接縫的小裂縫，也是當年的樣子）。
5. **15-bit 色彩**（DUSK BANNER）：用頂點色做的暮色漸層布幕和一顆平滑打光的球。`fb.dither` 開關，關掉時看得到色帶。
6. **半透明**（GLASS CASES）：十六條鮮豔色條前面四片玻璃，各用一種混色（B/2+F/2、B+F、B−F、B+F/4）；下面一組紅藍 blend、一組紅藍 add 重疊。模式切換哪片較近（較晚畫）：blend 的重疊色會變，add 不變。
7. **貼圖色深**（THREE PAINTINGS）：同一張程式畫的夕陽，用 `quantizeTexture` 做成 16 色、256 色、直接色。中間大幅畫跟著模式換，兩側固定是 16 色和直接色作對照。第四個模式用 `subTexture` 的 texture window，把圖集的一角 32×32 重複貼滿大面。
8. **打光與霧**（STATUE ROW）：一排大理石雕像，每座有平面法線和角落法線兩個版本。模式：FLAT 1 燈、GOURAUD 1 燈、GOURAUD 3 色燈、霧 darken（有貼圖的面變黑，背景是霧色）、霧 mix。
9. **Render target**（MONITOR AND MIRROR）：監視器顯示另一台攝影機看 WOBBLE ROOM 的畫面；鏡子是把鏡頭對鏡面反射後畫進 render target，再用左右翻轉的 uv 貼上去。模式切換 128×64 和 32×16 的 target。

解析度（320 對 512 寬）沒有做：輸出固定是 320×240，而且另一個 demo（`wide-picture`）已經在處理寬畫面。

## 架構

```
src/content/  資料，不 import：九個展區的名稱、模式、說明和最佳位置（exhibits）、
              平面圖（map）、移動參數（tuning）、程式畫的貼圖和那張畫（textures）
src/sim/      決定性規則：按鍵、GridMap 碰撞、自由鏡頭、換展區和模式（state 只有整數和布林）
src/present/  場景只建一次（hall：牆和地磚；rooms-a/b/c：九個展區），每幀依 state
              擺好物件、決定 renderer 設定，view 負責畫（含兩倍取樣）、hud 畫面板
src/host/     瀏覽器頁面：輸入、展區清單、決定性驗證
test/         bot（固定腳本走完每個展區和模式）、replay（state 和畫面 hash 鏈對
              expected.json，加 --record 重錄）、rules（移動、碰撞、換展區、模式循環）
```

- PolyRenderer 的 `buckets`、`zShift` 在建構時就固定，所以每種大小各建一個；`nearMode` 和細分參數每次 render 前再設定。半像素模式暫時把相機的 `focal` 加倍。
- 每幀先 `fb.resetCounts()`，分割畫面兩次 viewport 渲染的計數會加總。
- 分割畫面用 `render(..., { viewport })` 畫兩次，每次先依該半邊的模式重新設定場景。
- render target 每幀都重畫（不管看不看得到），畫面才只取決於 state。
- Node 上一幀約 4 ms（含兩個 render target），HALF PIXELS 模式較慢。

## 狀態

- 完成：九個展區、分割畫面、HUD、bot replay 測試和規則測試、單檔 build（`node demos/moonlit-gallery/build.mjs`，約 67 kB）。
- 還沒做：在根目錄登記 build script 和 README 段落（由主線處理）、截圖或動畫、解析度展區。
- 鏡子是近似：沒有斜的裁切平面，所以用一個大約在鏡面深度的 near 值把牆裁掉；斜看時邊緣可能不完全對。
