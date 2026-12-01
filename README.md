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

Branchwork is built to run as a Claude artifact. It calls Claude through `window.claude.use('sample')` and Google Drive through `window.claude.use('mcp')`. Opened as a plain file, the canvas works, but the AI and Drive features need those host capabilities.
