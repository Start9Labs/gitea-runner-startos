# Gitea Runner

## Documentation

- [Gitea Actions documentation](https://docs.gitea.com/usage/actions) — workflows, runners and Actions administration.

## Getting set up

Your runner serves **Gitea on this device** or **Gitea on another server**. Use a Gitea release supported by the runner and have Actions enabled before configuring it. For this device's Gitea, it must also be running here.

1. In Gitea, create a runner registration token under **Site / Organization / Repository Settings → Actions → Runners → Create new Runner**.
2. Open **Configure** here. Under **Gitea Instance**, keep **This server**, or choose **Remote server** and enter the address you open Gitea at, such as `https://git.example.com`. An HTTPS address needs a publicly trusted certificate, so a remote `.local` address does not work. Paste the token from that Gitea and choose a runner name, labels and concurrent-job limit. The default label is `ubuntu-latest`.
3. Under **Execution**, keep **Local VMs** when available for a separate guest kernel per assignment, or choose **Remote Incus** (see below). Without accessible KVM, new configurations default to **Local containers**, which share the StartOS kernel; use them only for trusted workflows.
4. Start the service. First-time VM preparation can take several minutes; watch **VM Image Preparation**. When ready, your runner appears online in Gitea.

For later execution-setting changes, **leave Registration Token blank** to keep your identity. Saving Configure interrupts active jobs and restarts the runner. Supply a fresh token only to create or replace registration, including a name or Gitea instance change. Changing between local and remote, or changing the remote address, requires a fresh token from the selected Gitea. A failed replacement keeps the previous identity.

If Gitea no longer recognizes your runner, use Configure with a fresh token. Restarting with a spent token cannot repair registration. A restored identity does not require the old registration token to remain saved.

## Using a remote Incus server

**Remote Incus** runs each assignment in a disposable VM on an Incus server you run elsewhere, which can be larger than this device or a different CPU architecture. The Incus server must support VMs, and its API must be reachable from this device.

1. On the Incus server, create a trust token with `incus config trust add gitea-runner`. To restrict the runner to one project, add `--restricted --projects <project>`.
2. In **Configure**, choose **Execution → Remote Incus** and paste the token into **Trust Token**. Enter **Incus Address** if this device should reach the server at an address other than the ones in the token, for example `https://incus.example.com:8443`. An `https://` address without a port uses 443; a bare host name uses Incus's default port, 8443.
3. Set **Project** and **Profile**. The profile must give job VMs a root disk and a network with internet access. **Storage Pool** and **Network** are optional overrides. Set the CPU cores, memory and disk each job VM gets.
4. Save. Saving connects to the server immediately and reports any problem. The token is used once and not stored; leave it empty on later saves and enter a new one only to connect to a different server.

On first start, the runner builds a prepared image on the Incus server, which can take several minutes. Labels follow the Incus server's CPU architecture, and **Enable Emulation** adds the other one. Job VMs reach Gitea over the Incus server's network: a remote Gitea must be reachable from there, and the Gitea on this device only when the Incus server can reach this device. The service does not start while the Incus server is unreachable.

## Running workflows

Follow runs, logs and artifacts in Gitea's **Actions** tab. On StartOS, an idle slot reports success without running a VM. A slot reports loading while preparing, running or cleaning up its VM. Local VM slots can also wait for memory from another job.

Reusable-workflow jobs and matrices run sequentially within each assignment. Separate assignments can still overlap up to your configured limit. If a build fills its disk, reduce its storage use or give the VM more disk. For **Local VMs**, reduce concurrent jobs to increase the per-guest budget. For **Remote Incus**, raise **Disk per Job** in Configure.

VM job images are pulled into a fresh guest for each assignment, so image downloads can take time even after the guest base is prepared. Container mode can retain engine image layers between assignments, but containers, networks and volumes created through a job's Docker socket are removed when the job ends. Do not use that socket to deploy long-running services.

### Labels and emulation

Use unique labels in `name:docker://image` format; host-execution labels are not supported. A job's `runs-on` must match a runner label unless it calls a reusable workflow.

Enable **Enable Emulation** in Configure to add the other CPU architecture's label: `linux-arm64` when jobs run on x86_64, or `linux-amd64` when jobs run on aarch64. Point the corresponding workflow jobs at that label. Emulation is slower than native execution; prefer a native runner per architecture for regular builds.

### Checkout and HTTPS

Use a version-pinned checkout action, such as [actions/checkout](https://github.com/actions/checkout) or [taiki-e/checkout-action](https://github.com/taiki-e/checkout-action) (without Node). Follow that action's requirements for Git, Node and SSH in your job image. Ordinary jobs receive this server's public StartOS certificate trust and, when using Gitea on this device, routing for Gitea's local hostname. A remote Gitea's address must also be reachable from job containers. If you use a custom Docker action image, provide its required certificate trust and DNS configuration in that image or workflow. Do not disable certificate verification to work around a failing connection.

### Workflow DNS

Containers listed under a job's `services:` are reachable by service name from the job. If a workflow starts a second Docker daemon, the runner sends IPv4 DNS queries for Docker's fallback addresses (`8.8.8.8` and `8.8.4.4`) to the job engine's DNS. This includes workflows that specify either address explicitly. With **Remote Incus**, the job engine uses the guest's DNS configuration, not the StartOS server's.

### Choosing container mode

**Local containers** reduce startup cost but remove the separate guest-kernel boundary: privileged job containers share the StartOS kernel. A VM boot or provisioning failure does not switch an assignment to container mode. If KVM becomes unavailable while **Local VMs** is selected, the runner stops serving jobs and raises a critical Configure task. Restore KVM access, or explicitly choose another execution mode. Registration is preserved. Inspect the failed slot's logs before retrying.
