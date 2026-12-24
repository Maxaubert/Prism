import { useEffect, useState, type JSX } from 'react'
import { ROW_BUTTON, Segmented, Select, Switch } from 'prism-term-core/renderer/settings/fields'
import { SettingRow } from 'prism-term-core/renderer/settings/layout/SettingRow'
import { SettingsSection } from 'prism-term-core/renderer/settings/layout/SettingsSection'
import { DRIVE_STYLES, setDriveStyle, useDriveStyle } from '../../lib/prefs/driveStylePrefs'
import { EXPLORER_SIZES, setExplorerSize, type ExplorerSize } from '../../lib/explorerSize'
import { setExplorerZoom, useExplorerZoom } from '../../lib/explorerZoom'
import { setRememberFolders, useRememberFolders } from '../../lib/prefs/listingCachePrefs'
import { setNewTabMode, useNewTabFolder, useNewTabMode } from '../../lib/prefs/newTabPrefs'
import { setOpenMode, useOpenMode, type OpenMode } from '../../lib/prefs/openPrefs'
import { setRememberTabs, useRememberTabs } from '../../lib/tabs/tabRestorePrefs'
import { setStayReady, useStayReady } from '../../lib/prefs/standbyPrefs'
import { setExplorerSide, useExplorerSide, type ExplorerSide } from '../../lib/prefs/explorerSidePrefs'
import { setPreviewOpensIn, usePreviewOpensIn, type PreviewOpensIn } from '../../lib/prefs/previewPrefs'
import { TREE_SIDES } from '../../lib/prefs/treePrefs'
import { visitedDirectories } from '../../lib/visitedDirectories'
import { changeVerb } from '../../lib/shellVerbChange'
import { APP_SECTIONS, appOpt } from './appOptions'
import { iconPath } from '../icons/settingsIcons'
import { WinEShortcutRow } from './WinEShortcutRow'
import { FolderHandlerRow } from './FolderHandlerRow'

// EXPLORER (2026-10-05, the grouped cards redesign): what was General, the
// tree and the Explorer's rows, sorted by what they set up: the layout, how
// things open, what comes back at a start, and how Prism sits in Windows.

/** One of this page's rows, its icon, label and resting subtext read from
 *  `appOptions.ts` so the page and Find a setting say the same words. */
const row = (id: string): { icon: string; label: string; sub: string } => {
  const o = appOpt(id)
  return { icon: iconPath(o.icon), label: o.label, sub: o.sub }
}

function LayoutSection(): JSX.Element {
  const zoom = useExplorerZoom()
  const drives = useDriveStyle()
  const side = useExplorerSide()
  const previewIn = usePreviewOpensIn()
  return (
    <SettingsSection id="layout" title={APP_SECTIONS.layout}>
      {/* THE EXPLORER'S OWN SIDEBAR POSITION (#304). It moves the places panel;
          on the right the preview pane takes the left. */}
      <SettingRow id="explorer-side" {...row('explorer-side')}>
        <Segmented value={side} onChange={(v) => setExplorerSide(v as ExplorerSide)} options={TREE_SIDES} />
      </SettingRow>
      {/* WHERE THE PREVIEW OPENS (owner, 2026-11-08: "a preview which opens
          as a separate window. just like apple does it"): the panel beside
          the list, or a Quick Look style window over the Explorer. */}
      <SettingRow id="preview-opens" {...row('preview-opens')}>
        <Segmented
          value={previewIn}
          onChange={(v) => setPreviewOpensIn(v as PreviewOpensIn)}
          options={[
            { id: 'panel', name: 'Panel' },
            { id: 'window', name: 'Window' }
          ]}
        />
      </SettingRow>
      {/* The Explorer's rows alone (owner, 2026-10-03): the rest of the app
          keeps Font size. */}
      {/* Ctrl and scroll moves a zoom step (2026-11-09); these three are its
          steps 0 to 2. From step 3 up none is lit and the row says how it
          was set. The old size stays written for a downgrade. */}
      <SettingRow id="explorer-size" {...row('explorer-size')} sub={zoom > 2 ? 'Set by zooming the list.' : row('explorer-size').sub}>
        <Segmented
          value={zoom > 2 ? '' : EXPLORER_SIZES[zoom].id}
          onChange={(id) => {
            setExplorerSize(id as ExplorerSize)
            setExplorerZoom(EXPLORER_SIZES.findIndex((s) => s.id === id))
          }}
          options={EXPLORER_SIZES.map(({ id, name }) => ({ id, name }))}
        />
      </SettingRow>
      {/* This PC's rows in the sidebar (#296; owner, 2026-10-06: "option A,
          D and E as options in settings, with A being default"). */}
      <SettingRow id="drive-style" {...row('drive-style')}>
        <Segmented value={drives} onChange={setDriveStyle} options={DRIVE_STYLES} />
      </SettingRow>
    </SettingsSection>
  )
}

function OpeningSection(): JSX.Element {
  const tabMode = useNewTabMode()
  const tabFolder = useNewTabFolder()
  const openAs = useOpenMode()
  // Picking "A chosen folder" opens the chooser right away; cancelling keeps
  // whatever was set before rather than leaving a mode with no folder.
  const pickTabMode = (v: string): void => {
    if (v === 'folder') {
      void window.prism.pickFolder().then((dir) => {
        if (dir) setNewTabMode('folder', dir)
      })
    } else setNewTabMode(v as 'home' | 'ask')
  }
  const chosen = tabMode === 'folder' && !!tabFolder
  return (
    <SettingsSection id="opening" title={APP_SECTIONS.opening}>
      {/* The folder itself is a path, which a subtext does not hold (plain
          words only), so it rides on the control's tooltip. */}
      <SettingRow id="newtab-mode" {...row('newtab-mode')} sub={chosen ? 'Opens in the folder you chose.' : appOpt('newtab-mode').sub}>
        <div title={chosen ? tabFolder : undefined}>
          <Select
            id="newtab-mode"
            value={tabMode}
            onChange={pickTabMode}
            options={[
              { id: 'home', name: 'Your user folder' },
              { id: 'folder', name: 'A chosen folder…' },
              { id: 'ask', name: 'Always ask' }
            ]}
          />
        </div>
      </SettingRow>
      {/* Owner, 2026-09-22: a file from outside opens in the Explorer tab,
          "maximized or as previews ... default should be preview". */}
      <SettingRow id="open-external" {...row('open-external')}>
        <Segmented
          value={openAs}
          onChange={(v) => setOpenMode(v as OpenMode)}
          options={[
            { id: 'preview', name: 'Preview' },
            { id: 'full', name: 'Full view' }
          ]}
        />
      </SettingRow>
    </SettingsSection>
  )
}

/**
 * What comes back at a start. Reopen tabs (owner, 2026-09-22): off, a cold
 * start opens only the Explorer tab and what Prism was opened with. Remember
 * recent folders (#271; owner-approved, 2026-10-04: on by default, a switch
 * and a Clear button): off deletes the list at once; Clear deletes it and
 * keeps the switch as it is.
 */
function StartsSection(): JSX.Element {
  const tabsOn = useRememberTabs()
  const readyOn = useStayReady()
  const foldersOn = useRememberFolders()
  const [cleared, setCleared] = useState(false)
  const folders = appOpt('remember-folders')
  return (
    <SettingsSection id="starts" title={APP_SECTIONS.starts}>
      <SettingRow id="remember-tabs" {...row('remember-tabs')} tap>
        <Switch on={tabsOn} onChange={setRememberTabs} label={appOpt('remember-tabs').label} />
      </SettingRow>
      {/* Standby (owner, 2026-11-06): on, closing the last window leaves
          Prism resting with little memory, so Win+E opens it fast. */}
      <SettingRow id="stay-ready" {...row('stay-ready')} tap>
        <Switch on={readyOn} onChange={setStayReady} label={appOpt('stay-ready').label} />
      </SettingRow>
      <SettingRow id="remember-folders" {...row('remember-folders')} tap>
        <button
          id="remember-folders-clear"
          className={ROW_BUTTON}
          disabled={cleared}
          onClick={() => {
            visitedDirectories.clear()
            void window.prism.clearListingCache().then(() => setCleared(true))
          }}
        >
          {cleared ? 'Cleared' : 'Clear'}
        </button>
        <Switch
          on={foldersOn}
          onChange={(next) => {
            setCleared(false)
            setRememberFolders(next)
          }}
          label={folders.label}
        />
      </SettingRow>
    </SettingsSection>
  )
}

/** How Prism sits in Windows: Win+E, the Explorer menu, the default apps.
 *  Windows owns all three, so each reports what Windows says. */
function WindowsSection(): JSX.Element {
  // Explorer's context-menu verb lives in the registry, not in settings.json:
  // the switch reports what Windows actually has.
  const [verb, setVerbState] = useState(false)
  const [verbBusy, setVerbBusy] = useState(true)
  const [verbError, setVerbError] = useState('')
  useEffect(() => {
    let live = true
    void window.prism.shellVerbStatus().then((on) => {
      if (live) {
        setVerbState(on)
        setVerbBusy(false)
      }
    })
    return () => {
      live = false
    }
  }, [])
  const setVerb = (on: boolean): void => {
    setVerbBusy(true)
    setVerbError('')
    void changeVerb(window.prism, on).then((r) => {
      if (r.on !== undefined) setVerbState(r.on)
      setVerbError(r.error)
      setVerbBusy(false)
    })
  }
  const menu = appOpt('explorer-verb')
  return (
    <SettingsSection id="windows" title={APP_SECTIONS.windows}>
      <WinEShortcutRow />
      <FolderHandlerRow />
      <SettingRow id="explorer-verb" {...row('explorer-verb')} sub={verbBusy ? 'Checking with Windows.' : verbError || menu.sub} warn={!verbBusy && !!verbError} tap>
        {!verbBusy && verbError && (
          <span role="status" className="sr-only">
            {verbError}
          </span>
        )}
        <Switch on={verb} onChange={setVerb} label={menu.label} disabled={verbBusy} />
      </SettingRow>
      {/* Setup offers this once; this is where you find it afterwards. Windows
          owns the choice, so all we can do is open the page it lives on. */}
      <SettingRow id="default-apps" {...row('default-apps')}>
        <button id="default-apps" onClick={() => void window.prism.openDefaultApps()} className={ROW_BUTTON}>
          Choose in Windows
        </button>
      </SettingRow>
    </SettingsSection>
  )
}

export function ExplorerPage(): JSX.Element {
  return (
    <>
      <LayoutSection />
      <OpeningSection />
      <StartsSection />
      <WindowsSection />
    </>
  )
}
