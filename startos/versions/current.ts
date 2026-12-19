import { VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '6.2.1:1',
  releaseNotes: {
    en_US:
      "Job containers now reach a workflow's `services:` containers by name, as with upstream Gitea Runner. With Local VMs, the first job after updating waits while the VM image is prepared again.",
    es_ES:
      'Los contenedores de trabajo ahora acceden por nombre a los contenedores de `services:` de un flujo de trabajo, como en Gitea Runner original. Con VM locales, el primer trabajo tras la actualización espera mientras se vuelve a preparar la imagen de la VM.',
    de_DE:
      'Job-Container erreichen die `services:`-Container eines Workflows jetzt über ihren Namen, wie beim ursprünglichen Gitea Runner. Mit lokalen VMs wartet der erste Job nach dem Update, während das VM-Image neu vorbereitet wird.',
    pl_PL:
      'Kontenery zadań łączą się teraz z kontenerami `services:` przepływu pracy po nazwie, tak jak w oryginalnym Gitea Runner. W przypadku lokalnych VM pierwsze zadanie po aktualizacji czeka, aż obraz maszyny wirtualnej zostanie ponownie przygotowany.',
    fr_FR:
      "Les conteneurs de tâche joignent désormais les conteneurs `services:` d'un workflow par leur nom, comme avec Gitea Runner d'origine. Avec les VM locales, la première tâche après la mise à jour attend que l'image de la VM soit de nouveau préparée.",
  },
  migrations: {},
})
