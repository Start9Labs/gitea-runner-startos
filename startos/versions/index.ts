import { VersionGraph } from '@start9labs/start-sdk'
import { current } from './current'
import { v_5_2_0_0 } from './v5.2.0_0'
import { v_6_2_0_1 } from './v6.2.0_1'
import { v_6_2_1_0 } from './v6.2.1_0'

export const versionGraph = VersionGraph.of({
  current,
  other: [v_6_2_1_0, v_6_2_0_1, v_5_2_0_0],
})
