import { VersionInfo, IMPOSSIBLE } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '6.2.1:1',
  releaseNotes: {
    en_US:
      "Job containers now reach a workflow's `services:` containers by name, as with upstream Gitea Runner.",
    es_ES:
      'Los contenedores de trabajo ahora acceden por nombre a los contenedores de `services:` de un flujo de trabajo, como en Gitea Runner original.',
    de_DE:
      'Job-Container erreichen die `services:`-Container eines Workflows jetzt über ihren Namen, wie beim ursprünglichen Gitea Runner.',
    pl_PL:
      'Kontenery zadań łączą się teraz z kontenerami `services:` przepływu pracy po nazwie, tak jak w oryginalnym Gitea Runner.',
    fr_FR:
      "Les conteneurs de tâche joignent désormais les conteneurs `services:` d'un workflow par leur nom, comme avec Gitea Runner d'origine.",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
