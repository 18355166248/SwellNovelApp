# 书架联动首页生成记录

日期：2026-10-23。工具：内置 Image Gen。文件：`linked-library-v2.png`。

基于本目录 `book-library.png` 和 `book-journal.png` 细化，生成前已查看并作为图片参考传入。用户确定同一功能同时提供按书和按年份，当前及后续书架需关联。

图中数据与关联状态用于交互演示，不是当前设备书库快照。没有通过该设计操作导入、绑定或修改任何真实记录。封面为设计示意。

## 完整提示词

```text
Use case: ui-mockup. Revise the supplied Chinese mobile reading-journal design for the existing 轻读 app. User has chosen BOTH book browsing and year browsing, and wants journals linked to the active reading bookshelf. Produce ONE integrated primary screen, not several alternatives, not a presentation board. Logical viewport 390 x 844, high resolution natural tall mobile ratio. Reference images are existing design language; retain warm #eceae3 page, ivory/white grouped surface, teal #1f3d3a / #2e6b5e, ink #22271f, muted #7a8079, subtle gold, 14–16px readable Chinese body, 24–28px header, 14–18px corner radii. App content only, edge to edge; no phone, bezel, notch, OS clock, status bar, home indicator or outer decoration. Current date 2026-10-23 Asia/Shanghai; exact historical dates below. This is a design mock using illustrative bookshelf-link states, not a live personal data report. Do not invent aggregate statistics, scores, ratings, dates, chapter titles, authors, or note counts.
Top: back chevron, "阅读手记", restrained ellipsis. Subtitle "书架与回忆，都在这里".
A prominent two-part segmented control with "按书" selected deep teal and "按年份" inactive. BOTH views must be obvious and same feature.
Under it a search field "搜索书名、人物或感想".
Small list filter "全部记录" with down chevron at left, "最近阅读" sort at right.
Main list uses one ivory grouped surface and subtle row separators, tiny beautiful restrained book-cover thumbnails, no cards inside cards.
Row A: "夜无疆", NO author line. Teal metadata "在读 · 61%" and a small "书架中" book/link icon indicator. A thin progress line. Secondary text "阅读进度随书架更新". At bottom of row left small text "写下第一条感想", right compact outlined teal button "继续阅读". This is illustrative linkage using a prior screenshot's sample book, so no chapter number or invented date.
Row B: "捞尸人", author exactly "纯洁滴小龙", status/date "已读完 · 2026.10.23", small "书架中" indicator. Short review "前中期惊艳扎实，后期叙事晦涩。". Small quiet inline navigation "读后感与阅读记录" with chevron. Do not give other authors this name.
Row C: "十日终焉", NO author. status/date "已读完 · 2024.11.08", muted small "历史补录" indicator. Short review "齐夏、白羊。书中每个人都有故事。". A compact outlined button "关联书架" at bottom right of this row to match this existing personal archive to a bookshelf item without duplication.
Bottom anchored full-width deep teal primary button "＋ 补录旧书". Quiet helper above button only if sufficient space "已有书架会接入，旧书也能单独记录".
Focus on hierarchy and usable touch spacing. Reduce decorative cover size to keep all 3 rows and footer fully visible. Aim for coherent native app quality, use whitespace and alignment before borders and shadows. This screen combines book/year switch, live reading linkage, and historical backfill. Do not show a bottom app tab bar because this is a secondary full screen. All visible Chinese should be accurate and readable.
```
