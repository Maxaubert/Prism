# Bundled desktop search

Prism packages the stable Everything engine and ES query client. `fetch:everything`
verifies pinned archive hashes and includes both license notices. A normal install
does not require a separate Everything installation.

When Everything is already running, Explorer first queries that ready index using
the bundled client. Discovery and queries are read-only. Unindexed locations or
unavailable instances fall back to Prism's bundled engine. Private startup runs
in the background, with bounded and cancellable waits for search callers.

Indexed searches expose the complete match count and use native result offsets
to fetch only nearby rows as the user scrolls. There is no manual pagination or
1,000-result limit on indexed searches. Sort order comes from the index across
the whole result set. Each request transfers at most 512 rows, and the renderer
keeps eight overlapping windows plus the selected item. Only delivered rows are
validated and granted desktop access; stale or unsafe slots disclose no path.
This follows the [Everything SDK result-window guidance](https://www.voidtools.com/support/everything/sdk/everything_setoffset/).

The installer offers Windows elevation for a private NTFS metadata service. Its
verified executable lives in an Administrators-owned Program Files directory.
The per-user app and its named indexing process remain unelevated. If elevation
is declined, visited folders are indexed and monitored without a service. The
initial scan, new removable locations and network shares can take time.

Each Prism profile has a private database. Additional Explorer windows share the
owner profile's index and size cache; test and preview profiles are isolated.
The final window closes its named engine. Uninstall removes only the service
folder named after that installation, also when its ownership record is missing
or damaged (`src/main/indexerService.test.ts`), and never one whose record names
another installation. Personal Everything
instances, services and settings are never configured by Prism.

Folder sizes use indexed totals in small batches, with filesystem traversal as a
bounded fallback. Per-folder cache records survive restart. Only visible folder
rows start size requests; leaving the viewport cancels them. Indexed search uses
sizes already supplied by the index rather than starting recursive scans.
Stale values remain visible during refresh, and completed file changes
invalidate related records across windows. Recent changes briefly use filesystem
verification while the index catches up. Indexed sizes describe indexed coverage;
they do not invent descendant counts or imply inaccessible files were included.

Verification includes unit tests, packaged Explorer Playwright tests and an
opt-in real-engine test (`PRISM_INDEXER_INTEGRATION=1`). The `bundled-indexer` CI
job additionally installs the service on a disposable Windows runner, checks its
ACLs, queries it from a temporary nonadministrator account, and uninstalls it.
The privileged lifecycle test refuses to run on a developer desktop.
Its first wait is for the runner's first full NTFS index, up to 300 s in 15 s ES
attempts (2026-10-30): ES reports a `-timeout` that ran out while the database was
still loading as "Error 8: Everything IPC not found", the same text as a missing
window, and the old single 120 s wait failed 16 CI runs that way (passes took
77-114 s). On a timeout the test now says which of the two it was.

The optional Explorer test `a ready existing index` exercises an already-running
local index read-only when `PRISM_E2E_EXISTING_INDEX=1`; it verifies visible search
latency and that no private scan starts. Other tests keep private indexing bounded
to fixture roots. The default suite never depends on the developer's index.

**A crashed service, and the crawl it leaves (2026-10-15).** The private service
crashed once (exit 1067) and, with no recovery actions, stayed down. Prism then
fell back to folder-crawling whole drives on every start, at normal priority, and
starved C: machine-wide for about five minutes after a restart (measured by the
Prism Terminal session's diagnostics). Since then `service.ps1` sets the service
to restart itself after a failure (5 s, 30 s, 60 s; the count resets daily, and
the `bundled-indexer` CI job checks it), and the engine's own config runs its
folder-update and monitor threads in Windows' background mode
(`folder_update_thread_mode_background=1`, `monitor_thread_mode_background=1`;
off by default: 0 in the owner's own Everything 1.5a settings), so a crawl takes very low disk and CPU priority.
A service without the rule, running or not, gets it at the next install, which
then asks for administrator approval once; a running service that has it is left
alone with no prompt.

**Never a crawl of a whole drive** (owner, 2026-10-15: "never crawl drives"). The
Stutter-Diagnostics session measured why the crawl mattered beyond the slowdown:
on this machine every file the crawl opened leaked a kernel file handle in a
filter driver (System's handles rose with the crawl and stopped with it; only a
reboot frees them). So a drive root is never a folder index, service or no
service: a drive is the NTFS service's or nobody's. Folders below a drive (a
project) may still be folder-indexed, in background mode. A search of a drive the
index does not cover reads the folders live (`knownRoots` no longer claims it).
Saved roots from before are cleaned on the next start. Held by
`indexerRuntime.test.ts` ("never folder-crawls a whole drive when the service is
down").

**Started from PowerShell 7, the setup step used to fail silently (2026-10-16).**
An installer launched from a PowerShell 7 session passes PS7's `PSModulePath` on
to the step's Windows PowerShell, which hides its built-in modules: `Get-FileHash`
was "not recognized", the step failed before asking for anything, and the
service never got its restart rule (an install the owner runs from Explorer or
the update chip was not affected). `service.ps1` now starts from the machine's
own module path. Reproduced and proved fixed by running the step hidden from
PowerShell 7 with the rule cleared.
