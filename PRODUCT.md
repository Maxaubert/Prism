# Prism

<!-- impeccable:product-schema 1 -->

## Platform

Windows desktop, Electron and React.

## Users and purpose

Prism is a fast viewer for everyday files with an Explorer around it. People double-click a picture,
a film, a song or a document and want it open now, looking good, and then arrow through the rest of
the folder. It is not a library, an editor or a pro tool.

Every tab is an Explorer tab, named by the folder it shows, and every tab can be closed; closing the
last one closes the window. Files open in the tab, in a preview pane beside the list, or in a small
preview window. Zips and other archives browse like ordinary folders. The phone page browses the PC
read-only over the user's own network.

There is no terminal, no agent session, no dictation, no project tab and no file tree (removed
2026-10-26).

## Constraints

Preserve the existing viewers, file actions and unsaved text: a file with unsaved edits always asks
before it closes. Browsing on the desktop never changes what a phone may reach. The scope and the
rules of each feature are in `CLAUDE.md` and `docs/features.md`.

## Accessibility and identity

Readable text, strong contrast, usable targets, keyboard access and high-zoom operation are required.
Quiet chrome, so the media is the star: the 18 themes, the system font and the compact tabs. The
authority for the look is `docs/ui-direction.md`.
