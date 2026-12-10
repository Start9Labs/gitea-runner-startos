import { i18n } from '../i18n'
import { sdk } from '../sdk'
import { storeJson } from '../fileModels/store.json'
import { runnerState } from '../fileModels/runnerState'
import { registrationReceipt } from '../fileModels/registrationReceipt'
import {
  INCUS_DEFAULTS,
  INCUS_NAME_PATTERN,
  isIncusName,
} from 'forgejo-runner-startos/runtime'
import {
  DEFAULT_RUNNER_LABELS,
  MAX_JOB_CAPACITY,
  registrationPending,
  registrationName,
  registrationUsable,
  runnerLabels,
  runnerBackend,
  virtualizationAvailable,
  vmResources,
  vmDiskSize,
  remoteGiteaUrl,
  incusAddress,
  enrollIncus,
} from '../utils'

const { Value, Variants, InputSpec } = sdk

const incusNamePattern = {
  regex: INCUS_NAME_PATTERN,
  description: i18n(
    'Must start with a letter or digit and contain only letters, digits, dots, dashes and underscores',
  ),
}

const incusSpec = InputSpec.of({
  url: Value.text({
    name: i18n('Incus Address'),
    description: i18n(
      'The Incus API address, such as https://incus.example.com:8443. Leave empty to use the addresses in the trust token. An https:// address without a port uses 443; a bare host name uses the Incus default, 8443.',
    ),
    required: false,
    default: null,
    inputmode: 'url',
  }),
  token: Value.text({
    name: i18n('Trust Token'),
    description: i18n(
      'Create one on the Incus server with "incus config trust add gitea-runner". Needed the first time and to connect to a different server; leave empty to keep the current trust.',
    ),
    required: false,
    default: null,
    masked: true,
  }),
  project: Value.text({
    name: i18n('Project'),
    description: i18n('The Incus project that holds job VMs and images.'),
    required: true,
    default: INCUS_DEFAULTS.project,
    patterns: [incusNamePattern],
  }),
  profile: Value.text({
    name: i18n('Profile'),
    description: i18n(
      'The Incus profile applied to job VMs. It must provide a root disk and a network with outbound internet access.',
    ),
    required: true,
    default: INCUS_DEFAULTS.profile,
    patterns: [incusNamePattern],
  }),
  storagePool: Value.text({
    name: i18n('Storage Pool'),
    description: i18n(
      "Overrides the profile's storage pool for job VM disks. Leave empty to use the profile's.",
    ),
    required: false,
    default: null,
    patterns: [incusNamePattern],
  }),
  network: Value.text({
    name: i18n('Network'),
    description: i18n(
      "Overrides the profile's network for job VMs. Leave empty to use the profile's.",
    ),
    required: false,
    default: null,
    patterns: [incusNamePattern],
  }),
  cpuCores: Value.number({
    name: i18n('CPU Cores per Job'),
    required: true,
    default: INCUS_DEFAULTS.cpuCores,
    min: 1,
    max: 256,
    integer: true,
  }),
  memoryGiB: Value.number({
    name: i18n('Memory per Job'),
    required: true,
    default: INCUS_DEFAULTS.memoryGiB,
    min: 1,
    max: 1024,
    integer: true,
    units: 'GiB',
  }),
  diskGiB: Value.number({
    name: i18n('Disk per Job'),
    required: true,
    default: INCUS_DEFAULTS.diskGiB,
    min: 8,
    max: 4096,
    integer: true,
    units: 'GiB',
  }),
})

export const configure = sdk.Action.withInput(
  'configure',
  async () => ({
    name: i18n('Configure'),
    description: i18n(
      'Configure execution without replacing the runner identity. Supply a fresh registration token only to create or replace the registration.',
    ),
    warning: i18n('Saving stops active jobs and restarts the runner.'),
    allowedStatuses: 'any',
    group: null,
    visibility: 'enabled',
  }),
  async ({ effects }) => {
    const available = await virtualizationAvailable(effects)
    const registered = await runnerState.read().once()
    const store = await storeJson.read().once()
    const receipt = await registrationReceipt.read().once()
    const pending = store && registrationPending(store, !!registered, receipt)
    return sdk.InputSpec.of({
      gitea: sdk.Value.union({
        name: i18n('Gitea Instance'),
        description: i18n(
          'The Gitea this runner takes jobs from: the one installed on this server, or one running elsewhere. Changing the instance requires a fresh registration token.',
        ),
        default: 'local',
        variants: sdk.Variants.of({
          local: { name: i18n('This server'), spec: sdk.InputSpec.of({}) },
          remote: {
            name: i18n('Remote server'),
            spec: sdk.InputSpec.of({
              url: sdk.Value.text({
                name: i18n('Gitea URL'),
                description: i18n(
                  'The address of the remote Gitea, as its users open it, for example https://git.example.com. An HTTPS address needs a publicly trusted certificate, and the address must be reachable from this server and from job containers.',
                ),
                required: true,
                default: null,
                inputmode: 'url',
                patterns: [
                  {
                    regex: '^https?://[^\\s"\'\\\\/?#]+(/[^\\s"\'\\\\?#]*)?$',
                    description: i18n(
                      'Must be an http:// or https:// address with no query or fragment',
                    ),
                  },
                ],
              }),
            }),
          },
        }),
      }),
      registrationToken: sdk.Value.text({
        name: i18n('Registration Token'),
        description: i18n(
          'Leave blank to keep the existing registration. A fresh token creates or replaces the registration; runtime settings do not require one.',
        ),
        required: !registrationUsable(registered) && !pending,
        default: null,
        masked: true,
      }),
      runnerName: sdk.Value.text({
        name: i18n('Runner Name'),
        description: i18n('A name to identify this runner in the Gitea UI.'),
        required: false,
        default: 'startos-runner',
      }),
      labels: sdk.Value.text({
        name: i18n('Labels'),
        description: i18n(
          'Runner labels must use name:docker://image. Host labels are not allowed.',
        ),
        required: true,
        default: DEFAULT_RUNNER_LABELS,
      }),
      capacity: sdk.Value.number({
        name: i18n('Concurrent Jobs'),
        description: i18n(
          'Maximum concurrent assignments. Reusable-workflow jobs run sequentially within each assignment. VMs share one guest-memory pool; a job may wait for memory.',
        ),
        required: true,
        default: 1,
        min: 1,
        max: MAX_JOB_CAPACITY,
        integer: true,
      }),
      emulation: sdk.Value.toggle({
        name: i18n('Enable Emulation'),
        description: i18n(
          'Also serve jobs for the other CPU architecture, run under emulation (much slower than native). Appends a foreign-architecture label pinned to that platform; prefer a native runner per architecture for regular builds.',
        ),
        default: false,
      }),
      execution: Value.dynamicUnion(async () => ({
        name: i18n('Execution'),
        description: i18n(
          'Where each job runs. Local VMs and Remote Incus boot a disposable VM with its own guest kernel per job; Local VMs need KVM on this server. Local containers start faster and use less memory, but share the StartOS kernel. Failures never switch modes.',
        ),
        default: available ? 'vm' : 'container',
        disabled: available ? false : ['vm'],
        variants: Variants.of({
          vm: { name: i18n('Local VMs'), spec: InputSpec.of({}) },
          container: {
            name: i18n('Local containers'),
            spec: InputSpec.of({}),
          },
          incus: { name: i18n('Remote Incus'), spec: incusSpec },
        }),
      })),
    })
  },
  async ({ effects }) => {
    const store = await storeJson.read().once()
    if (!store) return null
    const registered = await runnerState.read().once()
    const receipt = await registrationReceipt.read().once()
    const { fingerprint, connectionId, ...incus } = store.incus
    const execution =
      store.execution === 'vm' && !(await virtualizationAvailable(effects))
        ? 'container'
        : store.execution
    return {
      gitea: store.remoteUrl
        ? { selection: 'remote' as const, value: { url: store.remoteUrl } }
        : { selection: 'local' as const, value: {} },
      registrationToken: undefined,
      runnerName: registrationName(store, registered, receipt),
      labels: store.labels,
      capacity: store.capacity,
      emulation: store.emulation,
      execution:
        execution === 'incus'
          ? {
              selection: 'incus' as const,
              value: {
                ...incus,
                url: incus.url || null,
                storagePool: incus.storagePool || null,
                network: incus.network || null,
              },
            }
          : { selection: execution, value: {} },
    }
  },
  async ({ effects, input: { gitea, execution, ...input } }) => {
    const store = await storeJson.read().once()
    if (!store) throw new Error(i18n('Store not found'))
    const registered = await runnerState.read().once()
    const receipt = await registrationReceipt.read().once()
    const pending = registrationPending(store, !!registered, receipt)
    const token = input.registrationToken?.trim() || ''
    const remoteUrl =
      gitea.selection === 'remote' ? remoteGiteaUrl(gitea.value.url) : ''
    if (remoteUrl !== store.remoteUrl && !token) {
      throw new Error(
        i18n(
          'Changing the Gitea instance requires a fresh registration token.',
        ),
      )
    }
    const previousName = registrationName(store, registered, receipt)
    const name = input.runnerName?.trim() || previousName
    if (!token && registered && name !== previousName) {
      throw new Error(
        i18n('Changing the runner name requires a fresh registration token.'),
      )
    }
    if (!registrationUsable(registered) && !pending && !token) {
      throw new Error(
        i18n('A fresh registration token is required to register this runner.'),
      )
    }
    const backend = runnerBackend(
      execution.selection,
      await virtualizationAvailable(effects),
    )
    let incus = {}
    if (execution.selection === 'incus') {
      const { token: trustToken, ...settings } = execution.value
      const names = [
        settings.project,
        settings.profile,
        settings.storagePool ?? '',
        settings.network ?? '',
      ]
      if (!names.every(isIncusName)) {
        throw new Error(incusNamePattern.description)
      }
      const url = incusAddress(settings.url ?? '')
      const { architecture, ...connection } = await enrollIncus(effects, {
        url,
        token: trustToken?.trim() ?? '',
        project: settings.project,
        connectionId: store.incus.connectionId,
      })
      runnerLabels(input, architecture)
      incus = {
        ...settings,
        ...connection,
        url,
        storagePool: settings.storagePool ?? '',
        network: settings.network ?? '',
      }
    } else {
      runnerLabels(input)
    }
    if (backend === 'vm') {
      vmResources(input.capacity)
      await vmDiskSize(effects, input.capacity)
    }
    await storeJson.merge(effects, {
      registrationToken: token || (pending ? store.registrationToken : ''),
      registrationRevision: store.registrationRevision + (token ? 1 : 0),
      runnerName: name,
      remoteUrl,
      labels: input.labels,
      capacity: input.capacity,
      emulation: input.emulation,
      execution: backend,
      incus,
    })
    return {
      version: '1',
      title: i18n('Saved'),
      message: i18n('Runner configuration saved.'),
      result: null,
    }
  },
)
