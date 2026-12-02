# CMS sources: translation notes for native reviewers

Namespaces: `cmsSources`, `cmsSheet`, `cmsRest`, `cmsFeed` (and `safeFetch`, shared with them), 18 locales under
`shared/properties/i18n/messages/<locale>/`. Machine checks already hold: every key present, placeholders (`{name}`)
identical, text differs from English unless the line carries `// same` (`test/shared/properties/i18n/catalogParity.test.ts`).
A machine cannot judge word choice, so the list below is what a native speaker should confirm.

## Rules applied

| Rule | Why |
|---|---|
| "Google Sheets", "Google Sheet", ".env", "CSV", "RSS", "Atom", "JSON", "API", "Astro", "Stacki" are never translated | They are product and file names the person sees elsewhere (a link, a file, a menu in Google's own app). |
| `// same` only for cognates and format names (Link, Text, Date, Type, Collection, RSS, Atom, Google Sheet, example addresses) | The check then still catches a forgotten translation. |
| "Refresh" is the action; "update" words are used for "Couldn't update" and "Not updated" | English separates the button from the state; each locale keeps that split where the language allows. |

## Fixed in this pass

| Locales | Change | Why |
|---|---|---|
| de, es, it, nl | `cmsSheet.link.empty`, `cmsSheet.step.googleSheet`, `cmsSheet.step.publishedSheet` (and de `cmsSheet.step.linkPlaceholder`) said "Google-Tabelle", "Hoja de Google", "Foglio Google", "Google-spreadsheet". They now say "Google Sheet" with the local noun around it | The product name stays as is (fr, ja and every other locale already did); the link the person pastes says "Google Sheets" |

## Please review

| # | Locale | Where | Question |
|---|---|---|---|
| 1 | de, es, it, nl | `cmsSheet.*`: "Google Sheet" with an article ("einem Google Sheet", "un Google Sheet", "een Google Sheet") | Gender of the article for an untranslated product name; alternatives are "Google-Sheets-Tabelle", "hoja de Google Sheets", "foglio Google Sheets" (as fr: "feuille Google Sheets") |
| 2 | all | `cmsSheet.problem.notShared` | The quoted share option ("Anyone with the link can view") must match the label in Google Sheets in that language. Checked by wording only, not against Google's app |
| 3 | nl, pl, id, hi, ko, tr, zhTW | `cmsSources.refresh.action` against `refresh.failed` and `web.staleTag` | The button and the state use different verbs (nl Vernieuwen / bijwerken; pl Odśwież / zaktualizować, Nieaktualne; id Segarkan / memperbarui; hi रीफ़्रेश / अपडेट; ko 새로고침 / 업데이트; tr Yenile / Güncellen-; zhTW 重新整理 / 更新). Intended, but is it natural, and is the "Not updated" tag clear next to the button? |
| 4 | ar, he, hi, zhTW, zhCN | `cmsFeed.*`, `cmsSources.kind.rssFeed`: the word for "feed" | ar تغذية (consider خلاصة), he פיד, hi फ़ीड, zhCN 订阅源, zhTW 摘要 (consider 訂閱源). Which word do blog readers in that language use? |
| 5 | fr, ptBR, es | `cmsSources.web.staleTag` ("Non actualisée", "Não atualizada", "Sin actualizar") | Gender agreement: "source" is feminine in fr and pt, so the tag agrees with it; check that it also reads right beside a table of rows |
| 6 | nl | `cmsSources.refusal.configCode` ("Stel haar in de code in") | "haar" refers to "configuratie"; "Stel dit in de code in" may read more naturally |
| 7 | de, nl, pl | `cmsSources.csvStep.address` and related: "Seitenadresse", "paginaadres", "adres strony" | "Page address" is the URL path of one page (`/team/anna`). Confirm it is not read as a postal address |
| 8 | all | `cmsRest.*`: "key" (Schlüssel, clave, 密钥/金鑰, 키, ключ) | Means an API key kept in `.env`. Confirm the common word for an API key, not "password" or "code" |
| 9 | es, pl | number formats in `cmsRest.key.valueLong` ("4096") | Written without a thousands separator as is usual there; others use their own separator |
| 10 | ar, he | `cmsSources.csv.*` and `safeFetch.*` placeholders next to Latin text (`{line}`, `{host}`, `.env`, `https://`) | Check left-to-right fragments do not scramble the sentence in the right-to-left layout |
| 11 | ja, ko, zh | `cmsFeed.step.*`, "Posts" | Whether "投稿" / "게시물" / "文章" is the term used for blog posts |
