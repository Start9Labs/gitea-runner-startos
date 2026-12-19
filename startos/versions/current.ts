import { VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '6.2.1:1',
  releaseNotes: {
    en_US:
      "Job containers now reach a workflow's `services:` containers by name, as with upstream Gitea Runner. After updating, Local VMs and Remote Incus prepare their guest image again before running jobs.",
    es_ES:
      'Los contenedores de trabajo ahora acceden por nombre a los contenedores de `services:` de un flujo de trabajo, como en Gitea Runner original. Tras actualizar, los modos VM locales e Incus remoto vuelven a preparar la imagen de la VM antes de ejecutar trabajos.',
    de_DE:
      'Job-Container erreichen die `services:`-Container eines Workflows jetzt über ihren Namen, wie beim ursprünglichen Gitea Runner. Nach dem Update wird das VM-Image bei lokalen VMs und entferntem Incus erneut vorbereitet, bevor Jobs ausgeführt werden.',
    pl_PL:
      'Kontenery zadań łączą się teraz z kontenerami `services:` przepływu pracy po nazwie, tak jak w oryginalnym Gitea Runner. Po aktualizacji tryby Lokalne VM i Zdalny Incus ponownie przygotowują obraz maszyny wirtualnej przed uruchomieniem zadań.',
    fr_FR:
      "Les conteneurs de tâche joignent désormais les conteneurs `services:` d'un workflow par leur nom, comme avec Gitea Runner d'origine. Après la mise à jour, les modes VM locales et Incus distant préparent de nouveau l'image de la VM avant d'exécuter les tâches.",
  },
  migrations: {},
})
