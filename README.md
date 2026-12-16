<p align="center">
  <img src="icon.svg" alt="Gitea Runner Logo" width="21%">
</p>

# Gitea Runner on StartOS

> Everything not listed in this document should behave the same as upstream
> Gitea Runner. If a feature, setting, or behavior is not mentioned here, the
> upstream documentation is accurate and fully applicable — see the
> Documentation section of `instructions.md` for links.

[Gitea Runner](https://gitea.com/gitea/runner) executes Actions workflows for Gitea on this device or on another server. The package adds assignment-only VM isolation, a bounded shared guest-memory pool, and an explicit container backend.

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

A custom Debian image builds the pinned upstream source with package patches. The VM lifecycle, Docker engine, resource policy, public-CA installation and process probes come from the pinned shared runtime in `forgejo-runner-startos`; Gitea registration and CLI handling remain package-specific.

| Subcontainer           | Purpose                                                                      |
| ---------------------- | ---------------------------------------------------------------------------- |
| `registration-owner`   | Publishes the authoritative persistent registration before controllers start |
| `vm-image-preparation` | Downloads and prepares the guest base, locally or on the Incus server        |
| `vm-memory-pool`       | Local VMs only: brokers aggregate guest RAM independently of worker lifetime |
| `vm-worker-N`          | One host-side poller and disposable guest lifecycle per configured slot      |
| `container-engine`     | Rootful Docker backend when Local containers is explicitly selected          |
| `runner-controller`    | One native daemon with configured assignment capacity in container mode      |

The controller, preparer and nested engine commands run as root inside the service. The image supports x86_64 and aarch64, includes Git/OpenSSH, and uses filesystem and KVM grants, not a TUN device. KVM is probed by opening its device. Once VM execution is selected, boot or provisioning errors fail the assignment rather than retrying it as a container or using TCG.

Virtualized workers wait for an assignment before requesting a guest. Each assignment gets a new overlay, cloud-init identity and Docker server certificate. No guest runs while its slot is idle. The base disk is read-only to workers. The guest receives its server-authentication key and public CA certificate, never the controller's registration, Docker client private key, CA signing key, filesystem or engine socket. The CA signing key is discarded after issuing the per-guest identities.

The memory broker owns half the service-visible RAM, rounded down to 128 MiB blocks. Admission reserves a 512 MiB boot floor per guest. A lone assignment can borrow the pool; another assignment waits while memory is reclaimed. Only acknowledged QEMU device sizes count as released memory. Busy or pinned pages can delay admission. Guest RAM excludes QEMU, Docker, service and StartOS overhead: this is not a total-RSS limit. Workers do not depend on the broker's SDK daemon lifetime, and handle broker recovery without an SDK-induced job restart.

With **Remote Incus**, the same per-slot workers run here, but each assignment launches an ephemeral Incus VM (`--vm --ephemeral`) on the enrolled server, with the configured project, profile, optional storage pool and network, CPU, memory and root-disk size. There is no memory broker and no local KVM requirement; Incus enforces the limits. The worker reaches the guest's Docker API through `incus exec … socat` over the authenticated Incus API, with the same per-guest mutual TLS inside that tunnel; the guest's Docker API listens on loopback only. Completion, failure or a worker restart deletes the instance; a slot neither polls nor launches until earlier instances are confirmed deleted or absent. When capacity shrinks or execution leaves Remote Incus while an instance could not be deleted, the `incus-cleanup` daemon keeps retrying it through its recorded connection and project, in any execution mode, until the server confirms deletion; its **Incus VM Cleanup** check fails until then. Instance and image names start with `gitea-runner-<id>`, where `<id>` derives from this installation's Incus client certificate. The shared runtime in `forgejo-runner-startos` owns the Incus scripts, enrollment and validation.

Local VM disks use half the available scratch space divided by capacity, capped at 32 GiB and rejected below 8 GiB. A VM disk is not elastic when a build fills it. Independent jobs and matrix entries inside one assignment execute sequentially, recursively through reusable workflows; separate assignments retain configured concurrency.

## Volume and Data Layout

Durable settings and identity live in `main`; rebuildable execution data lives in `scratch`. Controller mounts and guest disks are separate storage boundaries.

| Volume path                                | Mount and role                                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `main/store.json`                          | Settings; `/data/store.json` in the registration owner                                                          |
| `main/runner/.runner`                      | Authoritative identity; `/data/runner/.runner` for the owner, read-only `/registration/.runner` for controllers |
| `main/runner/registration-revision`        | Receipt for a successfully published registration request                                                       |
| `main/controller/container`                | Private `/data` for the container controller                                                                    |
| `main/controller/workers/N`                | Private `/data` and transport credentials for worker N                                                          |
| `main/incus/<connection>`                  | Immutable Incus client configuration per enrolled connection; read-only `/incus` for Incus preparer and workers |
| `scratch/container`                        | `/scratch` for the engine and controller: Docker layers, runtime socket and job scratch                         |
| `scratch/vm-images`                        | Writable `/cache` for the preparer, read-only `/base` for workers                                               |
| `scratch/vm-preparation/{runtime,control}` | Preparer `/vm` and `/data`                                                                                      |
| `scratch/vm-pool`                          | `/pool` for broker and workers                                                                                  |
| `scratch/vm-workers/N`                     | Disposable `/vm` disk, seed, guest transport and QEMU state                                                     |

Guest Docker bind paths resolve inside the guest. Container mode instead permits the service's job-scratch directory and the engine's resolver file; it does not authorize arbitrary controller paths. Job containers keep the resolver Docker gives the job network, which resolves workflow `services:` by name; never bind a resolver file over `/etc/resolv.conf`. The engine's resolver file is mounted read-only at `/run/startos-runner/engine-resolv.conf` instead. Job initialization writes its non-loopback nameservers to `/etc/docker/daemon.json` as `dns` when the image has no such file, so a Docker daemon started in the job can resolve names on its default bridge. Without that default, the daemon would drop the job's loopback resolver and fall back to public resolvers, which StartOS blocks. A workflow's own daemon configuration takes precedence: setup-docker-action's `daemon-config` overrides it, and a `dockerd --dns` flag conflicts with it. Job containers in container mode are privileged and share the StartOS kernel, making that mode suitable only for trusted workflows.

## File Models

The package owns settings and registration intent, while the native runner owns the registration format. Hand-edited controller configurations are regenerated rather than treated as authoritative.

- `store.json` is a loose JSON model. Init merges missing defaults, Configure merges settings, and unknown keys survive. Runtime-only edits do not invalidate registration. `remoteUrl` is empty for this device's Gitea; otherwise it holds the remote HTTP(S) URL without trailing slashes. `execution` is `vm`, `container` or `incus`; `incus` holds the Remote Incus address, pinned server fingerprint, connection ID, project, profile, storage pool, network and per-job CPU, memory and disk. The execution migration maps a saved `virtualization: false` to `execution: container`. The Incus trust token is never stored. Changing the instance requires a fresh registration token. Registration tokens are single-use requests, not proof of a usable identity; `registrationRevision` distinguishes a fresh request from an already consumed token.
- `runner/.runner` is read without rewriting it. A usable identity needs nonempty UUID/token strings and must not be ephemeral. Its persistent token is different from the token saved in Configure; an empty stored registration token does not invalidate a restored or out-of-band identity.
- `runner/registration-revision` is a plain-text publication receipt. A matching receipt prevents a spent registration token being retried if the identity later disappears.
- `controller/.../runner/rejected-uuid` records server rejection of that controller's identity. It does not delete the authoritative registration; it clears when the controller sees a different UUID.
- Each controller regenerates `runner/config.yaml` in its private `/data`. Labels, capacity, Docker endpoint, source-cache location, narrow bind permissions, local host aliases and provisioning hook are package-managed. `container.sweep` is enabled: the engine is private to the service, so the containers, networks and volumes a job creates through its Docker proxy are removed when the job ends. The container backend places native Docker proxy sockets in the shared runtime directory, while action-source caches stay private to the controller. Artifact-cache service and configured Gitea client certificate/key fields are disabled. Docker client mTLS credentials are not Gitea client credentials.

The owner holds an exclusive lock on `runner/.runner.lock`. It registers into a request-specific staging file, keeps the old identity on failure, atomically publishes the new identity and then its receipt. A valid stage recovers an interrupted publication without resending the token. Controllers hold a shared original lock and give the native daemon its own private snapshot and exclusive lock. Only the snapshot's forge address changes when the local dependency's bridge address changes; selecting a different instance requests a new registration.

## Dependencies

Gitea is an optional dependency, enabled while **Gitea Instance** is **This server**. Then it must be running and healthy on its `primary` check, and the runner resolves its HTTP bridge address. With **Remote server** selected, the dependency and its Enable Actions task are inactive, and the runner connects to the configured URL. No dependency volume is mounted. The dependency version constraint applies only to the local package; administrators must ensure a remote instance meets the runner's upstream Gitea requirement.

## Network Access and Interfaces

No user-facing interface is exposed. Controllers connect to a local Gitea over its HTTP bridge or a remote Gitea at its configured URL, and to action/image sources; guest Docker endpoints are loopback mTLS endpoints for their controller, not advertised interfaces.

An Incus server must be reachable from this server at its API address. Configure decodes the `incus config trust add` token, probes its addresses (or the entered **Incus Address**) and enrolls this package's client certificate through the first one that answers; the server certificate must match the token's fingerprint. An `https://` address without a port uses 443, a bare host 8443. Incus job VMs need outbound internet access through their profile or network, and reach a local Gitea only when the Incus server's network can route to this server.

The public StartOS root CA is installed in controllers, preparers and engines. Job initialization validates CA-only PEM, installs system trust as root before actions, and supplies Node trust through the shared job environment. When **This server** is selected, local Gitea aliases are installed in controller and engine rootfs as well as job containers, retaining the real HTTPS hostname and verification for action-source clones and job requests. An unrelated certificate authority is not trusted. Arbitrary Docker action images still own their system trust and DNS configuration; the package does not rewrite their images or disable TLS verification.

## Installation and First-Run Flow

Init seeds a hardware-aware **Execution** default: Local VMs with accessible KVM, Local containers without. If Local VMs is already selected and KVM becomes unavailable, a critical Configure task blocks startup and main refuses to create any backend. Restore KVM access, or explicitly select another execution mode. Remote Incus needs no local KVM; it requires an enrolled server, and startup fails while that server is unreachable because labels follow its architecture. The saved choice and registration are not automatically changed; the task clears when the selected backend is usable. The service requires at least two visible CPU cores and 1.5 GiB of service-visible memory; Local VM admission additionally validates capacity against the memory floor and scratch budget.

Registration completes before controllers poll. Guest-image preparation runs before virtualized workers start and is cached by image, architecture, provisioning inputs and public CA fingerprint. Preparation can take several minutes. A restarted idle slot launches only its poller, not an idle guest.

## Actions

Configure selects the Gitea instance, changes settings and restarts execution; saving interrupts active assignments. It is safe to repeat for runtime-only changes without a new token. The write is short, but a change that invalidates the guest base requires preparation again.

A fresh token requests registration replacement on startup, not at save time. Replacement can change the runner name or Gitea instance and preserves the previous identity until successful publication. Changing between local and remote, or changing the remote URL, requires a fresh token from the selected instance; saving the same remote URL with extra trailing slashes does not. A rejected or consumed token is not repaired by repeated restarts; recovery needs an explicitly fresh token. Neither registration nor configuration returns credentials.

## Tasks

A critical Configure task on this service is raised when there is neither a usable persistent identity nor an unconsumed registration request, or when execution settings fail validation. It clears when the watcher can accept the identity/request and settings; it can return if the identity is removed or settings become invalid.

While the local Gitea is selected, a critical Configure task on Gitea is raised while Enable Actions is off and clears when Actions is enabled. Selecting a remote Gitea hides it. The prompt belongs to the dependency, not this runner's own configuration.

## Health Checks

Checks distinguish daemon readiness from visible assignment progress. VM workers have a five-minute startup grace period; preparation has its own progress check and can outlast that interval before workers start.

- VM image preparation checks its marker and preparing process. Loading means download/install is still active; failure means the preparer failed, died or left invalid state. Inspect `vm-image-preparation` logs and free scratch/network access before retrying.
- The memory-pool check (Local VMs) observes the broker process and protocol status. Failure points to `vm-memory-pool`, not necessarily a dead assignment. Inspect broker and worker logs before stopping a live job.
- Each virtualized slot observes its controller, native runner, phase and, while active, the guest process (QEMU, or the Incus tunnel) plus authenticated Docker readiness. With Remote Incus, `/vm/tunnel.log` in the worker holds tunnel errors. Idle reports success with no VM allocated. Admission, boot and recycling report loading; running work also reports loading. Hidden daemon readiness maps an active slot to success, preventing task progress from making the service unready.
- The container runner check requires a usable, non-rejected identity, a native runner process and a responding Docker backend. The execution-mode check explains the shared-kernel mode.
- Server rejection is reported against the current authoritative UUID. Inspect the private controller log when registration exists but health fails. Do not delete the original registration to diagnose an engine or boot failure.

## Backups and Restore

Backups copy the `main` volume wholesale using `ofVolumes('main')`, including settings, authoritative registration, receipts, host-controller files and the Incus client key. The separate `scratch` volume is deliberately excluded: guest bases, disks, engine layers and job scratch rebuild.

Restored registrations work only while Gitea still recognizes them; restore of this package cannot reconstruct Gitea's runner database. Guest transport identities are regenerated for new assignments. Restoring an older backup runs the execution-data migration without discarding identity or unknown settings.

## Limitations and Differences

1. A remote Gitea must be reachable from this server and job containers; HTTPS needs a publicly trusted certificate. Only this StartOS server's public CA is added to trust stores, and no local host mappings are added for a remote Gitea. A remote `.local` address or another server's private CA is not supported. An unreachable instance prevents registration or polling; inspect the registration owner or controller logs.
2. Host-execution labels and ephemeral registration are rejected. Docker labels must be unique.
3. VM execution requires accessible KVM and suitable guest firmware/kernel support. Package builds and emulation do not establish native ARM64 KVM coverage; that remains unverified.
4. Guest-memory admission can wait on reclaim; the pool does not cap total process RSS. Capacity also reduces the per-guest disk budget.
5. VM image layers do not survive assignment cleanup. A cached base avoids repeated OS provisioning, not repeated job-image pulls.
6. Recursive serialization is per assignment, not a global limit; independent assignments can contend for CPU, RAM and storage.
7. Container mode is privileged, shares the StartOS kernel and is not equivalent to VM isolation. All modes require trusted workflow administration.
8. Arbitrary Docker actions may need image-specific trust/DNS configuration. No TLS-verification bypass is supplied.
9. Only x86_64 and aarch64 package architectures are supported.
10. Remote Incus requires VM support on the Incus server. Labels follow that server's architecture, and emulation adds the other one. One registration serves one Incus server. Each job VM gets the fixed CPU, memory and disk set in Configure.
11. Action metadata, synthetic action files, toolkit bundles and Docker build inputs are read only from inside the action's repository; a symlink leading out of it is refused.

---

## Quick Reference for AI Consumers

This index names the package's storage and execution surfaces; the sections above describe their lifecycle and guarantees.

```yaml
package_id: gitea-runner
image: ./Dockerfile
architectures: [x86_64, aarch64]
subcontainers:
  - registration-owner
  - vm-image-preparation
  - vm-memory-pool (Local VMs only)
  - vm-worker-N
  - container-engine
  - runner-controller
volumes:
  main: /data
  scratch: [/scratch, /cache, /base, /vm, /pool]
file_models:
  - store.json
  - runner/.runner
  - runner/registration-revision
  - controller/.../runner/rejected-uuid
startos_managed_env_vars:
  - INSTANCE_URL
  - RUNNER_TOKEN
  - RUNNER_NAME
  - RUNNER_LABELS
  - RUNNER_CAPACITY
  - RUNNER_REGISTRATION_DIR
  - RUNNER_REGISTRATION_REVISION
  - RUNNER_REGISTRATION_PENDING
  - RUNNER_REGISTRATION_RECEIPT
  - RUNNER_ROOT_CA
  - RUNNER_LOCAL_HOSTS
  - RUNNER_BEFORE_JOB
  - RUNNER_SCRATCH_DIR
  - DOCKER_HOST
  - VM_SLOT
  - VM_CAPACITY
  - VM_POOL_MEMORY_MB
  - VM_BOOT_MEMORY_MB
  - VM_MEMORY_BLOCK_MB
  - VM_DISK_GB
  - VM_CPU_CORES
  - VM_DOCKER_PORT
  - VM_GUEST_HOSTNAME
  - VM_BACKEND
  - INCUS_NAME_PREFIX
  - INCUS_CONNECTION_ID
  - INCUS_PROJECT
  - INCUS_PROFILE
  - INCUS_STORAGE_POOL
  - INCUS_NETWORK
  - INCUS_CPU_CORES
  - INCUS_MEMORY_GIB
  - INCUS_DISK_GIB
dependencies:
  - { id: gitea, optional: true, enabled_when: remoteUrl is empty }
interfaces: {}
actions: [configure]
tasks:
  - { package: gitea-runner, action: configure, severity: critical }
  - {
      package: gitea,
      action: configure,
      severity: critical,
      when: local Gitea selected,
    }
health_checks:
  - vm-image
  - memory-pool
  - worker-N
  - jobs-N
  - primary
  - execution-mode
```
