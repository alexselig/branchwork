# Branchwork

A brainstorm canvas that suggests, groups and structures ideas with Claude.

Branchwork is a single-file web app (`index.html`). You start from a board brief, and Claude proposes related post-its around any card you select. You confirm or discard each suggestion, then group, colour and connect ideas on an infinite canvas. Structured pages turn the groups into series of posts or documents.

## Features

- **Brief** | A start screen for the board topic and brief, with "Enhance with text" and "Enhance with images", clarifying questions you can answer, and an optional five-tier auto-brainstorm.
- **Suggestions** | Selecting a card shows 3–5 tentative ideas (+n badge) that you confirm or delete. Cards carry keyword chips and flip to show details.
- **Groups and families** | Shift-click multi-select, group, rename, promote a card to a category or hub node. Colours follow group lineage, with shades per subgroup.
- **Layout** | Regroup (with a minimum group size) and Clean up: an optimiser that keeps cards off lines, picks line anchors on group borders, and weights line thickness by subtree size.
- **Attachments** | Images, diagrams, charts and files on cards.
- **Pages** | A page dropdown with Add Page (blank, or from a prompt). A structured page lays out a series column of 7–10 groups. Source cards can be dragged and dropped, accepted or removed, turned into new posts, expanded and illustrated.
- **Agent** | A sparkle button in the corner takes free-form instructions, such as "group these into 10 posts".
- **Storage** | Multiple boards in browser localStorage. When the Google Drive connector is available, boards also save to Drive (auto-save, or click Save to force one). Export is available when working locally.
- **Settings** | Model choice (default is the cheapest) with a status indicator, idea delay, auto ideas, font sizes and storage target.

## Design

The UI follows the [Bauhausian](https://github.com/alexselig/bauhausian) design system: League Spartan, Figtree and JetBrains Mono; square corners; ink rules; and orange, blue and yellow accents.

## Running

Branchwork is one static file, so it runs in two places.

### As a standalone web app

Open it at **https://alexselig.github.io/branchwork/**, or open `index.html` from any static host. Then fill in **Settings** (gear icon, bottom right):

- **Anthropic API key** | Powers ideas, brief enhancement, structured pages and the agent. The key is kept in this browser's local storage only. Requests go directly from the browser to `api.anthropic.com` and are billed to that key.
- **Google OAuth client ID** | Optional. Turns on Google Drive saving. Branchwork signs in with Google Identity Services and uses the `drive.file` scope, so it can only see the files it creates in your Drive (in a "Branchwork" folder).

Without either, the canvas still works, with simple offline ideas and boards saved in the browser. You can also export and import boards as JSON files.

#### Creating the Google client ID (one time)

1. In [Google Cloud Console](https://console.cloud.google.com/), create or choose a project, then enable the **Google Drive API**.
2. Under **Google Auth Platform → Branding**, set up the consent screen (External). Under **Audience**, add yourself as a test user, or publish the app.
3. Under **Clients**, create an **OAuth client ID** of type **Web application**. Add `https://alexselig.github.io` as an authorized JavaScript origin, plus any other origin you serve from (for example `http://localhost:8000`).
4. Paste the client ID into Branchwork's Settings. Optionally, set `DEFAULT_GOOGLE_CLIENT_ID` in `index.html` so every visitor gets Drive without pasting anything (a client ID is public, not a secret).

### Inside Claude

When Branchwork runs as a Claude artifact, it uses Claude's built-in model access (`window.claude.use('sample')`) and the Google Drive connector (`window.claude.use('mcp')`) instead, and hides the key fields.
