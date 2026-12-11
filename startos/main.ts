import { cpus, totalmem } from 'os'
import {
  VM_PREPARATION_STATUS,
  VM_PREPARATION_PROBE,
  VM_POOL_PROBE,
  vmJobProbe,
  vmJobState,
  vmPreparationState,
  vmPoolState,
  incusEnv,
  INCUS_CLEANUP_PROBE,
  incusCleanupState,
  INCUS_DIR,
  INCUS_SUBPATH,
} from 'forgejo-runner-startos/runtime'
import { i18n } from './i18n'
import { sdk } from './sdk'
import { storeJson } from './fileModels/store.json'
import { runnerState } from './fileModels/runnerState'
import { registrationReceipt } from './fileModels/registrationReceipt'
import { rejectedUuid } from './fileModels/rejectedUuid'
import {
  DATA_DIR,
  REGISTRATION_DIR,
  REGISTRATION_RECEIPT,
  DOCKER_HOST,
  JOB_SCRATCH_DIR,
  RUNTIME_DIR,
  MIN_CPU_CORES,
  MIN_MEMORY_BYTES,
  EMULATION_IMAGE,
  ROOT_CA_PATH,
  registrationPending,
  registrationName,
  registrationUsable,
  registrationHealth,
  runnerLabels,
  runnerBackend,
  virtualizationAvailable,
  vmResources,
  vmDiskSize,
  installRootCa,
  installLocalHosts,
  giteaConnection,
  incusArchitecture,
  incusCleanup,
} from './utils'

export const main = sdk.setupMain(async ({ effects }) => {
  if (totalmem() < MIN_MEMORY_BYTES || cpus().length < MIN_CPU_CORES) {
    throw new Error(
      i18n(
        'This device does not meet the minimum requirements to run CI jobs (1.5 GiB of RAM and 2 CPU cores).',
      ),
    )
  }
  const store = await storeJson.read().const(effects)
  if (!store) throw new Error(i18n('Store not found'))
  const registered = await runnerState.read().once()
  const receipt = await registrationReceipt.read().once()
  const pending = registrationPending(store, !!registered, receipt)
  if (!registrationUsable(registered) && !pending) {
    throw new Error(
      i18n(
        'Run the Configure action to connect this runner to a Gitea instance',
      ),
    )
  }
  const { url, localHosts } = await giteaConnection(effects, store.remoteUrl)
  const available = await virtualizationAvailable(effects)
  const backend = runnerBackend(store.execution, available)
  const rootCa = await sdk.getRootCa(effects)
  const env = {
    INSTANCE_URL: url,
    RUNNER_LABELS: runnerLabels(
      store,
      backend === 'incus'
        ? await incusArchitecture(effects, store.incus.connectionId)
        : undefined,
    ).join(','),
    RUNNER_DEFAULT_IMAGE: EMULATION_IMAGE,
    RUNNER_REGISTRATION_DIR: '/registration',
    RUNNER_ROOT_CA: ROOT_CA_PATH,
    RUNNER_LOCAL_HOSTS: JSON.stringify(localHosts),
  }
  const owner = sdk.SubContainer.of(
    effects,
    { imageId: 'main' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.main,
      subpath: null,
      mountpoint: DATA_DIR,
      readonly: false,
    }),
    'registration-owner',
  )
  await installRootCa(owner, rootCa)
  await installLocalHosts(owner, localHosts)
  const cleanup = await incusCleanup(effects, backend, store.capacity)
  const base = sdk.Daemons.of(effects)
    .addDaemon('incus-cleanup', () =>
      cleanup
        ? {
            subcontainer: cleanup.subcontainer,
            exec: {
              command: ['/usr/local/bin/incus-cleanup.sh', 'serve'],
              user: 'root',
              env: cleanup.env,
            },
            ready: {
              display: i18n('Incus VM Cleanup'),
              fn: async (signal) => {
                const status = await cleanup.subcontainer.exec(
                  ['sh', '-ec', INCUS_CLEANUP_PROBE],
                  { user: 'root', timeout: 5000, abort: signal },
                )
                const health = incusCleanupState(
                  status.exitCode,
                  String(status.stdout).trim(),
                )
                return { ...health, message: i18n(health.message) }
              },
            },
            requires: [],
          }
        : null,
    )
    .addOneshot('register', {
      subcontainer: owner,
      exec: {
        command: ['/usr/local/bin/entrypoint.sh', 'register'],
        user: 'root',
        env: {
          INSTANCE_URL: env.INSTANCE_URL,
          RUNNER_LABELS: env.RUNNER_LABELS,
          RUNNER_NAME: registrationName(store, registered, receipt),
          RUNNER_TOKEN: pending ? store.registrationToken : '',
          RUNNER_REGISTRATION_DIR: REGISTRATION_DIR,
          RUNNER_REGISTRATION_RECEIPT: REGISTRATION_RECEIPT,
          RUNNER_REGISTRATION_REVISION: String(store.registrationRevision),
          RUNNER_REGISTRATION_PENDING: String(pending),
        },
      },
      requires: [],
    })

  if (backend === 'container') {
    const controllerPath = './controller/container'
    const engine = sdk.SubContainer.of(
      effects,
      { imageId: 'main' },
      sdk.Mounts.of().mountVolume({
        volume: sdk.volumes.scratch,
        subpath: './container',
        mountpoint: '/scratch',
        readonly: false,
      }),
      'container-engine',
    )
    const controller = sdk.SubContainer.of(
      effects,
      { imageId: 'main' },
      sdk.Mounts.of()
        .mountVolume({
          volume: sdk.volumes.main,
          subpath: controllerPath,
          mountpoint: '/data',
          readonly: false,
        })
        .mountVolume({
          volume: sdk.volumes.main,
          subpath: './runner',
          mountpoint: '/registration',
          readonly: true,
        })
        .mountVolume({
          volume: sdk.volumes.scratch,
          subpath: './container',
          mountpoint: '/scratch',
          readonly: false,
        }),
      'runner-controller',
    )
    await installRootCa(engine, rootCa)
    await installRootCa(controller, rootCa)
    await installLocalHosts(engine, localHosts)
    await installLocalHosts(controller, localHosts)
    const rejection = rejectedUuid(controllerPath)
    return base
      .addOneshot('prepare-controller', {
        subcontainer: controller,
        exec: {
          command: ['mkdir', '-p', '/data/runner/run', JOB_SCRATCH_DIR],
          user: 'root',
        },
        requires: [],
      })
      .addOneshot('prepare-engine', {
        subcontainer: engine,
        exec: {
          command: [
            'sh',
            '-ec',
            `rm -rf ${RUNTIME_DIR}; mkdir -p ${RUNTIME_DIR}`,
          ],
          user: 'root',
        },
        requires: [],
      })
      .addDaemon('engine', {
        subcontainer: engine,
        exec: {
          command: [
            '/usr/local/bin/engine.sh',
            '--host',
            DOCKER_HOST,
            '--group',
            'app',
            '--data-root',
            '/scratch/docker',
            '--exec-root',
            `${RUNTIME_DIR}/docker`,
            '--pidfile',
            `${RUNTIME_DIR}/docker.pid`,
            '--bridge',
            'runner',
            '--default-address-pool',
            'base=172.20.0.0/16,size=24',
          ],
          user: 'root',
          env: {
            BINFMT_DIR: `${RUNTIME_DIR}/binfmt`,
            RUNNER_BRIDGE: 'runner',
            RUNNER_BRIDGE_ADDRESS: '172.18.0.1/24',
          },
        },
        ready: {
          display: null,
          fn: () =>
            sdk.healthCheck.runHealthScript(
              ['docker', '--host', DOCKER_HOST, 'info'],
              engine,
              { timeout: 10000 },
            ),
        },
        requires: ['prepare-engine'],
      })
      .addDaemon('primary', {
        subcontainer: controller,
        exec: {
          command: ['/usr/local/bin/entrypoint.sh'],
          user: 'root',
          env: {
            ...env,
            DOCKER_HOST,
            RUNNER_CAPACITY: String(store.capacity),
            RUNNER_SCRATCH_DIR: JOB_SCRATCH_DIR,
            TMPDIR: RUNTIME_DIR,
          },
        },
        ready: {
          display: i18n('Runner'),
          fn: async () =>
            registrationHealth(
              await runnerState.read().once(),
              await rejection.read().once(),
            ) ??
            sdk.healthCheck.runHealthScript(
              [
                'sh',
                '-ec',
                `grep -qx gitea-runner /proc/[0-9]*/comm && docker --host ${DOCKER_HOST} info >/dev/null`,
              ],
              controller,
              {
                timeout: 10000,
                message: () => i18n('Runner is running'),
                errorMessage: i18n('The runner is not running'),
              },
            ),
        },
        requires: ['register', 'prepare-controller', 'engine'],
      })
      .addHealthCheck('execution-mode', {
        ready: {
          display: i18n('Container Mode'),
          fn: async () => ({
            result: 'success',
            message: i18n(
              'Local containers are selected. Jobs use privileged containers within the service and share the StartOS kernel. Only run trusted workflows.',
            ),
          }),
        },
        requires: [],
      })
  }

  const guestMounts = (mounts: ReturnType<typeof sdk.Mounts.of>) =>
    backend === 'incus'
      ? mounts.mountVolume({
          volume: sdk.volumes.main,
          subpath: INCUS_SUBPATH,
          mountpoint: INCUS_DIR,
          readonly: true,
        })
      : mounts.mountVolume({
          volume: sdk.volumes.scratch,
          subpath: './vm-pool',
          mountpoint: '/pool',
          readonly: false,
        })
  const preparer = sdk.SubContainer.of(
    effects,
    { imageId: 'main' },
    guestMounts(
      sdk.Mounts.of()
        .mountVolume({
          volume: sdk.volumes.scratch,
          subpath: './vm-images',
          mountpoint: '/cache',
          readonly: false,
        })
        .mountVolume({
          volume: sdk.volumes.scratch,
          subpath: './vm-preparation/runtime',
          mountpoint: '/vm',
          readonly: false,
        })
        .mountVolume({
          volume: sdk.volumes.scratch,
          subpath: './vm-preparation/control',
          mountpoint: '/data',
          readonly: false,
        }),
    ),
    'vm-image-preparation',
  )
  await installRootCa(preparer, rootCa)
  await installLocalHosts(preparer, localHosts)
  await preparer.execFail(['rm', '-f', VM_PREPARATION_STATUS], { user: 'root' })
  let backendEnv: Record<string, string>
  let preparationEnv: Record<string, string>
  if (backend === 'incus') {
    backendEnv = incusEnv(store.incus, 'gitea-runner')
    preparationEnv = backendEnv
  } else {
    const resources = vmResources(store.capacity)
    const preparationResources = vmResources(1)
    backendEnv = {
      VM_POOL_MEMORY_MB: String(resources.memoryMiB),
      VM_BOOT_MEMORY_MB: String(resources.bootMemoryMiB),
      VM_MEMORY_BLOCK_MB: String(resources.blockMemoryMiB),
      VM_MEMORY_DEVICE_ID: resources.memoryDeviceId,
      VM_CAPACITY: String(store.capacity),
      VM_DISK_GB: String(await vmDiskSize(effects, store.capacity)),
      VM_CPU_CORES: String(resources.cpuCores),
    }
    preparationEnv = {
      VM_MEMORY_MB: String(preparationResources.memoryMiB),
      VM_CPU_CORES: String(preparationResources.cpuCores),
    }
  }
  let daemons = base
    .addOneshot('prepare-vm', {
      subcontainer: preparer,
      exec: {
        command: ['bash', '/usr/local/bin/prepare-vm.sh'],
        user: 'root',
        env: {
          ...preparationEnv,
          VM_DOCKER_PORT: '23650',
          VM_PREPARATION_STATUS,
          RUNNER_ROOT_CA: ROOT_CA_PATH,
        },
      },
      requires: ['register'],
    })
    .addHealthCheck('vm-image', {
      ready: {
        display: i18n('VM Image Preparation'),
        trigger: sdk.trigger.statusTrigger(30000, {
          loading: 1000,
          starting: 1000,
          failure: 5000,
        }),
        fn: async (signal) => {
          const status = await preparer.exec(
            ['sh', '-ec', VM_PREPARATION_PROBE],
            { user: 'root', timeout: 5000, abort: signal },
          )
          const health = vmPreparationState(
            status.exitCode,
            String(status.stdout).trim(),
          )
          return { ...health, message: i18n(health.message) }
        },
      },
      requires: [],
    })
    .addDaemon('memory-pool', () => {
      if (backend !== 'vm') return null
      const memoryPool = sdk.SubContainer.of(
        effects,
        { imageId: 'main' },
        sdk.Mounts.of()
          .mountVolume({
            volume: sdk.volumes.scratch,
            subpath: './vm-pool',
            mountpoint: '/pool',
            readonly: false,
          })
          .mountVolume({
            volume: sdk.volumes.scratch,
            subpath: './vm-workers',
            mountpoint: '/workers',
            readonly: true,
          }),
        'vm-memory-pool',
      )
      return {
        subcontainer: memoryPool,
        exec: {
          command: ['python3', '-B', '/usr/local/bin/vm-pool.py', 'serve'],
          user: 'root',
          env: backendEnv,
        },
        ready: {
          display: i18n('Guest Memory Pool'),
          fn: async (signal) => {
            const status = await memoryPool.exec(['sh', '-ec', VM_POOL_PROBE], {
              user: 'root',
              timeout: 10000,
              abort: signal,
            })
            const health = vmPoolState(status.exitCode)
            return { ...health, message: i18n(health.message) }
          },
        },
        requires: ['prepare-vm'],
      }
    })
  for (let slot = 0; slot < store.capacity; slot++) {
    const controllerPath = `./controller/workers/${slot}`
    const port = 23750 + slot
    const worker = sdk.SubContainer.of(
      effects,
      { imageId: 'main' },
      guestMounts(
        sdk.Mounts.of()
          .mountVolume({
            volume: sdk.volumes.scratch,
            subpath: './vm-images',
            mountpoint: '/base',
            readonly: true,
          })
          .mountVolume({
            volume: sdk.volumes.scratch,
            subpath: `./vm-workers/${slot}`,
            mountpoint: '/vm',
            readonly: false,
          })
          .mountVolume({
            volume: sdk.volumes.main,
            subpath: controllerPath,
            mountpoint: '/data',
            readonly: false,
          })
          .mountVolume({
            volume: sdk.volumes.main,
            subpath: './runner',
            mountpoint: '/registration',
            readonly: true,
          }),
      ),
      `vm-worker-${slot}`,
    )
    await installRootCa(worker, rootCa)
    await installLocalHosts(worker, localHosts)
    const rejection = rejectedUuid(controllerPath)
    const jobHealth = async (signal: AbortSignal) => {
      const failure = registrationHealth(
        await runnerState.read().once(),
        await rejection.read().once(),
      )
      if (failure) return failure
      const status = await worker.exec(
        ['sh', '-ec', vmJobProbe(port, 'gitea-runner')],
        { user: 'root', timeout: 5000, abort: signal },
      )
      const health = vmJobState(status.exitCode, String(status.stdout).trim())
      return { ...health, message: i18n(health.message) }
    }
    daemons = daemons
      .addDaemon(`worker-${slot}`, {
        subcontainer: worker,
        exec: {
          command: ['bash', '/usr/local/bin/vm-worker.sh'],
          user: 'root',
          env: {
            ...env,
            ...backendEnv,
            VM_SLOT: String(slot),
            VM_GUEST_HOSTNAME: 'gitea-job',
            RUNNER_BEFORE_JOB: '/usr/local/bin/request-vm.sh',
            RUNNER_CAPACITY: '1',
            RUNNER_EMULATION: String(store.emulation),
            RUNNER_SCRATCH_DIR: '/var/lib/runner-scratch',
            VM_DOCKER_PORT: String(port),
          },
        },
        ready: {
          display: null,
          gracePeriod: 300000,
          fn: async (signal) => {
            const health = await jobHealth(signal)
            return health.result === 'loading'
              ? { ...health, result: 'success' }
              : health
          },
        },
        requires: ['register', 'prepare-vm'],
      })
      .addHealthCheck(`jobs-${slot}`, {
        ready: {
          display: `${i18n('Virtualized Jobs')} ${slot + 1}`,
          gracePeriod: 300000,
          trigger: sdk.trigger.statusTrigger(30000, {
            success: 1000,
            loading: 1000,
            starting: 1000,
          }),
          fn: async (signal) => {
            const health = await jobHealth(signal)
            return health.result === 'starting'
              ? { ...health, result: 'loading' }
              : health
          },
        },
        requires: ['vm-image'],
      }) as typeof daemons
  }
  return daemons
})
