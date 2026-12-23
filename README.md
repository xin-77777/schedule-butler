# 日程管家 v1.2.0

繁體中文、離線優先的個人手機網頁應用程式（PWA），整合**定期行事曆**、**日用品與保養品 PAO 效期管理**、**同時最多兩瓶精華液防呆提醒**、**Gemini 2.5 Flash 拍照辨識效期與發票記帳**，以及 **JSON 備份／Olive Young 明細範本合併匯入**。

## 特色與技術規格

- **零建置純靜態架構**：HTML5 + Vanilla CSS + ES Modules，所有資源、`manifest.json` 與 `service-worker.js` 皆使用相對路徑 `./`，可直接部署至 GitHub Pages 子路徑。
- **清爽莫蘭迪設計**：鼠尾草綠＋暖米白配色，支援深色模式切換與單手操作底部固定導覽列（Bottom Tab Bar）。
- **離線優先與容量防護**：所有資料存於 `localStorage`，內建前端 Canvas 圖片自動壓縮（寬度 ≤ 1024px、JPEG 品質 0.8）。
- **AI 視覺辨識**：使用使用者自行設定於本機的 Gemini API Key（模型：`gemini-2.5-flash`），程式碼絕不寫死金鑰。

## 部署至 GitHub Pages（`xin-77777`）

在 `schedule-butler/` 目錄內初始化並推送至您的 GitHub Repository（例如 `schedule-butler` 或 `life-cycle-pocket`）：

```bash
git init
git add .
git commit -m "feat: initial release of 日程管家 v1.2.0 PWA"
git branch -M main
git remote add origin https://github.com/xin-77777/schedule-butler.git
git push -u origin main
```

接著於 GitHub Repository 的 **Settings → Pages → Build and deployment** 選擇 **Deploy from a branch** → `main` / `/ (root)` 儲存，稍候片刻即可透過：
`https://xin-77777.github.io/schedule-butler/` 開啟並加入手機主畫面。
