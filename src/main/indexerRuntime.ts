import { execFile, launch } from './spawnWorker'
import { powershellExe } from './systemBin'
import { createHash, randomUUID } from 'crypto'
import { access, mkdir, readFile, readdir, unlink, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { isInside } from '@shared/path'
import { createConnection, createServer, type Server } from 'net'
import { sleep } from './fsUtil'

export interface IndexerOptions {
  binaryDirectory: string
  storageDirectory: string
  allowService?: boolean
  serviceInstance?: string
  initialRoots?: string[]
  useExistingIndex?: boolean
  /** Optional index boundary for isolated harnesses, applied to every entry point. */
  allowedRoot?: string
}

export interface IndexerEndpoint {
  exe: string
  instance: string
}

interface RuntimeDependencies {
  run(exe: string, args: string[], timeout?: number): Promise<string>
  start(exe: string, args: string[]): Promise<number | void>
  alive(pid: number): boolean
  pid: number
  serviceAvailable?(pipe: string): Promise<boolean>
}

function serviceAvailable(pipe: string): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection(pipe)
    const finish = (available: boolean): void => {
      socket.destroy()
      done(available)
    }
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.setTimeout(250, () => finish(false))
  })
}

/** The drive query is a PowerShell and a CIM call, 0.5 to 4 s on a busy start
 *  (driveUsage.ts), so it gets longer than an ES answer does. Under the 8 s
 *  another process waits for the lifecycle lock this runs in. */
const VOLUMES_TIMEOUT_MS = 6000

const defaults: RuntimeDependencies = {
  run: (exe, args, timeout = 2000) =>
    new Promise((done, fail) => {
      execFile(exe, args, { windowsHide: true, timeout }, (error, out) =>
        error ? fail(error) : done(out)
      )
    }),
  start: (exe, args) => launch(exe, args, { windowsHide: true }),
  alive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  },
  pid: process.pid
}

const key = (path: string): string =>
  resolve(path)
    .replace(/[\\/]+$/, '')
    .toLowerCase()
const contains = (parent: string, child: string): boolean =>
  isInside(resolve(parent), resolve(child), { orEqual: true })

/** `C:\`, `d:` and the like: a whole drive, never a folder index (2026-10-15). */
export function isDriveRoot(path: string): boolean {
  return /^[a-z]:[\\/]?$/i.test(path.trim())
}

/** Stable per owner profile; extra Explorer windows share it, previews do not. */
export function indexerInstance(storageDirectory: string): string {
  return 'Prism-' + createHash('sha256').update(key(storageDirectory)).digest('hex').slice(0, 16)
}

export function mergeIndexRoots(
  existing: readonly string[],
  additions: readonly string[]
): string[] {
  const roots = [...existing]
  for (const root of additions) {
    if (/[\r\n\0]/.test(root) || roots.some((parent) => contains(parent, root))) continue
    for (let i = roots.length - 1; i >= 0; i--) if (contains(root, roots[i])) roots.splice(i, 1)
    roots.push(resolve(root))
  }
  return roots
}

/** Everything's quoted INI lists escape backslashes as well as commas. */
export function indexerConfig(roots: readonly string[], servicePipe?: string): string {
  const values: Record<string, string | number> = {
    app_data: 0,
    run_as_admin: 0,
    run_in_background: 1,
    // A FOLDER CRAWL NEVER STARVES THE DISK (2026-10-15). Without the NTFS
    // service (it had crashed and stayed down) this engine crawls whole drives,
    // and at Everything's default (off, measured in the owner's 1.5a ini) that
    // crawl ran at normal priority and stalled C: machine-wide for five minutes
    // after a Prism start. Windows' background mode gives those threads very
    // low disk and CPU priority.
    folder_update_thread_mode_background: 1,
    monitor_thread_mode_background: 1,
    show_tray_icon: 0,
    check_for_updates_on_startup: 0,
    show_indexing_progress: 0,
    index_size: 1,
    index_folder_size: 1,
    index_date_modified: 1,
    index_attributes: 1,
    exclude_hidden_files_and_folders: 0,
    exclude_system_files_and_folders: 0,
    exclude_files: '',
    exclude_folders: '',
    include_only_files: '',
    etp_server_enabled: 0,
    http_server_enabled: 0,
    search_history_enabled: 0,
    run_history_enabled: 0,
    auto_include_fixed_volumes: servicePipe ? 1 : 0,
    auto_include_removable_volumes: servicePipe ? 1 : 0,
    auto_include_fixed_refs_volumes: servicePipe ? 1 : 0,
    auto_include_removable_refs_volumes: servicePipe ? 1 : 0,
    service_pipe_name: servicePipe ?? '\\\\.\\pipe\\Prism-No-Service',
    folders: roots
      .map((root) => '"' + root.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"')
      .join(','),
    folder_monitor_changes: roots.map(() => '1').join(','),
    folder_update_types: roots.map(() => '1').join(','),
    folder_update_intervals: roots.map(() => '15').join(','),
    folder_update_interval_types: roots.map(() => '0').join(','),
    folder_rescan_if_full_list: roots.map(() => '1').join(',')
  }
  return (
    '[Everything]\r\n' +
    Object.entries(values)
      .map(([name, value]) => `${name}=${value}\r\n`)
      .join('')
  )
}

export function createIndexerRuntime(
  options: IndexerOptions,
  deps: RuntimeDependencies = defaults
) {
  const directory = resolve(options.storageDirectory)
  const instance = indexerInstance(directory)
  const engine = join(options.binaryDirectory, 'Everything.exe')
  const endpoint: IndexerEndpoint = { exe: join(options.binaryDirectory, 'es.exe'), instance }
  const rootAllowed = (root: string): boolean =>
    !options.allowedRoot || contains(options.allowedRoot, root)
  const config = join(directory, 'Everything.ini')
  const rootFile = join(directory, 'roots.json')
  const processFile = join(directory, 'engine-pid')
  // The kernel releases this mutex on process death. Unlike lock files there is
  // no empty-file crash window or race reclaiming another window's stale lock.
  const lockName =
    process.platform === 'win32' ? `\\\\.\\pipe\\${instance}-lifecycle` : `\0${instance}-lifecycle`
  const leases = join(directory, 'clients')
  const lease = join(leases, `${deps.pid}.${randomUUID()}`)
  let disposed = false
  let readyUntil = 0
  let knownRoots: string[] = []
  let pending: Promise<IndexerEndpoint | null> | undefined
  let queuedRoots: string[] = []
  let retryAfter = 0
  let state: 'starting' | 'ready' | 'unavailable' | 'stopped' = 'starting'

  async function locked<T>(action: () => Promise<T>): Promise<T> {
    await mkdir(directory, { recursive: true })
    const deadline = Date.now() + 8000
    let lock: Server
    while (true) {
      try {
        lock = await new Promise<Server>((done, fail) => {
          const server = createServer((socket) => socket.destroy())
          server.once('error', fail)
          server.listen(lockName, () => done(server))
        })
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
        if (Date.now() > deadline) throw new Error('Indexer lifecycle busy', { cause: error })
        await sleep(40)
      }
    }
    try {
      return await action()
    } finally {
      await new Promise<void>((done) => lock.close(() => done()))
    }
  }

  async function running(): Promise<boolean> {
    try {
      return /^1\./.test(
        await deps.run(endpoint.exe, ['-instance', instance, '-get-everything-version'])
      )
    } catch (error) {
      // ES can time out while a first folder index is being built. Do not start
      // competing engines, but never trust a reused PID after IPC says absent.
      const timeout =
        (error as { killed?: boolean; code?: string }).killed ||
        (error as { code?: string }).code === 'ETIMEDOUT'
      const pid = Number(await readFile(processFile, 'utf8').catch(() => '0'))
      return !!timeout && pid > 0 && deps.alive(pid)
    }
  }

  async function stop(): Promise<void> {
    await deps.run(engine, ['-instance', instance, '-exit']).catch(() => {})
    const deadline = Date.now() + 4000
    while (await running()) {
      if (Date.now() > deadline) throw new Error('Indexer still shutting down')
      await sleep(50)
    }
    await unlink(processFile).catch(() => {})
  }

  async function prepare(additions: readonly string[]): Promise<IndexerEndpoint | null> {
    try {
      await Promise.all([access(engine), access(endpoint.exe)])
      return await locked(async () => {
        if (disposed) return null
        await mkdir(leases, { recursive: true })
        await writeFile(lease, '')
        const saved = await readFile(rootFile, 'utf8')
          .then((data) => JSON.parse(data) as string[])
          .catch(() => [])
        const previous = Array.isArray(saved)
          ? saved.filter((s) => typeof s === 'string' && rootAllowed(s))
          : []
        const requested = [...(options.initialRoots ?? []), ...additions].filter(rootAllowed)
        if (
          JSON.stringify(saved) === JSON.stringify(previous) &&
          requested.every((path) => previous.some((parent) => contains(parent, path))) &&
          (await running())
        ) {
          knownRoots = previous
          readyUntil = Date.now() + 5000
          state = 'ready'
          return endpoint
        }
        let pipe: string | undefined
        let volumes: string[] = []
        if (!options.allowedRoot && options.allowService && options.serviceInstance) {
          const candidate = `\\\\.\\PIPE\\Prism Search ${options.serviceInstance.replace(/^Prism-/, '')}`
          if (await (deps.serviceAvailable ?? serviceAvailable)(candidate)) {
            pipe = candidate
            const output = await deps
              .run(
                powershellExe(),
                [
                  '-NoProfile',
                  '-NonInteractive',
                  '-Command',
                  'Get-CimInstance Win32_LogicalDisk | Where-Object { $_.FileSystem -in @("NTFS", "ReFS") } | ForEach-Object { $_.DeviceID + "\\" }'
                ],
                VOLUMES_TIMEOUT_MS
              )
              .catch(() => null)
            // A query that failed says nothing about the drives: the ones the
            // service covered last time stand. An answer replaces them.
            volumes =
              output === null
                ? previous.filter(isDriveRoot)
                : output
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter((s) => /^[a-z]:\\$/i.test(s))
          }
        }
        // NEVER A FOLDER CRAWL OF A WHOLE DRIVE (2026-10-15, owner: "never crawl
        // drives"). With the NTFS service down, a drive root used to become a
        // folder index: Everything then crawled C:, D: and X: on every start,
        // and on this machine every file it opened leaked a kernel file handle
        // in a filter driver (measured by the Stutter-Diagnostics session:
        // System's handles rose with the crawl and stopped with it; only a
        // reboot frees them). A drive is the service's or nobody's. A folder
        // under it may still be folder-indexed; a search of a drive the index
        // does not cover reads the folders live instead (`knownRoots`).
        const folderRoots = mergeIndexRoots(
          [],
          [...previous, ...requested].filter((path) => !isDriveRoot(path))
        ).filter((path) => !volumes.some((volume) => contains(volume, path)))
        const roots = mergeIndexRoots([], [...volumes, ...folderRoots])
        const changed = JSON.stringify(saved) !== JSON.stringify(roots)
        let alive = await running()
        if (alive && changed) {
          await stop()
          alive = false
        }
        if (!alive) {
          await writeFile(rootFile, JSON.stringify(roots))
          // Folder indexes only for what the service does not cover, and never
          // a whole drive (above).
          await writeFile(config, indexerConfig(folderRoots, pipe))
          const pid = await deps.start(engine, [
            '-instance',
            instance,
            '-config',
            config,
            '-db',
            join(directory, 'Everything.db'),
            '-startup'
          ])
          if (pid) await writeFile(processFile, String(pid))
          const deadline = Date.now() + 3000
          while (!(await running())) {
            if (disposed || Date.now() > deadline) throw new Error('Indexer not ready')
            await sleep(75)
          }
        }
        knownRoots = roots
        readyUntil = Date.now() + 5000
        state = 'ready'
        return endpoint
      })
    } catch {
      state = disposed ? 'stopped' : 'unavailable'
      return null
    }
  }

  async function ensureReady(root?: string): Promise<IndexerEndpoint | null> {
    if (disposed || (root && !rootAllowed(root))) return null
    if (readyUntil > Date.now() && (!root || knownRoots.some((parent) => contains(parent, root))))
      return endpoint
    if (root) queuedRoots = mergeIndexRoots(queuedRoots, [root])
    if (!pending) {
      if (retryAfter > Date.now()) return null
      pending = (async () => {
        for (;;) {
          const additions = queuedRoots
          queuedRoots = []
          const result = await prepare(additions)
          if (!result) {
            queuedRoots = mergeIndexRoots(queuedRoots, additions)
            return null
          }
          // Navigation can request another location during startup. Drain those
          // requests together after success, without retrying a failed attempt.
          queuedRoots = queuedRoots.filter(
            (path) => !knownRoots.some((parent) => contains(parent, path))
          )
          if (!queuedRoots.length || disposed) return result
        }
      })()
        .then((result) => {
          retryAfter = result ? 0 : Date.now() + 2000
          return result
        })
        .finally(() => {
          pending = undefined
        })
    }
    // A failure ends this shared attempt. Recursing here made failed startup turn
    // concurrent folder-size requests into a long serial chain of fresh retries.
    const result = await pending
    return result && (!root || knownRoots.some((parent) => contains(parent, root))) ? result : null
  }

  /** A search never waits for an initial index or an unrelated root expansion. */
  async function queryEndpoint(
    root?: string,
    signal?: AbortSignal
  ): Promise<IndexerEndpoint | null> {
    if (disposed || signal?.aborted) return null
    return new Promise((done) => {
      let finished = false
      const finish = (result: IndexerEndpoint | null): void => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        done(result)
      }
      const abort = (): void => finish(null)
      const timer = setTimeout(() => finish(null), 250)
      signal?.addEventListener('abort', abort, { once: true })
      // Preparation belongs to the shared index, so cancelling one search must
      // not kill work another tab/window is using. Only this caller stops waiting.
      void ensureReady(root).then(finish)
    })
  }

  async function dispose(): Promise<void> {
    disposed = true
    await pending
    await locked(async () => {
      await unlink(lease).catch(() => {})
      const clients = await readdir(leases).catch(() => [])
      for (const client of clients) {
        if (deps.alive(Number(client.split('.')[0]))) return
        await unlink(join(leases, client)).catch(() => {})
      }
      // Exit targets the private instance even while its initial scan is too
      // busy to answer ES IPC; otherwise a warm-up could outlive the last app.
      await stop()
    }).catch(() => {})
    state = 'stopped'
  }

  return {
    ensureReady,
    queryEndpoint,
    dispose,
    status: () => state,
    endpoint,
    get useExistingIndex(): boolean {
      return options.useExistingIndex ?? false
    }
  }
}

export type IndexerRuntime = ReturnType<typeof createIndexerRuntime>
let runtime: IndexerRuntime | undefined
export function initializeIndexerRuntime(options: IndexerOptions): IndexerRuntime {
  runtime = createIndexerRuntime(options)
  return runtime
}
export function managedIndexerRuntime(): IndexerRuntime | undefined {
  return runtime
}
