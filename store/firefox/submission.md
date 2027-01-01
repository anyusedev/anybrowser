# Firefox Add-ons Submission

Copy for [addons.mozilla.org](https://addons.mozilla.org/developers/). Review it against the package and the [privacy policy](../../PRIVACY.md) before each submission. What to settle before the first one: [Before publishing](../../docs/firefox.md#before-publishing).

## Listing

| Field | Value |
| --- | --- |
| Distribution | On this site |
| Package | `anybrowser-firefox-<version>.zip` from the GitHub release |
| Platforms | Firefox for desktop only, not Android |
| Name | anybrowser |
| Add-on URL | anybrowser |
| Categories | Tabs |
| Licence | GNU Affero General Public License v3.0 |
| Support website | https://github.com/anyusedev/anybrowser/issues |
| Homepage | https://anyuse.dev/anybrowser/ |
| Experimental | No |
| Requires payment | No |
| Privacy policy | Yes. Paste the text of [PRIVACY.md](../../PRIVACY.md) |

## Summary (250 characters)

Control your own browser with any AI agent you like: let Claude Code, Cursor, VS Code or another MCP agent find, open, group and close your tabs. Needs the free anybrowser server on your computer.

### Other languages

Mozilla fills these in from the package description, which for 0.8.0 wrongly mentioned web pages. These replaced it. They had no native speaker review.

| Locale | Summary |
| --- | --- |
| cs | Ovládejte svůj prohlížeč libovolným AI agentem: uspořádejte okna a karty přes MCP. |
| de | Steuern Sie Ihren Browser mit einem KI-Agenten Ihrer Wahl: Fenster und Tabs über MCP organisieren. |
| el | Ελέγξτε το πρόγραμμα περιήγησής σας με όποιον πράκτορα AI θέλετε: οργανώστε παράθυρα και καρτέλες μέσω MCP. |
| es-es | Controla tu navegador con el agente de IA que prefieras: organiza ventanas y pestañas mediante MCP. |
| fa | مرورگرتان را با هر عامل هوش مصنوعی دلخواه کنترل کنید: پنجره‌ها و برگه‌ها را از طریق MCP مرتب کنید. |
| fi | Ohjaa omaa selaintasi millä tahansa tekoälyagentilla: järjestä ikkunoita ja välilehtiä MCP:n kautta. |
| fr | Contrôlez votre navigateur avec l'agent IA de votre choix : organisez vos fenêtres et vos onglets via MCP. |
| he | שליטה בדפדפן שלך בעזרת כל סוכן AI שבוחרים: ארגון חלונות וכרטיסיות דרך MCP. |
| hr | Upravljajte svojim preglednikom pomoću bilo kojeg AI agenta: organizirajte prozore i kartice putem MCP-a. |
| hu | Irányítsa saját böngészőjét bármely MI-ügynökkel: rendszerezze az ablakokat és a lapokat MCP-n keresztül. |
| it | Controlla il tuo browser con l'agente IA che preferisci: organizza finestre e schede tramite MCP. |
| ja | お好きな AI エージェントで自分のブラウザを操作。MCP 経由でウィンドウやタブを整理できます。 |
| ko | 원하는 AI 에이전트로 내 브라우저를 제어하세요. MCP로 창과 탭을 정리할 수 있습니다. |
| nl | Bedien je eigen browser met elke AI-agent die je wilt: organiseer vensters en tabbladen via MCP. |
| pl | Steruj własną przeglądarką za pomocą dowolnego agenta AI: porządkuj okna i karty przez MCP. |
| pt-br | Controle seu navegador com o agente de IA que preferir: organize janelas e guias via MCP. |
| pt-pt | Controle o seu navegador com o agente de IA que preferir: organize janelas e separadores através de MCP. |
| ro | Controlați propriul browser cu orice agent AI doriți: organizați ferestrele și filele prin MCP. |
| ru | Управляйте своим браузером с помощью любого ИИ-агента: упорядочивайте окна и вкладки через MCP. |
| sk | Ovládajte svoj prehliadač ľubovoľným AI agentom: usporiadajte okná a karty cez MCP. |
| sl | Upravljajte svoj brskalnik s katerim koli agentom UI: urejajte okna in zavihke prek MCP. |
| sr | Управљајте својим прегледачем помоћу било ког AI агента: организујте прозоре и картице преко MCP-а. |
| sv-se | Styr din egen webbläsare med valfri AI-agent: organisera fönster och flikar via MCP. |
| tr | Kendi tarayıcınızı istediğiniz yapay zeka ajanıyla kontrol edin: MCP üzerinden pencereleri ve sekmeleri düzenleyin. |
| uk | Керуйте власним браузером за допомогою будь-якого ШІ-агента: упорядковуйте вікна й вкладки через MCP. |
| vi | Điều khiển trình duyệt của bạn bằng bất kỳ tác nhân AI nào bạn thích: sắp xếp cửa sổ và thẻ qua MCP. |
| zh-cn | 用您喜欢的任意 AI 智能体控制自己的浏览器：通过 MCP 整理窗口和标签页。 |
| zh-tw | 用你喜歡的任何 AI 代理程式控制自己的瀏覽器：透過 MCP 整理視窗和分頁。 |

## Description

Control your own browser with any AI agent you like.

anybrowser connects your everyday Firefox to an AI agent through the Model Context Protocol (MCP). A connected agent can list, open, focus and close windows and tabs, organise tabs into named and coloured groups, and move, pin, mute, duplicate and unload tabs. Preview a grouping plan before applying it, and undo the last plan to restore the previous layout.

Agents can also help you pick up earlier work: search your browsing history, list recently closed tabs and reopen them. They can search and organise your bookmarks, find and start downloads, see your most visited sites, search with your default search engine, and notify you when a task finishes. An agent can ask you to confirm something in a small popover in the page.

The agent cannot read or operate web pages in Firefox.

The setup page shows whether an agent is connected and gives the configuration for Cursor, VS Code, Claude Code and other MCP-compatible agents. A separate, free anybrowser MCP server runs on your computer, and the extension connects only to that server.

Only connect agents you trust: they can receive tab titles, URLs, history and bookmarks, and may send them to their model provider under their own privacy policy. An activity log on your device shows every call agents made.

The Firefox version sends no usage analytics.

Open source under the GNU Affero General Public License v3.0.

## Data collection

The manifest declares `browsingActivity` and `bookmarksInfo` as required: tab titles, URLs, history, downloads and bookmarks go to the local MCP server and from there to the agent the user chose. Nothing is sent to the developer.

## Source code

Answer **Yes** when asked whether the package is bundled or generated. Upload the source archive of the release tag from GitHub.

## Notes to reviewer

```
The extension lets an AI agent the user runs on their computer (an MCP client such as Claude Code, Cursor or VS Code) manage Firefox tabs, groups, history, bookmarks and downloads. It connects only to a local MCP server at ws://127.0.0.1:17373, which the user's agent starts. No account is needed.

BUILDING FROM SOURCE
Node.js 26 and npm, on Linux or macOS. In the source folder:
  npm ci
  npm run build:firefox -w anybrowser-extension
The package is written to packages/extension/dist-firefox. The release build also sets an analytics key, which the Firefox build does not use.

TESTING WITHOUT AN AI AGENT (Node.js 20 or later)
1. Install the add-on. Its setup page opens.
2. In a terminal, run:
   npx -y @modelcontextprotocol/inspector npx -y @anyusedev/anybrowser@latest
3. In the Inspector page, click Connect, then Tools > List Tools.
4. Run firefox_tabs_list to see the open tabs, then firefox_tabs_create with https://example.com. The setup page shows Connected.

EXPECTED VALIDATION WARNINGS
- debugger.* and sessions.getDevices are reported as unsupported. The shared background script contains the Chrome code for them, and the extension refuses those calls in Firefox before they run.
- Two innerHTML assignments in the question popover assign fixed markup. The question's own text is set with textContent.
- A manifest key needs a newer Firefox for Android. The add-on is for desktop only.
- The description inside the package mentions operating web pages. That works in Chrome only, not in Firefox. We will correct the package text and remove the Chrome-only code in the next version.

<all_urls> and scripting are used only to show the confirmation popover in the page when an agent asks the user a question.
```

## Images

Mozilla shows a puzzle piece until an icon is uploaded. Upload `icon-128.png` from the package and the three Firefox [store assets](../../docs/store-assets.md), then check their order. Captions:

1. Let your AI agent tidy your tabs: preview a grouping plan, apply it in one step, and undo it if you change your mind.
2. Get back to what you were reading: describe the page, and your agent finds it in your history and opens it again.
3. Put several agents to work at once: give each one its own task in the browser you already use.
