import { VersionInfo, IMPOSSIBLE, FileHelper, z } from '@start9labs/start-sdk'
import { legacyExecution } from 'forgejo-runner-startos/runtime'
import { storeJson } from '../fileModels/store.json'
import { sdk } from '../sdk'

const legacyStore = FileHelper.json(
  { base: sdk.volumes.main, subpath: './store.json' },
  z.looseObject({
    virtualization: z.boolean().optional(),
    execution: z.string().optional(),
  }),
)

export const current = VersionInfo.of({
  version: '6.2.0:1',
  releaseNotes: {
    en_US:
      'Jobs can now run in disposable VMs on a remote Incus server. Configure replaces the Virtualization switch with an Execution choice: Local VMs, Local containers or Remote Incus. Existing settings keep their mode. With Local VMs, the first job after updating waits while the VM image is prepared again.',
    es_ES:
      'Los trabajos ahora pueden ejecutarse en máquinas virtuales desechables en un servidor Incus remoto. Configurar sustituye el interruptor Virtualización por una opción de Ejecución: VM locales, Contenedores locales o Incus remoto. La configuración existente conserva su modo. Con VM locales, el primer trabajo tras la actualización espera mientras se vuelve a preparar la imagen de la VM.',
    de_DE:
      'Jobs können jetzt in Einweg-VMs auf einem entfernten Incus-Server laufen. Konfigurieren ersetzt den Schalter Virtualisierung durch eine Auswahl unter Ausführung: Lokale VMs, Lokale Container oder Entferntes Incus. Bestehende Einstellungen behalten ihren Modus. Mit lokalen VMs wartet der erste Job nach dem Update, während das VM-Image neu vorbereitet wird.',
    pl_PL:
      'Zadania mogą teraz działać w jednorazowych maszynach wirtualnych na zdalnym serwerze Incus. Konfiguracja zastępuje przełącznik Wirtualizacja wyborem Wykonanie: Lokalne VM, Lokalne kontenery lub Zdalny Incus. Istniejące ustawienia zachowują swój tryb. W przypadku lokalnych VM pierwsze zadanie po aktualizacji czeka, aż obraz maszyny wirtualnej zostanie ponownie przygotowany.',
    fr_FR:
      "Les tâches peuvent désormais s'exécuter dans des VM jetables sur un serveur Incus distant. Configurer remplace l'interrupteur Virtualisation par un choix d'Exécution : VM locales, Conteneurs locaux ou Incus distant. Les réglages existants conservent leur mode. Avec les VM locales, la première tâche après la mise à jour attend que l'image de la VM soit de nouveau préparée.",
  },
  migrations: {
    up: async ({ effects }) => {
      const store = await legacyStore.read().once()
      const execution = store && legacyExecution(store)
      if (execution) await storeJson.merge(effects, { execution })
    },
    down: IMPOSSIBLE,
  },
})
