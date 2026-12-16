import { VersionInfo, IMPOSSIBLE, FileHelper, z } from '@start9labs/start-sdk'
import { legacyExecution } from 'forgejo-runner-startos/runtime'
import { sdk } from '../sdk'

const legacyStore = FileHelper.json(
  { base: sdk.volumes.main, subpath: './store.json' },
  z.looseObject({
    virtualization: z.boolean().optional(),
    execution: z.string().optional(),
  }),
)

export const v_6_2_0_1 = VersionInfo.of({
  version: '6.2.0:1',
  releaseNotes: {
    en_US:
      'Jobs can now run in disposable VMs on a remote Incus server. Configure replaces the Virtualization switch with an Execution choice: Local VMs, Local containers or Remote Incus. Existing settings keep their mode. With Local VMs, the first job after updating waits while the VM image is prepared again. A health check no longer hangs, which could prevent the runner from stopping or restarting. For a local Gitea instance, URLs the runner passes to workflows, including `GITHUB_SERVER_URL`, now use `startos.internal` instead of the bridge IP.',
    es_ES:
      'Los trabajos ahora pueden ejecutarse en máquinas virtuales desechables en un servidor Incus remoto. Configurar sustituye el interruptor Virtualización por una opción de Ejecución: VM locales, Contenedores locales o Incus remoto. La configuración existente conserva su modo. Con VM locales, el primer trabajo tras la actualización espera mientras se vuelve a preparar la imagen de la VM. Una comprobación de estado ya no se bloquea, lo que podía impedir detener o reiniciar el ejecutor. Para una instancia local de Gitea, las URL que el ejecutor pasa a los flujos de trabajo, como `GITHUB_SERVER_URL`, ahora usan `startos.internal` en lugar de la IP del puente de red.',
    de_DE:
      'Jobs können jetzt in Einweg-VMs auf einem entfernten Incus-Server laufen. Konfigurieren ersetzt den Schalter Virtualisierung durch eine Auswahl unter Ausführung: Lokale VMs, Lokale Container oder Entferntes Incus. Bestehende Einstellungen behalten ihren Modus. Mit lokalen VMs wartet der erste Job nach dem Update, während das VM-Image neu vorbereitet wird. Eine Statusprüfung hängt nicht mehr, was das Stoppen oder Neustarten des Runners verhindern konnte. Bei einer lokalen Gitea-Instanz enthalten die vom Runner an Workflows übergebenen URLs wie `GITHUB_SERVER_URL` nun `startos.internal` statt der IP-Adresse der Netzwerkbrücke.',
    pl_PL:
      'Zadania mogą teraz działać w jednorazowych maszynach wirtualnych na zdalnym serwerze Incus. Konfiguracja zastępuje przełącznik Wirtualizacja wyborem Wykonanie: Lokalne VM, Lokalne kontenery lub Zdalny Incus. Istniejące ustawienia zachowują swój tryb. W przypadku lokalnych VM pierwsze zadanie po aktualizacji czeka, aż obraz maszyny wirtualnej zostanie ponownie przygotowany. Kontrola stanu już się nie zawiesza, co mogło uniemożliwić zatrzymanie lub ponowne uruchomienie runnera. W przypadku lokalnej instancji Gitea adresy URL przekazywane do przepływów pracy, w tym `GITHUB_SERVER_URL`, używają teraz nazwy `startos.internal` zamiast adresu IP mostu sieciowego.',
    fr_FR:
      "Les tâches peuvent désormais s'exécuter dans des VM jetables sur un serveur Incus distant. Configurer remplace l'interrupteur Virtualisation par un choix d'Exécution : VM locales, Conteneurs locaux ou Incus distant. Les réglages existants conservent leur mode. Avec les VM locales, la première tâche après la mise à jour attend que l'image de la VM soit de nouveau préparée. Un contrôle d'état ne se bloque plus, ce qui pouvait empêcher l'arrêt ou le redémarrage du runner. Pour une instance Gitea locale, les URL transmises par le runner aux workflows, dont `GITHUB_SERVER_URL`, utilisent désormais `startos.internal` au lieu de l'adresse IP du pont réseau.",
  },
  migrations: {
    up: async ({ effects }) => {
      const store = await legacyStore.read().once()
      const execution = store && legacyExecution(store)
      if (execution) await legacyStore.merge(effects, { execution })
    },
    down: IMPOSSIBLE,
  },
})
