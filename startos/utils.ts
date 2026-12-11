import { mainHostId as giteaHostId, uiPort } from 'gitea-startos/startos/utils'
import { sdk } from './sdk'
import { i18n } from './i18n'
import {
  KVM_PROBE,
  guestDiskGiB,
  guestResources,
  resolveRunnerLabels,
  resolveRunnerExecution,
  resolveIncusAddress,
  incusConnectionSubpath,
  enrollIncusConnection,
  readIncusArchitecture,
  INCUS_DIR,
  INCUS_SUBPATH,
  incusCleanupEnv,
  type Execution,
} from 'forgejo-runner-startos/runtime'

export {
  DEFAULT_RUNNER_LABELS,
  EMULATION_IMAGE,
  ROOT_CA_PATH,
  installRootCa,
  installLocalHosts,
} from 'forgejo-runner-startos/runtime'

// ---- Resource gate ----
// A CI runner only makes sense on a box with real headroom: every job runs a
// full build (compilers, image pulls, nested containers). These are the floor
// below which we refuse to run; enforced in main.ts via node:os.
// Means "a 4 GB machine or better". os.totalmem() here is what StartOS grants
// service containers -- host MemTotal less its 1 GiB reserve -- so a 4 GB machine
// reports ~2.8 GiB and a 2 GB one ~0.8 GiB. 1.5 GiB sits between them.
export const MIN_MEMORY_BYTES = 1.5 * 1024 ** 3
export const MIN_CPU_CORES = 2
export const MAX_JOB_CAPACITY = 64

// ---- Paths (inside the service container) ----
export const DATA_DIR = '/data'
export const SCRATCH_DIR = '/scratch'
export const REGISTRATION_DIR = `${DATA_DIR}/runner`
export const REGISTRATION_RECEIPT_SUBPATH = './runner/registration-revision'
export const REGISTRATION_RECEIPT = `${DATA_DIR}/${REGISTRATION_RECEIPT_SUBPATH.slice(2)}`
export const JOB_SCRATCH_DIR = `${SCRATCH_DIR}/jobs`
export const RUNTIME_DIR = `${SCRATCH_DIR}/run`
export const DOCKER_HOST = `unix://${RUNTIME_DIR}/docker.sock`

export type RunnerSettings = {
  registrationToken: string
  registrationRevision: number
  runnerName: string
  labels: string
  capacity: number
  emulation: boolean
  execution: Execution
}

export function registrationPending(
  settings: Pick<RunnerSettings, 'registrationToken' | 'registrationRevision'>,
  registered: boolean,
  receipt: string | null | undefined,
) {
  if (!settings.registrationToken) return false
  return settings.registrationRevision > 0
    ? String(settings.registrationRevision) !== receipt?.trim()
    : !registered && receipt?.trim() !== '0'
}

export function registrationUsable(
  registered:
    | { uuid?: unknown; token?: unknown; ephemeral?: unknown }
    | null
    | undefined,
) {
  return (
    !!registered &&
    typeof registered.uuid === 'string' &&
    registered.uuid.length > 0 &&
    typeof registered.token === 'string' &&
    registered.token.length > 0 &&
    (registered.ephemeral === undefined ||
      registered.ephemeral === null ||
      registered.ephemeral === false)
  )
}

export function registrationHealth(
  registered:
    | { uuid?: unknown; token?: unknown; ephemeral?: unknown }
    | null
    | undefined,
  rejected: string | null | undefined,
) {
  if (!registrationUsable(registered)) {
    return {
      result: 'failure',
      message: i18n('The runner is not registered'),
    } as const
  }
  if (
    typeof registered?.uuid === 'string' &&
    rejected?.trim() === registered.uuid
  ) {
    return {
      result: 'failure',
      message: i18n(
        'Gitea no longer recognizes this runner. Use Configure with a fresh registration token.',
      ),
    } as const
  }
  return null
}

export function registrationName(
  settings: Pick<
    RunnerSettings,
    'registrationToken' | 'registrationRevision' | 'runnerName'
  >,
  registered: { name?: unknown } | null | undefined,
  receipt: string | null | undefined,
) {
  if (
    !registrationPending(settings, !!registered, receipt) &&
    typeof registered?.name === 'string'
  ) {
    return registered.name
  }
  return settings.runnerName || 'startos-runner'
}

export function runnerLabels(
  settings: Pick<RunnerSettings, 'labels' | 'emulation'>,
  architecture?: string,
) {
  const resolved = resolveRunnerLabels(settings, architecture)
  if (resolved.error) throw new Error(i18n(resolved.error))
  return resolved.labels
}

export function remoteGiteaUrl(url: string) {
  const normalized = url.trim().replace(/\/+$/, '')
  if (!normalized) {
    throw new Error(i18n('A remote Gitea URL is required.'))
  }
  return normalized
}

export async function giteaConnection(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  remoteUrl: string,
) {
  if (remoteUrl) return { url: remoteUrl, localHosts: [] as string[] }
  const bridge = await sdk.host
    .getBridgeAddress(effects, {
      packageId: 'gitea',
      hostId: giteaHostId,
      internalPort: uiPort,
      ssl: false,
    })
    .const()
  if (!bridge) {
    throw new Error(
      i18n(
        'Gitea is not yet reachable on the internal network. The runner will connect once its Gitea dependency is running.',
      ),
    )
  }
  const url = `http://${bridge}`
  const bridgeHostname = new URL(url).hostname
  const osIp = await sdk.getOsIp(effects)
  const localHosts = await sdk.host
    .get(effects, { packageId: 'gitea', hostId: giteaHostId }, (host) =>
      [
        ...new Set([
          bridgeHostname,
          ...Object.values(host?.bindings[uiPort]?.interfaces ?? {})
            .flatMap((iface) =>
              iface.addressInfo
                .filter({ kind: 'mdns' })
                .format('hostname-info'),
            )
            .map(({ hostname }) => hostname),
        ]),
      ]
        .sort()
        .map((hostname) => `${hostname}:${osIp}`),
    )
    .const()
  return { url, localHosts }
}

export function runnerBackend(execution: Execution, available: boolean) {
  const resolved = resolveRunnerExecution(execution, available)
  if ('error' in resolved) throw new Error(i18n(resolved.error))
  return resolved.backend
}

function incusFailure(failure: {
  error: Parameters<typeof i18n>[0]
  detail?: string
}) {
  const message = i18n(failure.error)
  return new Error(failure.detail ? `${message}: ${failure.detail}` : message)
}

export function incusAddress(address: string) {
  const resolved = resolveIncusAddress(address)
  if ('error' in resolved) throw incusFailure(resolved)
  return resolved.address
}

function connectionSubpath(connectionId: string) {
  const subpath = incusConnectionSubpath(connectionId)
  if (!subpath) {
    throw new Error(
      i18n('Enter a trust token to connect this runner to the Incus server'),
    )
  }
  return subpath
}

function incusSubcontainer<T>(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  readonly: boolean,
  name: string,
  subpath: string,
  fn: (
    subcontainer: Parameters<
      Parameters<typeof sdk.SubContainer.withTemp>[4]
    >[0],
  ) => Promise<T>,
) {
  return sdk.SubContainer.withTemp(
    effects,
    { imageId: 'main' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.main,
      subpath,
      mountpoint: INCUS_DIR,
      readonly,
    }),
    name,
    fn,
  )
}

export async function enrollIncus(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  settings: Parameters<typeof enrollIncusConnection>[1],
) {
  const result = await incusSubcontainer(
    effects,
    false,
    'incus-enrollment',
    INCUS_SUBPATH,
    (subcontainer) => enrollIncusConnection(subcontainer, settings),
  )
  if ('error' in result) throw incusFailure(result)
  return result
}

export async function incusArchitecture(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  connectionId: string,
) {
  const result = await incusSubcontainer(
    effects,
    true,
    'incus-architecture',
    connectionSubpath(connectionId),
    (subcontainer) => readIncusArchitecture(subcontainer, INCUS_DIR),
  )
  if ('error' in result) throw incusFailure(result)
  return result.architecture
}

export async function virtualizationAvailable(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
) {
  const result = await sdk.SubContainer.withTemp(
    effects,
    { imageId: 'main' },
    sdk.Mounts.of(),
    'virtualization-availability',
    (sub) =>
      sub.exec(['sh', '-ec', KVM_PROBE], { user: 'root', timeout: 5000 }),
  )
  return result.exitCode === 0
}

export function vmResources(capacity: number) {
  const resources = guestResources(capacity)
  if (!resources) {
    throw new Error(
      i18n(
        'Too many concurrent jobs: each VM needs at least 512 MiB of guest RAM.',
      ),
    )
  }
  return resources
}

export async function vmDiskSize(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  capacity: number,
) {
  const result = await sdk.SubContainer.withTemp(
    effects,
    { imageId: 'main' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.scratch,
      subpath: null,
      mountpoint: SCRATCH_DIR,
      readonly: false,
    }),
    'vm-disk-budget',
    (sub) =>
      sub.execFail(['df', '-Pm', SCRATCH_DIR], { user: 'root', timeout: 5000 }),
  )
  const available = Number(
    String(result.stdout).trim().split('\n')[1]?.trim().split(/\s+/)[3],
  )
  const diskGiB = guestDiskGiB(available, capacity)
  if (!diskGiB) {
    throw new Error(
      i18n(
        'Insufficient scratch space: each VM needs at least 8 GiB of disk space within the guest-disk budget.',
      ),
    )
  }
  return diskGiB
}

function incusRecordMounts() {
  return sdk.Mounts.of()
    .mountVolume({
      volume: sdk.volumes.scratch,
      subpath: './vm-workers',
      mountpoint: '/workers',
      readonly: false,
    })
    .mountVolume({
      volume: sdk.volumes.scratch,
      subpath: './vm-preparation/runtime',
      mountpoint: '/preparation',
      readonly: false,
    })
}

/** A cleanup subcontainer and its environment; null when no retired Incus instance is recorded. */
export async function incusCleanup(
  effects: Parameters<typeof sdk.SubContainer.of>[0],
  execution: Execution,
  capacity: number,
) {
  const env = incusCleanupEnv(execution, capacity)
  const listed = await sdk.SubContainer.withTemp(
    effects,
    { imageId: 'main' },
    incusRecordMounts(),
    'incus-cleanup-list',
    (subcontainer) =>
      subcontainer.execFail(['/usr/local/bin/incus-cleanup.sh', 'list'], {
        user: 'root',
        env,
        timeout: 10000,
      }),
  )
  if (!String(listed.stdout).trim()) return null
  const subcontainer = sdk.SubContainer.of(
    effects,
    { imageId: 'main' },
    incusRecordMounts().mountVolume({
      volume: sdk.volumes.main,
      subpath: INCUS_SUBPATH,
      mountpoint: INCUS_DIR,
      readonly: true,
    }),
    'incus-cleanup',
  )
  return { subcontainer, env }
}
