<div align="center">

# RUBIKS

**3×3 Rubik's Cube AI Scanner · Pro CFOP + ZBLS/ZBLL Solver · 992-Alg Setup Trainer · 🖐️ Interactive 10-Finger Fingertrick Academy · Pro Stars & WCA AI Battle Arena.**

Giơ cục Rubik thật lên trước Webcam để **AI 2 tầng (ONNX WebGPU/WASM ~19–27ms/frame)** tự phát hiện khối xoay nghiêng, chống nhầm mọi logo hãng trên tâm Trắng &amp; đọc 9 ô màu chuẩn hóa CIELAB + tự xoay khớp 4,096 chiều Parity, giải tức thì (~6 ms) theo phong cách Speedcubing tích hợp **X-Cross, Keyhole, Back-Slot 0-Rotation, Winter Variation, Edge Control, ZBLS & 1-Look ZBLL**, học **20 kỹ thuật Fingertrick với mô phỏng 2 bàn tay 10 ngón đồng bộ 3D + máy tự phân tích Regrip + Metronome đo TPS**, luyện **992 công thức + 19 công thức Pro meta & 5 WR 3D Reconstructions**, và **đấu giải trực tiếp Bo3 / Bo5 / WCA Ao5 với 6 cấp độ AI từ Easy (~32s) đến 👑 Difficulty: Asian (~4.0s)**!

[![License: MIT](https://img.shields.io/badge/license-MIT-F59E0B.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![YOLOv8n-OBB ONNX](https://img.shields.io/badge/YOLOv8n--OBB-ONNX_WebGPU%2FWASM-10B981)
![Three.js](https://img.shields.io/badge/Three.js-WebGL_3D-000000?logo=threedotjs&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Verified Algs](https://img.shields.io/badge/Algorithms-992_Verified_100%25-10B981)
![AI Arena](https://img.shields.io/badge/AI_Battle-Bo3%20%7C%20Bo5%20%7C%20WCA_Ao5-F43F5E)

[Previews](#previews) · [Tính năng](#tính-năng-nổi-bật) · [🖐️ Học Fingertrick](#5--học-viện-fingertrick-tương-tác-10-ngón-tay-đồng-bộ-3d) · [Sao & Tricks](#6--sao--fingertricks-pro-yiheng-wang--xuanyi-geng--tymon--max-park--ruihang-xu) · [⚔️ Đấu AI (Bo3/Bo5/Ao5)](#7--đấu-giải-rubik-vs-ai--chuẩn-wca-bo3--bo5--wca-ao5) · [Kho 992 công thức](#kho-992-công-thức-xác-thực-100) · [Cài đặt](#cài-đặt--chạy-local)

<img src="docs/images/hero.png" alt="RubikS — CFOP, ZBLS & ZBLL Studio" width="100%">

</div>

---

## Previews

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-scanner-ai.png" alt="Quét Camera AI trực tiếp trên trình duyệt" width="100%">
      <p align="center"><sub><b>🧠 Quét Camera AI (100% trình duyệt)</b> — Giơ cục Rubik lên bất kỳ vị trí nào trước webcam: AI tự tìm mặt xoay nghiêng, lọc mặt hông, tự chụp rảnh tay &amp; tự xoay khớp 4,096 chiều Parity!</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-ai-2stage-verify.png" alt="Kiểm chứng AI 2 tầng: chặn logo nền, chống nhầm logo GAN/MoYu trên tâm Trắng, zoom khối cầm xa và nghiêng +20°" width="100%">
      <p align="center"><sub><b>📐 Kiểm chứng AI 2 Tầng (WebGPU · 9–27 ms)</b> — 4/4 PASS: loại bỏ 100% logo nền, chống nhầm logo GAN/MoYu xanh trên tâm Trắng, tự zoom khối cầm xa (~20% khung) &amp; bám nghiêng <code>+20°</code>!</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-solver.png" alt="Giải CFOP Tricks & ZBLS → ZBLL song song 5 chế độ" width="100%">
      <p align="center"><sub><b>Phân tích CFOP Tricks &amp; ZBLS → ZBLL</b> — So sánh trực tiếp 5 chế độ (2-Look / Full / Tricks / COLL / ZBLL), phát 3D từng nước, tô màu trigger &amp; giải thích trick.</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-library.png" alt="Thư viện 992 công thức F2L OLL PLL ZBLS ZBLL & Setup chuẩn" width="100%">
      <p align="center"><sub><b>Thư viện 992 Công thức &amp; Cách Setup</b> — Sơ đồ SVG sắc nét (PLL có mũi tên hoán vị góc/cạnh), công thức Setup chuẩn +AUF, chu kỳ lặp tự hồi &amp; mô phỏng 3D.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-fingertrick-bio-front.png" alt="Học Viện Fingertrick với bàn tay người thật 3D cơ sinh học Home Grip chuẩn MoYu WeiLong WRM V11 55.5mm" width="100%">
      <p align="center"><sub><b>🖐️ Học Viện Fingertrick (Bàn Tay Người Thật 3D · Động Học Ngược IK 25 Khớp)</b> — Tư thế Home Grip mở chữ V tự nhiên, tỷ lệ 1:1 chuẩn <code>WRM V11 55.5mm</code>, chọn size <code>XS → XL</code> hoặc nhập chính xác <code>mm</code>!</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-fingertrick-bio-back.png" alt="Góc nhìn Mặt Sau (B) hiển thị 8 ngón tay người thật 3D có móng tay bóng bám khít các góc UBR/DBL của WRM V11" width="100%">
      <p align="center"><sub><b>🔄 Vật Lý Tiếp Xúc Thực Tế (Sau B · Đỉnh U · Xoay Cổ Tay R)</b> — 8 ngón sau bám chuẩn từng viên sticker không xuyên nhựa, đầu ngón chạy bám theo đúng cung tròn tầng đang xoay!</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-trainer.png" alt="Trình tạo Combo 1-Setup F2L → OLL → PLL & ZBLS → ZBLL" width="100%">
      <p align="center"><sub><b>WCA Timer &amp; Trình tạo Combo 1-Setup</b> — Tự sinh 1 chuỗi Setup duy nhất từ cục đã giải cho combo nối nhịp <code>F2L → OLL → PLL</code>, <code>ZBLS → ZBLL</code>, kèm giáo án luyện tập.</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-pro-algs.png" alt="Công thức Tủ & Fingertricks của Yiheng Wang, Xuanyi Geng, Tymon, Max Park, Ruihang Xu" width="100%">
      <p align="center"><sub><b>Sao &amp; Fingertricks Pro</b> — 19 công thức meta hiện đại (RUD V/G-Perm, RUS S-Slice U-Perm, Wide <code>f R f'</code>, ZBLL WR) kèm hướng dẫn từng ngón tay &amp; 3D Lab.</sub></p>
    </td>
  </tr>
</table>

---

## 👑 Difficulty: Asian — Đấu Trường AI (WCA Bo3 · Bo5 · Ao5)

<div align="center">
  <img src="docs/images/banner-difficulty-asian.png" alt="RubikS — Difficulty: Asian (Hard Mode: Asian — Zero-Regrip vs ZB Prodigy)" width="100%">
</div>

<br/>

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-battle-ao5.png" alt="Chế độ WCA Ao5 5 lượt và Inspection 15s chuẩn luật WCA" width="100%">
      <p align="center"><sub><b>🏆 Thể thức WCA Ao5 + Inspection 15s</b> — Bảng đấu 5 lượt cắt Best/Worst tự động cùng đồng hồ Inspection chuẩn WCA (cảnh báo 8s/12s, quá 15s phạt +2s).</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-battle-race.png" alt="Đua 3D thời gian thực với BOSS ZB Prodigy" width="100%">
      <p align="center"><sub><b>⚡ Đua 3D Thời Gian Thực</b> — Bạn giải Rubik thật trên tay trong lúc AI xoay khối Rubik 3D trực tiếp theo từng giai đoạn (Cross → F2L → ZBLS → ZBLL) ở đúng tốc độ TPS thực.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/preview-battle-result.png" alt="Hậu trận chấm phạt +2s/DNF và mở khóa lời giải 40 HTM X-Cross → Keyhole → ZBLS → ZBLL của AI" width="100%">
      <p align="center"><sub><b>🧠 Hậu trận &amp; Mở khóa Lời giải AI (40 HTM · 3.62s)</b> — Chấm luật <code>OK / +2s / DNF</code>, xem toàn bộ trick thật AI vừa dùng (<code>X-Cross → Keyhole → ZBLS → 1-Look ZBLL</code>) và bấm nghiệm lại 3D!</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/preview-battle.png" alt="Đấu Bo5 Chung kết với BOSS Zero-Regrip CFOP God" width="100%">
      <p align="center"><sub><b>🐉 Chung kết Bo5 · BOSS Zero-Regrip</b> — Thanh tỉ số đối kháng 5 lượt chạm 3 thắng, theo dõi thành tích Thắng–Thua từng cấp độ &amp; bảng trao cúp vô địch.</sub></p>
    </td>
  </tr>
</table>

---

## Tính năng nổi bật

### 1. 🧠 Quét Rubik Bằng Camera AI 2 Tầng (100% Trình Duyệt — Không Cần Backend)
- **Kiến trúc AI 2 tầng (Chống nhận nhầm logo nền + Cực nhạy khi cầm xa)**:
  - **Tầng 1 (Phát hiện nguyên khối 3D — SSDLite320 MobileNetV3 ONNX, 8.6 MB)**: Chỉ khóa đúng khối Rubik thật, loại bỏ 100% logo/poster/vật thể màu nền; tự động chạy lượt zoom 2 khi bạn cầm Rubik ở xa (~20% khung hình).
  - **Tầng 2 (Crop cận cảnh 1.48× → Đọc mặt & 9 ô xoay nghiêng — YOLOv8n-OBB ONNX, 12 MB)**: Phóng lớn khối Rubik lên 3–4 lần trước khi đọc 9 ô màu và lọc mặt hông 3D, tốc độ chỉ **~19–27 ms/frame** trên WebGPU (tự fallback về WASM SIMD).
- **Chống nhầm mọi logo hãng trên nắp tâm & Tương thích mọi hệ sắc độ màu**: Lấy mẫu 12 điểm ôm sát 4 góc ngoài cùng của viên tâm (miễn nhiễm với **GAN, MoYu, X-Man Tornado, QiYi, DaYan, YuXin, MonsterGo** — kể cả logo dải ngang lớn hay logo đa màu!), đồng thời tự động dò zoom vùng trung tâm cho cam laptop `1280×720` cầm xa (~13–17% khung hình) và tự thích nghi sắc độ cho cả khối **chuẩn, Pastel/Macaron, Neon hay Đỏ trầm** qua 6 màu tâm thực tế!
- **Quét tự do 6 mặt bất kỳ + Chụp rảnh tay siêu nhạy**: Tự nhận mặt (`F/R/B/L/U/D`) từ tâm, lọc chớp 3 khung hình, tự chụp sau ~0.45s giữ yên và tự mở khóa ngay lập tức khi bạn xoay sang mặt kế tiếp. Có sẵn nút chuyển nhanh sang **Khung cố định** cho máy cấu hình thấp.
- **Dual-Fusion AI + CIELAB 6 tâm + Tự xoay khớp 4,096 chiều Parity (`0.49 ms`)**: Kết hợp xác suất màu từ AI với không gian **CIE L\*a\*b\*** chuẩn hóa từ 6 tâm thực tế + tối ưu *2-opt swap* đúng 9 ô/màu, rồi tự duyệt toàn bộ $4^6 = 4,096$ tổ hợp xoay `0°/90°/180°/270°` + tự sửa 1 cặp màu nghi ngờ theo 3 định luật Parity WCA!
- Hỗ trợ bổ sung **Nhập / Random Scramble WCA** (tự động lật `z2` sang đáy Trắng CFOP) và **Tô màu thủ công** (chạm liên tiếp 1 ô để xoay vòng 6 màu).

### 2. 🧠 Giải CFOP thực chiến + Tricks + ZBLS → ZBLL (~6 ms/solve)
Chuyển đổi tức thì **5 chế độ giải trên cùng một cục Rubik** để so sánh số nước (HTM), số lần xoay cube và trick sử dụng:

| Chế độ | Mô tả | Đặc trưng nổi bật |
| :--- | :--- | :--- |
| **CFOP 2-Look** | 2-Look OLL + 2-Look PLL | Mốc cơ bản (~75 HTM) để đối chiếu độ hiệu quả khi học nâng cao |
| **CFOP Full** | Cross + 41 F2L + 57 OLL + 21 PLL | CFOP chuẩn giải đấu (~55.8 HTM) |
| **CFOP + Tricks** | Full CFOP + kho trick thực chiến | **X-Cross**, **Keyhole**, **Back-Slot 0-Rotation**, **Winter Variation (OLL Skip)**, **Edge Control / Sledgehammer né Dot OLL** |
| **CFOP + COLL** | ZBLS + 40 COLL + EPLL | Định hướng + hoán vị 4 góc tầng cuối → chỉ còn EPLL (`Ua/Ub/H/Z`) |
| **ZBLS → ZBLL** | 302 ZBLS + 472 ZBLL (+21 PLL) | Hoàn thành slot cuối + lật 4 cạnh vàng → **giải trọn tầng cuối trong 1 Look duy nhất (~50.3 HTM)** |

- **Cross / Color Neutral**: Chọn giải đáy **Trắng**, **Vàng**, **Dual CN (Trắng/Vàng)** hoặc **Full Color Neutral (6 màu)** kèm bảng so sánh số nước Cross/X-Cross từng màu.
- **Trình phát 3D từng nước đi**: Play/Pause, tiến/lùi từng move, chỉnh tốc độ, góc nhìn nhanh (`CFOP / Đỉnh U / Đáy D / Sau`), bấm trực tiếp bất kỳ nước nào để nhảy tới đúng trạng thái đó.
- **Phân tích để nghiệm & học**: Mỗi bước hiển thị sơ đồ 2D, tô màu trigger (**Sexy Move**, **Sledgehammer**, **Sune**, **Wide**, **M-Slice**, **Rotation**), giải thích lý do chọn trick, danh sách **cách giải thay thế để so sánh**, và nút bấm đưa thẳng các case vừa gặp vào **Timer luyện tập**.

### 3. 📚 Thư viện 992 Công thức & Trình xem Setup chuẩn
- Đầy đủ 8 bộ công thức **F2L, OLL, PLL, COLL, WV, VHLS, ZBLS, ZBLL** với bộ lọc theo nhóm hình, tìm kiếm theo tên/ký hiệu move, đánh dấu yêu thích ★ và tiến độ thành thạo (`Chưa học / Đang tập / Thành thạo`).
- Mỗi case hiển thị **công thức Setup chuẩn từ cục đã giải** (kèm `+AUF`), **chu kỳ lặp tự hồi (Cycle Order)**, **mô phỏng 3D + sơ đồ 2D**, nhiều biến thể Pro và ghi chú cá nhân.

### 4. ⏱️ Luyện tập (WCA Timer) & Trình tạo Combo Thao tác
- **WCA Spacebar Timer**: Giữ phím `Space` (chuyển xanh sẵn sàng) → thả để chạy → bấm phím bất kỳ để dừng; thống kê **Best, Ao5, Ao12** và chế độ **Ưu tiên case yếu / chậm (Spaced Repetition)** hoặc luyện đúng các case từ lần giải thực tế vừa lưu.
- **Trình tạo Combo 1-Setup thực chiến**: Tự động ghép và rút gọn **1 chuỗi Setup duy nhất từ cục đã giải** cho các giáo án `F2L → OLL → PLL`, `ZBLS → ZBLL`, `OLL → PLL`, có nút copy trọn bộ giáo án (5–20 bài) và mô phỏng chạy 3D toàn bộ combo.
- **10 bài tập Lặp tự hồi (Fingertrick Loops)**: Sexy ×6, Left Sexy ×6, Sledgehammer ×6, Back-Slot F2L Flow, Sune + Anti-Sune, T-Perm ×2, Jb-Perm ×2, M-Slice Ua ×3, H-Perm ×2, ZBLL 2-Gen ×3.

### 5. 🖐️ Học Viện Fingertrick Tương Tác (Bàn Tay Người Thật 3D · Vật Lý Tiếp Xúc IK 25 Khớp · WRM V11 55.5 mm)
- **Lưới Bàn Tay Người Thật 3D + Động Học Ngược IK Chống Xuyên Nhựa (`SkinnedMesh` WebXR MIT · [`realisticHands.ts`](src/cube/realisticHands.ts), [`Cube3D.tsx`](src/components/Cube3D.tsx), [`handModel.ts`](src/data/handModel.ts))**:
  - Sử dụng mô hình bàn tay giải phẫu liền khối thật (`hand-left.glb`, `hand-right.glb` — **2,314 đa giác, 25 khớp xương**) ở đúng **tư thế cơ sinh học speedcubing tự nhiên** (2 cổ tay mở góc chữ V ra hai bên, lòng bàn tay nghiêng sấp ~22° ôm hai hông, 2 ngón cái tách đối xứng trên `FL/FR` để thoáng tâm mặt trước, 8 ngón sau bám chuẩn `UBL/UBR · BL/BR · DBL/DBR`).
  - **Vật lý tiếp xúc & bám cung xoay thực tế**: bộ giải IK có giới hạn khớp giải phẫu + chống xuyên khối **MoYu WeiLong WRM V11 (`55.5 mm`)** giúp mỗi đầu ngón thực sự đẩy bám theo đúng cung tròn quay của tầng Rubik (`U / U' / U2 kép / Push U / Pinch U / F / F' ngón cái / D / D' / M' / S`), còn khi đánh `R / R' / L / L'` cổ tay xoay đồng bộ ~70° theo đúng mặt xoay (kèm hiệu ứng nhấc tay khi gặp Regrip).
  - **Vật liệu da PBR (`MeshPhysicalMaterial`)** có bản đồ lỗ chân lông, hiệu ứng lông tơ `sheen`, chuyển sắc mu/lòng bàn tay, **10 móng tay 3D bóng có bán nguyệt lunula**, cùng ánh sáng studio IBL (`RoomEnvironment`) và lớp phủ UV bóng cho WRM V11.
  - **Chọn size tay (`XS 155mm` / `S 170mm` / `M TB 183mm` / `L 196mm` / `XL 212mm`) hoặc nhập chính xác số đo tay thật (`Dài tay` & `Rộng lòng` bằng `mm`)**: khối WRM V11 giữ nguyên tỷ lệ `55.5 mm` làm chuẩn để bàn tay 3D co giãn đúng thực tế tay bạn + gợi ý kỹ thuật tối ưu theo kích cỡ tay!
  - Tích hợp nút **Bật/Tắt Tay 3D**, chế độ **`👁️ Da thật` / `👁️ X-Ray`** bán trong suốt để soi xuyên màu sticker, 4 góc camera nhanh (**`Chuẩn / Sau (B) / Đỉnh (U) / Đáy (D)`**), đồng bộ với sơ đồ 2D ([`HandVisualizer.tsx`](src/components/HandVisualizer.tsx)) ở tốc độ slow-motion `0.25x → 1.0x`.
- **Lộ trình 20 Kỹ thuật chia 4 Cấp độ (Sub-30 → Sub-5)**: từ *Home Grip, U/U' 2 ngón trỏ, Double-Flick U2, Ngón cái F', Áp út D/D'* đến *Push U/U', D2 kép, M2/M', Wide f/r, Sledgehammer 0-regrip, S-Slice, Xoay kép U' D, Pinch U, Drag U', Rolling TPS & Chuỗi 0-Regrip* — lưu tiến độ thành thạo `localStorage`.
- **Máy tự phân tích Fingertrick cho BẤT KỲ công thức nào**: Dán công thức tự do hoặc nạp từ 992 case → tự mô phỏng thế cổ tay Trái/Phải qua từng nước đi, chấm **Điểm độ mượt (`0–100`)**, đếm số lần **Regrip**, chỉ ra kỹ thuật Pro và phát 3D + 10 ngón từng bước.
- **Phòng tập Metronome WebAudio & 16 Bài Drill đo TPS tự hồi**: Gõ nhịp đều `2.0 → 12.0 TPS` + WCA Spacebar Timer tính TPS thực (`Sexy ×6`, `Double-Flick U2/D2`, `M2 U2 ×4`, `Sledge ×6`, `RUS Ua ×3`, `RUD V-Perm ×2`, `T-Perm ×2`, `Jb-Perm ×2`, `Yiheng RU Ub ×3`...), xếp hạng đến **👑 Difficulty: Asian** và lưu kỷ lục PB TPS cá nhân!

### 6. ⭐ Sao & Fingertricks Pro (Yiheng Wang · Xuanyi Geng · Tymon · Max Park · Ruihang Xu)
- **19 Công thức "Tủ" Meta Hiện Đại (xác thực 100%)**: RUD V-Perm (`0 rotation`), trọn bộ 4 RUD G-Perm (`Ga/Gb/Gc/Gd` làm kép `U' D` đồng thời), RUS S-Slice U-Perm (`R2 U' S' U2 S U' R2` chỉ 7 STM), RU Ua/Ub-Perm của Yiheng Wang (chốt WR 3.08s), Wide `f R f'` / `U' f R' f'` nhét Back-Slot 0-rotation, Wide `r U R' U' M` F2L, và các ZBLL chốt kỷ lục thế giới của Xuanyi Geng — kèm Setup chuẩn, hướng dẫn chi tiết từng ngón tay và nút luyện thẳng trên WCA Timer.
- **Tái hiện 3D 5 Lời giải Kỷ lục Thực Chiến (xác thực toán học 100%)**:
  - **Xuanyi Geng — 2.51s WR Single (2026)** · 32 STM · XX-Cross + Back-Slot + ZBLS + 1-Look ZBLL
  - **Xuanyi Geng — 3.05s WR Single (2025)** · 33 STM · 0-Rot Back-Slots First + 9-Move ZBLL
  - **Yiheng Wang — 3.08s WR Single (2025)** · 42 HTM · 0-Rot F2L + Multislot Cancel + OLL Skip + RU Ub-Perm
  - **Max Park — 3.13s WR Single (2023)** · 31 HTM · Pseudo XX-Cross + Wide `d` + Fat Anti-Sune OLLCP Skip
  - **Tymon Kolasiński — 3.85s (2025)** · 49 HTM · Pseudo XX-Cross (`E'/u`) + Sledge ZBLS + 1-Look ZBLL
  - Có nút **"So sánh với AI Solver"** để đối chiếu ngay lời giải của RubikS trên đúng scramble thi đấu WCA đó!
- **8 Kỹ thuật Fingertrick Pro**: Push `U/U'`, Pinch & Home-Grip `F/F'`, Double-Flick `U2/D2`, Simultaneous `U' D` / `D' U`, Wide `f/f'`, S-Slice Index Flick, M-Slice Ring Flick, và Rolling TPS — kèm bài tập lặp tự hồi mô phỏng 3D.

### 7. ⚔️ Đấu Giải Rubik vs AI — Chuẩn WCA (Bo3 · Bo5 · WCA Ao5)
Đua trực tiếp theo đúng thể thức giải đấu (**Bo3 chạm 2**, **Bo5 chạm 3**, **WCA Ao5 5 lượt cắt Best/Worst**, hoặc **1 Ván**) với luật **Inspection 15s (cảnh báo 8s / 12s, quá 15s phạt +2s, quá 17s DNF)** và nút chấm phạt **`+2s / DNF`** chuẩn WCA. Mỗi AI **thực sự giải cục Rubik 3D thời gian thực trên cùng 1 scramble** bằng bộ công thức và tốc độ TPS riêng:

| Cấp độ | Đối thủ AI | Bộ công thức & Tư duy nạp sẵn | Thời gian TB |
| :--- | :--- | :--- | :---: |
| **🌱 Dễ** | Tân Binh CFOP | Cross Trắng + F2L cơ bản + 2-Look OLL/PLL (~72 HTM · 2.2 TPS) | **~32.7s** |
| **⚡ Trung Bình** | Cuber Phong Trào | Cross Trắng + 41 F2L + Full OLL/PLL nhịp vừa (~58 HTM · 3.5 TPS) | **~16.4s** |
| **🔥 Khó** | Cao Thủ Giải Đấu | Dual CN (Trắng/Vàng) + Back-Slot 0-Rot + Full OLL/PLL (~56 HTM · 5.5 TPS) | **~10.2s** |
| **💀 Rất Khó** | Đại Kiện Tướng Efficiency | Full CN 6 màu + X-Cross + Keyhole + Winter Variation + Edge Control (~53 HTM · 8.2 TPS) | **~6.5s** |
| **👑 Difficulty: Asian** | **Zero-Regrip (CFOP God)** | Full CN + X-Cross + CFOP Zero-Regrip siêu tốc (~51.6 HTM · **12–14 TPS**) | **~4.2s** |
| **👑 Difficulty: Asian** | **ZB Prodigy (1-Look LL)** | Full CN + X-Cross + Keyhole + **302 ZBLS + 493 1-Look ZBLL** (~46.8 HTM · **11.5–13.5 TPS**) | **~4.0s** |

- Ngay sau mỗi lượt, lời giải đầy đủ từng bước + trick của AI được mở khóa để bạn bấm **"Nghiệm lời giải 3D của AI"** và học trực tiếp từ chính ván vừa đấu!

### 8. 📓 Nhật ký Giải thực tế & Tiến độ
- Lưu cục bộ (`localStorage`) lịch sử các lần giải, tự động thống kê **Top case xuất hiện nhiều nhất trong thực chiến**, hiển thị thanh tiến độ thành thạo của cả 8 tập công thức, và cho phép mở lại 3D hoặc tạo bài tập ngay từ bất kỳ lần giải cũ nào.

---

## Kho 992 công thức xác thực 100%

Toàn bộ cơ sở dữ liệu trong [`src/data/`](src/data/) được biên dịch và kiểm chứng tự động bằng [`scripts/build_alg_db.ts`](scripts/build_alg_db.ts) thông qua Cube Engine 3D:

| Bộ công thức | Số case xác thực | Độ phủ không gian trạng thái | Ghi chú |
| :--- | :---: | :---: | :--- |
| **F2L** | **41 / 41** | 149 / 149 trạng thái U+FR (100%) | Kèm nhiều biến thể 0-rot, Back-slot, Sledge |
| **OLL** | **57 / 57** | 100% (14 nhóm hình CubeSkills) | Có gắn nhãn 2-Look OLL |
| **PLL** | **21 / 21** | 100% (EPLL, CPLL, Adj, G-Perms, Diag) | Kèm mũi tên hoán vị & mẹo nhận diện |
| **COLL** | **40 / 40** | 100% (T, U, L, H, Pi, S, AS) | Giải 4 góc khi đã có Chữ Thập Vàng |
| **Winter Variation (WV)** | **27 / 27** | 100% (FR Last Slot) | Nhét F2L-4 bỏ qua hoàn toàn OLL |
| **VHLS** | **32 / 32** | 100% (4 nhóm cơ bản) | Tập con ZBLS dễ học nhất |
| **ZBLS** | **302 / 302** | 1,192 / 1,192 trạng thái U+FR+EO (100%) | Đảm bảo 4/4 cạnh vàng đúng sau F2L-4 |
| **ZBLL** | **472 / 472** (+21 PLL = **493**) | 100% (T:72, U:72, L:72, H:40, Pi:72, S:72, AS:72) | Tổng hợp đa biến thể từ Jabari/Justin/Tao, Juliette & AlgDB |
| **Tổng cộng** | **992 case** | **100% đã kiểm chứng toán học** | 0 lỗi cú pháp, 0 công thức sai |

---

## Hướng dẫn quét Camera 6 mặt chuẩn WCA

Ứng dụng dùng hệ tọa độ CFOP chuẩn (đáy **Trắng `D`**, đỉnh **Vàng `U`**, trước **Xanh lá `F`** — tương đương lật `z2` từ chuẩn WCA `U=Trắng, F=Xanh lá, R=Đỏ`):

| Bước | Mặt | Tâm hướng vào Camera | Tâm giữ ở phía TRÊN | Thao tác xoay từ bước trước |
| :---: | :---: | :---: | :---: | :--- |
| 1 | **F** | 🟩 Xanh lá | 🟨 Vàng | Bắt đầu với mặt Xanh lá trước cam |
| 2 | **R** | 🟧 Cam | 🟨 Vàng | Xoay Rubik sang trái 90° (`y`) |
| 3 | **B** | 🟦 Xanh dương | 🟨 Vàng | Tiếp tục xoay sang trái 90° (`y`) |
| 4 | **L** | 🟥 Đỏ | 🟨 Vàng | Tiếp tục xoay sang trái 90° (`y`) |
| 5 | **U** | 🟨 Vàng | 🟦 Xanh dương | Quay lại mặt Xanh lá rồi cúi mặt Vàng xuống (`x'`) |
| 6 | **D** | ⬜ Trắng | 🟩 Xanh lá | Từ mặt Xanh lá ngửa mặt Trắng lên (`x`) |

> **Mẹo:** Quét đủ cả 6 mặt để thuật toán **CIELAB 6 tâm** tự động hiệu chỉnh màu ánh sáng phòng, sau đó chỉ cần chạm nhẹ lên sơ đồ 2D nếu có 1–2 ô bị chói đèn.

---

## Kiến trúc & Điểm nhấn kỹ thuật

1. **Cube Engine dựng từ hình học 3D ([`src/cube/cubeState.ts`](src/cube/cubeState.ts))**
   - Mọi bảng hoán vị 54 sticker của đủ 18 nhóm nước đi (`U D R L F B`, wide `u d r l f b / Rw...`, slice `M E S`, rotation `x y z`) đều được sinh tự động từ ma trận xoay số nguyên 3D chính xác quanh trục $(X, Y, Z)$, loại bỏ hoàn toàn nguy cơ sai chỉ số thủ công.
   - Hỗ trợ đầy đủ `invertAlg`, `simplifyAlg`, `mirrorAlgLR`, `mirrorAlgFB` (Back-Slot F2L), `conjugateAlgY` và `getAlgOrder`.
2. **Optimal Cross & X-Cross IDA\* với 2-Edge / 1-Pair PDB ([`src/solver/crossSolver.ts`](src/solver/crossSolver.ts))**
   - Tự động sinh bảng chuyển trạng thái cạnh/góc từ Cube Engine và dựng 2 bảng Pattern Database cặp cạnh (`576` trạng thái) + 4 bảng PDB cặp F2L (`576` trạng thái) trong `< 2 ms`.
   - Tìm **Cross tối ưu** (0–8 nước) trong ~2–4 ms và tự tìm **X-Cross** (giải đồng thời Cross + 1 cặp F2L) chỉ trong ~5–15 ms.
3. **Chữ ký trạng thái bất biến Post-AUF ([`src/cube/signatures.ts`](src/cube/signatures.ts))**
   - Chuẩn hóa vòng màu `{F → R → B → L}` trên tầng U giúp tra cứu **OLL, PLL, COLL, ZBLL** và **F2L / ZBLS / WV** ở độ phức tạp $O(1)$ bất kể màu đáy (Color Neutral) hay góc AUF cuối.

---

## Cấu trúc thư mục

```text
RubikS/
├── docs/images/                # Hero banner 3D, Banner Difficulty: Asian & 10 ảnh preview thực tế
├── public/models/
│   ├── cube-detector.onnx      # Tầng 1: Phát hiện nguyên khối 3D SSDLite320 (8.6MB, Apache-2.0)
│   └── rubik-yolov8-obb.onnx   # Tầng 2: Đọc mặt & 9 ô xoay nghiêng YOLOv8n-OBB (12MB, MIT)
├── scripts/
│   └── build_alg_db.ts         # Script biên dịch & xác thực toán học 992 công thức
├── src/
│   ├── cube/
│   │   ├── types.ts            # Hệ màu WCA/CFOP & kiểu dữ liệu lõi
│   │   ├── cubeState.ts        # Cube Engine 3D, parser, mirror, simplify, scramble
│   │   ├── validator.ts        # Kiểm tra 9 ô/màu, hệ tâm WCA & 3 định luật parity
│   │   ├── signatures.ts       # Chữ ký chuẩn hóa O(1) cho F2L/ZBLS/WV/OLL/COLL/PLL/ZBLL
│   │   └── triggers.ts         # Phân tích trigger & gợi ý fingertrick
│   ├── data/
│   │   ├── algDb.ts            # Index tra cứu O(1) & 10 bài tập Fingertrick Loop
│   │   ├── fingertricks.ts     # Bộ mô phỏng thế cổ tay/ngón, 20 bài học 4 cấp & 16 Drill TPS
│   │   ├── proStars.ts         # 19 công thức Pro, 5 WR Reconstructions & 8 Fingertricks
│   │   └── *.json              # f2l, oll, pll, coll, wv, vhls, zbls, zbll (đã xác thực)
│   ├── scanner/
│   │   ├── yoloDetector.ts     # YOLOv8n-OBB ONNX (WebGPU/WASM), lattice OBB tilt & overlay renderer
│   │   ├── cvDetector.ts       # Lọc chói specular, đo độ ổn định tự chụp & âm chụp WebAudio
│   │   └── colorClassifier.ts  # Dual-Fusion YOLO+CIELAB 6 tâm & tự xoay khớp 4,096 chiều Parity
│   ├── solver/
│   │   ├── crossSolver.ts      # IDA* Optimal Cross & X-Cross Solver
│   │   ├── f2lSolver.ts        # F2L Tricks (Keyhole, Back-Slot, WV, Edge Control, ZBLS)
│   │   ├── llSolver.ts         # 2-Look / Full OLL+PLL / COLL+EPLL / 1-Look ZBLL
│   │   ├── cfopSolver.ts       # Bộ điều phối giải, so sánh CN & tổng hợp điểm tối ưu
│   │   └── aiOpponents.ts      # 6 hồ sơ AI (Dễ → Trùm Cuối Châu Á) & bộ lập lịch TPS thực
│   ├── components/
│   │   ├── CameraScanner.tsx   # Giao diện quét cam AI, nhập scramble, tô màu thủ công
│   │   ├── SolveAnalyzer.tsx   # Trình phát 3D & thẻ phân tích từng bước
│   │   ├── AlgLibrary.tsx      # Thư viện 992 case & trình kiểm tra Setup/3D
│   │   ├── TrainerStudio.tsx   # WCA Timer, Combo 1-Setup Generator & Loop Drills
│   │   ├── FingertrickStudio.tsx # Học viện 20 kỹ thuật, máy phân tích ngón & Metronome TPS
│   │   ├── HandVisualizer.tsx  # Sơ đồ 2 bàn tay 10 ngón SVG sáng đèn đồng bộ 3D
│   │   ├── ProStarsStudio.tsx  # Studio công thức Sao, WR 3D Replay & 8 Fingertricks
│   │   ├── AIBattleArena.tsx   # Đấu giải vs AI 3D (Bo3 / Bo5 / WCA Ao5 + Inspection 15s + +2s/DNF)
│   │   ├── SolveNotebook.tsx   # Nhật ký lịch sử giải & thống kê tiến độ
│   │   ├── Cube3D.tsx          # Renderer 3D Three.js xoay mượt từng lớp
│   │   ├── CaseDiagrams.tsx    # Sơ đồ SVG OLL, PLL (có mũi tên), ZBLL, F2L & 2D Net
│   │   └── TriggerDisplay.tsx  # Tô màu trực quan các cụm trigger
│   ├── store/
│   │   └── progressStore.ts    # Lưu trữ localStorage (nhật ký, bookmark, mastery, stats)
│   ├── App.tsx
│   └── main.tsx
├── index.html
├── package.json
└── vite.config.ts
```

---

## Cài đặt & Chạy Local

**Yêu cầu:** Node.js >= 18 và npm.

```bash
# 1. Clone dự án
git clone https://github.com/NDPT-LA/RubikS.git
cd RubikS

# 2. Cài đặt dependencies
npm install

# 3. Chạy môi trường phát triển (mở http://localhost:5173)
npm run dev
```

Build bản production:

```bash
npm run build
npm run preview
```

> **Lưu ý về Camera:** Trình duyệt cho phép truy cập webcam (`getUserMedia`) trên `http://localhost` hoặc HTTPS. Khi chạy lần đầu, hãy nhấn **Cho phép (Allow)** quyền truy cập Camera.

---

## Phím tắt nhanh

| Màn hình | Phím tắt | Tác dụng |
| :--- | :---: | :--- |
| **Quét Camera** | `Space` hoặc `Enter` | Chụp mặt Rubik hiện tại và tự chuyển mặt kế tiếp |
| **WCA Drill Timer** | Giữ `Space` → Thả | Sẵn sàng (đèn xanh) và bắt đầu bấm giờ |
| **WCA Drill Timer** | Phím bất kỳ (khi đang chạy) | Dừng đồng hồ, lưu thành tích & sinh case tiếp theo |
| **⚔️ Đấu Giải vs AI** | `Space` (lần 1) | Bắt đầu **15s Inspection WCA** (cảnh báo 8s / 12s, quá 15s phạt +2s) |
| **⚔️ Đấu Giải vs AI** | Giữ `Space` → Thả | Xuất phát đua thời gian thực cùng AI trên cùng 1 scramble |
| **⚔️ Đấu Giải vs AI** | Phím bất kỳ → `Space` | Dừng đồng hồ, xem lời giải của AI & chuyển sang lượt kế tiếp |

---

## Kiểm chứng & Benchmark

Kết quả stress-test tự động trên 200 lần giải ngẫu nhiên (40 scramble WCA × 5 phương pháp, kiểm tra độc lập bằng cách chạy lại `fullAlg` lên trạng thái ban đầu và xác nhận `isSolved() === true`):

| Phương pháp | Tỉ lệ giải đúng | Số nước trung bình | Thời gian giải TB |
| :--- | :---: | :---: | :---: |
| **CFOP 2-Look** | 40 / 40 (100%) | 75.0 HTM | 1.9 ms |
| **CFOP Full** | 40 / 40 (100%) | 55.8 HTM | 6.2 ms |
| **CFOP + Tricks** | 40 / 40 (100%) | 55.7 HTM | 6.5 ms |
| **CFOP + COLL** | 40 / 40 (100%) | 56.5 HTM | 5.9 ms |
| **ZBLS → ZBLL** | 40 / 40 (100%) | **50.3 HTM** | 6.0 ms |

---

## Ghi nhận & Giấy phép

- Dự án phát hành theo giấy phép **MIT** (xem tệp [`LICENSE`](LICENSE)).
- Các tập công thức speedcubing (F2L, OLL, PLL, COLL, WVLS, VHLS, ZBLS, ZBLL) được tổng hợp, làm sạch và kiểm chứng toán học 100% từ nguồn mở MIT của [tao-yu/Alg-Trainer](https://github.com/tao-yu/Alg-Trainer).
- Trọng số mô hình nhận diện AI chạy trực tiếp trên trình duyệt qua [ONNX Runtime Web](https://onnxruntime.ai/):
  - Tầng 1 (`public/models/cube-detector.onnx` — SSDLite320 MobileNetV3) từ dự án mã nguồn mở giấy phép **Apache-2.0** [10FX/cubevision](https://github.com/10FX/cubevision).
  - Tầng 2 (`public/models/rubik-yolov8-obb.onnx` — YOLOv8n-OBB) từ dự án mã nguồn mở giấy phép **MIT** [ThatLinuxGuyYouKnow/rubik-ar](https://github.com/ThatLinuxGuyYouKnow/rubik-ar).
- Tư liệu tái hiện 5 lời giải kỷ lục thi đấu chính thức (WR/ER) tham khảo từ cơ sở dữ liệu cộng đồng [reco.nz](https://reco.nz) và đã kiểm chứng giải đúng 100% qua Cube Engine.
