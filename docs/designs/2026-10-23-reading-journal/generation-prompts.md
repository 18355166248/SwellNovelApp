# 设计稿生成记录

日期：2026-10-23。工具：内置 Image Gen。设计参考当前项目已有截图和主题色；图片仅作设计讨论，不是已实现 App 的截图。只有下列三张有效稿，年份稿的早期版本因作者信息错误已被替换，不纳入交付。

- book-library.png：按书总览。
- year-timeline.png：年份回顾，去除原始资料未提供的作者名。
- book-journal.png：单本读后感。

## 共同设计依据

- src/theme/themes.ts
- docs/audits/2026-10-11-reader-app-review/12-bookshelf-after.png
- docs/audits/2026-10-11-reader-app-review/07-profile.png
- 本次用户提供的原始记录，见 source-records.md。

原参考图已直接查看并传给生成工具。封面是示意生成图，摘要是为设计排版整理的示例，不替代原文。

## 按书总览提示词

```text
Use case: ui-mockup. Create realistic, production-quality Chinese mobile UI designs for the existing personal novel reader app 轻读, new feature 阅读手记. Target logical viewport 390 x 844, tall mobile aspect ratio, high-resolution output. App content only, edge to edge: no device bezel, phone body, notch, Dynamic Island, OS status bar, clock, signal or battery, home indicator, browser chrome, rounded device mask or device shadow. Current date is 2026-10-23 Asia/Shanghai. Preserve supplied historical dates. Reference images show existing app style only; DO NOT copy simulator chrome or personal avatar. Existing tokens: warm page #eceae3, ivory #f8f7f3 and white surfaces, deep teal #1f3d3a, secondary teal #2e6b5e, ink #22271f, muted #7a8079, restrained gold #c9a15e, terracotta #c25a3a. Body 14-16px, generous Chinese line height, headings 24-30px, elegant clean Chinese typography; no more than 2 fonts. Existing rounded 14-18px panels and simple material-style line icons. Warm quiet literary reading app, polished native mobile not marketing poster. Use spacing, grouping, alignment and typography before dividers, subtle tints, borders and finally sparse shadows. Do not use cards inside cards, fake achievements, star ratings, public comments, social feed, AI rewriting, reading time statistics, or invented counts. This is PRIVATE personal recollection. Historical books can exist without downloadable book text. One clear primary action and only essential supporting actions. Actual source has 11 book records: 9 completed, 1 abandoned (捞尸人陈十三), 1 unclassified/date unknown (机械师). No bottom four-tab navigation here since this is a full-height secondary screen opened from 我的; back affordance at top. These are alternatives for one design study, but output ONLY this one direction, no multiple screens, no comparison sheet, no title outside app, no option label. All Chinese content accurate and readable.
Direction name: 按书收藏.
Focused main screen: A private, searchable library of personal reading journals organized by book. Spacious header back chevron at x20, title "阅读手记", discreet ellipsis. Under title a subtle subtitle "把读过的故事，留给以后的自己". Search field "搜索书名、人物或感想". Small segmented controls "全部" selected teal, "已读完", "已弃读", then restrained "按最近记录" sort label. A very small count line "11 本书的阅读记忆". Main grouped list on one ivory surface using fine separators, not independent boxed cards. Each book row includes a beautiful SMALL typographic book cover (no invented author; invented decorative cover illustration is fine and low contrast), title, author only where supplied, real status/date, and two lines of the user's exact short review.
Rows visible in descending date order:
1 捞尸人 / 纯洁滴小龙 / 已读完 · 2026.10.23 / “前中期惊艳扎实，后期从东海到瑶池，叙事变得晦涩。”
2 捞尸人陈十三 / 已弃读 · 2026.03.13 / “前半段很精彩，去仙界之后一塌糊涂，直接不看。”
3 完美世界 / 已读完 · 2026.02.18 / “石昊，荒天帝。后期填坑，但废话太多，不建议看。”
4 诡舍 / 已读完 · 2025.03.07 / “不是升级打怪的类型，结尾仓促，但值得看。”
List rows should be easy to tap, tiny chevron. One anchored teal primary button at bottom "＋ 补录一本书", safe padding 20px, button 48px high. No fabricated notes counters. Show all 4 rows fully if possible without cramped type; use remaining space for quiet breathing room. Structure close to existing bookshelf visual language but list reading focus.
```

## 年份回顾提示词

```text
Use case: ui-mockup. Create realistic, production-quality Chinese mobile UI designs for the existing personal novel reader app 轻读, new feature 阅读手记. Target logical viewport 390 x 844, tall mobile aspect ratio, high-resolution output. App content only, edge to edge: no device bezel, phone body, notch, Dynamic Island, OS status bar, clock, signal or battery, home indicator, browser chrome, rounded device mask or device shadow. Current date is 2026-10-23 Asia/Shanghai. Preserve supplied historical dates. Reference images show existing app style only; DO NOT copy simulator chrome or personal avatar. Existing tokens: warm page #eceae3, ivory #f8f7f3 and white surfaces, deep teal #1f3d3a, secondary teal #2e6b5e, ink #22271f, muted #7a8079, restrained gold #c9a15e, terracotta #c25a3a. Body 14-16px, generous Chinese line height, headings 24-30px, elegant clean Chinese typography; no more than 2 fonts. Existing rounded 14-18px panels and simple material-style line icons. Warm quiet literary reading app, polished native mobile not marketing poster. Use spacing, grouping, alignment and typography before dividers, subtle tints, borders and finally sparse shadows. Do not use cards inside cards, fake achievements, star ratings, public comments, social feed, AI rewriting, reading time statistics, or invented counts. This is PRIVATE personal recollection. Historical books can exist without downloadable book text. One clear primary action and only essential supporting actions. Actual source has 11 book records: 9 completed, 1 abandoned (捞尸人陈十三), 1 unclassified/date unknown (机械师). No bottom four-tab navigation here since this is a full-height secondary screen opened from 我的; back affordance at top. These are alternatives for one design study, but output ONLY this one direction, no multiple screens, no comparison sheet, no title outside app, no option label. All Chinese content accurate and readable.
Direction name: 年度书迹.
Focused main screen: a private chronological reading journal. This is a DISTINCT alternative hierarchy: year-led timeline instead of cover-led catalog. No cover thumbnails. Header back chevron, title "读过的故事", a small search icon. Subtitle "那些故事，后来都成了回忆". A horizontal YEAR selector "全部" active deep teal then "2026" "2025" "2024" "2023"; a very quiet search affordance under header is optional, don't crowd. Main long vertical editorial timeline with thin pale teal line/dots on left, generous whitespace, text-based rows NOT cards. Large elegant "2026" year heading with small "3 本".
Timeline:
"10.23" in small date at left and strong title "捞尸人" with secondary "纯洁滴小龙 · 已读完" and short review “前中期惊艳扎实，后期从东海到瑶池，叙事变得晦涩。”
"03.13" title "捞尸人陈十三", terracotta “已弃读”, short review “前半段很精彩，去仙界之后一塌糊涂，直接不看。”
"02.18" title "完美世界", muted teal “已读完”, short review “石昊，荒天帝。后期填坑，但废话太多，不建议看。”
Next year "2025" with small "1 本"; dated "03.07", title "诡舍", “已读完”, review “不是升级打怪的类型，结尾仓促，但值得看。”
If more space remaining, a simple text link "更早的故事" with down arrow; do not show incomplete next item and do not cram. A compact bottom caption "还有 1 本未填日期" and anchored teal bottom primary button "＋ 补录旧书". Single focused surface, generous margins 24px. Use real dates exactly. Dates are chronological reading completion / abandonment dates, not imported creation timestamps. No statistics dashboard. Hierarchy should feel like a beautifully typeset personal yearbook with small gold year detail and dark teal title, still matching existing app screenshot palette.
```

### 年份稿修订

仅保留第一本《捞尸人》的作者「纯洁滴小龙」，删除《捞尸人陈十三》《完美世界》《诡舍》下方生成的作者信息及分隔点；保留其原有阅读状态、日期、摘要与排版。

## 单本手记提示词

```text
Use case: ui-mockup. Create realistic, production-quality Chinese mobile UI designs for the existing personal novel reader app 轻读, new feature 阅读手记. Target logical viewport 390 x 844, tall mobile aspect ratio, high-resolution output. App content only, edge to edge: no device bezel, phone body, notch, Dynamic Island, OS status bar, clock, signal or battery, home indicator, browser chrome, rounded device mask or device shadow. Current date is 2026-10-23 Asia/Shanghai. Preserve supplied historical dates. Reference images show existing app style only; DO NOT copy simulator chrome or personal avatar. Existing tokens: warm page #eceae3, ivory #f8f7f3 and white surfaces, deep teal #1f3d3a, secondary teal #2e6b5e, ink #22271f, muted #7a8079, restrained gold #c9a15e, terracotta #c25a3a. Body 14-16px, generous Chinese line height, headings 24-30px, elegant clean Chinese typography; no more than 2 fonts. Existing rounded 14-18px panels and simple material-style line icons. Warm quiet literary reading app, polished native mobile not marketing poster. Use spacing, grouping, alignment and typography before dividers, subtle tints, borders and finally sparse shadows. Do not use cards inside cards, fake achievements, star ratings, public comments, social feed, AI rewriting, reading time statistics, or invented counts. This is PRIVATE personal recollection. Historical books can exist without downloadable book text. One clear primary action and only essential supporting actions. Actual source has 11 book records: 9 completed, 1 abandoned (捞尸人陈十三), 1 unclassified/date unknown (机械师). No bottom four-tab navigation here since this is a full-height secondary screen opened from 我的; back affordance at top. These are alternatives for one design study, but output ONLY this one direction, no multiple screens, no comparison sheet, no title outside app, no option label. All Chinese content accurate and readable.
Direction name: 一本一记.
Focused screen: an expanded single-book personal journal, prioritize rereading the user's thoughtful long review with excellent typography. This is a book-first alternative reading experience, not the library list or year timeline. Header small back chevron and "阅读手记" at left, text button "编辑" at right. Compact book identity area on warm surface: small restrained cover of a dark riverboat mood only, large book title "捞尸人", author "纯洁滴小龙", small muted teal badge "已读完" followed by "2026.10.23". Fine separator. Minimal two tabs "读后感" selected by teal underline and "随记".
Main journal page on off-white, no stacked cards. A little editorial kicker "我的读后感", prominent readable title "前期惊艳，后期晦涩". Body sections use authentic supplied content, exact short edited excerpts:
Section title "剧情脉络"
“以农村捞尸起笔，民俗与灵异悬疑扎实。后期从东海走向瑶池，舞台越来越大，阅读却越来越费力。”
Section title "记住的人"
A readable line “李追远 · 秦璃”
“比起宏大的世界观，我更记得前中期团队生死相托的默契。”
Section title "读完之后"
“未算烂尾，但过于晦涩。故事主线有始有终，后期却过度追求个人表达，格局未能撑起世界观。”
Use a subtle thin teal left rule beside the final section or small pull-quote styling, not a giant decorative quotation mark. No invented tags, stars, scores, review metrics, comments or creation dates.
The excerpt is a DESIGN summary, so small text at end "查看完整读后感" with down chevron. Bottom anchored action bar white/ivory containing one full-width teal button "＋ 写一条随记". It should feel like a calm personal book notebook with a small cover and well typeset essay, no digital notebook spiral, no excessive visual ornament. Keep complete paragraphs and no clipping. Avoid cramming; show around 250 Chinese characters maximum. Strong reading hierarchy with breathing room.
```
