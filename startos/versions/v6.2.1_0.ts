import { VersionInfo, IMPOSSIBLE } from '@start9labs/start-sdk'

export const v_6_2_1_0 = VersionInfo.of({
  version: '6.2.1:0',
  releaseNotes: {
    en_US:
      'Updated Gitea Runner to 6.2.1. Jobs that use Docker over SSH no longer lose their connection when a host step ends. Full notes: https://gitea.com/gitea/runner/releases/tag/v6.2.1',
    es_ES:
      'Gitea Runner actualizado a 6.2.1. Los trabajos que usan Docker a través de SSH ya no pierden la conexión cuando termina un paso en el host. Notas completas: https://gitea.com/gitea/runner/releases/tag/v6.2.1',
    de_DE:
      'Gitea Runner auf 6.2.1 aktualisiert. Jobs, die Docker über SSH nutzen, verlieren ihre Verbindung nicht mehr, wenn ein Host-Schritt endet. Vollständige Hinweise: https://gitea.com/gitea/runner/releases/tag/v6.2.1',
    pl_PL:
      'Zaktualizowano Gitea Runner do wersji 6.2.1. Zadania korzystające z Dockera przez SSH nie tracą już połączenia po zakończeniu kroku na hoście. Pełne informacje: https://gitea.com/gitea/runner/releases/tag/v6.2.1',
    fr_FR:
      "Gitea Runner mis à jour vers 6.2.1. Les tâches qui utilisent Docker via SSH ne perdent plus leur connexion à la fin d'une étape sur l'hôte. Notes complètes : https://gitea.com/gitea/runner/releases/tag/v6.2.1",
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
