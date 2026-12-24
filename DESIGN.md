---
name: Prism
description: Quiet Windows file browsing and viewing chrome.
colors:
  canvas: "var(--p-bg)"
  panel: "var(--p-side)"
  text: "var(--p-text)"
  text-soft: "var(--p-text-soft)"
  dim: "var(--p-dim)"
  selection: "var(--p-sel-tint)"
  selection-edge: "var(--p-sel-line)"
  hover: "var(--p-hover)"
  divider: "var(--p-divider)"
typography:
  body:
    fontFamily: "Segoe UI, sans-serif"
    fontSize: "12.5px"
  status:
    fontFamily: "Segoe UI, sans-serif"
    fontSize: "12px"
rounded:
  control: "3px"
  place: "4px"
components:
  folder-row:
    height: "26px"
    textColor: "{colors.text}"
  navigation-button:
    height: "36px"
    width: "36px"
    rounded: "{rounded.control}"
---

# Design System: Prism

## Overview

Prism is an Explorer and its viewers. The chrome is quiet so the media is the star: a compact title
bar with the tabs, an address row, the places panel, the file list and an optional preview.

This file is the short version for design tools. **`docs/ui-direction.md` is the authority**: read it
before any visual change. When the two disagree, it wins. `PRODUCT.md` says what the product is.

## Colors

The frontmatter names live CSS variables, not a second fixed palette. `lib/theme.ts` applies the
chosen one of the 18 themes; `index.css` holds the fallbacks. New controls use the same variables.
The address row and the places panel wear the panel colour, the list and the preview the canvas.
Each pixel gets one coat of ground, because see-through themes show a second one.

A selected row is a tint with a faint edge and keeps its own text colour. Hover is quieter. The
accent marks few things; toolbar buttons are never coloured, and a pressed toggle fills its drawing.

## Typography

The system font, Segoe UI. The list has three sizes to choose from: Small 11.5px, Medium 12.5px (the
default) and Large 15px. The status row is 12px. Truncate long names visually and give the whole
text back on hover.

## Layout

The Explorer is a 48px address row, the content and a 26px status row. There is no action bar: every
verb is on the right-click menu and its key. The places panel is 210px wide, 160px in a window up to
760px, and the user can drag its edge and the preview's.

List rows are 22, 26 or 40px high (Small, Medium, Large). Ctrl+scroll zooms on to taller rows with
pictures and then to a grid of tiles. As the list narrows, the date goes at 720px, the type at 510px
and the size at 300px. The name always stays. Check real high-zoom layouts after a change to the
toolbar, the rows or the preview.

## Elevation & Depth

The Explorer is flat. Hairline dividers, hover and selection mark its regions. Menus and dialogs use
the raised colour (`--p-raised`).

## Shapes

Small corners from the frontmatter: `rounded.control` for buttons and fields, `rounded.place` for a
row in the places panel and a tab that is being dragged. Simple line icons and the file-kind icons.

## Components

- **Tabs:** one shallow strip. Each tab is named by its folder, wears an icon for what it holds and
  has its own close button. No tab is pinned.
- **Address row:** Back, Forward, Up and Refresh, then the breadcrumbs, which turn into a text field
  for editing, then the preview toggle and search.
- **List:** Name, Type, Size and Date modified under sortable headers. A click selects, activation
  opens. Selection, hover and keyboard position each have their own look.
- **Preview:** the live viewer in a pane beside the list, or in its own small window.
- **Menus and dialogs:** one builder per surface, listed in `docs/menus.md` and `docs/dialogs.md`.
- **Tooltips:** never repeat text that is already drawn whole.

## Do's and Don'ts

- **Do** keep text readable, targets usable and selection distinct from hover.
- **Do** use the existing style variables, viewers, icons and tab components.
- **Do** keep loading, empty, unreadable and failed states distinguishable.
- **Don't** add dashboard cards, fake file content or decorative chrome.
- **Don't** add a second tab strip, a new theme system or editing tools without an owner decision.

Implementation references: `src/renderer/src/components/browse/` (`browse.css`, `grid.css`,
`BrowseToolbar.tsx`, `BrowseList.tsx`), `src/renderer/src/lib/explorerSize.ts` and
`src/renderer/src/lib/theme.ts`.
